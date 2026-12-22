/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 */

const assert = require("node:assert/strict");
const { test } = require("node:test");

require("ts-node/register/transpile-only");
const { getToken } = require("../src/security/utils.ts");
const { expressAuthentication, checkAndGetTokenInfo, checkBeforeRedirectToApi } = require("../src/security/authentication.ts");
const { TokenService } = require("../src/services/token.service.ts");

function request({ path = "/api/v1/user_profile/get_profile", headers = {}, query = {} } = {}) {
	return { path, headers, query, body: {} };
}

test("a token in the URL query string is not accepted", () => {
	assert.equal(getToken(request({ query: { token: "url-token" } })), undefined);
	assert.equal(getToken(request({ headers: { authorization: "Bearer header-token" } })), "header-token");
});

test("an account that must change its password only reaches the password change route", async (t) => {
	const tokenService = TokenService.getInstance();
	const originalTokenIsValid = tokenService.tokenIsValid;
	t.after(() => (tokenService.tokenIsValid = originalTokenIsValid));

	tokenService.tokenIsValid = async () => ({ userInfo: { mustChangePassword: true } });
	const headers = { authorization: "Bearer user-token" };

	await assert.rejects(expressAuthentication(request({ headers }), "bearerAuth"), { code: 403, message: "PASSWORD_CHANGE_REQUIRED" });
	assert.equal(await expressAuthentication(request({ headers, path: "/api/v1/update_user_password" }), "bearerAuth"), "user-token");

	tokenService.tokenIsValid = async () => ({ userInfo: { mustChangePassword: false } });
	assert.equal(await expressAuthentication(request({ headers }), "bearerAuth"), "user-token");
});

test("the session of an account that must change its password stays readable", async (t) => {
	const tokenService = TokenService.getInstance();
	const originalTokenIsValid = tokenService.tokenIsValid;
	t.after(() => (tokenService.tokenIsValid = originalTokenIsValid));

	const tokenInfo = { userInfo: { mustChangePassword: true }, profile: { profileId: "profile-id" } };
	tokenService.tokenIsValid = async () => tokenInfo;
	const headers = { authorization: "Bearer user-token" };

	assert.equal(await checkAndGetTokenInfo(request({ headers, path: "/api/v1/session" })), tokenInfo);
	await assert.rejects(checkBeforeRedirectToApi(request({ headers, path: "/api/v1/context/list" }), "profile"), { code: 403 });
});

test("a password change targets the session user and reports the real failure", async (t) => {
	const { AuthController, passwordChangeError } = require("../src/controllers/auth.controller.ts");
	const { AuthentificationService } = require("../src/services/authentification.service.ts");
	const { OtherError } = require("../src/security/AuthError.ts");
	const tokenService = TokenService.getInstance();
	const authService = AuthentificationService.getInstance();
	const { UserListService } = require("../src/services/userList.services.ts");
	const userList = UserListService.getInstance();
	const originals = { tokenIsValid: tokenService.tokenIsValid, updateUserPassword: authService.updateUserPassword, getAdminUser: userList.getAdminUser };
	t.after(() => {
		tokenService.tokenIsValid = originals.tokenIsValid;
		authService.updateUserPassword = originals.updateUserPassword;
		userList.getAdminUser = originals.getAdminUser;
	});
	userList.getAdminUser = async () => undefined;

	tokenService.tokenIsValid = async () => ({ userInfo: { userName: "regular-user" }, profile: { userProfileBosConfigId: "user-profile" } });
	let sentTo;
	let sentToken;
	authService.updateUserPassword = async (payload, userToken) => {
		sentTo = payload.username;
		sentToken = userToken;
		throw new OtherError(403, "ERROR_PASSWORD");
	};

	const controller = new AuthController();
	const req = request({ headers: { authorization: "Bearer user-token" }, path: "/api/v1/update_user_password" });
	const response = await controller.updateUserPassword(req, { username: "authAdmin", oldPassword: "wrong", newPassword: "New-pass1" });

	assert.equal(sentTo, "regular-user");
	assert.equal(sentToken, "user-token");
	assert.equal(controller.getStatus(), 403);
	assert.deepEqual(response, { message: "WRONG_OLD_PASSWORD" });

	assert.deepEqual(passwordChangeError(new OtherError(401, "Admin account temporarily locked")), { status: 429, message: "ACCOUNT_LOCKED" });
	assert.deepEqual(passwordChangeError(new OtherError(401, "jwt expired")), { status: 502, message: "AUTH_PLATFORM_REFUSED" });
	assert.deepEqual(passwordChangeError(new OtherError(400, "PASSWORD_TOO_WEAK")), { status: 400, message: "PASSWORD_TOO_WEAK" });
});

