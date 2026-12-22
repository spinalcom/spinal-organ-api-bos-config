"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.BROWSER_BINDING_COOKIE_NAME = exports.DOCS_AUTH_COOKIE_NAME = exports.AUTH_COOKIE_NAME = void 0;
exports.hashBrowserBinding = hashBrowserBinding;
exports.createBrowserBinding = createBrowserBinding;
exports.getTokenBrowserBinding = getTokenBrowserBinding;
exports.findBrowserBindingSecret = findBrowserBindingSecret;
exports.isTokenUsableFromRequest = isTokenUsableFromRequest;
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
const crypto_1 = require("crypto");
const jwt = __importStar(require("jsonwebtoken"));
const COOKIE_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;
exports.AUTH_COOKIE_NAME = process.env.AUTH_COOKIE_NAME?.trim() || "token";
exports.DOCS_AUTH_COOKIE_NAME = "bos_docs_token";
if (!COOKIE_NAME_PATTERN.test(exports.AUTH_COOKIE_NAME)) {
    throw new Error("INVALID_AUTH_COOKIE_NAME");
}
const LEGACY_PROFILE_COOKIE_NAME = "profileId";
/**
 * A token opened by a browser is bound to it: the browser keeps a random secret in this HttpOnly
 * cookie, and the token carries the SHA-256 of the secret in its "bnd" claim (set by Auth, or by
 * this API for its own administrator). The token alone, copied out of the browser, is refused.
 */
exports.BROWSER_BINDING_COOKIE_NAME = `${exports.AUTH_COOKIE_NAME}_bnd`;
const BROWSER_BINDING_CLAIM = "bnd";
function hashBrowserBinding(secret) {
    return (0, crypto_1.createHash)("sha256").update(secret).digest("base64url");
}
function createBrowserBinding() {
    const secret = (0, crypto_1.randomBytes)(32).toString("base64url");
    return { secret, hash: hashBrowserBinding(secret) };
}
/** the binding claim of a token (its signature is checked elsewhere); undefined when it is bound to nothing */
function getTokenBrowserBinding(token) {
    if (!token)
        return undefined;
    const payload = jwt.decode(token);
    const binding = payload && typeof payload === "object" ? payload[BROWSER_BINDING_CLAIM] : undefined;
    return typeof binding === "string" ? binding : undefined;
}
/** the secret, among those given, that the binding of the token was made from */
function findBrowserBindingSecret(token, secrets) {
    const binding = getTokenBrowserBinding(token);
    if (!binding)
        return undefined;
    const expected = Buffer.from(binding);
    return secrets.find((secret) => {
        const actual = Buffer.from(hashBrowserBinding(secret));
        return actual.length === expected.length && (0, crypto_1.timingSafeEqual)(actual, expected);
    });
}
/** a token bound to a browser is only accepted with the binding secret of that browser */
function isTokenUsableFromRequest(req, token, extraSecrets = []) {
    if (!token || !getTokenBrowserBinding(token))
        return true;
    return Boolean(findBrowserBindingSecret(token, [...extraSecrets, ...readCookies(req, exports.BROWSER_BINDING_COOKIE_NAME)]));
}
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
function clearHostOnlySessionCookie(req, res, names = [exports.AUTH_COOKIE_NAME, exports.BROWSER_BINDING_COOKIE_NAME]) {
    const options = cookieOptions(req);
    if (!options.domain)
        return;
    for (const name of names)
        res.clearCookie(name, { path: options.path, httpOnly: true, secure: options.secure, sameSite: options.sameSite });
}
/** bindingSecret: for a token bound to this browser, the secret its binding was made from */
function setSessionCookie(req, res, token, expiresAt, bindingSecret) {
    clearHostOnlySessionCookie(req, res, bindingSecret ? [exports.AUTH_COOKIE_NAME, exports.BROWSER_BINDING_COOKIE_NAME] : [exports.AUTH_COOKIE_NAME]);
    res.cookie(exports.AUTH_COOKIE_NAME, token, cookieOptions(req, expiresAt));
    if (bindingSecret)
        res.cookie(exports.BROWSER_BINDING_COOKIE_NAME, bindingSecret, cookieOptions(req, expiresAt));
    // Profile identity is always derived server-side from the validated token.
    res.clearCookie(LEGACY_PROFILE_COOKIE_NAME, { path: "/" });
}
function clearSessionCookie(req, res) {
    const options = cookieOptions(req);
    for (const name of [exports.AUTH_COOKIE_NAME, exports.BROWSER_BINDING_COOKIE_NAME]) {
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
function removeDuplicateSessionCookie(req, res, next) {
    const duplicated = [exports.AUTH_COOKIE_NAME, exports.BROWSER_BINDING_COOKIE_NAME].filter((name) => readCookies(req, name).length > 1);
    if (duplicated.length)
        clearHostOnlySessionCookie(req, res, duplicated);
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