"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DOCS_AUTH_COOKIE_NAME = exports.AUTH_COOKIE_NAME = void 0;
exports.readCookies = readCookies;
exports.readCookie = readCookie;
exports.getSessionToken = getSessionToken;
exports.getBrowserAuthToken = getBrowserAuthToken;
exports.setSessionCookie = setSessionCookie;
exports.clearSessionCookie = clearSessionCookie;
exports.removeDuplicateSessionCookie = removeDuplicateSessionCookie;
exports.allowedBrowserOrigins = allowedBrowserOrigins;
exports.isAllowedBrowserOrigin = isAllowedBrowserOrigin;
exports.sessionCsrfProtection = sessionCsrfProtection;
const COOKIE_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;
exports.AUTH_COOKIE_NAME = process.env.AUTH_COOKIE_NAME?.trim() || "token";
exports.DOCS_AUTH_COOKIE_NAME = "bos_docs_token";
if (!COOKIE_NAME_PATTERN.test(exports.AUTH_COOKIE_NAME)) {
    throw new Error("INVALID_AUTH_COOKIE_NAME");
}
const LEGACY_PROFILE_COOKIE_NAME = "profileId";
const DEFAULT_SESSION_MS = 24 * 60 * 60 * 1000;
function forwardedProtocol(req) {
    const value = req.headers["x-forwarded-proto"];
    return (Array.isArray(value) ? value[0] : value)?.split(",")[0].trim() || req.protocol;
}
function cookieOptions(req, expiresAt) {
    const configuredSameSite = String(process.env.AUTH_COOKIE_SAME_SITE || "lax").toLowerCase();
    const sameSite = (["lax", "strict", "none"].includes(configuredSameSite) ? configuredSameSite : "lax");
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
function readCookies(req, name) {
    const values = [];
    for (const part of String(req.headers.cookie || "").split(";")) {
        const index = part.indexOf("=");
        if (index === -1 || part.slice(0, index).trim() !== name)
            continue;
        try {
            values.push(decodeURIComponent(part.slice(index + 1).trim()));
        }
        catch (_error) {
            // a malformed value is ignored
        }
    }
    return values;
}
/**
 * The newest value of the cookie. The same name can be sent twice, after AUTH_COOKIE_DOMAIN
 * changed: the cookie of the former setting (oldest, sent first) must not hide the current one.
 */
function readCookie(req, name) {
    const values = readCookies(req, name);
    return values[values.length - 1];
}
function getSessionToken(req) {
    return readCookie(req, exports.AUTH_COOKIE_NAME);
}
function getBrowserAuthToken(req) {
    return getSessionToken(req) || readCookie(req, exports.DOCS_AUTH_COOKIE_NAME);
}
/** with AUTH_COOKIE_DOMAIN, the cookie left without domain by a former setting is removed */
function clearHostOnlySessionCookie(req, res) {
    const options = cookieOptions(req);
    if (!options.domain)
        return;
    res.clearCookie(exports.AUTH_COOKIE_NAME, { path: options.path, httpOnly: true, secure: options.secure, sameSite: options.sameSite });
}
function setSessionCookie(req, res, token, expiresAt) {
    clearHostOnlySessionCookie(req, res);
    res.cookie(exports.AUTH_COOKIE_NAME, token, cookieOptions(req, expiresAt));
    // Profile identity is always derived server-side from the validated token.
    res.clearCookie(LEGACY_PROFILE_COOKIE_NAME, { path: "/" });
}
function clearSessionCookie(req, res) {
    const options = cookieOptions(req);
    res.clearCookie(exports.AUTH_COOKIE_NAME, {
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
function removeDuplicateSessionCookie(req, res, next) {
    if (readCookies(req, exports.AUTH_COOKIE_NAME).length > 1)
        clearHostOnlySessionCookie(req, res);
    next();
}
function allowedBrowserOrigins() {
    return String(process.env.CORS_ALLOWED_ORIGINS || "")
        .split(",")
        .map((origin) => origin.trim().replace(/\/$/, ""))
        .filter(Boolean);
}
function isAllowedBrowserOrigin(origin) {
    if (!origin)
        return false;
    return allowedBrowserOrigins().includes(origin.replace(/\/$/, ""));
}
function isSameRequestOrigin(req, origin) {
    try {
        const parsed = new URL(origin);
        return parsed.host === req.get("host") && parsed.protocol.replace(":", "") === forwardedProtocol(req);
    }
    catch (_error) {
        return false;
    }
}
function sessionCsrfProtection(req, res, next) {
    const isSessionLogin = req.path === "/api/v1/session/login";
    if (["/callback", "/api/v1/callback"].includes(req.path) || ["GET", "HEAD", "OPTIONS"].includes(req.method) || (!isSessionLogin && !getBrowserAuthToken(req)) || req.headers.authorization)
        return next();
    const origin = typeof req.headers.origin === "string" ? req.headers.origin : undefined;
    if (!origin || (!isAllowedBrowserOrigin(origin) && !isSameRequestOrigin(req, origin))) {
        res.status(403).json({ message: "Untrusted request origin" });
        return;
    }
    next();
}
//# sourceMappingURL=session.js.map