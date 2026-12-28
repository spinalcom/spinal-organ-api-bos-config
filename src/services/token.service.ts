/*
 * Copyright 2022 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Free Software license Agreement ("Agreement")
 * carefully.
 *
 * This Agreement is a legally binding contract between
 * the Licensee (as defined below) and SpinalCom that
 * sets forth the terms and conditions that govern your
 * use of the Program. By installing and/or using the
 * Program, you agree to abide by all the terms and
 * conditions stated or referenced herein.
 *
 * If you do not agree to abide by these terms and
 * conditions, do not demonstrate your acceptance and do
 * not install or use the Program.
 * You should have received a copy of the license along
 * with this file. If not, see
 * <http://resources.spinalcom.com/licenses.pdf>.
 */

import { SpinalContext, SpinalNode } from "spinal-env-viewer-graph-service";
import { TOKEN_LIST_CONTEXT_TYPE, TOKEN_LIST_CONTEXT_NAME, TOKEN_TYPE, PTR_LST_TYPE, TOKEN_RELATION_NAME, SECURITY_MESSAGES } from "../constant";
import { Model } from "spinal-core-connectorjs_type";
import { AdminProfileService } from "./adminProfile.service";
import jwt = require("jsonwebtoken");
import globalCache = require("global-cache");
import { IApplicationToken, IUserToken } from "../interfaces";
import cron = require("node-cron");
import { AuthentificationService } from "./authentification.service";
import axios from "axios";
import { randomUUID } from "crypto";
import { configServiceInstance } from "./configFile.service";
import SpinalRedisMiddleware, { hashToken } from "../middlewares/SpinalRedisMiddleware";
import { AuthError } from "../security/AuthError";
import { deriveBosKey } from "../security/bosKeys";
import { decryptGraphSecret, encryptGraphSecret } from "../security/platformClientSecret";

const redisInstance = SpinalRedisMiddleware.getInstance();

export const DEFAULT_ADMIN_TOKEN_TTL_MINUTES = 24 * 60;
export const MAX_ADMIN_TOKEN_TTL_MINUTES = 24 * 60;
const LEGACY_SIGNING_WINDOW_SECONDS = 24 * 60 * 60;

export function getAdminTokenTtlMinutes(value = process.env.ADMIN_TOKEN_TTL_MINUTES): number {
	if (value === undefined || value.trim() === "") return DEFAULT_ADMIN_TOKEN_TTL_MINUTES;

	const parsed = Number(value);
	return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, MAX_ADMIN_TOKEN_TTL_MINUTES) : DEFAULT_ADMIN_TOKEN_TTL_MINUTES;
}

export class TokenService {
	private static instance: TokenService;
	public context: SpinalContext | undefined;
	private TOKEN_CACHED_KEYS: string = "tokenCached";
	private legacySigningKey?: { key: string; validUntil: number };

	private constructor() {}

	public static getInstance(): TokenService {
		if (!this.instance) this.instance = new TokenService();
		return this.instance;
	}

	public async init(): Promise<SpinalContext> {
		this.getTokenSigningKey();
		this.context = await configServiceInstance.getContext(TOKEN_LIST_CONTEXT_NAME);

		if (!this.context) {
			this.context = await configServiceInstance.addContext(TOKEN_LIST_CONTEXT_NAME, TOKEN_LIST_CONTEXT_TYPE);
		}
		this._migrateLegacySigningKey(this.context);

		await this._scheduleTokenPurge();

		this._generateTokenCachedKey();
		return this.context;
	}

	/**
	 * Purge invalid tokens from the context.
	 *
	 * @return {*}  {(Promise<(IUserToken | IApplicationToken)[]>)}
	 * @memberof TokenService
	 */
	public async purgeToken(): Promise<(IUserToken | IApplicationToken)[]> {
		const tokens = await this._getAllTokens();
		const promises = tokens.map((token) => this.tokenIsValid(token, true));
		return Promise.all(promises);
	}

	/**
	 * Create a token for a user and add it to the context.
	 *
	 * @param {SpinalNode} userNode
	 * @param {string} token
	 * @param {*} payload
	 * @return {*}  {Promise<any>}
	 * @memberof TokenService
	 */
	public async createToken(userNode: SpinalNode, payload: any, isAdmin: boolean = false): Promise<any> {
		const tokenExpiration = isAdmin ? `${getAdminTokenTtlMinutes()}m` : "1h";
		const token = this._generateToken(payload, tokenExpiration);
		const tokenDecoded = await this.verifyTokenForAdmin(token);
		payload = Object.assign(payload, { createdToken: tokenDecoded.iat, expieredToken: tokenDecoded.exp, token });

		const tokenNode = await this.addTokenToContext(token, payload);
		await userNode.addChild(tokenNode, TOKEN_RELATION_NAME, PTR_LST_TYPE);
		return payload;
	}

