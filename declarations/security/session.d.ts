import * as express from "express";
export declare const AUTH_COOKIE_NAME: string;
export declare const DOCS_AUTH_COOKIE_NAME = "bos_docs_token";
/** every value sent under this name, oldest first (the browser orders same-path cookies by creation) */
export declare function readCookies(req: express.Request, name: string): string[];
/**
 * The newest value of the cookie. The same name can be sent twice, after AUTH_COOKIE_DOMAIN
 * changed: the cookie of the former setting (oldest, sent first) must not hide the current one.
 */
export declare function readCookie(req: express.Request, name: string): string | undefined;
export declare function getSessionToken(req: express.Request): string | undefined;
export declare function getBrowserAuthToken(req: express.Request): string | undefined;
export declare function setSessionCookie(req: express.Request, res: express.Response, token: string, expiresAt?: number): void;
export declare function clearSessionCookie(req: express.Request, res: express.Response): void;
/** a session cookie sent twice (former and current AUTH_COOKIE_DOMAIN): the former one is removed */
export declare function removeDuplicateSessionCookie(req: express.Request, res: express.Response, next: express.NextFunction): void;
export declare function allowedBrowserOrigins(): string[];
export declare function isAllowedBrowserOrigin(origin: string | undefined): boolean;
export declare function sessionCsrfProtection(req: express.Request, res: express.Response, next: express.NextFunction): void;
