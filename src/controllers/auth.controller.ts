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

import { AuthentificationService, TokenService, UserListService } from "../services";
import express = require("express");
import { HTTP_CODES, SECURITY_MESSAGES, SECURITY_NAME } from "../constant";
import { Body, Route, Tags, Controller, Post, Get, Put, Delete, Security, Request } from "tsoa";
import { IAdmin, IAdminCredential, IAppCredential, IApplicationToken, IOAuth2Credential, IBosCredential, IUserCredential, IUserToken } from "../interfaces";
import { AuthError } from "../security/AuthError";
import { checkAndGetTokenInfo, checkIfItIsAdmin, checkIfItIsAuthPlateform, isAdminOrHasAccessToAdminApp } from "../security/authentication";
import { getToken } from "../security/utils";
import { AUTH_COOKIE_NAME, clearSessionCookie, isAllowedBrowserOrigin, setSessionCookie } from "../security/session";
import SpinalRedisMiddleware from "../middlewares/SpinalRedisMiddleware";
import ADMIN_APPS = require("../defaultApps/adminApps.json");

const redisServiceInstance = SpinalRedisMiddleware.getInstance();
const serviceInstance = AuthentificationService.getInstance();
const tokenService = TokenService.getInstance();

@Route("/api/v1")
@Tags("Auth")
export class AuthController extends Controller {
	public constructor() {
		super();
	}

	@Security(SECURITY_NAME.all)
	@Post("/session/login")
	public async createSession(@Request() req: express.Request, @Body() credential: IUserCredential): Promise<any> {
		try {
			const { code, data }: any = await serviceInstance.authenticate(credential);
			if (code !== HTTP_CODES.OK || typeof data === "string" || !data?.token) {
				this.setStatus(HTTP_CODES.UNAUTHORIZED);
				return { code: HTTP_CODES.UNAUTHORIZED, message: "Invalid credentials" };
			}

			redisServiceInstance.set(data.token, data);
			setSessionCookie(req, req.res!, data.token, data.expieredToken);
			this.setStatus(HTTP_CODES.OK);
			return { code: HTTP_CODES.OK, userInfo: data.userInfo };
		} catch (_error: any) {
			this.setStatus(HTTP_CODES.UNAUTHORIZED);
			return { code: HTTP_CODES.UNAUTHORIZED, message: "Invalid credentials" };
		}
	}

	@Security(SECURITY_NAME.all)
	@Get("/session")
	public async getSession(@Request() req: express.Request): Promise<any> {
		try {
			const tokenInfo: any = await checkAndGetTokenInfo(req);
			setSessionCookie(req, req.res!, getToken(req), tokenInfo.expieredToken);
			this.setStatus(HTTP_CODES.OK);
			return { code: HTTP_CODES.OK, data: { userInfo: tokenInfo.userInfo } };
		} catch (_error) {
			clearSessionCookie(req, req.res!);
			this.setStatus(HTTP_CODES.UNAUTHORIZED);
			return { code: HTTP_CODES.UNAUTHORIZED, message: SECURITY_MESSAGES.INVALID_TOKEN };
		}
	}

	@Security(SECURITY_NAME.all)
	@Post("/session/logout")
	public async closeSession(@Request() req: express.Request): Promise<{ message: string }> {
		const token = getToken(req);
		const deleted = token ? await tokenService.revokeToken(token) : false;
		clearSessionCookie(req, req.res!);
		this.setStatus(deleted ? HTTP_CODES.OK : HTTP_CODES.UNAUTHORIZED);
		return { message: deleted ? "Session closed" : SECURITY_MESSAGES.INVALID_TOKEN };
	}

	@Security(SECURITY_NAME.all)
	@Post("/auth")
	public async authenticate(@Request() req: express.Request, @Body() credential: IUserCredential | IAppCredential | IOAuth2Credential): Promise<string | IApplicationToken | IUserToken | { message: string }> {
		// public async authenticate(@Body() credential: IUserCredential): Promise<string | IUserToken | { message: string }> {
		try {
			if (req.headers.origin) {
				this.setStatus(HTTP_CODES.FORBIDDEN);
				return { message: "Browser clients must use /api/v1/session/login" };
			}
			const { code, data } = await serviceInstance.authenticate(credential);
			this.setStatus(code);
			const token = typeof data === "string" ? null : data.token;

			if (token) redisServiceInstance.set(token, data);

			return data;
		} catch (error: any) {
			this.setStatus(HTTP_CODES.INTERNAL_ERROR);
			return { message: error.message };
		}
	}

