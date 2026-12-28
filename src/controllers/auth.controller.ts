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
import { AuthError, OtherError } from "../security/AuthError";
import { checkAndGetTokenInfo, checkIfItIsAdmin, checkIfItIsAuthPlateform, expressAuthentication, isAdminOrHasAccessToAdminApp } from "../security/authentication";
import { getToken } from "../security/utils";
import { AUTH_COOKIE_NAME, BROWSER_BINDING_COOKIE_NAME, clearSessionCookie, createBrowserBinding, findBrowserBindingSecret, getBrowserAuthToken, isAllowedBrowserOrigin, isTokenUsableFromRequest, readCookies, setSessionCookie } from "../security/session";
import SpinalRedisMiddleware from "../middlewares/SpinalRedisMiddleware";
import ADMIN_APPS = require("../defaultApps/adminApps.json");
import { ADMIN_LOCKED_MESSAGE } from "../services/userList.services";

const MAX_REVOKED_HASHES = 1000;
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
			// the session is bound to this browser: its token is refused without the binding cookie
			const binding = createBrowserBinding();
			const { code, data }: any = await serviceInstance.authenticate(credential, binding.hash);
			if (code !== HTTP_CODES.OK || typeof data === "string" || !data?.token) {
				this.setStatus(HTTP_CODES.UNAUTHORIZED);
				return { code: HTTP_CODES.UNAUTHORIZED, message: "Invalid credentials" };
			}

			redisServiceInstance.set(data.token, data);
			setSessionCookie(req, req.res!, data.token, data.expieredToken, binding.secret);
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
		this.setHeader("Cache-Control", "no-store");
		try {
			const tokenInfo: any = await checkAndGetTokenInfo(req);
			const token = getToken(req);
			setSessionCookie(req, req.res!, token, tokenInfo.expieredToken, findBrowserBindingSecret(token, readCookies(req, BROWSER_BINDING_COOKIE_NAME)));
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
		this.setHeader("Cache-Control", "no-store");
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
	@Put("/auth_platform_client_secret")
	public async savePlatformClientSecret(@Request() req: express.Request, @Body() data: { clientSecret: string }): Promise<IBosCredential | { message: string }> {
		this.setHeader("Cache-Control", "no-store");
		try {
			const hasAccess = await isAdminOrHasAccessToAdminApp(req, ADMIN_APPS.auth_platform.name);
			if (!hasAccess) throw new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);
			const credential = await serviceInstance.savePlatformClientSecret(data.clientSecret);
			this.setStatus(HTTP_CODES.OK);
			return credential;
		} catch (error: unknown) {
			if (error instanceof AuthError || error instanceof OtherError) {
				this.setStatus(error.code);
				return { message: error.message };
			}
			console.error("Could not save the platform client secret");
			this.setStatus(HTTP_CODES.INTERNAL_ERROR);
			return { message: "Could not save the platform client secret" };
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

	@Security(SECURITY_NAME.all)
	@Put("/update_data")
	public async syncDataToAdmin(@Request() req: express.Request): Promise<{ message: string }> {
		try {
			if (/^AuthPlatform(?:\s|$)/i.test(req.headers.authorization || "")) {
				if (!(await checkIfItIsAuthPlateform(req, "sync"))) throw new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);
			} else {
				await expressAuthentication(req, SECURITY_NAME.bearerAuth);
				if (!(await checkIfItIsAdmin(req))) throw new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);
			}
			await serviceInstance.sendBosInfoToAuth();
			this.setStatus(HTTP_CODES.OK);
			return { message: "updated" };
		} catch (error: Error | any) {
			this.setStatus(error.code || HTTP_CODES.INTERNAL_ERROR);
			return { message: error.message };
		}
	}

	/** The authentication platform names the tokens it has just revoked, by SHA-256 fingerprint. */
	@Security(SECURITY_NAME.all)
	@Put("/revoked_tokens")
	public async receiveRevokedTokens(@Request() req: express.Request, @Body() data: { hashes: string[] }): Promise<{ message: string }> {
		try {
			if (!(await checkIfItIsAuthPlateform(req, "token-revocation"))) throw new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);
			const hashes = data?.hashes;
			if (!Array.isArray(hashes) || hashes.length > MAX_REVOKED_HASHES || !hashes.every((hash) => typeof hash === "string" && /^[a-f0-9]{64}$/.test(hash))) {
				throw new OtherError(HTTP_CODES.BAD_REQUEST, "Invalid token fingerprints");
			}
			await redisServiceInstance.revoke(hashes);
			this.setStatus(HTTP_CODES.OK);
			return { message: "revoked" };
		} catch (error: any) {
			this.setStatus(error instanceof AuthError || error instanceof OtherError ? error.code : HTTP_CODES.INTERNAL_ERROR);
			return { message: error.message };
		}
	}

	@Security(SECURITY_NAME.all)
	@Get("/get_bos_cookie_name")
	public async getAuthCookieName(@Request() req: express.Request): Promise<{ name: string; clientUrl: string } | { message: string }> {
		try {
			if (!(await checkIfItIsAuthPlateform(req, "login-config"))) throw new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);
			if (!AUTH_COOKIE_NAME) throw new Error("Auth cookie name is not defined");
			const clientUrl = typeof req.query.clientUrl === "string" ? req.query.clientUrl.trim().replace(/\/$/, "") : "";
			if (!clientUrl || !isAllowedBrowserOrigin(clientUrl)) throw new Error("Invalid or unauthorized client URL");
			this.setStatus(HTTP_CODES.OK);
			return { name: AUTH_COOKIE_NAME, clientUrl };
		} catch (error: Error | any) {
			this.setStatus(error instanceof AuthError || error instanceof OtherError ? error.code : HTTP_CODES.BAD_REQUEST);
			return { message: error.message };
		}
	}

	@Security(SECURITY_NAME.bearerAuth)
	@Put("/update_user_password")
	public async updateUserPassword(@Request() req: express.Request, @Body() data: { username: string; newPassword: string; oldPassword: string }): Promise<any> {
		const token = getToken(req);
		let tokenInfo: any;
		try {
			tokenInfo = await tokenService.tokenIsValid(token);
		} catch (_error) {
			tokenInfo = null;
		}
		if (!tokenInfo) {
			this.setStatus(HTTP_CODES.UNAUTHORIZED);
			return { message: SECURITY_MESSAGES.INVALID_TOKEN };
		}

		try {
			// a user only changes its own password, whatever the body says
			const username = tokenInfo.userInfo?.userName;
			if (!username) throw new OtherError(HTTP_CODES.BAD_REQUEST, "No user name in the session");
			if (!data?.oldPassword || !data?.newPassword) throw new OtherError(HTTP_CODES.BAD_REQUEST, "oldPassword and newPassword are required");
			const payload = { username, oldPassword: data.oldPassword, newPassword: data.newPassword };

			// the local admin account changes its password here; every other account, even one
			// with the admin profile, belongs to the authentication platform
			const userList = UserListService.getInstance();
			const adminNode = await userList.getAdminUser(username);
			const isLocalAdmin = !!adminNode && adminNode.getId().get() === tokenInfo.userId;
			if (isLocalAdmin) await userList.updateAdminUserPassword(payload, token);
			else await serviceInstance.updateUserPassword(payload, token);

			// the old session is revoked: open a new one with the new password so the user stays connected
			const session = await this._openSessionAfterPasswordChange(req, token, tokenInfo.userId, { userName: username, password: data.newPassword }, isLocalAdmin);

			this.setHeader("Cache-Control", "no-store");
			this.setStatus(HTTP_CODES.OK);
			return { code: HTTP_CODES.OK, message: "Password updated successfully", ...session };
		} catch (error: Error | any) {
			const { status, message } = passwordChangeError(error);
			if (status >= HTTP_CODES.INTERNAL_ERROR) console.error("update_user_password failed:", error?.code, error?.message);
			this.setStatus(status);
			return { message };
		}
	}

	/**
	 * Logs the user in again with its new password. A browser gets the new token in the
	 * session cookie only; a non-browser client using a token gets it in the response.
	 */
	private async _openSessionAfterPasswordChange(req: express.Request, oldToken: string, userId: string, credentials: IUserCredential, isLocalAdmin: boolean): Promise<{ sessionRenewed: boolean; userInfo?: any; token?: string; expieredToken?: number }> {
		try {
			// Auth already revokes a platform user's tokens when it updates the password.
			if (isLocalAdmin) {
				if (!(await tokenService.revokeToken(oldToken))) throw new Error("local session was not revoked");
			} else {
				await tokenService.invalidateTokenCache(oldToken);
			}

			// a browser gets a session bound to it again; a client using a token, an unbound token
			const binding = req.headers.origin || getBrowserAuthToken(req) ? createBrowserBinding() : undefined;
			const userList = UserListService.getInstance();
			const { code, data } = isLocalAdmin
				? await userList.authenticateAdmin(credentials, binding?.hash)
				: await userList.authenticateUserViaAuthPlateform(credentials, binding?.hash);
			if (code !== HTTP_CODES.OK || !data?.token || data.token === oldToken || !userId || data.userId !== userId || !data.userInfo) {
				throw new Error(`no replacement session for the original account (${code})`);
			}

			await redisServiceInstance.set(data.token, data);
			setSessionCookie(req, req.res!, data.token, data.expieredToken, binding?.secret);
			const session = { sessionRenewed: true, userInfo: data.userInfo };
			return req.headers.origin || getBrowserAuthToken(req) ? session : { ...session, token: data.token, expieredToken: data.expieredToken };
		} catch (error: any) {
			console.warn("update_user_password: new session not opened:", error?.message);
			clearSessionCookie(req, req.res!);
			return { sessionRenewed: false };
		}
	}

	@Security(SECURITY_NAME.all)
	@Post("/getTokenData")
	public async tokenIsValid(@Request() req: express.Request, @Body() data: { token: string; binding?: string }) {
		try {
			// a token bound to a browser: the portal server gives the binding secret it received
			const secrets = typeof data?.binding === "string" ? [data.binding] : [];
			if (!isTokenUsableFromRequest(req, data?.token, secrets)) throw new Error("BROWSER_BINDING_MISMATCH");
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

/**
 * Status and message sent to the client when a password change fails: the real cause
 * (wrong old password, lockout, password policy...) instead of a generic "invalid token".
 */
export function passwordChangeError(error: any): { status: number; message: string } {
	const code = Number(error?.code);
	const message = typeof error?.message === "string" ? error.message : "";

	if (message === ADMIN_LOCKED_MESSAGE) return { status: HTTP_CODES.TOO_MANY_REQUESTS, message: "ACCOUNT_LOCKED" };
	if (code === HTTP_CODES.FORBIDDEN) return { status: HTTP_CODES.FORBIDDEN, message: "WRONG_OLD_PASSWORD" };
	// a 401 here comes from the authentication platform refusing this server, not from the user session
	if (code === HTTP_CODES.UNAUTHORIZED) return { status: HTTP_CODES.BAD_GATEWAY, message: "AUTH_PLATFORM_REFUSED" };
	if (code >= 400 && code < 500) return { status: code, message: message || "INVALID_PASSWORD_CHANGE" };
	if (code >= 500 || !(error instanceof OtherError)) return { status: HTTP_CODES.BAD_GATEWAY, message: "AUTH_PLATFORM_UNAVAILABLE" };
	return { status: HTTP_CODES.INTERNAL_ERROR, message: "Internal Server Error" };
}

export default new AuthController();
