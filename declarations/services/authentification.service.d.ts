import { AuthPlatformOperation, IAdminCredential, IBosCredential, IUserCredential, IAppCredential, IUserToken, IOAuth2Credential, IApplicationToken } from "../interfaces";
import axios from "axios";
export declare class AuthentificationService {
    private static instance;
    private platformTokenRenewal?;
    authPlatformIsConnected: boolean;
    private constructor();
    static getInstance(): AuthentificationService;
    init(): Promise<void>;
    consumeCodeUnique(code: string): Promise<any>;
    /** browserBinding: for a user signing in from a browser, the hash of its binding secret */
    authenticate(info: IUserCredential | IAppCredential | IOAuth2Credential, browserBinding?: string): Promise<{
        code: number;
        data: string | IApplicationToken | IUserToken;
    }>;
    /**
     * Changes a platform user's password with the user's own token: the authentication platform
     * only allows it with the user's "self:password:update" scope, never with the BOS server token.
     */
    updateUserPassword(data: {
        username: string;
        newPassword: string;
        oldPassword: string;
    }, userToken: string): Promise<any>;
    /**
     * Registers the client to the admin authentication server.
     *
     * @param urlAdmin - The HTTPS URL of the admin authentication server.
     * @param clientId - The client ID used for registration.
     * @param clientSecret - The client secret used for registration.
     * @returns A promise that resolves to the registered BOS credentials.
     * @throws {Error} If any of the parameters are invalid or if the registration request fails.
     */
    registerToAdmin(urlAdmin: string, clientId: string, clientSecret: string): Promise<IBosCredential>;
    /**
     * Retrieves the BOS to Admin credentials from the configuration context.
     *
     * This method asynchronously obtains the context associated with the
     * `BOS_CREDENTIAL_CONTEXT_NAME` using the `configServiceInstance`. If the context
     * is not found, the method returns `undefined`. Otherwise, it retrieves and returns
     * the credential information from the context.
     *
     * @returns A promise that resolves to an `IBosCredential` object containing the credentials,
     *          or `undefined` if the context is not available.
     */
    getBosToAdminCredential(): Promise<IBosCredential | undefined>;
    private _publicBosCredential;
    private _platformSecretUrl;
    /** The arguments of a POST that carries a client secret: over HTTP, it never leaves this machine. */
    private _platformSecretRequest;
    private _encryptClientSecret;
    private _readPlatformClientSecret;
    savePlatformClientSecret(clientSecret: string): Promise<IBosCredential>;
    withPlatformToken<T>(request: (credential: IBosCredential & {
        urlAdmin: string;
    }) => Promise<T>, { invalidTokenIsPlatformToken }?: {
        invalidTokenIsPlatformToken?: boolean;
    }): Promise<T>;
    verifyAuthPlatformRequest(token: string, operation: AuthPlatformOperation): Promise<boolean>;
    /**
     * Deletes the BOS and admin credential contexts from the configuration graph.
     *
     * This method attempts to retrieve and remove the BOS credential context and the admin credential context
     * from the configuration graph. If the BOS credential context exists, it is removed. If the admin credential
     * context exists, it is removed as well.
     *
     * @returns An object indicating that the credentials have been removed.
     * @async
     */
    disconnectBosFromAuth(): Promise<{
        removed: boolean;
    }>;
    /**
     * Updates the BOS token in the authentication platform.
     * @returns A promise that resolves to the updated token data.
     * @memberof AuthentificationService
     */
    updateBosTokenInAuthPlatform(rejectedToken?: string): Promise<{
        token: string;
        code: number;
    }>;
    private _renewBosToken;
    private _requestPlatformToken;
    /**
     * Saves or edits PAM credentials in the graph.
     *
     * @private
     * @param {*} bosCredential
     * @return {*}  {Promise<IPamCredential>}
     * @memberof AuthentificationService
     */
    private _saveOrEditBosCredentials;
    /**
     * Creates a persistent BOS identifier for platform synchronization.
     * The generated credentials are then saved or updated using the `editAdminCredential` method.
     *
     * @returns A promise that resolves to the newly created admin credential object.
     */
    createAdminCredential(): Promise<IAdminCredential>;
    editAdminCredential(admin: IAdminCredential): Promise<IAdminCredential>;
    /**
     * Retrieves the admin credentials from the configuration context.
     *
     * @returns A promise that resolves to the admin credentials (`IAdminCredential`) if the context exists,
     *          or `undefined` if the context is not found.
     *
     * @throws This method does not throw, but may return `undefined` if the admin credential context is missing.
     */
    getAdminCredential(): Promise<IAdminCredential | undefined>;
    /**
     * Sends data to the admin endpoint for registration or update.
     *
     * This method retrieves the necessary credentials and constructs the request body
     * before sending a PUT request to the admin's registration endpoint.
     *
     * @param update - If `true`, updates the admin data; if `false`, registers a new admin.
     * @returns A promise resolving to the Axios response of the PUT request.
     * @throws Error if no admin is registered.
     */
    sendBosInfoToAuth(): Promise<axios.AxiosResponse<any, string, {}, any>>;
    /**
     * Retrieves the admin credentials if they exist, or optionally creates them if they do not.
     *
     * @param createIfNotExist - If `true`, creates the admin credentials if they do not already exist. Defaults to `false`.
     * @returns A promise that resolves to the admin credentials (`IAdminCredential`) or `undefined` if they do not exist.
     */
    private _getOrCreateAdminCredential;
    /**
     * Asynchronously retrieves and formats JSON data required for authentication.
     *
     * @returns {Promise<IJsonData>} A promise that resolves to an object containing:
     * - `userProfileList`: The formatted list of user profiles.
     * - `appProfileList`: The formatted list of application profiles.
     * - `organList`: An empty array (reserved for future use).
     *
     * @remarks
     * The method currently does not include the application list (`appList`),
     * but this can be enabled by uncommenting the relevant line.
     */
    private getJsonData;
    private _getRequestBody;
    private _formatUserProfiles;
    private _formatAppProfiles;
    private _getOrCreateContext;
    private _formatInfo;
}
