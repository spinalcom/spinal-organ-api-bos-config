import * as express from "express";
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import * as jwt from "jsonwebtoken";

const COOKIE_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;

export const AUTH_COOKIE_NAME = process.env.AUTH_COOKIE_NAME?.trim() || "token";
export const DOCS_AUTH_COOKIE_NAME = "bos_docs_token";

if (!COOKIE_NAME_PATTERN.test(AUTH_COOKIE_NAME)) {
	throw new Error("INVALID_AUTH_COOKIE_NAME");
}
const LEGACY_PROFILE_COOKIE_NAME = "profileId";

/**
 * A token opened by a browser is bound to it: the browser keeps a random secret in this HttpOnly
 * cookie, and the token carries the SHA-256 of the secret in its "bnd" claim (set by Auth, or by
 * this API for its own administrator). The token alone, copied out of the browser, is refused.
 */
export const BROWSER_BINDING_COOKIE_NAME = `${AUTH_COOKIE_NAME}_bnd`;
const BROWSER_BINDING_CLAIM = "bnd";

export function hashBrowserBinding(secret: string): string {
	return createHash("sha256").update(secret).digest("base64url");
}

export function createBrowserBinding(): { secret: string; hash: string } {
	const secret = randomBytes(32).toString("base64url");
	return { secret, hash: hashBrowserBinding(secret) };
}

/** the binding claim of a token (its signature is checked elsewhere); undefined when it is bound to nothing */
export function getTokenBrowserBinding(token: string | undefined): string | undefined {
	if (!token) return undefined;
	const payload = jwt.decode(token);
	const binding = payload && typeof payload === "object" ? (payload as any)[BROWSER_BINDING_CLAIM] : undefined;
	return typeof binding === "string" ? binding : undefined;
}

/** the secret, among those given, that the binding of the token was made from */
export function findBrowserBindingSecret(token: string | undefined, secrets: string[]): string | undefined {
	const binding = getTokenBrowserBinding(token);
	if (!binding) return undefined;
	const expected = Buffer.from(binding);
	return secrets.find((secret) => {
		const actual = Buffer.from(hashBrowserBinding(secret));
		return actual.length === expected.length && timingSafeEqual(actual, expected);
	});
}

/** a token bound to a browser is only accepted with the binding secret of that browser */
export function isTokenUsableFromRequest(req: express.Request, token: string | undefined, extraSecrets: string[] = []): boolean {
	if (!token || !getTokenBrowserBinding(token)) return true;
	return Boolean(findBrowserBindingSecret(token, [...extraSecrets, ...readCookies(req, BROWSER_BINDING_COOKIE_NAME)]));
}
const DEFAULT_SESSION_MS = 24 * 60 * 60 * 1000;

function forwardedProtocol(req: express.Request): string {
	const value = req.headers["x-forwarded-proto"];
	return (Array.isArray(value) ? value[0] : value)?.split(",")[0].trim() || req.protocol;
}

function cookieOptions(req: express.Request, expiresAt?: number): express.CookieOptions {
	const configuredSameSite = String(process.env.AUTH_COOKIE_SAME_SITE || "lax").toLowerCase();
	const sameSite = (["lax", "strict", "none"].includes(configuredSameSite) ? configuredSameSite : "lax") as "lax" | "strict" | "none";
	const secure = process.env.AUTH_COOKIE_SECURE === "true" || forwardedProtocol(req) === "https" || sameSite === "none";
	const remainingMs = expiresAt ? expiresAt * 1000 - Date.now() : DEFAULT_SESSION_MS;

	return {
		httpOnly: true,
		secure,
		sameSite,
		path: "/",
		maxAge: remainingMs > 0 ? remainingMs : DEFAULT_SESSION_MS,
		...(process.env.AUTH_COOKIE_DOMAIN ? { domain: process.env.AUTH_COOKIE_DOMAIN } : {}),
	};
}

/** every value sent under this name, oldest first (the browser orders same-path cookies by creation) */
export function readCookies(req: express.Request, name: string): string[] {
	const values: string[] = [];
	for (const part of String(req.headers.cookie || "").split(";")) {
		const index = part.indexOf("=");
		if (index === -1 || part.slice(0, index).trim() !== name) continue;
		try {
			values.push(decodeURIComponent(part.slice(index + 1).trim()));
		} catch (_error) {
			// a malformed value is ignored
		}
	}
	return values;
}

