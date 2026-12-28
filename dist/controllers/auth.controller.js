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
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthController = void 0;
exports.passwordChangeError = passwordChangeError;
const services_1 = require("../services");
const express = require("express");
const constant_1 = require("../constant");
const tsoa_1 = require("tsoa");
const AuthError_1 = require("../security/AuthError");
const authentication_1 = require("../security/authentication");
const utils_1 = require("../security/utils");
const session_1 = require("../security/session");
const SpinalRedisMiddleware_1 = __importDefault(require("../middlewares/SpinalRedisMiddleware"));
const ADMIN_APPS = require("../defaultApps/adminApps.json");
const userList_services_1 = require("../services/userList.services");
const MAX_REVOKED_HASHES = 1000;
const redisServiceInstance = SpinalRedisMiddleware_1.default.getInstance();
const serviceInstance = services_1.AuthentificationService.getInstance();
const tokenService = services_1.TokenService.getInstance();
let AuthController = class AuthController extends tsoa_1.Controller {
    constructor() {
        super();
    }
    async createSession(req, credential) {
        try {
            // the session is bound to this browser: its token is refused without the binding cookie
            const binding = (0, session_1.createBrowserBinding)();
            const { code, data } = await serviceInstance.authenticate(credential, binding.hash);
            if (code !== constant_1.HTTP_CODES.OK || typeof data === "string" || !data?.token) {
                this.setStatus(constant_1.HTTP_CODES.UNAUTHORIZED);
                return { code: constant_1.HTTP_CODES.UNAUTHORIZED, message: "Invalid credentials" };
            }
            redisServiceInstance.set(data.token, data);
            (0, session_1.setSessionCookie)(req, req.res, data.token, data.expieredToken, binding.secret);
            this.setStatus(constant_1.HTTP_CODES.OK);
            return { code: constant_1.HTTP_CODES.OK, userInfo: data.userInfo };
        }
        catch (_error) {
            this.setStatus(constant_1.HTTP_CODES.UNAUTHORIZED);
            return { code: constant_1.HTTP_CODES.UNAUTHORIZED, message: "Invalid credentials" };
        }
    }
    async getSession(req) {
        this.setHeader("Cache-Control", "no-store");
        try {
            const tokenInfo = await (0, authentication_1.checkAndGetTokenInfo)(req);
            const token = (0, utils_1.getToken)(req);
            (0, session_1.setSessionCookie)(req, req.res, token, tokenInfo.expieredToken, (0, session_1.findBrowserBindingSecret)(token, (0, session_1.readCookies)(req, session_1.BROWSER_BINDING_COOKIE_NAME)));
            this.setStatus(constant_1.HTTP_CODES.OK);
            return { code: constant_1.HTTP_CODES.OK, data: { userInfo: tokenInfo.userInfo } };
        }
        catch (_error) {
            (0, session_1.clearSessionCookie)(req, req.res);
            this.setStatus(constant_1.HTTP_CODES.UNAUTHORIZED);
            return { code: constant_1.HTTP_CODES.UNAUTHORIZED, message: constant_1.SECURITY_MESSAGES.INVALID_TOKEN };
        }
    }
    async closeSession(req) {
        const token = (0, utils_1.getToken)(req);
        const deleted = token ? await tokenService.revokeToken(token) : false;
        (0, session_1.clearSessionCookie)(req, req.res);
        this.setStatus(deleted ? constant_1.HTTP_CODES.OK : constant_1.HTTP_CODES.UNAUTHORIZED);
        return { message: deleted ? "Session closed" : constant_1.SECURITY_MESSAGES.INVALID_TOKEN };
    }
    async authenticate(req, credential) {
        // public async authenticate(@Body() credential: IUserCredential): Promise<string | IUserToken | { message: string }> {
        try {
            if (req.headers.origin) {
                this.setStatus(constant_1.HTTP_CODES.FORBIDDEN);
                return { message: "Browser clients must use /api/v1/session/login" };
            }
            const { code, data } = await serviceInstance.authenticate(credential);
            this.setStatus(code);
            const token = typeof data === "string" ? null : data.token;
            if (token)
                redisServiceInstance.set(token, data);
            return data;
        }
        catch (error) {
            this.setStatus(constant_1.HTTP_CODES.INTERNAL_ERROR);
            return { message: error.message };
        }
    }
    async consumeCodeUnique(req, data) {
        try {
            if (req.headers.origin) {
                this.setStatus(constant_1.HTTP_CODES.FORBIDDEN);
                return { message: "Token responses are not available to browser clients" };
            }
            const resp = await serviceInstance.consumeCodeUnique(data.code);
            this.setStatus(constant_1.HTTP_CODES.OK);
            const token = resp.token;
            if (token)
                redisServiceInstance.set(token, resp);
            return resp;
        }
        catch (error) {
            this.setStatus(error.code || constant_1.HTTP_CODES.INTERNAL_ERROR);
            return { message: error.message };
        }
    }
    async registerToAdmin(req, data) {
        this.setHeader("Cache-Control", "no-store");
        try {
            const hasAccess = await (0, authentication_1.isAdminOrHasAccessToAdminApp)(req, ADMIN_APPS.auth_platform.name);
            if (!hasAccess)
                throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.UNAUTHORIZED);
            const registeredData = await serviceInstance.registerToAdmin(data.urlAdmin, data.clientId, data.clientSecret);
            await serviceInstance.sendBosInfoToAuth().catch((e) => console.error("first sync with auth platform failed"));
            this.setStatus(constant_1.HTTP_CODES.OK);
            return registeredData;
        }
        catch (error) {
            this.setStatus(error.code || constant_1.HTTP_CODES.INTERNAL_ERROR);
            return { message: error.message };
        }
    }
    async savePlatformClientSecret(req, data) {
        this.setHeader("Cache-Control", "no-store");
        try {
            const hasAccess = await (0, authentication_1.isAdminOrHasAccessToAdminApp)(req, ADMIN_APPS.auth_platform.name);
            if (!hasAccess)
                throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.UNAUTHORIZED);
            const credential = await serviceInstance.savePlatformClientSecret(data.clientSecret);
            this.setStatus(constant_1.HTTP_CODES.OK);
            return credential;
        }
        catch (error) {
            if (error instanceof AuthError_1.AuthError || error instanceof AuthError_1.OtherError) {
                this.setStatus(error.code);
                return { message: error.message };
            }
            console.error("Could not save the platform client secret");
            this.setStatus(constant_1.HTTP_CODES.INTERNAL_ERROR);
            return { message: "Could not save the platform client secret" };
        }
    }
    async updateBosTokenInAuthPlatform(req) {
        try {
            const hasAccess = await (0, authentication_1.isAdminOrHasAccessToAdminApp)(req, ADMIN_APPS.auth_platform.name);
            if (!hasAccess)
                throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.UNAUTHORIZED);
            const data = await serviceInstance.updateBosTokenInAuthPlatform();
            this.setStatus(constant_1.HTTP_CODES.OK);
            return data;
        }
        catch (error) {
            this.setStatus(error.code || constant_1.HTTP_CODES.INTERNAL_ERROR);
            return { message: error.message };
        }
    }
    async getBosToAdminCredential(req) {
        try {
            const hasAccess = await (0, authentication_1.isAdminOrHasAccessToAdminApp)(req, ADMIN_APPS.auth_platform.name);
            if (!hasAccess)
                throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.UNAUTHORIZED);
            const bosCredential = await serviceInstance.getBosToAdminCredential();
            if (bosCredential) {
                this.setStatus(constant_1.HTTP_CODES.OK);
                return bosCredential;
            }
            this.setStatus(constant_1.HTTP_CODES.NOT_FOUND);
            return { message: "No admin registered" };
        }
        catch (error) {
            this.setStatus(error.code || constant_1.HTTP_CODES.INTERNAL_ERROR);
            return { message: error.message };
        }
    }
    async deleteAdmin(req) {
        try {
            const hasAccess = await (0, authentication_1.isAdminOrHasAccessToAdminApp)(req, ADMIN_APPS.auth_platform.name);
            if (!hasAccess)
                throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.UNAUTHORIZED);
            const deleted = await serviceInstance.disconnectBosFromAuth();
            const status = deleted ? constant_1.HTTP_CODES.OK : constant_1.HTTP_CODES.BAD_REQUEST;
            const message = deleted ? "deleted with success" : "something went wrong, please check your input data";
            this.setStatus(status);
            return { message };
        }
        catch (error) {
            this.setStatus(error.code || constant_1.HTTP_CODES.INTERNAL_ERROR);
            return { message: error.message };
        }
    }
    async getAdminCredential(req) {
        try {
            const hasAccess = await (0, authentication_1.isAdminOrHasAccessToAdminApp)(req, ADMIN_APPS.auth_platform.name);
            if (!hasAccess)
                throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.UNAUTHORIZED);
            const adminCredential = await serviceInstance.getAdminCredential();
            if (adminCredential) {
                this.setStatus(constant_1.HTTP_CODES.OK);
                return adminCredential;
            }
            this.setStatus(constant_1.HTTP_CODES.NOT_FOUND);
            return { message: "No admin registered" };
        }
        catch (error) {
            this.setStatus(error.code || constant_1.HTTP_CODES.INTERNAL_ERROR);
            return { message: error.message };
        }
    }
    async syncDataToAdmin(req) {
        try {
            if (/^AuthPlatform(?:\s|$)/i.test(req.headers.authorization || "")) {
                if (!(await (0, authentication_1.checkIfItIsAuthPlateform)(req, "sync")))
                    throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.UNAUTHORIZED);
            }
            else {
                await (0, authentication_1.expressAuthentication)(req, constant_1.SECURITY_NAME.bearerAuth);
                if (!(await (0, authentication_1.checkIfItIsAdmin)(req)))
                    throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.UNAUTHORIZED);
            }
            await serviceInstance.sendBosInfoToAuth();
            this.setStatus(constant_1.HTTP_CODES.OK);
            return { message: "updated" };
        }
        catch (error) {
            this.setStatus(error.code || constant_1.HTTP_CODES.INTERNAL_ERROR);
            return { message: error.message };
        }
    }
    /** The authentication platform names the tokens it has just revoked, by SHA-256 fingerprint. */
    async receiveRevokedTokens(req, data) {
        try {
            if (!(await (0, authentication_1.checkIfItIsAuthPlateform)(req, "token-revocation")))
                throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.UNAUTHORIZED);
            const hashes = data?.hashes;
            if (!Array.isArray(hashes) || hashes.length > MAX_REVOKED_HASHES || !hashes.every((hash) => typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash))) {
                throw new AuthError_1.OtherError(constant_1.HTTP_CODES.BAD_REQUEST, "Invalid token fingerprints");
            }
            await redisServiceInstance.revoke(hashes);
            this.setStatus(constant_1.HTTP_CODES.OK);
            return { message: "revoked" };
        }
        catch (error) {
            this.setStatus(error instanceof AuthError_1.AuthError || error instanceof AuthError_1.OtherError ? error.code : constant_1.HTTP_CODES.INTERNAL_ERROR);
            return { message: error.message };
        }
    }
    async getAuthCookieName(req) {
        try {
            if (!(await (0, authentication_1.checkIfItIsAuthPlateform)(req, "login-config")))
                throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.UNAUTHORIZED);
            if (!session_1.AUTH_COOKIE_NAME)
                throw new Error("Auth cookie name is not defined");
            const clientUrl = typeof req.query.clientUrl === "string" ? req.query.clientUrl.trim().replace(/\/$/, "") : "";
            if (!clientUrl || !(0, session_1.isAllowedBrowserOrigin)(clientUrl))
                throw new Error("Invalid or unauthorized client URL");
            this.setStatus(constant_1.HTTP_CODES.OK);
            return { name: session_1.AUTH_COOKIE_NAME, clientUrl };
        }
        catch (error) {
            this.setStatus(error instanceof AuthError_1.AuthError || error instanceof AuthError_1.OtherError ? error.code : constant_1.HTTP_CODES.BAD_REQUEST);
            return { message: error.message };
        }
    }
    async updateUserPassword(req, data) {
        const token = (0, utils_1.getToken)(req);
        let tokenInfo;
        try {
            tokenInfo = await tokenService.tokenIsValid(token);
        }
        catch (_error) {
            tokenInfo = null;
        }
        if (!tokenInfo) {
            this.setStatus(constant_1.HTTP_CODES.UNAUTHORIZED);
            return { message: constant_1.SECURITY_MESSAGES.INVALID_TOKEN };
        }
        try {
            // a user only changes its own password, whatever the body says
            const username = tokenInfo.userInfo?.userName;
            if (!username)
                throw new AuthError_1.OtherError(constant_1.HTTP_CODES.BAD_REQUEST, "No user name in the session");
            if (!data?.oldPassword || !data?.newPassword)
                throw new AuthError_1.OtherError(constant_1.HTTP_CODES.BAD_REQUEST, "oldPassword and newPassword are required");
            const payload = { username, oldPassword: data.oldPassword, newPassword: data.newPassword };
            // the local admin account changes its password here; every other account, even one
            // with the admin profile, belongs to the authentication platform
            const userList = services_1.UserListService.getInstance();
            const adminNode = await userList.getAdminUser(username);
            const isLocalAdmin = !!adminNode && adminNode.getId().get() === tokenInfo.userId;
            if (isLocalAdmin)
                await userList.updateAdminUserPassword(payload, token);
            else
                await serviceInstance.updateUserPassword(payload, token);
            // the old session is revoked: open a new one with the new password so the user stays connected
            const session = await this._openSessionAfterPasswordChange(req, token, tokenInfo.userId, { userName: username, password: data.newPassword }, isLocalAdmin);
            this.setHeader("Cache-Control", "no-store");
            this.setStatus(constant_1.HTTP_CODES.OK);
            return { code: constant_1.HTTP_CODES.OK, message: "Password updated successfully", ...session };
        }
        catch (error) {
            const { status, message } = passwordChangeError(error);
            if (status >= constant_1.HTTP_CODES.INTERNAL_ERROR)
                console.error("update_user_password failed:", error?.code, error?.message);
            this.setStatus(status);
            return { message };
        }
    }
    /**
     * Logs the user in again with its new password. A browser gets the new token in the
     * session cookie only; a non-browser client using a token gets it in the response.
     */
    async _openSessionAfterPasswordChange(req, oldToken, userId, credentials, isLocalAdmin) {
        try {
            // Auth already revokes a platform user's tokens when it updates the password.
            if (isLocalAdmin) {
                if (!(await tokenService.revokeToken(oldToken)))
                    throw new Error("local session was not revoked");
            }
            else {
                await tokenService.invalidateTokenCache(oldToken);
            }
            // a browser gets a session bound to it again; a client using a token, an unbound token
            const binding = req.headers.origin || (0, session_1.getBrowserAuthToken)(req) ? (0, session_1.createBrowserBinding)() : undefined;
            const userList = services_1.UserListService.getInstance();
            const { code, data } = isLocalAdmin
                ? await userList.authenticateAdmin(credentials, binding?.hash)
                : await userList.authenticateUserViaAuthPlateform(credentials, binding?.hash);
            if (code !== constant_1.HTTP_CODES.OK || !data?.token || data.token === oldToken || !userId || data.userId !== userId || !data.userInfo) {
                throw new Error(`no replacement session for the original account (${code})`);
            }
            await redisServiceInstance.set(data.token, data);
            (0, session_1.setSessionCookie)(req, req.res, data.token, data.expieredToken, binding?.secret);
            const session = { sessionRenewed: true, userInfo: data.userInfo };
            return req.headers.origin || (0, session_1.getBrowserAuthToken)(req) ? session : { ...session, token: data.token, expieredToken: data.expieredToken };
        }
        catch (error) {
            console.warn("update_user_password: new session not opened:", error?.message);
            (0, session_1.clearSessionCookie)(req, req.res);
            return { sessionRenewed: false };
        }
    }
    async tokenIsValid(req, data) {
        try {
            // a token bound to a browser: the portal server gives the binding secret it received
            const secrets = typeof data?.binding === "string" ? [data.binding] : [];
            if (!(0, session_1.isTokenUsableFromRequest)(req, data?.token, secrets))
                throw new Error("BROWSER_BINDING_MISMATCH");
            const token = await tokenService.tokenIsValid(data.token);
            const code = token ? constant_1.HTTP_CODES.OK : constant_1.HTTP_CODES.UNAUTHORIZED;
            this.setStatus(code);
            if (token)
                redisServiceInstance.set(data.token, token);
            return { code, data: token };
        }
        catch (error) {
            this.setStatus(constant_1.HTTP_CODES.UNAUTHORIZED);
            return { code: constant_1.HTTP_CODES.UNAUTHORIZED, message: "Token is expired or invalid" };
        }
    }
    async revokeToken(req) {
        try {
            const token = (0, utils_1.getToken)(req);
            if (!token)
                throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.INVALID_TOKEN);
            const deleted = await tokenService.revokeToken(token);
            this.setStatus(deleted ? constant_1.HTTP_CODES.OK : constant_1.HTTP_CODES.UNAUTHORIZED);
            return { message: deleted ? "Token revoked" : constant_1.SECURITY_MESSAGES.INVALID_TOKEN };
        }
        catch (error) {
            this.setStatus(error.code || constant_1.HTTP_CODES.UNAUTHORIZED);
            return { message: error.code ? error.message : constant_1.SECURITY_MESSAGES.INVALID_TOKEN };
        }
    }
};
exports.AuthController = AuthController;
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.all),
    (0, tsoa_1.Post)("/session/login"),
    __param(0, (0, tsoa_1.Request)()),
    __param(1, (0, tsoa_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "createSession", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.all),
    (0, tsoa_1.Get)("/session"),
    __param(0, (0, tsoa_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "getSession", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.all),
    (0, tsoa_1.Post)("/session/logout"),
    __param(0, (0, tsoa_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "closeSession", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.all),
    (0, tsoa_1.Post)("/auth"),
    __param(0, (0, tsoa_1.Request)()),
    __param(1, (0, tsoa_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "authenticate", null);
__decorate([
    (0, tsoa_1.Post)("/consume/code"),
    __param(0, (0, tsoa_1.Request)()),
    __param(1, (0, tsoa_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "consumeCodeUnique", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.bearerAuth),
    (0, tsoa_1.Post)("/register_admin"),
    __param(0, (0, tsoa_1.Request)()),
    __param(1, (0, tsoa_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "registerToAdmin", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.bearerAuth),
    (0, tsoa_1.Put)("/auth_platform_client_secret"),
    __param(0, (0, tsoa_1.Request)()),
    __param(1, (0, tsoa_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "savePlatformClientSecret", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.bearerAuth),
    (0, tsoa_1.Post)("/update_platform_token"),
    __param(0, (0, tsoa_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "updateBosTokenInAuthPlatform", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.bearerAuth),
    (0, tsoa_1.Get)("/get_bos_to_auth_credential"),
    __param(0, (0, tsoa_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "getBosToAdminCredential", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.bearerAuth),
    (0, tsoa_1.Delete)("/delete_admin"),
    __param(0, (0, tsoa_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "deleteAdmin", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.bearerAuth),
    (0, tsoa_1.Get)("/get_admin_to_bos_credential"),
    __param(0, (0, tsoa_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "getAdminCredential", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.all),
    (0, tsoa_1.Put)("/update_data"),
    __param(0, (0, tsoa_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "syncDataToAdmin", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.all),
    (0, tsoa_1.Put)("/revoked_tokens"),
    __param(0, (0, tsoa_1.Request)()),
    __param(1, (0, tsoa_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "receiveRevokedTokens", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.all),
    (0, tsoa_1.Get)("/get_bos_cookie_name"),
    __param(0, (0, tsoa_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "getAuthCookieName", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.bearerAuth),
    (0, tsoa_1.Put)("/update_user_password"),
    __param(0, (0, tsoa_1.Request)()),
    __param(1, (0, tsoa_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "updateUserPassword", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.all),
    (0, tsoa_1.Post)("/getTokenData"),
    __param(0, (0, tsoa_1.Request)()),
    __param(1, (0, tsoa_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "tokenIsValid", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.bearerAuth),
    (0, tsoa_1.Post)("/revokeToken"),
    __param(0, (0, tsoa_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "revokeToken", null);
exports.AuthController = AuthController = __decorate([
    (0, tsoa_1.Route)("/api/v1"),
    (0, tsoa_1.Tags)("Auth"),
    __metadata("design:paramtypes", [])
], AuthController);
/**
 * Status and message sent to the client when a password change fails: the real cause
 * (wrong old password, lockout, password policy...) instead of a generic "invalid token".
 */
function passwordChangeError(error) {
    const code = Number(error?.code);
    const message = typeof error?.message === "string" ? error.message : "";
    if (message === userList_services_1.ADMIN_LOCKED_MESSAGE)
        return { status: constant_1.HTTP_CODES.TOO_MANY_REQUESTS, message: "ACCOUNT_LOCKED" };
    if (code === constant_1.HTTP_CODES.FORBIDDEN)
        return { status: constant_1.HTTP_CODES.FORBIDDEN, message: "WRONG_OLD_PASSWORD" };
    // a 401 here comes from the authentication platform refusing this server, not from the user session
    if (code === constant_1.HTTP_CODES.UNAUTHORIZED)
        return { status: constant_1.HTTP_CODES.BAD_GATEWAY, message: "AUTH_PLATFORM_REFUSED" };
    if (code >= 400 && code < 500)
        return { status: code, message: message || "INVALID_PASSWORD_CHANGE" };
    if (code >= 500 || !(error instanceof AuthError_1.OtherError))
        return { status: constant_1.HTTP_CODES.BAD_GATEWAY, message: "AUTH_PLATFORM_UNAVAILABLE" };
    return { status: constant_1.HTTP_CODES.INTERNAL_ERROR, message: "Internal Server Error" };
}
exports.default = new AuthController();
//# sourceMappingURL=auth.controller.js.map