	private getTokenSigningKey(): Buffer {
		return deriveBosKey("jwt-signing");
	}

	private _migrateLegacySigningKey(context: SpinalContext): void {
		this.legacySigningKey = undefined;
		const legacyKey = context.info.secret?.get();
		const encrypted = context.info.encryptedLegacySigningKey?.get();
		if (encrypted) {
			const record = JSON.parse(decryptGraphSecret(encrypted, "legacy-signing-key", TOKEN_LIST_CONTEXT_NAME));
			if (typeof record.key !== "string" || !record.key || !Number.isSafeInteger(record.validUntil)) {
				throw new Error("Invalid BOS token signing key migration record");
			}
			this.legacySigningKey = record;
		} else if (legacyKey) {
			this.legacySigningKey = { key: legacyKey, validUntil: Math.floor(Date.now() / 1000) + LEGACY_SIGNING_WINDOW_SECONDS };
			const wrapped = encryptGraphSecret(JSON.stringify(this.legacySigningKey), "legacy-signing-key", TOKEN_LIST_CONTEXT_NAME);
			context.info.mod_attr("encryptedLegacySigningKey", wrapped);
		}
		if (context.info.secret) context.info.rem_attr("secret");
	}

	private _generateToken(payload: any, expiresIn = "1h"): string {
		return jwt.sign(payload, this.getTokenSigningKey(), { algorithm: "HS256", expiresIn, jwtid: randomUUID() });
	}

	/**
	 * Generate a token for admin a user.
	 *
	 * @param {SpinalNode} userNode
	 * @param {string} [secret]
	 * @param {(number | string)} [durationInMin]
	 * @return {*}  {Promise<any>}
	 * @memberof TokenService
	 */
	public async generateTokenForAdmin(userNode: SpinalNode, browserBinding?: string): Promise<any> {
		const adminProfile = await AdminProfileService.getInstance().getAdminProfile();

		let payload = {
			userInfo: userNode.info.get(),
			userId: userNode.getId().get(),
			profile: { profileId: adminProfile!.getId().get() },
			// a session opened by a browser is bound to it (see security/session)
			...(browserBinding && { bnd: browserBinding }),
		};

		const isAdmin = true;
		return this.createToken(userNode, payload, isAdmin);
	}

	/**
	 * link a token to a context.
	 *
	 * @param {string} token
	 * @param {*} data
	 * @return {*}  {Promise<SpinalNode>}
	 * @memberof TokenService
	 */
	public async addTokenToContext(token: string, data: any): Promise<SpinalNode> {
		const node = new SpinalNode(token, TOKEN_TYPE, new Model(data));
		const child = await this.context!.addChildInContext(node, TOKEN_RELATION_NAME, PTR_LST_TYPE);
		// globalCache.set(data.token, data);
		return child;
	}

	/**
	 * Get a token node by its name.
	 *
	 * @param {string} token
	 * @return {*}  {Promise<SpinalNode>}
	 * @memberof TokenService
	 */
	public getTokenNode(token: string): Promise<SpinalNode> {
		return this.context!.getChild((node) => node.getName().get() === token, TOKEN_RELATION_NAME, PTR_LST_TYPE);
	}

	/**
	 * remove a token.
	 *
	 * @param {(SpinalNode | string)} token
	 * @return {*}  {Promise<boolean>}
	 * @memberof TokenService
	 */
	public async deleteToken(token: SpinalNode | string): Promise<boolean> {
		const tokenName = token instanceof SpinalNode ? token.getName().get() : token;
		if (!(token instanceof SpinalNode)) token = await this.getTokenNode(token);
		if (!token) return false;

		try {
			const parents = await token.getParents(TOKEN_RELATION_NAME);
			for (const parent of parents) {
				await parent.removeChild(token, TOKEN_RELATION_NAME, PTR_LST_TYPE);
			}
			await redisInstance.delete(tokenName);
			globalCache.delete(tokenName);
			return true;
		} catch (error) {
			return false;
		}
	}

