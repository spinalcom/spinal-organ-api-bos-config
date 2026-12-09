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
const redisServiceInstance = SpinalRedisMiddleware_1.default.getInstance();
const serviceInstance = services_1.AuthentificationService.getInstance();
const tokenService = services_1.TokenService.getInstance();
let AuthController = class AuthController extends tsoa_1.Controller {
    constructor() {
        super();
    }
    async createSession(req, credential) {
        try {
            const { code, data } = await serviceInstance.authenticate(credential);
            if (code !== constant_1.HTTP_CODES.OK || typeof data === "string" || !data?.token) {
                this.setStatus(constant_1.HTTP_CODES.UNAUTHORIZED);
                return { code: constant_1.HTTP_CODES.UNAUTHORIZED, message: "Invalid credentials" };
            }
            redisServiceInstance.set(data.token, data);
            (0, session_1.setSessionCookie)(req, req.res, data.token, data.expieredToken);
            this.setStatus(constant_1.HTTP_CODES.OK);
            return { code: constant_1.HTTP_CODES.OK, userInfo: data.userInfo };
        }
        catch (_error) {
            this.setStatus(constant_1.HTTP_CODES.UNAUTHORIZED);
            return { code: constant_1.HTTP_CODES.UNAUTHORIZED, message: "Invalid credentials" };
        }
    }
    async getSession(req) {
        try {
            const tokenInfo = await (0, authentication_1.checkAndGetTokenInfo)(req);
            (0, session_1.setSessionCookie)(req, req.res, (0, utils_1.getToken)(req), tokenInfo.expieredToken);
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
            const isAdmin = await (0, authentication_1.checkIfItIsAdmin)(req);
            if (!isAdmin) {
                const isAuthPlatform = await (0, authentication_1.checkIfItIsAuthPlateform)(req);
                if (!isAuthPlatform)
                    throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.UNAUTHORIZED);
            }
            const resp = await serviceInstance.sendBosInfoToAuth();
            this.setStatus(constant_1.HTTP_CODES.OK);
            return { message: "updated" };
        }
        catch (error) {
            this.setStatus(error.code || constant_1.HTTP_CODES.INTERNAL_ERROR);
            return { message: error.message };
        }
    }
    async getAuthCookieName(req) {
        try {
            if (!session_1.AUTH_COOKIE_NAME)
                throw new Error("Auth cookie name is not defined");
            const clientUrl = typeof req.query.clientUrl === "string" ? req.query.clientUrl.trim().replace(/\/$/, "") : "";
            if (!clientUrl || !(0, session_1.isAllowedBrowserOrigin)(clientUrl))
                throw new Error("Invalid or unauthorized client URL");
            this.setStatus(constant_1.HTTP_CODES.OK);
            return { name: session_1.AUTH_COOKIE_NAME, clientUrl };
        }
        catch (error) {
            this.setStatus(constant_1.HTTP_CODES.BAD_REQUEST);
            return { message: error.message };
        }
    }
    async updateUserPassword(req, data) {
        try {
            const token = (0, utils_1.getToken)(req);
            const tokenIsValid = await tokenService.tokenIsValid(token);
            if (!tokenIsValid)
                throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.INVALID_TOKEN);
            const isAdmin = await (0, authentication_1.checkIfItIsAdmin)(req);
            let response;
            if (isAdmin) {
                response = await services_1.UserListService.getInstance().updateAdminUserPassword(data);
            }
            else {
                response = await serviceInstance.updateUserPassword(data);
            }
            this.setStatus(response?.code || constant_1.HTTP_CODES.OK);
            return response;
        }
        catch (error) {
            this.setStatus(constant_1.HTTP_CODES.UNAUTHORIZED);
            return { message: constant_1.SECURITY_MESSAGES.INVALID_TOKEN };
        }
    }
    async tokenIsValid(data) {
        try {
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
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.bearerAuth),
    (0, tsoa_1.Put)("/update_data"),
    __param(0, (0, tsoa_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "syncDataToAdmin", null);
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.bearerAuth),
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
    __param(0, (0, tsoa_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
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
exports.default = new AuthController();
//# sourceMappingURL=auth.controller.js.map