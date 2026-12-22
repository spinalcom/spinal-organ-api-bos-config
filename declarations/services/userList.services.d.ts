import { SpinalContext, SpinalNode } from "spinal-env-viewer-graph-service";
import { HTTP_CODES } from "../constant";
import { IUserCredential, IUserToken } from "../interfaces";
export { ADMIN_INITIAL_PASSWORD_FILE } from "../security/initialAdminPassword";
export declare const ADMIN_LOCKED_MESSAGE = "Admin account temporarily locked";
export declare class UserListService {
    private static instance;
    context: SpinalContext | undefined;
    private adminAuthenticationQueues;
    private constructor();
    static getInstance(): UserListService;
    init(): Promise<SpinalContext>;
    /**
     * Authenticates a user using admin credentials.
     * If authentication is successful, adds the user to the context and stores the token.
     * Removes password from user info before returning.
     * @param user - User credentials (username and password)
     * @returns An object with code and data (token or error message)
     */
    authenticateUser(user: IUserCredential, browserBinding?: string): Promise<{
        code: number;
        data: string | IUserToken;
    }>;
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
    getUser(username: string): Promise<SpinalNode | undefined>;
    /**
     * Retrieves the list of favorite applications for a given user.
     *
     * @param userId - The unique identifier of the user whose favorite apps are to be fetched.
     * @returns A promise that resolves to an array of `SpinalNode` instances representing the user's favorite applications.
     *          If the user does not exist, an empty array is returned.
     */
    getFavoriteApps(userId: string): Promise<SpinalNode[]>;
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
    addOneAppToFavorite(userId: string, userProfileId: string, appId: string): Promise<SpinalNode>;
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
    addFavoriteApp(userId: string, userProfileId: string, appIds: string | string[]): Promise<SpinalNode[]>;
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
    removeOneAppFromFavorite(userId: string, userProfileId: string, appId: string): Promise<SpinalNode>;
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
    removeFavoriteApp(userId: string, userProfileId: string, appIds: string | string[]): Promise<SpinalNode[]>;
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
    createAdminUser(files?: {
        userName: string;
        initialPassword: string;
    }): Promise<SpinalNode | undefined>;
    /** the other sessions of the administrator end; currentToken is left to the caller, which replaces it */
    updateAdminUserPassword(data: {
        username: string;
        oldPassword: string;
        newPassword: string;
    }, currentToken?: string): Promise<any>;
    /**
     * Retrieves an admin user node by its username.
     *
     * @param userName - The username of the admin user to retrieve.
     * @returns A promise that resolves to the corresponding `SpinalNode` if found, otherwise `undefined`.
     */
    getAdminUser(userName: string): Promise<SpinalNode | undefined>;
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
    authenticateAdmin(user: IUserCredential, browserBinding?: string): Promise<{
        code: number;
        data: any | string;
        isAdmin: boolean;
    }>;
    /**
     * Compares a password with the admin's one, counting the failures toward the lockout.
     * Every admin password comparison must go through here (login and password change).
     * Call it inside _serializeAdminAuthentication.
     */
    private _checkAdminPassword;
    private _getPositiveIntegerEnv;
    private _getModelNumber;
    private _setModelNumber;
    private _resetAdminLoginFailures;
    private _serializeAdminAuthentication;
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
    authenticateUserViaAuthPlateform(credentials: IUserCredential, browserBinding?: string): Promise<{
        code: HTTP_CODES;
        data: any;
    }>;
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
    getUserDataFormatted(data: any, adminCredential?: any, useToken?: boolean): Promise<any>;
}
