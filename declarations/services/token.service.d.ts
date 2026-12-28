import { SpinalContext, SpinalNode } from "spinal-env-viewer-graph-service";
import { IApplicationToken, IUserToken } from "../interfaces";
export declare const DEFAULT_ADMIN_TOKEN_TTL_MINUTES: number;
export declare const MAX_ADMIN_TOKEN_TTL_MINUTES: number;
export declare function getAdminTokenTtlMinutes(value?: string): number;
export declare class TokenService {
    private static instance;
    context: SpinalContext | undefined;
    private TOKEN_CACHED_KEYS;
    private legacySigningKey?;
    private constructor();
    static getInstance(): TokenService;
    init(): Promise<SpinalContext>;
    /**
     * Purge invalid tokens from the context.
     *
     * @return {*}  {(Promise<(IUserToken | IApplicationToken)[]>)}
     * @memberof TokenService
     */
    purgeToken(): Promise<(IUserToken | IApplicationToken)[]>;
    /**
     * Create a token for a user and add it to the context.
     *
     * @param {SpinalNode} userNode
     * @param {string} token
     * @param {*} payload
     * @return {*}  {Promise<any>}
     * @memberof TokenService
     */
    createToken(userNode: SpinalNode, payload: any, isAdmin?: boolean): Promise<any>;
    private getTokenSigningKey;
    private _migrateLegacySigningKey;
    private _generateToken;
    /**
     * Generate a token for admin a user.
     *
     * @param {SpinalNode} userNode
     * @param {string} [secret]
     * @param {(number | string)} [durationInMin]
     * @return {*}  {Promise<any>}
     * @memberof TokenService
     */
    generateTokenForAdmin(userNode: SpinalNode, browserBinding?: string): Promise<any>;
    /**
     * link a token to a context.
     *
     * @param {string} token
     * @param {*} data
     * @return {*}  {Promise<SpinalNode>}
     * @memberof TokenService
     */
    addTokenToContext(token: string, data: any): Promise<SpinalNode>;
    /**
     * Get a token node by its name.
     *
     * @param {string} token
     * @return {*}  {Promise<SpinalNode>}
     * @memberof TokenService
     */
    getTokenNode(token: string): Promise<SpinalNode>;
    /**
     * remove a token.
     *
     * @param {(SpinalNode | string)} token
     * @return {*}  {Promise<boolean>}
     * @memberof TokenService
     */
    deleteToken(token: SpinalNode | string): Promise<boolean>;
    /** deletes the tokens of a user of this API (the local administrator), except keptToken */
    revokeUserTokens(userNode: SpinalNode, keptToken?: string): Promise<void>;
    /**
     * Check if a token is valid.
     *
     * @param {string} token
     * @param {boolean} [deleteIfExpired=false]
     * @return {*}  {(Promise<IUserToken | IApplicationToken>)}
     * @memberof TokenService
     */
    tokenIsValid(token: string, deleteIfExpired?: boolean): Promise<IUserToken | IApplicationToken>;
    /**
     * Get the profile ID associated with a token.
     *
     * @param {string} token
     * @return {*}  {Promise<string>}
     * @memberof TokenService
     */
    getProfileIdByToken(token: string): Promise<string | undefined>;
    private verifyFromCache;
    /**
     * Verify a token in the authentication platform.
     *
     * @param {string} token - The JWT token to verify.
     * @param {"user" | "app"} [actor="user"] - The actor type, either "user" or "app".
     * @return {*}  {Promise<any>} - Resolves with the verification result.
     * @memberof TokenService
     */
    verifyTokenInAuthPlatform(token: string, actor?: "user" | "app" | "code"): Promise<any>;
    /**
     * Verify a token using the admin secret key.
     *
     * @param {string} token - The JWT token to verify.
     * @return {*}  {Promise<any>} - Resolves with the decoded token if valid, rejects if invalid.
     * @memberof TokenService
     */
    verifyTokenForAdmin(token: string, ignoreExpiration?: boolean): Promise<any>;
    /** the token is revoked: the cache cannot answer for it any more */
    invalidateTokenCache(token: string): Promise<void>;
    revokeToken(token: string): Promise<boolean>;
    revokeTokenInAuthPlatform(token: string): Promise<boolean>;
    /**
     * Check if the token is an application token.
     *
     * @param {*} tokenInfo
     * @return {*}  {boolean}
     * @memberof TokenService
     */
    isAppToken(tokenInfo: any): boolean;
    /**
     * Check if the token is an user token.
     *
     * @param {*} tokenInfo
     * @return {*}  {boolean}
     * @memberof TokenService
     */
    isUserToken(tokenInfo: any): boolean;
    private _getAllTokens;
    private _scheduleTokenPurge;
    private _generateTokenCachedKey;
    addTokenToCache(key: string, tokenData: any): void;
    getTokenFromCache(key: string): any;
    deleteTokenFromCache(key: string): void;
}
