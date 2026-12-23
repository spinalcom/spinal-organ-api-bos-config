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

import { AuthPlatformOperation, IAdminAppProfile, IAdminCredential, IAdminUserProfile, IBosCredential, IJsonData, IUserCredential, IAppCredential, IUserToken, IOAuth2Credential, IApplicationToken } from "../interfaces";
import axios, { AxiosRequestConfig } from "axios";
import { SpinalContext } from "spinal-env-viewer-graph-service";
import { configServiceInstance } from "./configFile.service";
import { ADMIN_CREDENTIAL_CONTEXT_NAME, ADMIN_CREDENTIAL_CONTEXT_TYPE, BOS_CREDENTIAL_CONTEXT_NAME, BOS_CREDENTIAL_CONTEXT_TYPE, HTTP_CODES } from "../constant";
const jwt = require("jsonwebtoken");
import { randomUUID } from "crypto";
import { UserProfileService } from "./userProfile.service";
import { AppProfileService } from "./appProfile.service";

import { UserListService } from "./userList.services";
import { OtherError } from "../security/AuthError";
import { SpinalCodeUniqueService } from "./codeUnique.service";
import { AppListService } from "./appList.services";
import { _getAuthPlateformInfo } from "../utils/UserAuthUtils";
import { decryptPlatformClientSecret, encryptPlatformClientSecret } from "../security/platformClientSecret";

export class AuthentificationService {
	private static instance: AuthentificationService;
	private platformTokenRenewal?: Promise<{ token: string; code: number }>;
	public authPlatformIsConnected: boolean = false;

	private constructor() {}

	public static getInstance(): AuthentificationService {
		if (!this.instance) this.instance = new AuthentificationService();
		return this.instance;
	}

	async init(): Promise<void> {
		const context = await configServiceInstance.getContext(BOS_CREDENTIAL_CONTEXT_NAME);
		const encrypted = context?.info.encryptedClientSecret?.get();
		if (!encrypted?.startsWith("v1.")) return;

		const url = this._platformSecretUrl(context.info.urlAdmin.get());
		const clientId = context.info.clientId.get();
		const secret = decryptPlatformClientSecret(encrypted, url, clientId);
		context.info.mod_attr("encryptedClientSecret", encryptPlatformClientSecret(secret, url, clientId));
	}

	public consumeCodeUnique(code: string): Promise<any> {
		try {
			return SpinalCodeUniqueService.getInstance().consumeCode(code);
		} catch (error) {
			throw new OtherError(HTTP_CODES.BAD_REQUEST, "Code unique not valid");
		}
	}

	/** browserBinding: for a user signing in from a browser, the hash of its binding secret */
	public async authenticate(info: IUserCredential | IAppCredential | IOAuth2Credential, browserBinding?: string): Promise<{ code: number; data: string | IApplicationToken | IUserToken }> {
		//public async authenticate(info: IUserCredential): Promise<{ code: number; data: string | IUserToken }> {
		const isUser = "userName" in info && "password" in info ? true : false;

		if (isUser) return UserListService.getInstance().authenticateUser(<IUserCredential>info, browserBinding);
		let infoFormatted = this._formatInfo(info as IAppCredential | IOAuth2Credential);
		return AppListService.getInstance().authenticateApplication(infoFormatted);
	}

