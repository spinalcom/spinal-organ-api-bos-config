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

import axios from "axios";
import { SpinalContext, SpinalNode } from "spinal-env-viewer-graph-service";
import { USER_LIST_CONTEXT_TYPE, USER_LIST_CONTEXT_NAME, PTR_LST_TYPE, CONTEXT_TO_ADMIN_USER_RELATION, HTTP_CODES, TOKEN_RELATION_NAME, CONTEXT_TO_USER_RELATION_NAME, USER_TYPES, USER_TO_FAVORITE_APP_RELATION } from "../constant";
import { IUserCredential, IUserToken } from "../interfaces";
import { configServiceInstance } from "./configFile.service";
import { Model } from "spinal-core-connectorjs_type";
import { TokenService } from "./token.service";
import { AuthentificationService } from "./authentification.service";
import { UserProfileService } from "./userProfile.service";
import { AppService } from "./apps.service";
import { searchById } from "../utils/findNodeBySearchKey";
import { _comparePassword, _addUserToContext, _getAuthPlateformInfo, _getUserInfo, _getUserProfileInfo, _hashPassword, getUserInfoByToken } from "../utils/UserAuthUtils";
import { userInfo } from "os";
import { OtherError } from "../security/AuthError";
import { getPasswordPolicyError } from "../security/passwordPolicy";
import { ADMIN_INITIAL_PASSWORD_FILE, ADMIN_USERNAME_FILE, generateAdminUserName, generateInitialAdminPassword, removeInitialAdminPassword, writeAdminUserName, writeInitialAdminPassword } from "../security/initialAdminPassword";

export { ADMIN_INITIAL_PASSWORD_FILE } from "../security/initialAdminPassword";

export const ADMIN_LOCKED_MESSAGE = "Admin account temporarily locked";

export class UserListService {
	private static instance: UserListService;
	public context: SpinalContext | undefined;
	private adminAuthenticationQueues = new Map<string, Promise<void>>();

	private constructor() {}

	public static getInstance(): UserListService {
		if (!this.instance) this.instance = new UserListService();
		return this.instance;
	}