	@Post("/consume/code")
	public async consumeCodeUnique(@Request() req: express.Request, @Body() data: { code: string }): Promise<string | IApplicationToken | IUserToken | { message: string }> {
		try {
			if (req.headers.origin) {
				this.setStatus(HTTP_CODES.FORBIDDEN);
				return { message: "Token responses are not available to browser clients" };
			}
			const resp = await serviceInstance.consumeCodeUnique(data.code);
			this.setStatus(HTTP_CODES.OK);

			const token = resp.token;
			if (token) redisServiceInstance.set(token, resp);

			return resp;
		} catch (error: any) {
			this.setStatus(error.code || HTTP_CODES.INTERNAL_ERROR);
			return { message: error.message };
		}
	}

	@Security(SECURITY_NAME.bearerAuth)
	@Post("/register_admin")
	public async registerToAdmin(@Request() req: express.Request, @Body() data: IAdmin): Promise<IBosCredential | { message: string }> {
		try {
			const hasAccess = await isAdminOrHasAccessToAdminApp(req, ADMIN_APPS.auth_platform.name);
			if (!hasAccess) throw new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);

			const registeredData = await serviceInstance.registerToAdmin(data.urlAdmin, data.clientId, data.clientSecret);
			await serviceInstance.sendBosInfoToAuth().catch((e) => console.error("first sync with auth platform failed"));
			this.setStatus(HTTP_CODES.OK);
			return registeredData;
		} catch (error: Error | any) {
			this.setStatus(error.code || HTTP_CODES.INTERNAL_ERROR);
			return { message: error.message };
		}
	}

	@Security(SECURITY_NAME.bearerAuth)
	@Post("/update_platform_token")
	public async updateBosTokenInAuthPlatform(@Request() req: express.Request): Promise<{ token: string; code: number } | { message: string }> {
		try {
			const hasAccess = await isAdminOrHasAccessToAdminApp(req, ADMIN_APPS.auth_platform.name);
			if (!hasAccess) throw new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);

			const data = await serviceInstance.updateBosTokenInAuthPlatform();

			this.setStatus(HTTP_CODES.OK);
			return data;
		} catch (error: Error | any) {
			this.setStatus(error.code || HTTP_CODES.INTERNAL_ERROR);
			return { message: error.message };
		}
	}

	@Security(SECURITY_NAME.bearerAuth)
	@Get("/get_bos_to_auth_credential")
	public async getBosToAdminCredential(@Request() req: express.Request): Promise<IBosCredential | { message: string }> {
		try {
			const hasAccess = await isAdminOrHasAccessToAdminApp(req, ADMIN_APPS.auth_platform.name);
			if (!hasAccess) throw new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);

			const bosCredential = await serviceInstance.getBosToAdminCredential();
			if (bosCredential) {
				this.setStatus(HTTP_CODES.OK);
				return bosCredential;
			}
			this.setStatus(HTTP_CODES.NOT_FOUND);
			return { message: "No admin registered" };
		} catch (error: Error | any) {
			this.setStatus(error.code || HTTP_CODES.INTERNAL_ERROR);
			return { message: error.message };
		}
	}

	@Security(SECURITY_NAME.bearerAuth)
	@Delete("/delete_admin")
	public async deleteAdmin(@Request() req: express.Request): Promise<{ message: string }> {
		try {
			const hasAccess = await isAdminOrHasAccessToAdminApp(req, ADMIN_APPS.auth_platform.name);
			if (!hasAccess) throw new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);

			const deleted = await serviceInstance.disconnectBosFromAuth();
			const status = deleted ? HTTP_CODES.OK : HTTP_CODES.BAD_REQUEST;
			const message = deleted ? "deleted with success" : "something went wrong, please check your input data";
			this.setStatus(status);
			return { message };
		} catch (error: Error | any) {
			this.setStatus(error.code || HTTP_CODES.INTERNAL_ERROR);
			return { message: error.message };
		}
	}

	@Security(SECURITY_NAME.bearerAuth)
	@Get("/get_admin_to_bos_credential")
	public async getAdminCredential(@Request() req: express.Request): Promise<IAdminCredential | { message: string }> {
		try {
			const hasAccess = await isAdminOrHasAccessToAdminApp(req, ADMIN_APPS.auth_platform.name);
			if (!hasAccess) throw new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);

			const adminCredential = await serviceInstance.getAdminCredential();
			if (adminCredential) {
				this.setStatus(HTTP_CODES.OK);
				return adminCredential;
			}

			this.setStatus(HTTP_CODES.NOT_FOUND);
			return { message: "No admin registered" };
		} catch (error: Error | any) {
			this.setStatus(error.code || HTTP_CODES.INTERNAL_ERROR);
			return { message: error.message };
		}
	}

	@Security(SECURITY_NAME.bearerAuth)
	@Put("/update_data")
	public async syncDataToAdmin(@Request() req: express.Request): Promise<{ message: string }> {
		try {
			const isAdmin = await checkIfItIsAdmin(req);
			if (!isAdmin) {
				const isAuthPlatform = await checkIfItIsAuthPlateform(req);
				if (!isAuthPlatform) throw new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);
			}
			const resp = await serviceInstance.sendBosInfoToAuth();
			this.setStatus(HTTP_CODES.OK);
			return { message: "updated" };
		} catch (error: Error | any) {
			this.setStatus(error.code || HTTP_CODES.INTERNAL_ERROR);
			return { message: error.message };
		}
	}

	@Security(SECURITY_NAME.bearerAuth)
	@Get("/get_bos_cookie_name")
	public async getAuthCookieName(@Request() req: express.Request): Promise<{ name: string; clientUrl: string } | { message: string }> {
		try {
			if (!AUTH_COOKIE_NAME) throw new Error("Auth cookie name is not defined");
			const clientUrl = typeof req.query.clientUrl === "string" ? req.query.clientUrl.trim().replace(/\/$/, "") : "";
			if (!clientUrl || !isAllowedBrowserOrigin(clientUrl)) throw new Error("Invalid or unauthorized client URL");
			this.setStatus(HTTP_CODES.OK);
			return { name: AUTH_COOKIE_NAME, clientUrl };
		} catch (error: Error | any) {
			this.setStatus(HTTP_CODES.BAD_REQUEST);
			return { message: error.message };
		}
	}

	@Security(SECURITY_NAME.bearerAuth)
	@Put("/update_user_password")
	public async updateUserPassword(@Request() req: express.Request, @Body() data: { username: string; newPassword: string; oldPassword: string }): Promise<any> {
		try {
			const token = getToken(req);
			const tokenIsValid = await tokenService.tokenIsValid(token);
			if (!tokenIsValid) throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);

			const isAdmin = await checkIfItIsAdmin(req);
			let response;

			if (isAdmin) {
				response = await UserListService.getInstance().updateAdminUserPassword(data as any);
			} else {
				response = await serviceInstance.updateUserPassword(data);
			}

			this.setStatus(response?.code || HTTP_CODES.OK);
			return response;
		} catch (error: Error | any) {
			this.setStatus(HTTP_CODES.UNAUTHORIZED);
			return { message: SECURITY_MESSAGES.INVALID_TOKEN };
		}
	}

	@Security(SECURITY_NAME.all)
	@Post("/getTokenData")
	public async tokenIsValid(@Body() data: { token: string }) {
		try {
			const token = await tokenService.tokenIsValid(data.token);
			const code = token ? HTTP_CODES.OK : HTTP_CODES.UNAUTHORIZED;
			this.setStatus(code);

			if (token) redisServiceInstance.set(data.token, token);

			return { code, data: token };
		} catch (error) {
			this.setStatus(HTTP_CODES.UNAUTHORIZED);
			return { code: HTTP_CODES.UNAUTHORIZED, message: "Token is expired or invalid" };
		}
	}

	@Security(SECURITY_NAME.bearerAuth)
	@Post("/revokeToken")
	public async revokeToken(@Request() req: express.Request): Promise<{ message: string }> {
		try {
			const token = getToken(req);
			if (!token) throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);

			const deleted = await tokenService.revokeToken(token);

			this.setStatus(deleted ? HTTP_CODES.OK : HTTP_CODES.UNAUTHORIZED);
			return { message: deleted ? "Token revoked" : SECURITY_MESSAGES.INVALID_TOKEN };
		} catch (error: Error | any) {
			this.setStatus(error.code || HTTP_CODES.UNAUTHORIZED);
			return { message: error.code ? error.message : SECURITY_MESSAGES.INVALID_TOKEN };
		}
	}
}

export default new AuthController();
