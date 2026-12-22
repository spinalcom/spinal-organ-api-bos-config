import * as express from "express";
export declare const AUTH_COOKIE_NAME: string;
export declare const DOCS_AUTH_COOKIE_NAME = "bos_docs_token";
/**
 * A token opened by a browser is bound to it: the browser keeps a random secret in this HttpOnly
 * cookie, and the token carries the SHA-256 of the secret in its "bnd" claim (set by Auth, or by
 * this API for its own administrator). The token alone, copied out of the browser, is refused.
 */
export declare const BROWSER_BINDING_COOKIE_NAME: string;
export declare function hashBrowserBinding(secret: string): string;
export declare function createBrowserBinding(): {
    secret: string;
    hash: string;
};
/** the binding claim of a token (its signature is checked elsewhere); undefined when it is bound to nothing */
export declare function getTokenBrowserBinding(token: string | undefined): string | undefined;
/** the secret, among those given, that the binding of the token was made from */
export declare function findBrowserBindingSecret(token: string | undefined, secrets: string[]): string | undefined;
/** a token bound to a browser is only accepted with the binding secret of that browser */
export declare function isTokenUsableFromRequest(req: express.Request, token: string | undefined, extraSecrets?: string[]): boolean;
/** every value sent under this name, oldest first (the browser orders same-path cookies by creation) */
export declare function readCookies(req: express.Request, name: string): string[];
/**
 * The newest value of the cookie. The same name can be sent twice, after AUTH_COOKIE_DOMAIN
 * changed: the cookie of the former setting (oldest, sent first) must not hide the current one.
 */
export declare function readCookie(req: express.Request, name: string): string | undefined;
export declare function getSessionToken(req: express.Request): string | undefined;
export declare function getBrowserAuthToken(req: express.Request): string | undefined;
/** bindingSecret: for a token bound to this browser, the secret its binding was made from */
export declare function setSessionCookie(req: express.Request, res: express.Response, token: string, expiresAt?: number, bindingSecret?: string): void;
export declare function clearSessionCookie(req: express.Request, res: express.Response): void;
/** a session cookie sent twice (former and current AUTH_COOKIE_DOMAIN): the former one is removed */
export declare function removeDuplicateSessionCookie(req: express.Request, res: express.Response, next: express.NextFunction): void;
export declare function allowedBrowserOrigins(): string[];
export declare function isAllowedBrowserOrigin(origin: string | undefined): boolean;
export declare function sessionCsrfProtection(req: express.Request, res: express.Response, next: express.NextFunction): void;