	public async init(): Promise<SpinalContext> {
		this.context = await configServiceInstance.getContext(USER_LIST_CONTEXT_NAME);
		if (!this.context) {
			this.context = await configServiceInstance.addContext(USER_LIST_CONTEXT_NAME, USER_LIST_CONTEXT_TYPE);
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
	public async authenticateUser(user: IUserCredential, browserBinding?: string): Promise<{ code: number; data: string | IUserToken }> {
		if (
			!user ||
			typeof user.userName !== "string" ||
			typeof user.password !== "string" ||
			!user.userName.trim() ||
			!user.password ||
			user.userName.length > 320 ||
			user.password.length > 1024
		) {
			return { code: HTTP_CODES.UNAUTHORIZED, data: "bad username and/or password" };
		}

		const credentials = { userName: user.userName.trim(), password: user.password };
		const adminResponse = await this.authenticateAdmin(credentials, browserBinding);
		if (adminResponse.isAdmin) return adminResponse;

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
	public async getUser(username: string): Promise<SpinalNode | undefined> {
		const users = await this.context!.getChildren([CONTEXT_TO_ADMIN_USER_RELATION, CONTEXT_TO_USER_RELATION_NAME]);
		return users.find((el) => el.info.userName?.get() === username || el.info.userId?.get() === username);
	}

	/**
	 * Retrieves the list of favorite applications for a given user.
	 *
	 * @param userId - The unique identifier of the user whose favorite apps are to be fetched.
	 * @returns A promise that resolves to an array of `SpinalNode` instances representing the user's favorite applications.
	 *          If the user does not exist, an empty array is returned.
	 */
	public async getFavoriteApps(userId: string): Promise<SpinalNode[]> {
		const user = await this.getUser(userId);
		if (!user) return [];
		return user.getChildren(USER_TO_FAVORITE_APP_RELATION);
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
	public async addOneAppToFavorite(userId: string, userProfileId: string, appId: string): Promise<SpinalNode> {
		const hasAccess = await UserProfileService.getInstance().profileHasAccessToApp(searchById, userProfileId, appId);
		if (!hasAccess) throw { code: HTTP_CODES.UNAUTHORIZED, message: "unauthorized" };
		const promises = [this.getUser(userId), AppService.getInstance().getApps(searchById, appId)];

		return Promise.all(promises).then(async ([user, app]) => {
			if (!user) throw { code: HTTP_CODES.BAD_REQUEST, message: `No user found for ${userId}` };
			if (!app) throw { code: HTTP_CODES.BAD_REQUEST, message: `No app found for ${appId}` };
			return user.addChild(app, USER_TO_FAVORITE_APP_RELATION, PTR_LST_TYPE);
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
	public async addFavoriteApp(userId: string, userProfileId: string, appIds: string | string[]): Promise<SpinalNode[]> {
		if (!Array.isArray(appIds)) appIds = [appIds];

		const promises = appIds.map(async (appId) => this.addOneAppToFavorite(userId, userProfileId, appId).catch((error) => {}));

		return Promise.all(promises).then((results) => results.filter((el) => el instanceof SpinalNode) as SpinalNode[]);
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
	public async removeOneAppFromFavorite(userId: string, userProfileId: string, appId: string): Promise<SpinalNode> {
		const hasAccess = await UserProfileService.getInstance().profileHasAccessToApp(searchById, userProfileId, appId);
		if (!hasAccess) throw { code: HTTP_CODES.UNAUTHORIZED, message: "unauthorized" };
		const promises = [this.getUser(userId), AppService.getInstance().getApps(searchById, appId)];

		return Promise.all(promises).then(async ([user, app]) => {
			if (!user) throw { code: HTTP_CODES.BAD_REQUEST, message: `No user found for ${userId}` };
			if (!app) throw { code: HTTP_CODES.BAD_REQUEST, message: `No app found for ${appId}` };

			await user.removeChild(app, USER_TO_FAVORITE_APP_RELATION, PTR_LST_TYPE);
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
	public async removeFavoriteApp(userId: string, userProfileId: string, appIds: string | string[]): Promise<SpinalNode[]> {
		if (!Array.isArray(appIds)) appIds = [appIds];

		const promises = appIds.map(async (appId) => this.removeOneAppFromFavorite(userId, userProfileId, appId).catch((error) => {}));
		return Promise.all(promises).then((results) => results.filter((el) => el instanceof SpinalNode) as SpinalNode[]);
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
	public async createAdminUser(files = { userName: ADMIN_USERNAME_FILE, initialPassword: ADMIN_INITIAL_PASSWORD_FILE }): Promise<SpinalNode | undefined> {
		const admins = await this.context!.getChildren(CONTEXT_TO_ADMIN_USER_RELATION);
		if (admins.length > 0) {
			const names = admins.map((admin) => admin.info.userName.get());
			writeAdminUserName(names, files.userName);
			console.log(`Admin user: ${names.join(", ")} (also in ${files.userName})`);
			return;
		}

		const userName = generateAdminUserName();
		const password = generateInitialAdminPassword();

		const isAdmin = true;
		const userInfoFormatted = { name: userName, userName, type: USER_TYPES.ADMIN, userType: USER_TYPES.ADMIN };
		const element = new Model({ userName, password: await _hashPassword(password) });

		const result = await _addUserToContext(this.context!, userInfoFormatted, element, isAdmin);
		writeAdminUserName(userName, files.userName);
		writeInitialAdminPassword(userName, password, files.initialPassword);
		console.log(`Admin "${userName}" created; its name is in ${files.userName}, its initial password in ${files.initialPassword}`);
		return result;
	}

	/** the other sessions of the administrator end; currentToken is left to the caller, which replaces it */
	public async updateAdminUserPassword(data: { username: string; oldPassword: string; newPassword: string }, currentToken?: string): Promise<any> {
		const userExist = await this.getAdminUser(data.username);
		if (!userExist) throw new OtherError(HTTP_CODES.UNAUTHORIZED, "Admin user not found");

		return this._serializeAdminAuthentication(userExist, async () => {
			const nodeElement = await userExist.getElement(true);
			const check = await this._checkAdminPassword(nodeElement, data.oldPassword);
			if (check === "locked") throw new OtherError(HTTP_CODES.UNAUTHORIZED, ADMIN_LOCKED_MESSAGE);
			if (check === "invalid") throw new OtherError(HTTP_CODES.FORBIDDEN, "Old password does not match");

			const policyError = getPasswordPolicyError(data.newPassword, data.username);
			if (policyError) throw new OtherError(HTTP_CODES.BAD_REQUEST, policyError);
			if (data.newPassword === data.oldPassword) throw new OtherError(HTTP_CODES.BAD_REQUEST, "PASSWORD_REUSED");

			const newPasswordHashed = await _hashPassword(data.newPassword);
			await nodeElement.password.set(newPasswordHashed);
			removeInitialAdminPassword();
			await TokenService.getInstance().revokeUserTokens(userExist, currentToken);
			return { code: HTTP_CODES.OK, data: "Password updated successfully" };
		});
	}

	/**
	 * Retrieves an admin user node by its username.
	 *
	 * @param userName - The username of the admin user to retrieve.
	 * @returns A promise that resolves to the corresponding `SpinalNode` if found, otherwise `undefined`.
	 */
	public async getAdminUser(userName: string): Promise<SpinalNode | undefined> {
		const children = await this.context!.getChildren(CONTEXT_TO_ADMIN_USER_RELATION);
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
	public async authenticateAdmin(user: IUserCredential, browserBinding?: string): Promise<{ code: number; data: any | string; isAdmin: boolean }> {
		const adminNodeFound = await this.getAdminUser(user.userName);

		if (!adminNodeFound) return { code: HTTP_CODES.UNAUTHORIZED, data: "bad username and/or password", isAdmin: false };

		return this._serializeAdminAuthentication(adminNodeFound, async () => {
			const nodeElement = await adminNodeFound.getElement(true);
			const check = await this._checkAdminPassword(nodeElement, user.password);

			if (check === "locked") return { code: HTTP_CODES.UNAUTHORIZED, data: "Admin account temporarily locked", isAdmin: true };
			if (check === "invalid") return { code: HTTP_CODES.UNAUTHORIZED, data: "bad username and/or password", isAdmin: true };

			const tokenpayload = await TokenService.getInstance().generateTokenForAdmin(adminNodeFound, browserBinding);
			return { code: HTTP_CODES.OK, data: tokenpayload, isAdmin: true };
		});
	}

	/**
	 * Compares a password with the admin's one, counting the failures toward the lockout.
	 * Every admin password comparison must go through here (login and password change).
	 * Call it inside _serializeAdminAuthentication.
	 */
	private async _checkAdminPassword(nodeElement: any, password: string): Promise<"ok" | "invalid" | "locked"> {
		const now = Date.now();
		const lockedUntil = this._getModelNumber(nodeElement, "lockedUntil");

		if (lockedUntil > now) return "locked";
		if (lockedUntil > 0) await this._resetAdminLoginFailures(nodeElement);

		const passwordMatch = await _comparePassword(password || "", nodeElement.password.get());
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

	private _getPositiveIntegerEnv(name: string, fallback: number): number {
		const value = Number(process.env[name]);
		return Number.isSafeInteger(value) && value > 0 ? value : fallback;
	}

	private _getModelNumber(model: any, attribute: string): number {
		const value = Number(model[attribute]?.get?.());
		return Number.isFinite(value) && value > 0 ? value : 0;
	}

	private async _setModelNumber(model: any, attribute: string, value: number): Promise<void> {
		if (model[attribute]?.set) await model[attribute].set(value);
		else model.mod_attr(attribute, value);
	}

	private async _resetAdminLoginFailures(model: any): Promise<void> {
		await this._setModelNumber(model, "failedLoginAttempts", 0);
		await this._setModelNumber(model, "lockedUntil", 0);
	}

	private async _serializeAdminAuthentication<T>(adminNode: SpinalNode, callback: () => Promise<T>): Promise<T> {
		const key = adminNode.getId().get();
		const previous = this.adminAuthenticationQueues.get(key) || Promise.resolve();
		let release: () => void;
		const current = new Promise<void>((resolve) => (release = resolve));
		const queued = previous.then(() => current);
		this.adminAuthenticationQueues.set(key, queued);

		await previous;
		try {
			return await callback();
		} finally {
			release!();
			if (this.adminAuthenticationQueues.get(key) === queued) this.adminAuthenticationQueues.delete(key);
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
	public async authenticateUserViaAuthPlateform(credentials: IUserCredential, browserBinding?: string): Promise<{ code: HTTP_CODES; data: any }> {
		const body = browserBinding ? { userName: credentials.userName, password: credentials.password, browserBinding } : credentials;
		return AuthentificationService.getInstance().withPlatformToken(async (credential) => {
			const response = await axios.post(`${credential.urlAdmin}/users/login`, body, {
				headers: { "Content-Type": "application/json", "x-access-token": credential.tokenBosToAdmin },
				timeout: 10_000,
			});
			return { response, credential };
		}, { invalidTokenIsPlatformToken: true }).then(async ({ response, credential }) => {
			if (!response.data || typeof response.data.token !== "string" || !response.data.token || typeof response.data.userId !== "string" || !response.data.userId) {
				return { code: HTTP_CODES.UNAUTHORIZED, data: "bad credential" };
			}

			const payload = await this.getUserDataFormatted(response.data, credential);
			if (!payload?.userInfo || !payload?.profile || Object.keys(payload.profile).length === 0) {
				return { code: HTTP_CODES.UNAUTHORIZED, data: "bad credential" };
			}
			return { code: HTTP_CODES.OK, data: payload };
		})
			.catch((error) => {
				console.warn("Auth platform login or platform token renewal refused:", error?.response?.status, error?.response?.data?.error || error?.message);
				return { code: HTTP_CODES.UNAUTHORIZED, data: "bad credential" };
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
	public async getUserDataFormatted(data: any, adminCredential?: any, useToken: boolean = false) {
		adminCredential = adminCredential || (await _getAuthPlateformInfo());

		data.profile = await _getUserProfileInfo(data.token, adminCredential);
		data.userInfo = await (useToken ? getUserInfoByToken(adminCredential, data.token) : _getUserInfo(data.userId, adminCredential, data.token));

		return data;
	}
}
