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
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.TokenService = exports.MAX_ADMIN_TOKEN_TTL_MINUTES = exports.DEFAULT_ADMIN_TOKEN_TTL_MINUTES = void 0;
exports.getAdminTokenTtlMinutes = getAdminTokenTtlMinutes;
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const constant_1 = require("../constant");
const spinal_core_connectorjs_type_1 = require("spinal-core-connectorjs_type");
const adminProfile_service_1 = require("./adminProfile.service");
const jwt = require("jsonwebtoken");
const globalCache = require("global-cache");
const cron = require("node-cron");
const authentification_service_1 = require("./authentification.service");
const axios_1 = __importDefault(require("axios"));
const crypto_1 = require("crypto");
const configFile_service_1 = require("./configFile.service");
const SpinalRedisMiddleware_1 = __importStar(require("../middlewares/SpinalRedisMiddleware"));
const AuthError_1 = require("../security/AuthError");
const bosKeys_1 = require("../security/bosKeys");
const platformClientSecret_1 = require("../security/platformClientSecret");
const redisInstance = SpinalRedisMiddleware_1.default.getInstance();
exports.DEFAULT_ADMIN_TOKEN_TTL_MINUTES = 24 * 60;
exports.MAX_ADMIN_TOKEN_TTL_MINUTES = 24 * 60;
const LEGACY_SIGNING_WINDOW_SECONDS = 24 * 60 * 60;
function getAdminTokenTtlMinutes(value = process.env.ADMIN_TOKEN_TTL_MINUTES) {
    if (value === undefined || value.trim() === "")
        return exports.DEFAULT_ADMIN_TOKEN_TTL_MINUTES;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, exports.MAX_ADMIN_TOKEN_TTL_MINUTES) : exports.DEFAULT_ADMIN_TOKEN_TTL_MINUTES;
}
class TokenService {
    static instance;
    context;
    TOKEN_CACHED_KEYS = "tokenCached";
    legacySigningKey;
    constructor() { }
    static getInstance() {
        if (!this.instance)
            this.instance = new TokenService();
        return this.instance;
    }
    async init() {
        this.getTokenSigningKey();
        this.context = await configFile_service_1.configServiceInstance.getContext(constant_1.TOKEN_LIST_CONTEXT_NAME);
        if (!this.context) {
            this.context = await configFile_service_1.configServiceInstance.addContext(constant_1.TOKEN_LIST_CONTEXT_NAME, constant_1.TOKEN_LIST_CONTEXT_TYPE);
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
    async purgeToken() {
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
    async createToken(userNode, payload, isAdmin = false) {
        const tokenExpiration = isAdmin ? `${getAdminTokenTtlMinutes()}m` : "1h";
        const token = this._generateToken(payload, tokenExpiration);
        const tokenDecoded = await this.verifyTokenForAdmin(token);
        payload = Object.assign(payload, { createdToken: tokenDecoded.iat, expieredToken: tokenDecoded.exp, token });
        const tokenNode = await this.addTokenToContext(token, payload);
        await userNode.addChild(tokenNode, constant_1.TOKEN_RELATION_NAME, constant_1.PTR_LST_TYPE);
        return payload;
    }
    getTokenSigningKey() {
        return (0, bosKeys_1.deriveBosKey)("jwt-signing");
    }
    _migrateLegacySigningKey(context) {
        this.legacySigningKey = undefined;
        const legacyKey = context.info.secret?.get();
        const encrypted = context.info.encryptedLegacySigningKey?.get();
        if (encrypted) {
            const record = JSON.parse((0, platformClientSecret_1.decryptGraphSecret)(encrypted, "legacy-signing-key", constant_1.TOKEN_LIST_CONTEXT_NAME));
            if (typeof record.key !== "string" || !record.key || !Number.isSafeInteger(record.validUntil)) {
                throw new Error("Invalid BOS token signing key migration record");
            }
            this.legacySigningKey = record;
        }
        else if (legacyKey) {
            this.legacySigningKey = { key: legacyKey, validUntil: Math.floor(Date.now() / 1000) + LEGACY_SIGNING_WINDOW_SECONDS };
            const wrapped = (0, platformClientSecret_1.encryptGraphSecret)(JSON.stringify(this.legacySigningKey), "legacy-signing-key", constant_1.TOKEN_LIST_CONTEXT_NAME);
            context.info.mod_attr("encryptedLegacySigningKey", wrapped);
        }
        if (context.info.secret)
            context.info.rem_attr("secret");
    }
    _generateToken(payload, expiresIn = "1h") {
        return jwt.sign(payload, this.getTokenSigningKey(), { algorithm: "HS256", expiresIn, jwtid: (0, crypto_1.randomUUID)() });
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
    async generateTokenForAdmin(userNode, browserBinding) {
        const adminProfile = await adminProfile_service_1.AdminProfileService.getInstance().getAdminProfile();
        let payload = {
            userInfo: userNode.info.get(),
            userId: userNode.getId().get(),
            profile: { profileId: adminProfile.getId().get() },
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
    async addTokenToContext(token, data) {
        const node = new spinal_env_viewer_graph_service_1.SpinalNode(token, constant_1.TOKEN_TYPE, new spinal_core_connectorjs_type_1.Model(data));
        const child = await this.context.addChildInContext(node, constant_1.TOKEN_RELATION_NAME, constant_1.PTR_LST_TYPE);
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
    getTokenNode(token) {
        return this.context.getChild((node) => node.getName().get() === token, constant_1.TOKEN_RELATION_NAME, constant_1.PTR_LST_TYPE);
    }
    /**
     * remove a token.
     *
     * @param {(SpinalNode | string)} token
     * @return {*}  {Promise<boolean>}
     * @memberof TokenService
     */
    async deleteToken(token) {
        const tokenName = token instanceof spinal_env_viewer_graph_service_1.SpinalNode ? token.getName().get() : token;
        if (!(token instanceof spinal_env_viewer_graph_service_1.SpinalNode))
            token = await this.getTokenNode(token);
        if (!token)
            return false;
        try {
            const parents = await token.getParents(constant_1.TOKEN_RELATION_NAME);
            for (const parent of parents) {
                await parent.removeChild(token, constant_1.TOKEN_RELATION_NAME, constant_1.PTR_LST_TYPE);
            }
            await redisInstance.delete(tokenName);
            globalCache.delete(tokenName);
            return true;
        }
        catch (error) {
            return false;
        }
    }
    /** deletes the tokens of a user of this API (the local administrator), except keptToken */
    async revokeUserTokens(userNode, keptToken) {
        const tokens = await userNode.getChildren(constant_1.TOKEN_RELATION_NAME);
        for (const token of tokens) {
            if (token.getName().get() !== keptToken)
                await this.deleteToken(token);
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
    async tokenIsValid(token, deleteIfExpired = false) {
        let tokenData;
        try {
            tokenData = await this.verifyTokenForAdmin(token, true);
        }
        catch (error) {
            if (error instanceof jwt.JsonWebTokenError)
                return this.verifyTokenInAuthPlatform(token);
            throw error;
        }
        if (tokenData.exp <= Math.floor(Date.now() / 1000)) {
            if (deleteIfExpired)
                await this.deleteToken(token);
            throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.INVALID_TOKEN);
        }
        if (!(await this.getTokenNode(token)))
            throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.INVALID_TOKEN);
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
    async getProfileIdByToken(token) {
        const data = await this.tokenIsValid(token);
        if (data)
            return data.profile.profileId || data.profile.userProfileBosConfigId || data.profile.appProfileBosConfigId;
        return;
    }
    async verifyFromCache(token) {
        const result = { exists: false, valid: false, data: null };
        const tokenFromCache = (await redisInstance.get(token)) || globalCache.get(token);
        if (!tokenFromCache)
            return result;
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
    async verifyTokenInAuthPlatform(token, actor) {
        // First check in cache to avoid unnecessary calls to auth platform
        const { exists, valid, data } = await this.verifyFromCache(token);
        if (exists) {
            if (valid)
                return data;
            // If it exists but not valid, it means it's expired
            throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.INVALID_TOKEN);
        }
        // If not in cache, verify with auth platform
        return authentification_service_1.AuthentificationService.getInstance()
            .withPlatformToken((credential) => axios_1.default.post(`${credential.urlAdmin}/tokens/verifyToken`, { tokenParam: token, platformId: credential.idPlateform, actor }, { headers: { Authorization: `Bearer ${credential.tokenBosToAdmin}` } }))
            .then((result) => {
            redisInstance.set(token, result.data);
            return result.data;
        })
            .catch((error) => {
            console.error("Error verifying token in auth platform:", error.response?.data || error.message || error);
            throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.INVALID_TOKEN);
        });
    }
    /**
     * Verify a token using the admin secret key.
     *
     * @param {string} token - The JWT token to verify.
     * @return {*}  {Promise<any>} - Resolves with the decoded token if valid, rejects if invalid.
     * @memberof TokenService
     */
    async verifyTokenForAdmin(token, ignoreExpiration = false) {
        const options = { algorithms: ["HS256"], ignoreExpiration };
        let decoded;
        try {
            decoded = jwt.verify(token, this.getTokenSigningKey(), options);
        }
        catch (error) {
            const legacy = this.legacySigningKey;
            if (!legacy || !(error instanceof jwt.JsonWebTokenError) || error.message !== "invalid signature")
                throw error;
            decoded = jwt.verify(token, legacy.key, options);
            // Keep recognizing legacy signatures after the cutoff so they cannot fall back to Auth's cache.
            if (typeof decoded === "string" || typeof decoded.exp !== "number")
                throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.INVALID_TOKEN);
            decoded.exp = Math.min(decoded.exp, legacy.validUntil);
        }
        if (typeof decoded === "string" || typeof decoded.iat !== "number")
            throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.INVALID_TOKEN);
        // the limit also applies to the longer tokens issued before it existed (audit 7.7.4.1)
        decoded.exp = Math.min(decoded.exp ?? Infinity, decoded.iat + exports.MAX_ADMIN_TOKEN_TTL_MINUTES * 60);
        if (!ignoreExpiration && decoded.exp <= Math.floor(Date.now() / 1000)) {
            throw new jwt.TokenExpiredError("jwt expired", new Date(decoded.exp * 1000));
        }
        return { ...decoded, token, createdToken: decoded.iat, expieredToken: decoded.exp };
    }
    /** the token is revoked: the cache cannot answer for it any more */
    async invalidateTokenCache(token) {
        globalCache.delete(token);
        await redisInstance.revoke([(0, SpinalRedisMiddleware_1.hashToken)(token)]);
    }
    async revokeToken(token) {
        await this.invalidateTokenCache(token);
        try {
            await this.verifyTokenForAdmin(token, true);
        }
        catch (error) {
            if (error instanceof jwt.JsonWebTokenError)
                return this.revokeTokenInAuthPlatform(token);
            throw error;
        }
        const tokenNode = await this.getTokenNode(token);
        if (!tokenNode)
            return false;
        await tokenNode.removeFromGraph();
        return true;
    }
    async revokeTokenInAuthPlatform(token) {
        return authentification_service_1.AuthentificationService.getInstance()
            .withPlatformToken((credential) => axios_1.default.post(`${credential.urlAdmin}/tokens/revokeToken`, { token }, { headers: { Authorization: `Bearer ${credential.tokenBosToAdmin}` } }))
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
    isAppToken(tokenInfo) {
        return tokenInfo && tokenInfo.profile.hasOwnProperty("appProfileBosConfigId");
    }
    /**
     * Check if the token is an user token.
     *
     * @param {*} tokenInfo
     * @return {*}  {boolean}
     * @memberof TokenService
     */
    isUserToken(tokenInfo) {
        return tokenInfo && tokenInfo.profile.hasOwnProperty("userProfileBosConfigId");
    }
    //////////////////////////////////////////////////
    //                        PRIVATE               //
    //////////////////////////////////////////////////
    async _getAllTokens() {
        const tokens = await this.context.getChildren(constant_1.TOKEN_RELATION_NAME);
        return tokens.map((el) => el.getName().get());
    }
    _scheduleTokenPurge() {
        // cron.schedule('0 0 23 * * *', async () => {
        cron.schedule("30 */1 * * *", async () => {
            console.log(new Date().toUTCString(), "purge invalid tokens");
            await this.purgeToken();
        });
    }
    _generateTokenCachedKey() {
        const keys = this.TOKEN_CACHED_KEYS;
        if (this.context && !this.context.info[keys]) {
            this.context.info.add_attr({
                [keys]: {},
            });
        }
    }
    addTokenToCache(key, tokenData) {
        this._generateTokenCachedKey();
        if (this.context && this.context.info && this.context.info[this.TOKEN_CACHED_KEYS]) {
            this.context.info[this.TOKEN_CACHED_KEYS].add_attr({
                [key]: tokenData,
            });
        }
    }
    getTokenFromCache(key) {
        if (this.context && this.context.info && this.context.info[this.TOKEN_CACHED_KEYS]) {
            return this.context.info[this.TOKEN_CACHED_KEYS][key]?.get();
        }
        return null;
    }
    deleteTokenFromCache(key) {
        if (this.context && this.context.info && this.context.info[this.TOKEN_CACHED_KEYS] && this.context.info[this.TOKEN_CACHED_KEYS][key]) {
            this.context.info[this.TOKEN_CACHED_KEYS].rem_attr(key);
        }
    }
}
exports.TokenService = TokenService;
//# sourceMappingURL=token.service.js.map