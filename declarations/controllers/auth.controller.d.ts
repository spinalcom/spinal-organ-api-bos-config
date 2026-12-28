import express = require("express");
import { HTTP_CODES } from "../constant";
import { Controller } from "tsoa";
import { IAdmin, IAdminCredential, IAppCredential, IApplicationToken, IOAuth2Credential, IBosCredential, IUserCredential, IUserToken } from "../interfaces";
export declare class AuthController extends Controller {
    constructor();
    createSession(req: express.Request, credential: IUserCredential): Promise<any>;
    getSession(req: express.Request): Promise<any>;
    closeSession(req: express.Request): Promise<{
        message: string;
    }>;
    authenticate(req: express.Request, credential: IUserCredential | IAppCredential | IOAuth2Credential): Promise<string | IApplicationToken | IUserToken | {
        message: string;
    }>;
    consumeCodeUnique(req: express.Request, data: {
        code: string;
    }): Promise<string | IApplicationToken | IUserToken | {
        message: string;
    }>;
    registerToAdmin(req: express.Request, data: IAdmin): Promise<IBosCredential | {
        message: string;
    }>;
    savePlatformClientSecret(req: express.Request, data: {
        clientSecret: string;
    }): Promise<IBosCredential | {
        message: string;
    }>;
    updateBosTokenInAuthPlatform(req: express.Request): Promise<{
        token: string;
        code: number;
    } | {
        message: string;
    }>;
    getBosToAdminCredential(req: express.Request): Promise<IBosCredential | {
        message: string;
    }>;
    deleteAdmin(req: express.Request): Promise<{
        message: string;
    }>;
    getAdminCredential(req: express.Request): Promise<IAdminCredential | {
        message: string;
    }>;
    syncDataToAdmin(req: express.Request): Promise<{
        message: string;
    }>;
    /** The authentication platform names the tokens it has just revoked, by SHA-256 fingerprint. */
    receiveRevokedTokens(req: express.Request, data: {
        hashes: string[];
    }): Promise<{
        message: string;
    }>;
    getAuthCookieName(req: express.Request): Promise<{
        name: string;
        clientUrl: string;
    } | {
        message: string;
    }>;
    updateUserPassword(req: express.Request, data: {
        username: string;
        newPassword: string;
        oldPassword: string;
    }): Promise<any>;
    /**
     * Logs the user in again with its new password. A browser gets the new token in the
     * session cookie only; a non-browser client using a token gets it in the response.
     */
    private _openSessionAfterPasswordChange;
    tokenIsValid(req: express.Request, data: {
        token: string;
        binding?: string;
    }): Promise<{
        code: HTTP_CODES;
        data: IUserToken | IApplicationToken;
        message?: undefined;
    } | {
        code: HTTP_CODES;
        message: string;
        data?: undefined;
    }>;
    revokeToken(req: express.Request): Promise<{
        message: string;
    }>;
}
/**
 * Status and message sent to the client when a password change fails: the real cause
 * (wrong old password, lockout, password policy...) instead of a generic "invalid token".
 */
export declare function passwordChangeError(error: any): {
    status: number;
    message: string;
};
declare const _default: AuthController;
export default _default;
