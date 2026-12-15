import * as express from "express";

const COOKIE_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;

export const AUTH_COOKIE_NAME = process.env.AUTH_COOKIE_NAME?.trim() || "token";
export const DOCS_AUTH_COOKIE_NAME = "bos_docs_token";

if (!COOKIE_NAME_PATTERN.test(AUTH_COOKIE_NAME)) {
	throw new Error("INVALID_AUTH_COOKIE_NAME");
}
const LEGACY_PROFILE_COOKIE_NAME = "profileId";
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
function clearHostOnlySessionCookie(req: express.Request, res: express.Response): void {
	const options = cookieOptions(req);
	if (!options.domain) return;
	res.clearCookie(AUTH_COOKIE_NAME, { path: options.path, httpOnly: true, secure: options.secure, sameSite: options.sameSite });
}

export function setSessionCookie(req: express.Request, res: express.Response, token: string, expiresAt?: number): void {
	clearHostOnlySessionCookie(req, res);
	res.cookie(AUTH_COOKIE_NAME, token, cookieOptions(req, expiresAt));
	// Profile identity is always derived server-side from the validated token.
	res.clearCookie(LEGACY_PROFILE_COOKIE_NAME, { path: "/" });
}

export function clearSessionCookie(req: express.Request, res: express.Response): void {
	const options = cookieOptions(req);
	res.clearCookie(AUTH_COOKIE_NAME, {
		path: options.path,
		domain: options.domain,
		httpOnly: true,
		secure: options.secure,
		sameSite: options.sameSite,
	});
	clearHostOnlySessionCookie(req, res);
	res.clearCookie(LEGACY_PROFILE_COOKIE_NAME, { path: "/" });
}

/** a session cookie sent twice (former and current AUTH_COOKIE_DOMAIN): the former one is removed */
export function removeDuplicateSessionCookie(req: express.Request, res: express.Response, next: express.NextFunction): void {
	if (readCookies(req, AUTH_COOKIE_NAME).length > 1) clearHostOnlySessionCookie(req, res);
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