/**
 * The newest value of the cookie. The same name can be sent twice, after AUTH_COOKIE_DOMAIN
 * changed: the cookie of the former setting (oldest, sent first) must not hide the current one.
 */
export function readCookie(req: express.Request, name: string): string | undefined {
	const values = readCookies(req, name);
	return values[values.length - 1];
}

export function getSessionToken(req: express.Request): string | undefined {
	return readCookie(req, AUTH_COOKIE_NAME);
}

export function getBrowserAuthToken(req: express.Request): string | undefined {
	return getSessionToken(req) || readCookie(req, DOCS_AUTH_COOKIE_NAME);
}

/** with AUTH_COOKIE_DOMAIN, the cookie left without domain by a former setting is removed */
function clearHostOnlySessionCookie(req: express.Request, res: express.Response, names: string[] = [AUTH_COOKIE_NAME, BROWSER_BINDING_COOKIE_NAME]): void {
	const options = cookieOptions(req);
	if (!options.domain) return;
	for (const name of names) res.clearCookie(name, { path: options.path, httpOnly: true, secure: options.secure, sameSite: options.sameSite });
}

/** bindingSecret: for a token bound to this browser, the secret its binding was made from */
export function setSessionCookie(req: express.Request, res: express.Response, token: string, expiresAt?: number, bindingSecret?: string): void {
	clearHostOnlySessionCookie(req, res, bindingSecret ? [AUTH_COOKIE_NAME, BROWSER_BINDING_COOKIE_NAME] : [AUTH_COOKIE_NAME]);
	res.cookie(AUTH_COOKIE_NAME, token, cookieOptions(req, expiresAt));
	if (bindingSecret) res.cookie(BROWSER_BINDING_COOKIE_NAME, bindingSecret, cookieOptions(req, expiresAt));
	// Profile identity is always derived server-side from the validated token.
	res.clearCookie(LEGACY_PROFILE_COOKIE_NAME, { path: "/" });
}

export function clearSessionCookie(req: express.Request, res: express.Response): void {
	const options = cookieOptions(req);
	for (const name of [AUTH_COOKIE_NAME, BROWSER_BINDING_COOKIE_NAME]) {
		res.clearCookie(name, {
			path: options.path,
			domain: options.domain,
			httpOnly: true,
			secure: options.secure,
			sameSite: options.sameSite,
		});
	}
	clearHostOnlySessionCookie(req, res);
	res.clearCookie(LEGACY_PROFILE_COOKIE_NAME, { path: "/" });
}

/** a session cookie sent twice (former and current AUTH_COOKIE_DOMAIN): the former one is removed */
export function removeDuplicateSessionCookie(req: express.Request, res: express.Response, next: express.NextFunction): void {
	const duplicated = [AUTH_COOKIE_NAME, BROWSER_BINDING_COOKIE_NAME].filter((name) => readCookies(req, name).length > 1);
	if (duplicated.length) clearHostOnlySessionCookie(req, res, duplicated);
	next();
}

export function allowedBrowserOrigins(): string[] {
	return String(process.env.CORS_ALLOWED_ORIGINS || "")
		.split(",")
		.map((origin) => origin.trim().replace(/\/$/, ""))
		.filter(Boolean);
}

export function isAllowedBrowserOrigin(origin: string | undefined): boolean {
	if (!origin) return false;
	return allowedBrowserOrigins().includes(origin.replace(/\/$/, ""));
}

function isSameRequestOrigin(req: express.Request, origin: string): boolean {
	try {
		const parsed = new URL(origin);
		return parsed.host === req.get("host") && parsed.protocol.replace(":", "") === forwardedProtocol(req);
	} catch (_error) {
		return false;
	}
}

export function sessionCsrfProtection(req: express.Request, res: express.Response, next: express.NextFunction): void {
	const isSessionLogin = req.path === "/api/v1/session/login";
	if (["/callback", "/api/v1/callback"].includes(req.path) || ["GET", "HEAD", "OPTIONS"].includes(req.method) || (!isSessionLogin && !getBrowserAuthToken(req)) || req.headers.authorization) return next();

	const origin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
	if (!origin || (!isAllowedBrowserOrigin(origin) && !isSameRequestOrigin(req, origin))) {
		res.status(403).json({ message: "Untrusted request origin" });
		return;
	}

	next();
}
