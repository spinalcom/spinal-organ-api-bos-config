"use strict";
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthentificationService = void 0;
const axios_1 = __importDefault(require("axios"));
const configFile_service_1 = require("./configFile.service");
const constant_1 = require("../constant");
const jwt = require("jsonwebtoken");
const crypto_1 = require("crypto");
const userProfile_service_1 = require("./userProfile.service");
const appProfile_service_1 = require("./appProfile.service");
const userList_services_1 = require("./userList.services");
const AuthError_1 = require("../security/AuthError");
const codeUnique_service_1 = require("./codeUnique.service");
const appList_services_1 = require("./appList.services");
const platformClientSecret_1 = require("../security/platformClientSecret");
class AuthentificationService {
    static instance;
    platformTokenRenewal;
    authPlatformIsConnected = false;
    constructor() { }
    static getInstance() {
        if (!this.instance)
            this.instance = new AuthentificationService();
        return this.instance;
    }
    async init() {
        const context = await configFile_service_1.configServiceInstance.getContext(constant_1.BOS_CREDENTIAL_CONTEXT_NAME);
        const encrypted = context?.info.encryptedClientSecret?.get();
        if (!encrypted?.startsWith("v1."))
            return;
        const url = this._platformSecretUrl(context.info.urlAdmin.get());
        const clientId = context.info.clientId.get();
        const secret = (0, platformClientSecret_1.decryptPlatformClientSecret)(encrypted, url, clientId);
        context.info.mod_attr("encryptedClientSecret", (0, platformClientSecret_1.encryptPlatformClientSecret)(secret, url, clientId));
    }
    consumeCodeUnique(code) {
        try {
            return codeUnique_service_1.SpinalCodeUniqueService.getInstance().consumeCode(code);
        }
        catch (error) {
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.BAD_REQUEST, "Code unique not valid");
        }
    }
    /** browserBinding: for a user signing in from a browser, the hash of its binding secret */
    async authenticate(info, browserBinding) {
        //public async authenticate(info: IUserCredential): Promise<{ code: number; data: string | IUserToken }> {
        const isUser = "userName" in info && "password" in info ? true : false;
        if (isUser)
            return userList_services_1.UserListService.getInstance().authenticateUser(info, browserBinding);
        let infoFormatted = this._formatInfo(info);
        return appList_services_1.AppListService.getInstance().authenticateApplication(infoFormatted);
    }
    /**
     * Changes a platform user's password with the user's own token: the authentication platform
     * only allows it with the user's "self:password:update" scope, never with the BOS server token.
     */
    async updateUserPassword(data, userToken) {
        let pamCredentials = await this.getBosToAdminCredential();
        if (!pamCredentials)
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.UNAUTHORIZED, "No BOS to admin registered");
        const { urlAdmin } = pamCredentials;
        const url = `${urlAdmin.replace(/\/$/, "")}/users/${encodeURIComponent(data.username)}/updatePassword`;
        return axios_1.default
            .put(url, { userLastPassword: data.oldPassword, newPassword: data.newPassword }, { headers: { "Content-Type": "application/json", Authorization: `Bearer ${userToken}` } })
            .then((result) => result.data)
            .catch((error) => {
            const statusCode = error?.response?.status || constant_1.HTTP_CODES.BAD_REQUEST;
            const data = error?.response?.data;
            const message = data?.message || data?.error || error?.message || "Unable to update user password";
            throw new AuthError_1.OtherError(statusCode, message);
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
    async registerToAdmin(urlAdmin, clientId, clientSecret) {
        const url = this._platformSecretUrl(urlAdmin);
        const encrypted = this._encryptClientSecret(clientSecret, url, clientId);
        try {
            const { data } = await axios_1.default.post(...this._platformSecretRequest(`${url}/register`, { clientId, clientSecret }));
            if (typeof data?.id !== "string" || !data.id || typeof data.TokenBosAdmin !== "string" || !data.TokenBosAdmin) {
                throw new AuthError_1.OtherError(constant_1.HTTP_CODES.BAD_GATEWAY, "Auth returned an invalid platform registration");
            }
            const context = await this._getOrCreateContext(constant_1.BOS_CREDENTIAL_CONTEXT_NAME, constant_1.BOS_CREDENTIAL_CONTEXT_TYPE);
            for (const [key, value] of Object.entries({
                tokenBosToAdmin: data.TokenBosAdmin,
                pamName: data.name || "",
                idPlateform: data.id,
                urlAdmin: url,
                clientId,
                encryptedClientSecret: encrypted,
            }))
                context.info.mod_attr(key, value);
            this.authPlatformIsConnected = true;
            return this._publicBosCredential(context.info.get());
        }
        catch (error) {
            this.authPlatformIsConnected = false;
            if (!axios_1.default.isAxiosError(error))
                throw error;
            const status = error.response?.status;
            throw new AuthError_1.OtherError(status === 400 || status === 401 ? status : constant_1.HTTP_CODES.BAD_GATEWAY, "Auth platform registration failed");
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
    async getBosToAdminCredential() {
        let context = await configFile_service_1.configServiceInstance.getContext(constant_1.BOS_CREDENTIAL_CONTEXT_NAME);
        if (!context)
            return;
        return this._publicBosCredential(context.info.get());
    }
    _publicBosCredential({ encryptedClientSecret, clientSecret, ...credential }) {
        return { ...credential, hasClientSecret: !!encryptedClientSecret };
    }
    _platformSecretUrl(value) {
        const allowLoopback = (process.env.BOS_ALLOW_HTTP_LOOPBACK_AUTH ?? "true") === "true";
        if (!URL.canParse(value))
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.BAD_REQUEST, "Invalid Auth URL");
        const url = new URL(value);
        const httpLoopback = allowLoopback && url.protocol === "http:"
            && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
        if ((url.protocol !== "https:" && !httpLoopback) || url.username || url.password || url.search || url.hash) {
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.BAD_REQUEST, "Platform client secrets require HTTPS, except for an Auth on this machine with HTTP loopback enabled");
        }
        return url.href.replace(/\/+$/, "");
    }
    /** The arguments of a POST that carries a client secret: over HTTP, it never leaves this machine. */
    _platformSecretRequest(endpoint, body) {
        const loopback = endpoint.startsWith("http://") ? new URL(endpoint) : undefined;
        // Pin localhost to loopback instead of trusting DNS for plaintext credentials.
        if (loopback?.hostname === "localhost")
            loopback.hostname = "127.0.0.1";
        return [loopback?.href ?? endpoint, body, {
                headers: { "Content-Type": "application/json" },
                timeout: 10_000,
                maxRedirects: 0,
                ...(loopback && { proxy: false }),
            }];
    }
    _encryptClientSecret(secret, url, clientId) {
        if (!clientId || !secret || Buffer.byteLength(secret) > 72) {
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.BAD_REQUEST, "Invalid platform client credentials");
        }
        return (0, platformClientSecret_1.encryptPlatformClientSecret)(secret, url, clientId);
    }
    async _readPlatformClientSecret(url, clientId) {
        const context = await configFile_service_1.configServiceInstance.getContext(constant_1.BOS_CREDENTIAL_CONTEXT_NAME);
        const encrypted = context?.info.encryptedClientSecret?.get();
        if (!encrypted)
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.INTERNAL_ERROR, "The stored platform client secret is missing");
        return (0, platformClientSecret_1.decryptPlatformClientSecret)(encrypted, this._platformSecretUrl(url), clientId);
    }
    async savePlatformClientSecret(clientSecret) {
        const context = await configFile_service_1.configServiceInstance.getContext(constant_1.BOS_CREDENTIAL_CONTEXT_NAME);
        const existing = context?.info.get();
        if (!existing?.urlAdmin || !existing.clientId) {
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.NOT_FOUND, "No authentication platform registered");
        }
        const url = this._platformSecretUrl(existing.urlAdmin);
        const encryptedClientSecret = this._encryptClientSecret(clientSecret, url, existing.clientId);
        const token = await this._requestPlatformToken(url, { clientId: existing.clientId, clientSecret });
        if (context.info.urlAdmin.get() !== existing.urlAdmin || context.info.clientId.get() !== existing.clientId) {
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.BAD_REQUEST, "The registered authentication platform changed during the request");
        }
        context.info.mod_attr("encryptedClientSecret", encryptedClientSecret);
        context.info.mod_attr("tokenBosToAdmin", token);
        return this._publicBosCredential(context.info.get());
    }
    async withPlatformToken(request, { invalidTokenIsPlatformToken = false } = {}) {
        const credential = await this.getBosToAdminCredential();
        if (!credential?.urlAdmin) {
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.UNAUTHORIZED, "No authentication platform credential registered");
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
        }
        catch (error) {
            if (!axios_1.default.isAxiosError(error) || error.response?.status !== constant_1.HTTP_CODES.UNAUTHORIZED)
                throw error;
            const { error: message, errorCode } = error.response.data ?? {};
            const platformAuthFailure = errorCode === "AUTH_ERROR" && [
                "INVALID_TOKEN", "jwt expired", "invalid signature", "invalid token", "jwt malformed", "Invalid token: access token has expired",
            ].includes(message);
            if (!platformAuthFailure && !(invalidTokenIsPlatformToken && message === "INVALID_TOKEN"))
                throw error;
            const { token } = await this.updateBosTokenInAuthPlatform(currentToken);
            return request({ ...credential, urlAdmin, tokenBosToAdmin: token });
        }
    }
    async verifyAuthPlatformRequest(token, operation) {
        try {
            const { data } = await this.withPlatformToken((credential) => axios_1.default.post(`${credential.urlAdmin}/platforms/verifyBosRequest`, { token, operation }, {
                headers: { Authorization: `Bearer ${credential.tokenBosToAdmin}` },
                timeout: 5_000,
                maxRedirects: 0,
            }));
            if (data?.valid !== true)
                throw new Error("Missing token verification result");
            return true;
        }
        catch (error) {
            if (axios_1.default.isAxiosError(error) && error.response?.status === constant_1.HTTP_CODES.FORBIDDEN)
                return false;
            console.warn("Could not verify Auth platform request:", axios_1.default.isAxiosError(error) ? error.response?.status || error.code : "verification failed");
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.BAD_GATEWAY, "Could not verify Auth platform request");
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
    async disconnectBosFromAuth() {
        let context = await configFile_service_1.configServiceInstance.getContext(constant_1.BOS_CREDENTIAL_CONTEXT_NAME);
        if (context)
            await context.removeFromGraph();
        let adminContext = await configFile_service_1.configServiceInstance.getContext(constant_1.ADMIN_CREDENTIAL_CONTEXT_NAME);
        if (adminContext)
            await adminContext.removeFromGraph();
        return { removed: true };
    }
    /**
     * Updates the BOS token in the authentication platform.
     * @returns A promise that resolves to the updated token data.
     * @memberof AuthentificationService
     */
    async updateBosTokenInAuthPlatform(rejectedToken) {
        if (this.platformTokenRenewal)
            return this.platformTokenRenewal;
        this.platformTokenRenewal = this._renewBosToken(rejectedToken);
        try {
            return await this.platformTokenRenewal;
        }
        finally {
            this.platformTokenRenewal = undefined;
        }
    }
    async _renewBosToken(rejectedToken) {
        const pamCredentials = await this.getBosToAdminCredential();
        if (!pamCredentials?.urlAdmin || !pamCredentials.clientId) {
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.UNAUTHORIZED, "No authentication platform credential registered");
        }
        const { urlAdmin, clientId, tokenBosToAdmin } = pamCredentials;
        if (rejectedToken && tokenBosToAdmin && tokenBosToAdmin !== rejectedToken) {
            return { token: tokenBosToAdmin, code: constant_1.HTTP_CODES.OK };
        }
        const clientSecret = pamCredentials.hasClientSecret ? await this._readPlatformClientSecret(urlAdmin, clientId) : undefined;
        if (!clientSecret && !tokenBosToAdmin) {
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.UNAUTHORIZED, "Save the platform client secret in BOS to recover the platform token");
        }
        const body = clientSecret ? { clientId, clientSecret } : { clientId, token: tokenBosToAdmin };
        const token = await this._requestPlatformToken(urlAdmin, body);
        await this._saveOrEditBosCredentials({ token });
        return { token, code: constant_1.HTTP_CODES.OK };
    }
    async _requestPlatformToken(url, body) {
        const usesSecret = "clientSecret" in body;
        const base = usesSecret ? this._platformSecretUrl(url) : url.replace(/\/+$/, "");
        const endpoint = `${base}/platforms/${usesSecret ? "renewPlatformToken" : "updatePlatformToken"}`;
        const request = usesSecret ? this._platformSecretRequest(endpoint, body) :
            [endpoint, body, { headers: { "Content-Type": "application/json" }, timeout: 10_000, maxRedirects: 0 }];
        const { data } = await axios_1.default.post(...request).catch((error) => {
            if (!axios_1.default.isAxiosError(error))
                throw error;
            const rejected = error.response?.status === constant_1.HTTP_CODES.UNAUTHORIZED;
            throw new AuthError_1.OtherError(rejected ? constant_1.HTTP_CODES.UNAUTHORIZED : constant_1.HTTP_CODES.BAD_GATEWAY, rejected && usesSecret ? "Auth rejected the configured platform client credentials" :
                rejected ? "Auth refused token renewal; save the platform client secret in BOS to recover the platform token" :
                    "Auth platform token renewal request failed");
        });
        if (typeof data?.token !== "string" || !data.token) {
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.BAD_GATEWAY, "Auth did not return a replacement platform token");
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
    async _saveOrEditBosCredentials(bosCredential) {
        const context = await this._getOrCreateContext(constant_1.BOS_CREDENTIAL_CONTEXT_NAME, constant_1.BOS_CREDENTIAL_CONTEXT_TYPE);
        // Map the keys of bosCredential to the keys used in the graph context
        const keysUsedInGraph = {
            token: "tokenBosToAdmin",
            TokenBosAdmin: "tokenBosToAdmin",
            name: "BosName",
            id: "idPlateform",
            url: "urlAdmin",
            clientId: "clientId",
        };
        for (const key in bosCredential) {
            if (bosCredential.hasOwnProperty(key)) {
                const mappedKey = keysUsedInGraph[key];
                if (mappedKey && bosCredential[key] !== undefined)
                    context.info.mod_attr(mappedKey, bosCredential[key]);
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
    createAdminCredential() {
        return this.editAdminCredential({ idPlatformOfAdmin: (0, crypto_1.randomUUID)() });
    }
    async editAdminCredential(admin) {
        const context = await this._getOrCreateContext(constant_1.ADMIN_CREDENTIAL_CONTEXT_NAME, constant_1.ADMIN_CREDENTIAL_CONTEXT_TYPE);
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
    async getAdminCredential() {
        let context = await configFile_service_1.configServiceInstance.getContext(constant_1.ADMIN_CREDENTIAL_CONTEXT_NAME);
        if (!context)
            return;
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
    async sendBosInfoToAuth() {
        const adminCredential = await this._getOrCreateAdminCredential(true);
        if (!adminCredential)
            throw new Error("No admin registered, register an admin and retry !");
        return this.withPlatformToken(async (bosCredential) => {
            const data = await this._getRequestBody(bosCredential, adminCredential);
            return axios_1.default.put(`${bosCredential.urlAdmin}/register`, data, {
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
    async _getOrCreateAdminCredential(createIfNotExist = false) {
        const credentials = await this.getAdminCredential();
        if (credentials)
            return credentials;
        if (createIfNotExist)
            return this.createAdminCredential();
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
    async getJsonData() {
        return {
            userProfileList: await this._formatUserProfiles(),
            appProfileList: await this._formatAppProfiles(),
            organList: [],
            // appList: await this._formatAppList()
        };
    }
    async _getRequestBody(bosCredential, adminCredential) {
        return JSON.stringify({
            TokenBosAdmin: bosCredential.tokenBosToAdmin,
            platformId: bosCredential.idPlateform,
            jsonData: await this.getJsonData(),
            idPlatformOfAdmin: adminCredential.idPlatformOfAdmin,
        });
    }
    _formatUserProfiles() {
        return userProfile_service_1.UserProfileService.getInstance()
            .getAllUserProfileNodes()
            .then((nodes) => {
            return nodes.map((el) => ({
                userProfileId: el.info.id.get(),
                label: el.info.name.get(),
            }));
        });
    }
    _formatAppProfiles() {
        return appProfile_service_1.AppProfileService.getInstance()
            .getAllAppProfileNodes()
            .then((nodes) => {
            return nodes.map((el) => ({
                appProfileId: el.info.id.get(),
                label: el.info.name.get(),
            }));
        });
    }
    async _getOrCreateContext(contextName, contextType) {
        let context = await configFile_service_1.configServiceInstance.getContext(contextName);
        if (!context)
            context = await configFile_service_1.configServiceInstance.addContext(contextName, contextType);
        return context;
    }
    _formatInfo(info) {
        const obj = { clientId: undefined, clientSecret: undefined };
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
        return (obj.clientId && obj.clientSecret ? obj : info);
    }
}
exports.AuthentificationService = AuthentificationService;
//# sourceMappingURL=authentification.service.js.map