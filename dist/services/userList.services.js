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
exports.UserListService = exports.ADMIN_LOCKED_MESSAGE = exports.ADMIN_INITIAL_PASSWORD_FILE = void 0;
const axios_1 = __importDefault(require("axios"));
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const constant_1 = require("../constant");
const configFile_service_1 = require("./configFile.service");
const spinal_core_connectorjs_type_1 = require("spinal-core-connectorjs_type");
const token_service_1 = require("./token.service");
const authentification_service_1 = require("./authentification.service");
const userProfile_service_1 = require("./userProfile.service");
const apps_service_1 = require("./apps.service");
const findNodeBySearchKey_1 = require("../utils/findNodeBySearchKey");
const UserAuthUtils_1 = require("../utils/UserAuthUtils");
const AuthError_1 = require("../security/AuthError");
const passwordPolicy_1 = require("../security/passwordPolicy");
const initialAdminPassword_1 = require("../security/initialAdminPassword");
var initialAdminPassword_2 = require("../security/initialAdminPassword");
Object.defineProperty(exports, "ADMIN_INITIAL_PASSWORD_FILE", { enumerable: true, get: function () { return initialAdminPassword_2.ADMIN_INITIAL_PASSWORD_FILE; } });
exports.ADMIN_LOCKED_MESSAGE = "Admin account temporarily locked";
class UserListService {
    static instance;
    context;
    adminAuthenticationQueues = new Map();
    constructor() { }
    static getInstance() {
        if (!this.instance)
            this.instance = new UserListService();
        return this.instance;
    }
    async init() {
        this.context = await configFile_service_1.configServiceInstance.getContext(constant_1.USER_LIST_CONTEXT_NAME);
        if (!this.context) {
            this.context = await configFile_service_1.configServiceInstance.addContext(constant_1.USER_LIST_CONTEXT_NAME, constant_1.USER_LIST_CONTEXT_TYPE);
        }
        // const info = { name: "admin", userName: "admin", password: this._generateString(15), };
        await this.createAdminUser();
        return this.context;
    }
    /**
     * Authenticates a user using admin credentials.
     * If authentication is successful, adds the user to the context and stores the token.
     * Removes password from user info before returning.
     * @param user - User credentials (username and password)
     * @returns An object with code and data (token or error message)
     */
    async authenticateUser(user, browserBinding) {
        if (!user ||
            typeof user.userName !== "string" ||
            typeof user.password !== "string" ||
            !user.userName.trim() ||
            !user.password ||
            user.userName.length > 320 ||
            user.password.length > 1024) {
            return { code: constant_1.HTTP_CODES.UNAUTHORIZED, data: "bad username and/or password" };
        }
        const credentials = { userName: user.userName.trim(), password: user.password };
        const adminResponse = await this.authenticateAdmin(credentials, browserBinding);
        if (adminResponse.isAdmin)
            return adminResponse;
        return this.authenticateUserViaAuthPlateform(credentials, browserBinding);
    }
    /**
     * Retrieves a user node from the context by matching the provided username.
     *
     * This method searches through the children of the context node using the specified
     * relations (`CONTEXT_TO_ADMIN_USER_RELATION` and `CONTEXT_TO_USER_RELATION_NAME`).
     * It returns the first user node whose `userName` or `userId` matches the given username.
     *
     * @param username - The username or user ID to search for.
     * @returns A promise that resolves to the matching `SpinalNode`, or `undefined` if no match is found.
     */
    async getUser(username) {
        const users = await this.context.getChildren([constant_1.CONTEXT_TO_ADMIN_USER_RELATION, constant_1.CONTEXT_TO_USER_RELATION_NAME]);
        return users.find((el) => el.info.userName?.get() === username || el.info.userId?.get() === username);
    }
    /**
     * Retrieves the list of favorite applications for a given user.
     *
     * @param userId - The unique identifier of the user whose favorite apps are to be fetched.
     * @returns A promise that resolves to an array of `SpinalNode` instances representing the user's favorite applications.
     *          If the user does not exist, an empty array is returned.
     */
    async getFavoriteApps(userId) {
        const user = await this.getUser(userId);
        if (!user)
            return [];
        return user.getChildren(constant_1.USER_TO_FAVORITE_APP_RELATION);
    }
    /**
     * Adds a single application to the user's list of favorite applications.
     *
     * Checks if the user's profile has access to the specified app before adding.
     * Throws an error if the user or app is not found, or if access is unauthorized.
     *
     * @param userId - The unique identifier of the user.
     * @param userProfileId - The unique identifier of the user's profile.
     * @param appId - The unique identifier of the application to add as favorite.
     * @returns A promise that resolves to the added `SpinalNode` representing the app.
     */
    async addOneAppToFavorite(userId, userProfileId, appId) {
        const hasAccess = await userProfile_service_1.UserProfileService.getInstance().profileHasAccessToApp(findNodeBySearchKey_1.searchById, userProfileId, appId);
        if (!hasAccess)
            throw { code: constant_1.HTTP_CODES.UNAUTHORIZED, message: "unauthorized" };
        const promises = [this.getUser(userId), apps_service_1.AppService.getInstance().getApps(findNodeBySearchKey_1.searchById, appId)];
        return Promise.all(promises).then(async ([user, app]) => {
            if (!user)
                throw { code: constant_1.HTTP_CODES.BAD_REQUEST, message: `No user found for ${userId}` };
            if (!app)
                throw { code: constant_1.HTTP_CODES.BAD_REQUEST, message: `No app found for ${appId}` };
            return user.addChild(app, constant_1.USER_TO_FAVORITE_APP_RELATION, constant_1.PTR_LST_TYPE);
        });
    }
    /**
     * Adds one or more applications to the user's list of favorite applications.
     *
     * Iterates over the provided app IDs and attempts to add each as a favorite for the user.
     * If an app cannot be added (e.g., due to lack of access or not found), it is silently skipped.
     *
     * @param userId - The unique identifier of the user.
     * @param userProfileId - The unique identifier of the user's profile.
     * @param appIds - A single app ID or an array of app IDs to add as favorites.
     * @returns A promise that resolves to an array of successfully added `SpinalNode` instances.
     */
    async addFavoriteApp(userId, userProfileId, appIds) {
        if (!Array.isArray(appIds))
            appIds = [appIds];
        const promises = appIds.map(async (appId) => this.addOneAppToFavorite(userId, userProfileId, appId).catch((error) => { }));
        return Promise.all(promises).then((results) => results.filter((el) => el instanceof spinal_env_viewer_graph_service_1.SpinalNode));
    }
    /**
     * Removes a single application from the user's list of favorite applications.
     *
     * Checks if the user's profile has access to the specified app before removing.
     * Throws an error if the user or app is not found, or if access is unauthorized.
     *
     * @param userId - The unique identifier of the user.
     * @param userProfileId - The unique identifier of the user's profile.
     * @param appId - The unique identifier of the application to remove from favorites.
     * @returns A promise that resolves to the removed `SpinalNode` representing the app.
     */
    async removeOneAppFromFavorite(userId, userProfileId, appId) {
        const hasAccess = await userProfile_service_1.UserProfileService.getInstance().profileHasAccessToApp(findNodeBySearchKey_1.searchById, userProfileId, appId);
        if (!hasAccess)
            throw { code: constant_1.HTTP_CODES.UNAUTHORIZED, message: "unauthorized" };
        const promises = [this.getUser(userId), apps_service_1.AppService.getInstance().getApps(findNodeBySearchKey_1.searchById, appId)];
        return Promise.all(promises).then(async ([user, app]) => {
            if (!user)
                throw { code: constant_1.HTTP_CODES.BAD_REQUEST, message: `No user found for ${userId}` };
            if (!app)
                throw { code: constant_1.HTTP_CODES.BAD_REQUEST, message: `No app found for ${appId}` };
            await user.removeChild(app, constant_1.USER_TO_FAVORITE_APP_RELATION, constant_1.PTR_LST_TYPE);
            return app;
        });
    }
    /**
     * Removes one or more applications from the user's list of favorite applications.
     *
     * Iterates over the provided app IDs and attempts to remove each from the user's favorites.
     * If an app cannot be removed (e.g., due to lack of access or not found), it is silently skipped.
     *
     * @param userId - The unique identifier of the user.
     * @param userProfileId - The unique identifier of the user's profile.
     * @param appIds - A single app ID or an array of app IDs to remove from favorites.
     * @returns A promise that resolves to an array of successfully removed `SpinalNode` instances.
     */
    async removeFavoriteApp(userId, userProfileId, appIds) {
        if (!Array.isArray(appIds))
            appIds = [appIds];
        const promises = appIds.map(async (appId) => this.removeOneAppFromFavorite(userId, userProfileId, appId).catch((error) => { }));
        return Promise.all(promises).then((results) => results.filter((el) => el instanceof spinal_env_viewer_graph_service_1.SpinalNode));
    }
    /////////////////////////////////////////////
    //                  ADMIN                  //
    /////////////////////////////////////////////
    /**
     * Creates the admin user if none exists yet, named `admin-` and a random suffix.
     *
     * Its name is written to ADMIN_USERNAME_FILE and logged at each start, so it can always be
     * found again; an existing admin (such as the former `admin`) is kept.
     *
     * A cryptographically random password is generated and written once, readable by the
     * owner only, to ADMIN_INITIAL_PASSWORD_FILE. The file is deleted when the password changes.
     * Passwords are never logged.
     *
     * @returns A promise that resolves to the created SpinalNode, or undefined if the user already exists.
     */
    async createAdminUser(files = { userName: initialAdminPassword_1.ADMIN_USERNAME_FILE, initialPassword: initialAdminPassword_1.ADMIN_INITIAL_PASSWORD_FILE }) {
        const admins = await this.context.getChildren(constant_1.CONTEXT_TO_ADMIN_USER_RELATION);
        if (admins.length > 0) {
            const names = admins.map((admin) => admin.info.userName.get());
            (0, initialAdminPassword_1.writeAdminUserName)(names, files.userName);
            console.log(`Admin user: ${names.join(", ")} (also in ${files.userName})`);
            return;
        }
        const userName = (0, initialAdminPassword_1.generateAdminUserName)();
        const password = (0, initialAdminPassword_1.generateInitialAdminPassword)();
        const isAdmin = true;
        const userInfoFormatted = { name: userName, userName, type: constant_1.USER_TYPES.ADMIN, userType: constant_1.USER_TYPES.ADMIN };
        const element = new spinal_core_connectorjs_type_1.Model({ userName, password: await (0, UserAuthUtils_1._hashPassword)(password) });
        const result = await (0, UserAuthUtils_1._addUserToContext)(this.context, userInfoFormatted, element, isAdmin);
        (0, initialAdminPassword_1.writeAdminUserName)(userName, files.userName);
        (0, initialAdminPassword_1.writeInitialAdminPassword)(userName, password, files.initialPassword);
        console.log(`Admin "${userName}" created; its name is in ${files.userName}, its initial password in ${files.initialPassword}`);
        return result;
    }
    /** the other sessions of the administrator end; currentToken is left to the caller, which replaces it */
    async updateAdminUserPassword(data, currentToken) {
        const userExist = await this.getAdminUser(data.username);
        if (!userExist)
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.UNAUTHORIZED, "Admin user not found");
        return this._serializeAdminAuthentication(userExist, async () => {
            const nodeElement = await userExist.getElement(true);
            const check = await this._checkAdminPassword(nodeElement, data.oldPassword);
            if (check === "locked")
                throw new AuthError_1.OtherError(constant_1.HTTP_CODES.UNAUTHORIZED, exports.ADMIN_LOCKED_MESSAGE);
            if (check === "invalid")
                throw new AuthError_1.OtherError(constant_1.HTTP_CODES.FORBIDDEN, "Old password does not match");
            const policyError = (0, passwordPolicy_1.getPasswordPolicyError)(data.newPassword, data.username);
            if (policyError)
                throw new AuthError_1.OtherError(constant_1.HTTP_CODES.BAD_REQUEST, policyError);
            if (data.newPassword === data.oldPassword)
                throw new AuthError_1.OtherError(constant_1.HTTP_CODES.BAD_REQUEST, "PASSWORD_REUSED");
            const newPasswordHashed = await (0, UserAuthUtils_1._hashPassword)(data.newPassword);
            await nodeElement.password.set(newPasswordHashed);
            (0, initialAdminPassword_1.removeInitialAdminPassword)();
            await token_service_1.TokenService.getInstance().revokeUserTokens(userExist, currentToken);
            return { code: constant_1.HTTP_CODES.OK, data: "Password updated successfully" };
        });
    }
    /**
     * Retrieves an admin user node by its username.
     *
     * @param userName - The username of the admin user to retrieve.
     * @returns A promise that resolves to the corresponding `SpinalNode` if found, otherwise `undefined`.
     */
    async getAdminUser(userName) {
        const children = await this.context.getChildren(constant_1.CONTEXT_TO_ADMIN_USER_RELATION);
        return children.find((el) => el.info.userName.get() === userName);
    }
    /**
     * Authenticates an admin user by verifying the provided credentials.
     *
     * Checks if the admin user exists and if the password matches.
     * If authentication is successful, returns a payload with user data and token.
     * Otherwise, returns an unauthorized error.
     *
     * @param user - The admin user's credentials (username and password).
     * @returns An object containing the HTTP code and either the user data or an error message.
     */
    async authenticateAdmin(user, browserBinding) {
        const adminNodeFound = await this.getAdminUser(user.userName);
        if (!adminNodeFound)
            return { code: constant_1.HTTP_CODES.UNAUTHORIZED, data: "bad username and/or password", isAdmin: false };
        return this._serializeAdminAuthentication(adminNodeFound, async () => {
            const nodeElement = await adminNodeFound.getElement(true);
            const check = await this._checkAdminPassword(nodeElement, user.password);
            if (check === "locked")
                return { code: constant_1.HTTP_CODES.UNAUTHORIZED, data: "Admin account temporarily locked", isAdmin: true };
            if (check === "invalid")
                return { code: constant_1.HTTP_CODES.UNAUTHORIZED, data: "bad username and/or password", isAdmin: true };
            const tokenpayload = await token_service_1.TokenService.getInstance().generateTokenForAdmin(adminNodeFound, browserBinding);
            return { code: constant_1.HTTP_CODES.OK, data: tokenpayload, isAdmin: true };
        });
    }
    /**
     * Compares a password with the admin's one, counting the failures toward the lockout.
     * Every admin password comparison must go through here (login and password change).
     * Call it inside _serializeAdminAuthentication.
     */
    async _checkAdminPassword(nodeElement, password) {
        const now = Date.now();
        const lockedUntil = this._getModelNumber(nodeElement, "lockedUntil");
        if (lockedUntil > now)
            return "locked";
        if (lockedUntil > 0)
            await this._resetAdminLoginFailures(nodeElement);
        const passwordMatch = await (0, UserAuthUtils_1._comparePassword)(password || "", nodeElement.password.get());
        if (passwordMatch) {
            await this._resetAdminLoginFailures(nodeElement);
            return "ok";
        }
        const failedAttempts = this._getModelNumber(nodeElement, "failedLoginAttempts") + 1;
        const maxAttempts = this._getPositiveIntegerEnv("ADMIN_LOGIN_MAX_ATTEMPTS", 5);
        await this._setModelNumber(nodeElement, "failedLoginAttempts", failedAttempts);
        if (failedAttempts >= maxAttempts) {
            const lockoutMs = this._getPositiveIntegerEnv("ADMIN_LOGIN_LOCKOUT_MS", 15 * 60 * 1000);
            await this._setModelNumber(nodeElement, "lockedUntil", now + lockoutMs);
            return "locked";
        }
        return "invalid";
    }
    _getPositiveIntegerEnv(name, fallback) {
        const value = Number(process.env[name]);
        return Number.isSafeInteger(value) && value > 0 ? value : fallback;
    }
    _getModelNumber(model, attribute) {
        const value = Number(model[attribute]?.get?.());
        return Number.isFinite(value) && value > 0 ? value : 0;
    }
    async _setModelNumber(model, attribute, value) {
        if (model[attribute]?.set)
            await model[attribute].set(value);
        else
            model.mod_attr(attribute, value);
    }
    async _resetAdminLoginFailures(model) {
        await this._setModelNumber(model, "failedLoginAttempts", 0);
        await this._setModelNumber(model, "lockedUntil", 0);
    }
    async _serializeAdminAuthentication(adminNode, callback) {
        const key = adminNode.getId().get();
        const previous = this.adminAuthenticationQueues.get(key) || Promise.resolve();
        let release;
        const current = new Promise((resolve) => (release = resolve));
        const queued = previous.then(() => current);
        this.adminAuthenticationQueues.set(key, queued);
        await previous;
        try {
            return await callback();
        }
        finally {
            release();
            if (this.adminAuthenticationQueues.get(key) === queued)
                this.adminAuthenticationQueues.delete(key);
        }
    }
    /**
     * Authenticates a user via the external authentication platform.
     *
     * Sends a login request to the external platform using the provided credentials.
     * On success, formats and returns the user data; on failure, returns an unauthorized error.
     *
     * @param credentials - The user's login credentials.
     * @returns A promise resolving to an object with HTTP code and user data or error message.
     */
    /** browserBinding: the hash of the binding secret of the browser the session opens for; Auth puts it in the token */
    async authenticateUserViaAuthPlateform(credentials, browserBinding) {
        const body = browserBinding ? { userName: credentials.userName, password: credentials.password, browserBinding } : credentials;
        return authentification_service_1.AuthentificationService.getInstance().withPlatformToken(async (credential) => {
            const response = await axios_1.default.post(`${credential.urlAdmin}/users/login`, body, {
                headers: { "Content-Type": "application/json", "x-access-token": credential.tokenBosToAdmin },
                timeout: 10_000,
            });
            return { response, credential };
        }, { invalidTokenIsPlatformToken: true }).then(async ({ response, credential }) => {
            if (!response.data || typeof response.data.token !== "string" || !response.data.token || typeof response.data.userId !== "string" || !response.data.userId) {
                return { code: constant_1.HTTP_CODES.UNAUTHORIZED, data: "bad credential" };
            }
            const payload = await this.getUserDataFormatted(response.data, credential);
            if (!payload?.userInfo || !payload?.profile || Object.keys(payload.profile).length === 0) {
                return { code: constant_1.HTTP_CODES.UNAUTHORIZED, data: "bad credential" };
            }
            return { code: constant_1.HTTP_CODES.OK, data: payload };
        })
            .catch((error) => {
            console.warn("Auth platform login or platform token renewal refused:", error?.response?.status, error?.response?.data?.error || error?.message);
            return { code: constant_1.HTTP_CODES.UNAUTHORIZED, data: "bad credential" };
        });
    }
    /**
     * Retrieves and formats user data by enriching the provided data object with user profile and user information.
     *
     * @param data - The initial user data object, expected to contain at least a `token` and `userId` property.
     * @param adminCredential - (Optional) Administrative credentials to use for fetching user information. If not provided, credentials are obtained internally.
     * @returns A promise that resolves to the enriched user data object, including `profile` and `userInfo` properties.
     */
    /**
     * Retrieves user data and formats it by adding profile and user info.
     * @param data - The user data to format.
     * @param adminCredential - Optional admin credentials for fetching user info.
     * @param useToken - Whether to use the token for fetching user info.
     * @returns A promise resolving to the formatted user data.
     */
    async getUserDataFormatted(data, adminCredential, useToken = false) {
        adminCredential = adminCredential || (await (0, UserAuthUtils_1._getAuthPlateformInfo)());
        data.profile = await (0, UserAuthUtils_1._getUserProfileInfo)(data.token, adminCredential);
        data.userInfo = await (useToken ? (0, UserAuthUtils_1.getUserInfoByToken)(adminCredential, data.token) : (0, UserAuthUtils_1._getUserInfo)(data.userId, adminCredential, data.token));
        return data;
    }
}
exports.UserListService = UserListService;
//# sourceMappingURL=userList.services.js.map