	/** deletes the tokens of a user of this API (the local administrator), except keptToken */
	public async revokeUserTokens(userNode: SpinalNode, keptToken?: string): Promise<void> {
		const tokens = await userNode.getChildren(TOKEN_RELATION_NAME);
		for (const token of tokens) {
			if (token.getName().get() !== keptToken) await this.deleteToken(token);
		}
	}

	/**
	 * Check if a token is valid.
	 *
	 * @param {string} token
	 * @param {boolean} [deleteIfExpired=false]
	 * @return {*}  {(Promise<IUserToken | IApplicationToken>)}
	 * @memberof TokenService
	 */
	public async tokenIsValid(token: string, deleteIfExpired: boolean = false): Promise<IUserToken | IApplicationToken> {
		let tokenData;
		try {
			tokenData = await this.verifyTokenForAdmin(token, true);
		} catch (error) {
			if (error instanceof jwt.JsonWebTokenError) return this.verifyTokenInAuthPlatform(token);
			throw error;
		}

		if (tokenData.exp <= Math.floor(Date.now() / 1000)) {
			if (deleteIfExpired) await this.deleteToken(token);
			throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);
		}

		if (!(await this.getTokenNode(token))) throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);
		redisInstance.set(token, tokenData);
		return tokenData;
	}

	/**
	 * Get the profile ID associated with a token.
	 *
	 * @param {string} token
	 * @return {*}  {Promise<string>}
	 * @memberof TokenService
	 */
	public async getProfileIdByToken(token: string): Promise<string | undefined> {
		const data: any = await this.tokenIsValid(token);
		if (data) return data.profile.profileId || data.profile.userProfileBosConfigId || data.profile.appProfileBosConfigId;

		return;
	}

	private async verifyFromCache(token: string): Promise<{ exists: boolean; valid?: boolean; data: any }> {
		const result = { exists: false, valid: false, data: null };

		const tokenFromCache = (await redisInstance.get(token)) || globalCache.get(token);
		if (!tokenFromCache) return result;

		result.exists = true;
		const isExpired = tokenFromCache.expieredToken && tokenFromCache.expieredToken < Math.floor(Date.now() / 1000);

		if (isExpired) {
			result.valid = false;
			await redisInstance.delete(token);
			globalCache.delete(token);
			return result;
		}

		result.valid = true;
		result.data = tokenFromCache;

		return result;
	}

	/**
	 * Verify a token in the authentication platform.
	 *
	 * @param {string} token - The JWT token to verify.
	 * @param {"user" | "app"} [actor="user"] - The actor type, either "user" or "app".
	 * @return {*}  {Promise<any>} - Resolves with the verification result.
	 * @memberof TokenService
	 */
	public async verifyTokenInAuthPlatform(token: string, actor?: "user" | "app" | "code") {
		// First check in cache to avoid unnecessary calls to auth platform
		const { exists, valid, data } = await this.verifyFromCache(token);

		if (exists) {
			if (valid) return data;

			// If it exists but not valid, it means it's expired
			throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);
		}

		// If not in cache, verify with auth platform
		return AuthentificationService.getInstance()
			.withPlatformToken((credential) => axios.post(
				`${credential.urlAdmin}/tokens/verifyToken`,
				{ tokenParam: token, platformId: credential.idPlateform, actor },
				{ headers: { Authorization: `Bearer ${credential.tokenBosToAdmin}` } },
			))
			.then((result) => {
				redisInstance.set(token, result.data);
				return result.data;
			})
			.catch((error) => {
				console.error("Error verifying token in auth platform:", error.response?.data || error.message || error);
				throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);
			});
	}

	/**
	 * Verify a token using the admin secret key.
	 *
	 * @param {string} token - The JWT token to verify.
	 * @return {*}  {Promise<any>} - Resolves with the decoded token if valid, rejects if invalid.
	 * @memberof TokenService
	 */
	public async verifyTokenForAdmin(token: string, ignoreExpiration: boolean = false): Promise<any> {
		const options: jwt.VerifyOptions = { algorithms: ["HS256"], ignoreExpiration };
		let decoded: string | jwt.JwtPayload;
		try {
			decoded = jwt.verify(token, this.getTokenSigningKey(), options);
		} catch (error) {
			const legacy = this.legacySigningKey;
			if (!legacy || !(error instanceof jwt.JsonWebTokenError) || error.message !== "invalid signature") throw error;

			decoded = jwt.verify(token, legacy.key, options);
			// Keep recognizing legacy signatures after the cutoff so they cannot fall back to Auth's cache.
			if (typeof decoded === "string" || typeof decoded.exp !== "number") throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);
			decoded.exp = Math.min(decoded.exp, legacy.validUntil);
		}
		if (typeof decoded === "string" || typeof decoded.iat !== "number") throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);

		// the limit also applies to the longer tokens issued before it existed (audit 7.7.4.1)
		decoded.exp = Math.min(decoded.exp ?? Infinity, decoded.iat + MAX_ADMIN_TOKEN_TTL_MINUTES * 60);
		if (!ignoreExpiration && decoded.exp <= Math.floor(Date.now() / 1000)) {
			throw new jwt.TokenExpiredError("jwt expired", new Date(decoded.exp * 1000));
		}
		return { ...decoded, token, createdToken: decoded.iat, expieredToken: decoded.exp };
	}

	/** the token is revoked: the cache cannot answer for it any more */
	public async invalidateTokenCache(token: string): Promise<void> {
		globalCache.delete(token);
		await redisInstance.revoke([hashToken(token)]);
	}

	public async revokeToken(token: string): Promise<boolean> {
		await this.invalidateTokenCache(token);

		try {
			await this.verifyTokenForAdmin(token, true);
		} catch (error) {
			if (error instanceof jwt.JsonWebTokenError) return this.revokeTokenInAuthPlatform(token);
			throw error;
		}
		const tokenNode = await this.getTokenNode(token);
		if (!tokenNode) return false;
		await tokenNode.removeFromGraph();
		return true;
	}

	public async revokeTokenInAuthPlatform(token: string): Promise<boolean> {
		return AuthentificationService.getInstance()
			.withPlatformToken((credential) => axios.post(
				`${credential.urlAdmin}/tokens/revokeToken`,
				{ token },
				{ headers: { Authorization: `Bearer ${credential.tokenBosToAdmin}` } },
			))
			.then((result) => {
				return true;
			})
			.catch((error) => {
				console.warn("Error revoking token in auth platform:", error?.response?.status, error?.response?.data?.error || error?.message);
				return false;
			});
	}

	/**
	 * Check if the token is an application token.
	 *
	 * @param {*} tokenInfo
	 * @return {*}  {boolean}
	 * @memberof TokenService
	 */
	public isAppToken(tokenInfo: any): boolean {
		return tokenInfo && tokenInfo.profile.hasOwnProperty("appProfileBosConfigId");
	}

	/**
	 * Check if the token is an user token.
	 *
	 * @param {*} tokenInfo
	 * @return {*}  {boolean}
	 * @memberof TokenService
	 */
	public isUserToken(tokenInfo: any): boolean {
		return tokenInfo && tokenInfo.profile.hasOwnProperty("userProfileBosConfigId");
	}

	//////////////////////////////////////////////////
	//                        PRIVATE               //
	//////////////////////////////////////////////////

	private async _getAllTokens(): Promise<string[]> {
		const tokens = await this.context!.getChildren(TOKEN_RELATION_NAME);
		return tokens.map((el) => el.getName().get());
	}

	private _scheduleTokenPurge() {
		// cron.schedule('0 0 23 * * *', async () => {
		cron.schedule("30 */1 * * *", async () => {
			console.log(new Date().toUTCString(), "purge invalid tokens");
			await this.purgeToken();
		});
	}

	private _generateTokenCachedKey() {
		const keys = this.TOKEN_CACHED_KEYS;
		if (this.context && !this.context.info[keys]) {
			this.context.info.add_attr({
				[keys]: {},
			});
		}
	}

	public addTokenToCache(key: string, tokenData: any) {
		this._generateTokenCachedKey();
		if (this.context && this.context.info && this.context.info[this.TOKEN_CACHED_KEYS]) {
			this.context.info[this.TOKEN_CACHED_KEYS].add_attr({
				[key]: tokenData,
			});
		}
	}

	public getTokenFromCache(key: string): any {
		if (this.context && this.context.info && this.context.info[this.TOKEN_CACHED_KEYS]) {
			return this.context.info[this.TOKEN_CACHED_KEYS][key]?.get();
		}
		return null;
	}

	public deleteTokenFromCache(key: string) {
		if (this.context && this.context.info && this.context.info[this.TOKEN_CACHED_KEYS] && this.context.info[this.TOKEN_CACHED_KEYS][key]) {
			this.context.info[this.TOKEN_CACHED_KEYS].rem_attr(key);
		}
	}
}
