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
Object.defineProperty(exports, "__esModule", { value: true });
exports.isPasswordChangeRequired = isPasswordChangeRequired;
exports.expressAuthentication = expressAuthentication;
exports.isAdminOrHasAccessToAdminApp = isAdminOrHasAccessToAdminApp;
exports.checkIfItIsAdmin = checkIfItIsAdmin;
exports.getProfileId = getProfileId;
exports.checkAndGetTokenInfo = checkAndGetTokenInfo;
exports.checkIfItIsAuthPlateform = checkIfItIsAuthPlateform;
exports.checkBeforeRedirectToApi = checkBeforeRedirectToApi;
const constant_1 = require("../constant");
const services_1 = require("../services");
const utils_1 = require("./utils");
const AuthError_1 = require("./AuthError");
const adminProfile_service_1 = require("../services/adminProfile.service");
const findNodeBySearchKey_1 = require("../utils/findNodeBySearchKey");
// routes still usable by an account that must change its password. The "all" routes (like
// /session and /session/logout) are not checked either: the check only runs when tsoa protects
// a route (securityName set), not when a route calls expressAuthentication itself.
const PASSWORD_CHANGE_ALLOWED_ROUTES = ["/api/v1/update_user_password"];
function isPasswordChangeRequired(tokenInfo) {
    return tokenInfo?.userInfo?.mustChangePassword === true;
}
function assertPasswordChangeNotRequired(request, tokenInfo) {
    if (!isPasswordChangeRequired(tokenInfo))
        return;
    if (PASSWORD_CHANGE_ALLOWED_ROUTES.includes(request.path.replace(/\/+$/, "")))
        return;
    throw new AuthError_1.PasswordChangeRequiredError(constant_1.SECURITY_MESSAGES.PASSWORD_CHANGE_REQUIRED);
}
async function expressAuthentication(request, securityName, scopes) {
    if (securityName === constant_1.SECURITY_NAME.all)
        return;
    const token = (0, utils_1.getToken)(request);
    if (!token)
        throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.INVALID_TOKEN);
    if (!securityName)
        return token;
    // an invalid token is left to the route, which answers with its own message
    const tokenInfo = await services_1.TokenService.getInstance()
        .tokenIsValid(token)
        .catch(() => null);
    assertPasswordChangeNotRequired(request, tokenInfo);
    return token;
}
async function isAdminOrHasAccessToAdminApp(request, adminAppName = "") {
    const isAdmin = await checkIfItIsAdmin(request);
    if (isAdmin)
        return true;
    return profileHasAccessToAdminApp(request, adminAppName);
}
async function profileHasAccessToAdminApp(request, adminAppName) {
    if (!adminAppName)
        return false;
    if (!Array.isArray(adminAppName))
        adminAppName = [adminAppName];
    let profileId = await getProfileId(request);
    for (const appName of adminAppName) {
        const appNode = await services_1.UserProfileService.getInstance().profileHasAccessToAdminApp(findNodeBySearchKey_1.searchByName, profileId, appName);
        if (appNode)
            return true;
    }
    return false;
}
async function checkIfItIsAdmin(request) {
    try {
        let profileId = await getProfileId(request);
        return adminProfile_service_1.AdminProfileService.getInstance().adminNode.getId().get() === profileId;
    }
    catch (error) {
        return false;
    }
}
async function getProfileId(request) {
    const tokenInfo = await checkAndGetTokenInfo(request);
    let profileId = tokenInfo.profile?.profileId || tokenInfo.profile?.userProfileBosConfigId || tokenInfo.profile?.appProfileBosConfigId;
    if (!profileId)
        throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.NO_PROFILE_FOUND);
    return profileId;
}
async function checkAndGetTokenInfo(request) {
    // check token validity
    const token = await expressAuthentication(request);
    if (!token)
        throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.INVALID_TOKEN);
    const tokenInstance = services_1.TokenService.getInstance();
    const tokenInfo = await tokenInstance.tokenIsValid(token);
    if (!tokenInfo)
        throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.INVALID_TOKEN);
    return tokenInfo;
}
async function checkIfItIsAuthPlateform(request, operation) {
    const token = /^AuthPlatform ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(request.headers.authorization || "")?.[1];
    if (!token || token.length > 2048)
        return false;
    return services_1.AuthentificationService.getInstance().verifyAuthPlatformRequest(token, operation);
}
async function checkBeforeRedirectToApi(request, securityName, scopes) {
    const tokenInfo = await checkAndGetTokenInfo(request);
    assertPasswordChangeNotRequired(request, tokenInfo);
    // get profile Node
    let profileId = tokenInfo.profile.profileId || tokenInfo.profile.userProfileBosConfigId || tokenInfo.profile.appProfileBosConfigId;
    if (!profileId)
        throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.NO_PROFILE_FOUND);
    let profileNode = (await services_1.AppProfileService.getInstance()._getAppProfileNode(profileId)) || (await services_1.UserProfileService.getInstance()._getUserProfileNode(profileId));
    if (!profileNode)
        throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.NO_PROFILE_FOUND);
    // Check if profile has access to api route
    if (profileNode.info.type.get() === constant_1.APP_PROFILE_TYPE) {
        const apiUrl = request.url;
        const method = request.method;
        const isAuthorized = await (0, utils_1.profileHasAccessToApi)(profileNode, apiUrl, method);
        if (!isAuthorized)
            throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.UNAUTHORIZED);
    }
    request.profileId = profileId;
    return tokenInfo;
}
//# sourceMappingURL=authentication.js.map