	/**
	 * Changes a platform user's password with the user's own token: the authentication platform
	 * only allows it with the user's "self:password:update" scope, never with the BOS server token.
	 */
	public async updateUserPassword(data: { username: string; newPassword: string; oldPassword: string }, userToken: string): Promise<any> {
		let pamCredentials = await this.getBosToAdminCredential();
		if (!pamCredentials) throw new OtherError(HTTP_CODES.UNAUTHORIZED, "No BOS to admin registered");

		const { urlAdmin } = pamCredentials;

		const url = `${urlAdmin.replace(/\/$/, "")}/users/${encodeURIComponent(data.username)}/updatePassword`;

		return axios
			.put(url, { userLastPassword: data.oldPassword, newPassword: data.newPassword }, { headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` } })
			.then((result) => result.data)
			.catch((error) => {
				const statusCode = error?.response?.status || HTTP_CODES.BAD_REQUEST;
				const data = error?.response?.data;
				const message = data?.message || data?.error || error?.message || "Unable to update user password";
				throw new OtherError(statusCode, message);
			});
	}

	/**
	 * Registers the client to the admin authentication server.
	 *
	 * @param urlAdmin - The HTTPS URL of the admin authentication server.
	 * @param clientId - The client ID used for registration.
	 * @param clientSecret - The client secret used for registration.
	 * @returns A promise that resolves to the registered BOS credentials.
	 * @throws {Error} If any of the parameters are invalid or if the registration request fails.
	 */
	public async registerToAdmin(urlAdmin: string, clientId: string, clientSecret: string): Promise<IBosCredential> {
		const url = this._platformSecretUrl(urlAdmin);
		const encrypted = this._encryptClientSecret(clientSecret, url, clientId);
		try {
			const { data } = await axios.post<{ id?: string; name?: string; TokenBosAdmin?: string }>(
				...this._platformSecretRequest(`${url}/register`, { clientId, clientSecret }),
			);
			if (typeof data?.id !== "string" || !data.id || typeof data.TokenBosAdmin !== "string" || !data.TokenBosAdmin) {
				throw new OtherError(HTTP_CODES.BAD_GATEWAY, "Auth returned an invalid platform registration");
			}
			const context = await this._getOrCreateContext(BOS_CREDENTIAL_CONTEXT_NAME, BOS_CREDENTIAL_CONTEXT_TYPE);
			for (const [key, value] of Object.entries({
				tokenBosToAdmin: data.TokenBosAdmin,
				pamName: data.name || "",
				idPlateform: data.id,
				urlAdmin: url,
				clientId,
				encryptedClientSecret: encrypted,
			})) context.info.mod_attr(key, value);
			this.authPlatformIsConnected = true;
			return this._publicBosCredential(context.info.get());
		} catch (error: unknown) {
			this.authPlatformIsConnected = false;
			if (!axios.isAxiosError(error)) throw error;
			const status = error.response?.status;
			throw new OtherError(status === 400 || status === 401 ? status : HTTP_CODES.BAD_GATEWAY, "Auth platform registration failed");
		}
	}

	/**
	 * Retrieves the BOS to Admin credentials from the configuration context.
	 *
	 * This method asynchronously obtains the context associated with the
	 * `BOS_CREDENTIAL_CONTEXT_NAME` using the `configServiceInstance`. If the context
	 * is not found, the method returns `undefined`. Otherwise, it retrieves and returns
	 * the credential information from the context.
	 *
	 * @returns A promise that resolves to an `IBosCredential` object containing the credentials,
	 *          or `undefined` if the context is not available.
	 */
	public async getBosToAdminCredential(): Promise<IBosCredential | undefined> {
		let context = await configServiceInstance.getContext(BOS_CREDENTIAL_CONTEXT_NAME);
		if (!context) return;

		return this._publicBosCredential(context.info.get());
	}

	private _publicBosCredential({ encryptedClientSecret, clientSecret, ...credential }: IBosCredential & { encryptedClientSecret?: string; clientSecret?: string }): IBosCredential {
		return { ...credential, hasClientSecret: !!encryptedClientSecret };
	}

	private _platformSecretUrl(value: string): string {
		const allowLoopback = (process.env.BOS_ALLOW_HTTP_LOOPBACK_AUTH ?? "true") === "true";
		if (!URL.canParse(value)) throw new OtherError(HTTP_CODES.BAD_REQUEST, "Invalid Auth URL");
		const url = new URL(value);
		const httpLoopback = allowLoopback && url.protocol === "http:"
			&& ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
		if ((url.protocol !== "https:" && !httpLoopback) || url.username || url.password || url.search || url.hash) {
			throw new OtherError(HTTP_CODES.BAD_REQUEST, "Platform client secrets require HTTPS, except for an Auth on this machine with HTTP loopback enabled");
		}
		return url.href.replace(/\/+$/, "");
	}

	/** The arguments of a POST that carries a client secret: over HTTP, it never leaves this machine. */
	private _platformSecretRequest<T>(endpoint: string, body: T): [string, T, AxiosRequestConfig] {
		const loopback = endpoint.startsWith("http://") ? new URL(endpoint) : undefined;
		// Pin localhost to loopback instead of trusting DNS for plaintext credentials.
		if (loopback?.hostname === "localhost") loopback.hostname = "127.0.0.1";
		return [loopback?.href ?? endpoint, body, {
			headers: { "Content-Type": "application/json" },
			timeout: 10_000,
			maxRedirects: 0,
			...(loopback && { proxy: false as const }),
		}];
	}

	private _encryptClientSecret(secret: string, url: string, clientId: string): string {
		if (!clientId || !secret || Buffer.byteLength(secret) > 72) {
			throw new OtherError(HTTP_CODES.BAD_REQUEST, "Invalid platform client credentials");
		}
		return encryptPlatformClientSecret(secret, url, clientId);
	}

	private async _readPlatformClientSecret(url: string, clientId: string): Promise<string> {
		const context = await configServiceInstance.getContext(BOS_CREDENTIAL_CONTEXT_NAME);
		const encrypted = context?.info.encryptedClientSecret?.get();
		if (!encrypted) throw new OtherError(HTTP_CODES.INTERNAL_ERROR, "The stored platform client secret is missing");
		return decryptPlatformClientSecret(encrypted, this._platformSecretUrl(url), clientId);
	}

	public async savePlatformClientSecret(clientSecret: string): Promise<IBosCredential> {
		const context = await configServiceInstance.getContext(BOS_CREDENTIAL_CONTEXT_NAME);
		const existing = context?.info.get();
		if (!existing?.urlAdmin || !existing.clientId) {
			throw new OtherError(HTTP_CODES.NOT_FOUND, "No authentication platform registered");
		}
		const url = this._platformSecretUrl(existing.urlAdmin);
		const encryptedClientSecret = this._encryptClientSecret(clientSecret, url, existing.clientId);
		const token = await this._requestPlatformToken(url, { clientId: existing.clientId, clientSecret });
		if (context.info.urlAdmin.get() !== existing.urlAdmin || context.info.clientId.get() !== existing.clientId) {
			throw new OtherError(HTTP_CODES.BAD_REQUEST, "The registered authentication platform changed during the request");
		}
		context.info.mod_attr("encryptedClientSecret", encryptedClientSecret);
		context.info.mod_attr("tokenBosToAdmin", token);
		return this._publicBosCredential(context.info.get());
	}

	public async withPlatformToken<T>(
		request: (credential: IBosCredential & { urlAdmin: string }) => Promise<T>,
		{ invalidTokenIsPlatformToken = false } = {},
	): Promise<T> {
		const credential = await this.getBosToAdminCredential();
		if (!credential?.urlAdmin) {
			throw new OtherError(HTTP_CODES.UNAUTHORIZED, "No authentication platform credential registered");
		}

		const urlAdmin = credential.urlAdmin.replace(/\/$/, "");
		const currentToken = credential.tokenBosToAdmin;
		// Expiry is only a renewal hint; Auth verifies both credentials.
		const expiresAt = currentToken && jwt.decode(currentToken)?.exp;
		if (!currentToken || (typeof expiresAt === "number" && expiresAt <= Math.floor(Date.now() / 1000) + 5)) {
			const { token } = await this.updateBosTokenInAuthPlatform(currentToken);
			return request({ ...credential, urlAdmin, tokenBosToAdmin: token });
		}

		try {
			return await request({ ...credential, urlAdmin });
		} catch (error: unknown) {
			if (!axios.isAxiosError(error) || error.response?.status !== HTTP_CODES.UNAUTHORIZED) throw error;
			const { error: message, errorCode } = error.response.data ?? {};
			const platformAuthFailure = errorCode === "AUTH_ERROR" && [
				"INVALID_TOKEN", "jwt expired", "invalid signature", "invalid token", "jwt malformed", "Invalid token: access token has expired",
			].includes(message);
			if (!platformAuthFailure && !(invalidTokenIsPlatformToken && message === "INVALID_TOKEN")) throw error;
			const { token } = await this.updateBosTokenInAuthPlatform(currentToken);
			return request({ ...credential, urlAdmin, tokenBosToAdmin: token });
		}
	}

	public async verifyAuthPlatformRequest(token: string, operation: AuthPlatformOperation): Promise<boolean> {
		try {
			const { data } = await this.withPlatformToken((credential) => axios.post<{ valid: boolean }>(
				`${credential.urlAdmin}/platforms/verifyBosRequest`,
				{ token, operation },
				{
					headers: { Authorization: `Bearer ${credential.tokenBosToAdmin}` },
					timeout: 5_000,
					maxRedirects: 0,
				},
			));
			if (data?.valid !== true) throw new Error("Missing token verification result");
			return true;
		} catch (error: unknown) {
			if (axios.isAxiosError(error) && error.response?.status === HTTP_CODES.FORBIDDEN) return false;
			console.warn("Could not verify Auth platform request:", axios.isAxiosError(error) ? error.response?.status || error.code : "verification failed");
			throw new OtherError(HTTP_CODES.BAD_GATEWAY, "Could not verify Auth platform request");
		}
	}

	/**
	 * Deletes the BOS and admin credential contexts from the configuration graph.
	 *
	 * This method attempts to retrieve and remove the BOS credential context and the admin credential context
	 * from the configuration graph. If the BOS credential context exists, it is removed. If the admin credential
	 * context exists, it is removed as well.
	 *
	 * @returns An object indicating that the credentials have been removed.
	 * @async
	 */
	public async disconnectBosFromAuth() {
		let context = await configServiceInstance.getContext(BOS_CREDENTIAL_CONTEXT_NAME);
		if (context) await context.removeFromGraph();

		let adminContext = await configServiceInstance.getContext(ADMIN_CREDENTIAL_CONTEXT_NAME);
		if (adminContext) await adminContext.removeFromGraph();

		return { removed: true };
	}

	/**
	 * Updates the BOS token in the authentication platform.
	 * @returns A promise that resolves to the updated token data.
	 * @memberof AuthentificationService
	 */
	public async updateBosTokenInAuthPlatform(rejectedToken?: string): Promise<{ token: string; code: number }> {
		if (this.platformTokenRenewal) return this.platformTokenRenewal;
		this.platformTokenRenewal = this._renewBosToken(rejectedToken);
		try {
			return await this.platformTokenRenewal;
		} finally {
			this.platformTokenRenewal = undefined;
		}
	}

	private async _renewBosToken(rejectedToken?: string): Promise<{ token: string; code: number }> {
		const pamCredentials = await this.getBosToAdminCredential();

		if (!pamCredentials?.urlAdmin || !pamCredentials.clientId) {
			throw new OtherError(HTTP_CODES.UNAUTHORIZED, "No authentication platform credential registered");
		}

		const { urlAdmin, clientId, tokenBosToAdmin } = pamCredentials;
		if (rejectedToken && tokenBosToAdmin && tokenBosToAdmin !== rejectedToken) {
			return { token: tokenBosToAdmin, code: HTTP_CODES.OK };
		}

		const clientSecret = pamCredentials.hasClientSecret ? await this._readPlatformClientSecret(urlAdmin, clientId) : undefined;
		if (!clientSecret && !tokenBosToAdmin) {
			throw new OtherError(HTTP_CODES.UNAUTHORIZED, "Save the platform client secret in BOS to recover the platform token");
		}

		const body = clientSecret ? { clientId, clientSecret } : { clientId, token: tokenBosToAdmin };
		const token = await this._requestPlatformToken(urlAdmin, body);
		await this._saveOrEditBosCredentials({ token });
		return { token, code: HTTP_CODES.OK };
	}

	private async _requestPlatformToken(url: string, body: { clientId: string } & ({ clientSecret: string } | { token: string })): Promise<string> {
		const usesSecret = "clientSecret" in body;
		const base = usesSecret ? this._platformSecretUrl(url) : url.replace(/\/+$/, "");
		const endpoint = `${base}/platforms/${usesSecret ? "renewPlatformToken" : "updatePlatformToken"}`;
		const request: [string, typeof body, AxiosRequestConfig] = usesSecret ? this._platformSecretRequest(endpoint, body) :
			[endpoint, body, { headers: { "Content-Type": "application/json" }, timeout: 10_000, maxRedirects: 0 }];
		const { data } = await axios.post<{ token?: string }>(...request).catch((error: unknown) => {
			if (!axios.isAxiosError(error)) throw error;
			const rejected = error.response?.status === HTTP_CODES.UNAUTHORIZED;
			throw new OtherError(
				rejected ? HTTP_CODES.UNAUTHORIZED : HTTP_CODES.BAD_GATEWAY,
				rejected && usesSecret ? "Auth rejected the configured platform client credentials" :
					rejected ? "Auth refused token renewal; save the platform client secret in BOS to recover the platform token" :
					"Auth platform token renewal request failed",
			);
		});
		if (typeof data?.token !== "string" || !data.token) {
			throw new OtherError(HTTP_CODES.BAD_GATEWAY, "Auth did not return a replacement platform token");
		}

		return data.token;
	}

	/**
	 * Saves or edits PAM credentials in the graph.
	 *
	 * @private
	 * @param {*} bosCredential
	 * @return {*}  {Promise<IPamCredential>}
	 * @memberof AuthentificationService
	 */
	private async _saveOrEditBosCredentials(bosCredential: any): Promise<IBosCredential> {
		const context = await this._getOrCreateContext(BOS_CREDENTIAL_CONTEXT_NAME, BOS_CREDENTIAL_CONTEXT_TYPE);

		// Map the keys of bosCredential to the keys used in the graph context
		const keysUsedInGraph = {
			token: "tokenBosToAdmin",
			TokenBosAdmin: "tokenBosToAdmin",
			name: "BosName",
			id: "idPlateform",
			url: "urlAdmin",
			clientId: "clientId",
		} as const;

		for (const key in bosCredential) {
			if (bosCredential.hasOwnProperty(key)) {
				const mappedKey = keysUsedInGraph[key];
				if (mappedKey && bosCredential[key] !== undefined) context.info.mod_attr(mappedKey, bosCredential[key]);
			}
		}

		return this._publicBosCredential(context.info.get());
	}

	// Admin credential

	/**
	 * Creates a persistent BOS identifier for platform synchronization.
	 * The generated credentials are then saved or updated using the `editAdminCredential` method.
	 *
	 * @returns A promise that resolves to the newly created admin credential object.
	 */
	public createAdminCredential(): Promise<IAdminCredential> {
		return this.editAdminCredential({ idPlatformOfAdmin: randomUUID() });
	}

	public async editAdminCredential(admin: IAdminCredential): Promise<IAdminCredential> {
		const context = await this._getOrCreateContext(ADMIN_CREDENTIAL_CONTEXT_NAME, ADMIN_CREDENTIAL_CONTEXT_TYPE);
		context.info.mod_attr("idPlatformOfAdmin", admin.idPlatformOfAdmin);
		return admin;
	}

	/**
	 * Retrieves the admin credentials from the configuration context.
	 *
	 * @returns A promise that resolves to the admin credentials (`IAdminCredential`) if the context exists,
	 *          or `undefined` if the context is not found.
	 *
	 * @throws This method does not throw, but may return `undefined` if the admin credential context is missing.
	 */
	public async getAdminCredential(): Promise<IAdminCredential | undefined> {
		let context = await configServiceInstance.getContext(ADMIN_CREDENTIAL_CONTEXT_NAME);
		if (!context) return;

		return { idPlatformOfAdmin: context.info.idPlatformOfAdmin.get() };
	}

	/**
	 * Sends data to the admin endpoint for registration or update.
	 *
	 * This method retrieves the necessary credentials and constructs the request body
	 * before sending a PUT request to the admin's registration endpoint.
	 *
	 * @param update - If `true`, updates the admin data; if `false`, registers a new admin.
	 * @returns A promise resolving to the Axios response of the PUT request.
	 * @throws Error if no admin is registered.
	 */
	public async sendBosInfoToAuth() {
		const adminCredential = await this._getOrCreateAdminCredential(true);
		if (!adminCredential) throw new Error("No admin registered, register an admin and retry !");

		return this.withPlatformToken(async (bosCredential) => {
			const data = await this._getRequestBody(bosCredential, adminCredential);
			return axios.put(`${bosCredential.urlAdmin}/register`, data, {
				headers: {
					"Content-Type": "application/json",
				},
			});
		}, { invalidTokenIsPlatformToken: true });
	}

	//////////////////////////////////////////////////
	//                      PRIVATE                 //
	//////////////////////////////////////////////////

	/**
	 * Retrieves the admin credentials if they exist, or optionally creates them if they do not.
	 *
	 * @param createIfNotExist - If `true`, creates the admin credentials if they do not already exist. Defaults to `false`.
	 * @returns A promise that resolves to the admin credentials (`IAdminCredential`) or `undefined` if they do not exist.
	 */
	private async _getOrCreateAdminCredential(createIfNotExist: boolean = false): Promise<IAdminCredential | undefined> {
		const credentials = await this.getAdminCredential();
		if (credentials) return credentials;
		if (createIfNotExist) return this.createAdminCredential();
	}

	/**
	 * Asynchronously retrieves and formats JSON data required for authentication.
	 *
	 * @returns {Promise<IJsonData>} A promise that resolves to an object containing:
	 * - `userProfileList`: The formatted list of user profiles.
	 * - `appProfileList`: The formatted list of application profiles.
	 * - `organList`: An empty array (reserved for future use).
	 *
	 * @remarks
	 * The method currently does not include the application list (`appList`),
	 * but this can be enabled by uncommenting the relevant line.
	 */
	private async getJsonData(): Promise<IJsonData> {
		return {
			userProfileList: await this._formatUserProfiles(),
			appProfileList: await this._formatAppProfiles(),
			organList: [],
			// appList: await this._formatAppList()
		};
	}

	private async _getRequestBody(bosCredential: IBosCredential, adminCredential: IAdminCredential) {
		return JSON.stringify({
			TokenBosAdmin: bosCredential.tokenBosToAdmin,
			platformId: bosCredential.idPlateform,
			jsonData: await this.getJsonData(),
			idPlatformOfAdmin: adminCredential.idPlatformOfAdmin,
		});
	}

	private _formatUserProfiles(): Promise<IAdminUserProfile[]> {
		return UserProfileService.getInstance()
			.getAllUserProfileNodes()
			.then((nodes) => {
				return nodes.map((el) => ({
					userProfileId: el.info.id.get(),
					label: el.info.name.get(),
				}));
			});
	}

	private _formatAppProfiles(): Promise<IAdminAppProfile[]> {
		return AppProfileService.getInstance()
			.getAllAppProfileNodes()
			.then((nodes) => {
				return nodes.map((el) => ({
					appProfileId: el.info.id.get(),
					label: el.info.name.get(),
				}));
			});
	}

	private async _getOrCreateContext(contextName: string, contextType: string): Promise<SpinalContext> {
		let context = await configServiceInstance.getContext(contextName);
		if (!context) context = await configServiceInstance.addContext(contextName, contextType);
		return context;
	}

	private _formatInfo(info: IAppCredential | IOAuth2Credential): IAppCredential {
		const obj: any = { clientId: undefined, clientSecret: undefined };

		if ("client_id" in info) {
			// info["clientId"] = info["client_id"]
			// delete info.client_id;
			obj.clientId = info["client_id"];
		}

		if ("client_secret" in info) {
			// info["clientSecret"] = info["client_secret"]
			// delete info.client_secret;
			obj.clientSecret = info["client_secret"];
		}

		return (obj.clientId && obj.clientSecret ? obj : info) as IAppCredential;
	}
}
