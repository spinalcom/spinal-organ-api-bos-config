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

import { SpinalContext, SpinalGraph, SpinalNode } from "spinal-env-viewer-graph-service";
import { TOKEN_LIST_CONTEXT_TYPE, TOKEN_LIST_CONTEXT_NAME, TOKEN_TYPE, PTR_LST_TYPE, TOKEN_RELATION_NAME, SECURITY_MESSAGES } from "../constant";
import { Model } from "spinal-core-connectorjs_type";
import { AdminProfileService } from "./adminProfile.service";
import jwt = require("jsonwebtoken");
import globalCache = require("global-cache");
import { IApplicationToken, IUserToken } from "../interfaces";
import cron = require("node-cron");
import { AuthentificationService } from "./authentification.service";
import axios from "axios";
import { configServiceInstance } from "./configFile.service";
import SpinalRedisMiddleware from "../middlewares/SpinalRedisMiddleware";
import { AuthError } from "../security/AuthError";

const redisInstance = SpinalRedisMiddleware.getInstance();

export class TokenService {
	private static instance: TokenService;
	public context: SpinalContext | undefined;
	private TOKEN_CACHED_KEYS: string = "tokenCached";

	private constructor() {}

	public static getInstance(): TokenService {
		if (!this.instance) this.instance = new TokenService();
		return this.instance;
	}

	public async init(): Promise<SpinalContext> {
		this.context = await configServiceInstance.getContext(TOKEN_LIST_CONTEXT_NAME);

		if (!this.context) {
			this.context = await configServiceInstance.addContext(TOKEN_LIST_CONTEXT_NAME, TOKEN_LIST_CONTEXT_TYPE);
			this.getOrGenerateTokenKey(); // Ensure the token key is set in the context
		}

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
		const tokenExpiration = isAdmin ? "7d" : "1h";
		const token = this._generateToken(payload, tokenExpiration);
		const tokenDecoded = await this.verifyTokenForAdmin(token);
		payload = Object.assign(payload, { createdToken: tokenDecoded.iat, expieredToken: tokenDecoded.exp, token });

		const tokenNode = await this.addTokenToContext(token, payload);
		await userNode.addChild(tokenNode, TOKEN_RELATION_NAME, PTR_LST_TYPE);
		return payload;
	}

	/**
	 * Get or generate a token key for signing JWT tokens.
	 * If a secret is already set in the context, it will return that.
	 * Otherwise, it generates a new random string and sets it in the context.
	 *
	 * @return {*}  {string} - The token key.
	 * @memberof TokenService
	 */
	public getOrGenerateTokenKey(): string {
		if (this.context?.info?.secret) return this.context.info.secret.get();

		const secret = this._generateString(20);
		this.context!.info.add_attr({ secret });
		return secret;
	}

	private _generateToken(payload: any, expiresIn = "1h"): string {
		const tokenKey = this.getOrGenerateTokenKey();
		return jwt.sign(payload, tokenKey, { expiresIn });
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
	public async generateTokenForAdmin(userNode: SpinalNode): Promise<any> {
		const adminProfile = await AdminProfileService.getInstance().getAdminProfile();

		let payload = {
			userInfo: userNode.info.get(),
			userId: userNode.getId().get(),
			profile: { profileId: adminProfile!.getId().get() },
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

	/**
	 * Check if a token is valid.
	 *
	 * @param {string} token
	 * @param {boolean} [deleteIfExpired=false]
	 * @return {*}  {(Promise<IUserToken | IApplicationToken>)}
	 * @memberof TokenService
	 */
	public async tokenIsValid(token: string, deleteIfExpired: boolean = false): Promise<IUserToken | IApplicationToken> {
		let itsForAdmin = false;

		try {
			/////////////////////////////////////////////////////////////
			// First try to verify with admin key, if it fails,
			// it might be a user/app token to verify in auth platform
			////////////////////////////////////////////////////////////

			const ignoreExpiration = true;
			const tokenData = await this.verifyTokenForAdmin(token, ignoreExpiration);

			itsForAdmin = true; // If decoded with admin key, it's for admin
			const tokenExpired = tokenData.exp && tokenData.exp < Math.floor(Date.now() / 1000);

			if (tokenExpired) {
				if (deleteIfExpired) this.deleteToken(token);
				throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);
			}

			if (!(await this.getTokenNode(token))) throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);
			redisInstance.set(token, tokenData);

			return tokenData;
		} catch (error) {
			if (!itsForAdmin) return this.verifyTokenInAuthPlatform(token);
			throw error; // If it was for admin but failed to decode, rethrow the error
		}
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
		const bosCredential = await AuthentificationService.getInstance().getBosToAdminCredential();
		if (!bosCredential || !bosCredential.urlAdmin) throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);

		return axios
			.post(`${bosCredential.urlAdmin}/tokens/verifyToken`, { tokenParam: token, platformId: bosCredential.idPlateform, actor })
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
		const tokenKey = this.getOrGenerateTokenKey();
		return new Promise((resolve, reject) => {
			jwt.verify(token, tokenKey, { ignoreExpiration }, (err, decoded) => {
				if (err) {
					return reject(err);
				}

				decoded = Object.assign(decoded, { token, createdToken: decoded.iat, expieredToken: decoded.exp }); // Add token and timestamps to the decoded data for caching

				resolve(decoded);
			});
		});
	}

	public async revokeToken(token: string): Promise<boolean> {
		try {
			const tokenIsAdmin = await this.verifyTokenForAdmin(token);
			const tokenNode = await this.getTokenNode(token);
			if (tokenNode) {
				await tokenNode.removeFromGraph();
				return true;
			}
			return false;
		} catch (error) {
			return this.revokeTokenInAuthPlatform(token);
		}
	}

	public async revokeTokenInAuthPlatform(token: string): Promise<boolean> {
		const bosCredential = await AuthentificationService.getInstance().getBosToAdminCredential();
		if (!bosCredential || !bosCredential.urlAdmin) throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);

		return axios
			.post(`${bosCredential.urlAdmin}/tokens/revokeToken`, { token })
			.then((result) => {
				return true;
			})
			.catch((error) => {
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

	private _generateString(length = 10): string {
		const charset = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
		let text = "";
		for (var i = 0, n = charset.length; i < length; ++i) {
			text += charset.charAt(Math.floor(Math.random() * n));
		}
		return text;
	}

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
