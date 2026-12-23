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

import express = require("express");
import { APP_PROFILE_TYPE, SECURITY_MESSAGES, SECURITY_NAME, USER_TYPES } from "../constant";
import { AppProfileService, AuthentificationService, TokenService, UserProfileService } from "../services";
import { profileHasAccessToApi, getToken } from "./utils";
import { AuthError, PasswordChangeRequiredError } from "./AuthError";
import { AdminProfileService } from "../services/adminProfile.service";
import { searchByName } from "../utils/findNodeBySearchKey";
import type { AuthPlatformOperation } from "../interfaces";

// routes still usable by an account that must change its password. The "all" routes (like
// /session and /session/logout) are not checked either: the check only runs when tsoa protects
// a route (securityName set), not when a route calls expressAuthentication itself.
const PASSWORD_CHANGE_ALLOWED_ROUTES = ["/api/v1/update_user_password"];

export function isPasswordChangeRequired(tokenInfo: any): boolean {
	return tokenInfo?.userInfo?.mustChangePassword === true;
}

function assertPasswordChangeNotRequired(request: express.Request, tokenInfo: any): void {
	if (!isPasswordChangeRequired(tokenInfo)) return;
	if (PASSWORD_CHANGE_ALLOWED_ROUTES.includes(request.path.replace(/\/+$/, ""))) return;
	throw new PasswordChangeRequiredError(SECURITY_MESSAGES.PASSWORD_CHANGE_REQUIRED);
}

export async function expressAuthentication(request: express.Request, securityName?: string, scopes?: string[]) {
	if (securityName === SECURITY_NAME.all) return;

	const token = getToken(request);
	if (!token) throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);
	if (!securityName) return token;

	// an invalid token is left to the route, which answers with its own message
	const tokenInfo = await TokenService.getInstance()
		.tokenIsValid(token)
		.catch(() => null);
	assertPasswordChangeNotRequired(request, tokenInfo);

	return token;
}

export async function isAdminOrHasAccessToAdminApp(request: express.Request, adminAppName: string | string[] = ""): Promise<boolean> {
	const isAdmin = await checkIfItIsAdmin(request);
	if (isAdmin) return true;

	return profileHasAccessToAdminApp(request, adminAppName);
}

async function profileHasAccessToAdminApp(request: express.Request, adminAppName: string | string[]): Promise<boolean> {
	if (!adminAppName) return false;
	if (!Array.isArray(adminAppName)) adminAppName = [adminAppName];
	let profileId = await getProfileId(request);

	for (const appName of adminAppName) {
		const appNode = await UserProfileService.getInstance().profileHasAccessToAdminApp(searchByName, profileId, appName);
		if (appNode) return true;
	}

	return false;
}

export async function checkIfItIsAdmin(request: express.Request): Promise<boolean> {
	try {
		let profileId = await getProfileId(request);
		return AdminProfileService.getInstance().adminNode.getId().get() === profileId;
	} catch (error) {
		return false;
	}
}

export async function getProfileId(request: express.Request): Promise<string> {
	const tokenInfo: any = await checkAndGetTokenInfo(request);

	let profileId = tokenInfo.profile?.profileId || tokenInfo.profile?.userProfileBosConfigId || tokenInfo.profile?.appProfileBosConfigId;
	if (!profileId) throw new AuthError(SECURITY_MESSAGES.NO_PROFILE_FOUND);

	return profileId;
}

export async function checkAndGetTokenInfo(request: express.Request) {
	// check token validity
	const token = await expressAuthentication(request);
	if (!token) throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);

	const tokenInstance = TokenService.getInstance();
	const tokenInfo: any = await tokenInstance.tokenIsValid(token);
	if (!tokenInfo) throw new AuthError(SECURITY_MESSAGES.INVALID_TOKEN);

	return tokenInfo;
}

export async function checkIfItIsAuthPlateform(request: express.Request, operation: AuthPlatformOperation): Promise<boolean> {
	const token = /^AuthPlatform ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(request.headers.authorization || "")?.[1];
	if (!token || token.length > 2048) return false;
	return AuthentificationService.getInstance().verifyAuthPlatformRequest(token, operation);
}

export async function checkBeforeRedirectToApi(request: express.Request, securityName: string, scopes?: string[]): Promise<any> {
	const tokenInfo: any = await checkAndGetTokenInfo(request);
	assertPasswordChangeNotRequired(request, tokenInfo);

	// get profile Node
	let profileId = tokenInfo.profile.profileId || tokenInfo.profile.userProfileBosConfigId || tokenInfo.profile.appProfileBosConfigId;
	if (!profileId) throw new AuthError(SECURITY_MESSAGES.NO_PROFILE_FOUND);

	let profileNode = (await AppProfileService.getInstance()._getAppProfileNode(profileId)) || (await UserProfileService.getInstance()._getUserProfileNode(profileId));
	if (!profileNode) throw new AuthError(SECURITY_MESSAGES.NO_PROFILE_FOUND);

	// Check if profile has access to api route
	if (profileNode.info.type.get() === APP_PROFILE_TYPE) {
		const apiUrl = request.url;
		const method = request.method;
		const isAuthorized = await profileHasAccessToApi(profileNode, apiUrl, method);
		if (!isAuthorized) throw new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);
	}

	(<any>request).profileId = profileId;

	return tokenInfo;
}