test("a password change goes to the right account and opens a new session", async (t) => {
	const { AuthController } = require("../src/controllers/auth.controller.ts");
	const { AuthentificationService } = require("../src/services/authentification.service.ts");
	const { UserListService } = require("../src/services/userList.services.ts");
	const redis = require("../src/middlewares/SpinalRedisMiddleware.ts").default.getInstance();
	const tokenService = TokenService.getInstance();
	const authService = AuthentificationService.getInstance();
	const userList = UserListService.getInstance();
	const originals = {
		tokenIsValid: tokenService.tokenIsValid,
		revokeToken: tokenService.revokeToken,
		invalidateTokenCache: tokenService.invalidateTokenCache,
		updateUserPassword: authService.updateUserPassword,
		authenticateAdmin: userList.authenticateAdmin,
		authenticatePlatform: userList.authenticateUserViaAuthPlateform,
		getAdminUser: userList.getAdminUser,
		updateAdmin: userList.updateAdminUserPassword,
		redisSet: redis.set,
	};
	t.after(() => {
		tokenService.tokenIsValid = originals.tokenIsValid;
		tokenService.revokeToken = originals.revokeToken;
		tokenService.invalidateTokenCache = originals.invalidateTokenCache;
		authService.updateUserPassword = originals.updateUserPassword;
		userList.authenticateAdmin = originals.authenticateAdmin;
		userList.authenticateUserViaAuthPlateform = originals.authenticatePlatform;
		userList.getAdminUser = originals.getAdminUser;
		userList.updateAdminUserPassword = originals.updateAdmin;
		redis.set = originals.redisSet;
	});

	const adminNode = { getId: () => ({ get: () => "local-admin-id" }) };
	userList.getAdminUser = async (name) => (name === "admin" ? adminNode : undefined);
	const calls = [];
	authService.updateUserPassword = async () => (calls.push("platform"), { code: 200 });
	userList.updateAdminUserPassword = async () => (calls.push("local"), { code: 200 });
	const revoked = [];
	tokenService.revokeToken = async (token) => (revoked.push(["revoke", token]), true);
	tokenService.invalidateTokenCache = async (token) => revoked.push(["invalidate", token]);
	redis.set = () => undefined;
	const makeSession = (userId, token, { userName, password }) => {
		assert.equal(password, "New-pass1");
		return { code: 200, data: { token, userId, expieredToken: Math.floor(Date.now() / 1000) + 60, userInfo: { userName } } };
	};
	const bindingHashes = [];
	userList.authenticateAdmin = async (credentials, binding) => (bindingHashes.push(binding), makeSession("local-admin-id", "fresh-local-token", credentials));
	userList.authenticateUserViaAuthPlateform = async (credentials, binding) => (bindingHashes.push(binding), makeSession("platform-user-id", "fresh-platform-token", credentials));

	const cookies = [];
	const bindingSecrets = [];
	const { AUTH_COOKIE_NAME, BROWSER_BINDING_COOKIE_NAME, hashBrowserBinding } = require("../src/security/session.ts");
	const req = request({ headers: { cookie: `${AUTH_COOKIE_NAME}=old-token` }, path: "/api/v1/update_user_password" });
	req.secure = true;
	req.get = () => undefined;
	req.res = { cookie: (name, value) => (name === BROWSER_BINDING_COOKIE_NAME ? bindingSecrets : cookies).push(value), clearCookie: () => undefined };
	const body = { oldPassword: "old", newPassword: "New-pass1" };

	tokenService.tokenIsValid = async () => ({ userId: "platform-user-id", userInfo: { userName: "admin" }, profile: { profileId: "admin-profile" } });
	const controller = new AuthController();
	const response = await controller.updateUserPassword(req, body);
	tokenService.tokenIsValid = async () => ({ userId: "local-admin-id", userInfo: { userName: "admin" }, profile: { profileId: "admin-profile" } });
	const localResponse = await new AuthController().updateUserPassword(req, body);

	assert.deepEqual(calls, ["platform", "local"]);
	assert.deepEqual(revoked, [["invalidate", "old-token"], ["revoke", "old-token"]]);
	assert.deepEqual(cookies, ["fresh-platform-token", "fresh-local-token"]);
	// a browser gets each new session bound to it again
	assert.equal(bindingSecrets.length, 2);
	assert.deepEqual(bindingHashes, bindingSecrets.map(hashBrowserBinding));
	assert.deepEqual(response, { code: 200, message: "Password updated successfully", sessionRenewed: true, userInfo: { userName: "admin" } });
	assert.deepEqual(localResponse, response);

	tokenService.tokenIsValid = async (token) => token === "fresh-platform-token" ? { userInfo: { userName: "admin" } } : undefined;
	req.headers.cookie = `${AUTH_COOKIE_NAME}=${cookies[0]}`;
	const sessionController = new AuthController();
	assert.deepEqual(await sessionController.getSession(req), { code: 200, data: { userInfo: { userName: "admin" } } });
	assert.equal(sessionController.getHeader("Cache-Control"), "no-store");

	tokenService.tokenIsValid = async () => ({ userId: "platform-user-id", userInfo: { userName: "admin" } });
	userList.authenticateUserViaAuthPlateform = async (credentials) => makeSession("other-user-id", "unexpected-token", credentials);
	const priorCookieCount = cookies.length;
	assert.equal((await new AuthController().updateUserPassword(req, body)).sessionRenewed, false);
	assert.equal(cookies.length, priorCookieCount);
});
