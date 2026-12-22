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
exports.checkBosEnv = checkBosEnv;
exports.assertBosEnv = assertBosEnv;
// Checks the .env of the API BOS at startup: a missing or wrong value stops the process with a
// message that names the variable, instead of a hub connection error or a login loop later.
// ENV_CHECK=warn turns the errors into warnings (emergency only).
// npm run setup:env (scripts/setup-env.mjs) completes the .env.
const fs = __importStar(require("fs"));
const COOKIE_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;
const PLACEHOLDER = /^x+$|x{4,}|change-me|example\.com/i;
const TRUE_VALUES = ["1", "true", "yes"];
function isOrigin(value) {
    try {
        const url = new URL(value);
        return ["http:", "https:"].includes(url.protocol) && url.origin === value;
    }
    catch {
        return false;
    }
}
function checkBosEnv(env = process.env) {
    const errors = [];
    const warnings = [];
    const value = (key) => String(env[key] ?? "").trim();
    const isTrue = (key) => TRUE_VALUES.includes(value(key).toLowerCase());
    for (const [key, role] of [
        ["USER_ID", "hub user id"],
        ["USER_MDP", "hub user password"],
        ["HUB_HOST", "hub ip or hostname"],
    ]) {
        if (!value(key))
            errors.push(`${key} is missing (${role})`);
        else if (PLACEHOLDER.test(value(key)))
            errors.push(`${key} is still the template value`);
    }
    if (value("HUB_PORT") && !/^\d+$/.test(value("HUB_PORT")))
        errors.push(`HUB_PORT is not a number: ${value("HUB_PORT")}`);
    if (value("HUB_PROTOCOL") && !["http", "https"].includes(value("HUB_PROTOCOL")))
        errors.push(`HUB_PROTOCOL must be http or https: ${value("HUB_PROTOCOL")}`);
    if (!value("HUB_PROTOCOL"))
        errors.push("HUB_PROTOCOL is missing (http or https)");
    if (value("SERVER_PORT") && !/^\d+$/.test(value("SERVER_PORT")))
        errors.push(`SERVER_PORT is not a number: ${value("SERVER_PORT")}`);
    if (value("SERVER_PROTOCOL") === "https") {
        for (const key of ["SSL_CERT_PATH", "SSL_KEY_PATH"]) {
            if (!value(key))
                errors.push(`${key} is required with SERVER_PROTOCOL=https`);
            else if (!fs.existsSync(value(key)))
                errors.push(`${key}: file not found (${value(key)})`);
        }
    }
    else if (value("SERVER_PROTOCOL") && value("SERVER_PROTOCOL") !== "http") {
        errors.push(`SERVER_PROTOCOL must be http or https: ${value("SERVER_PROTOCOL")}`);
    }
    const cookieName = value("AUTH_COOKIE_NAME");
    if (cookieName && !COOKIE_NAME_PATTERN.test(cookieName))
        errors.push(`AUTH_COOKIE_NAME may only contain letters, digits, _ and -: ${cookieName}`);
    else if (!cookieName || cookieName === "token")
        warnings.push("AUTH_COOKIE_NAME is the default \"token\": give each project its own name, the same as on the portal");
    else if (cookieName === "token_myproject")
        warnings.push("AUTH_COOKIE_NAME is still the template value (token_myproject)");
    const sameSite = value("AUTH_COOKIE_SAME_SITE").toLowerCase();
    if (sameSite && !["lax", "strict", "none"].includes(sameSite))
        errors.push(`AUTH_COOKIE_SAME_SITE must be lax, strict or none: ${sameSite}`);
    const origins = value("CORS_ALLOWED_ORIGINS").split(",").map((origin) => origin.trim()).filter(Boolean);
    for (const origin of origins) {
        if (PLACEHOLDER.test(origin))
            warnings.push(`CORS_ALLOWED_ORIGINS still holds the template origin ${origin}`);
        else if (!isOrigin(origin))
            errors.push(`CORS_ALLOWED_ORIGINS: ${origin} is not an origin (scheme://host[:port], no path, no trailing slash)`);
    }
    if (!origins.length)
        warnings.push("CORS_ALLOWED_ORIGINS is empty: a portal on another origin cannot call this API");
    if (!value("BOS_TOKEN_SECRET"))
        warnings.push("BOS_TOKEN_SECRET is empty: one is generated on first start; back it up outside the graph");
    if (value("BOS_ALLOW_HTTP_LOOPBACK_AUTH") !== "false")
        warnings.push("BOS_ALLOW_HTTP_LOOPBACK_AUTH is not false: set it to false in production");
    if (isTrue("LOG_BODY"))
        warnings.push("LOG_BODY is on: request bodies, passwords included, go to the logs");
    if (isTrue("HUB_SESSION_FOR_ALL_PROFILES"))
        warnings.push("HUB_SESSION_FOR_ALL_PROFILES is on: every user gets a hub session of the service account");
    if (isTrue("HUB_LEGACY_GET_AUTH_ROUTES"))
        warnings.push("HUB_LEGACY_GET_AUTH_ROUTES is on: hub passwords can travel in URLs");
    if (value("NODE_TLS_REJECT_UNAUTHORIZED") === "0")
        warnings.push("NODE_TLS_REJECT_UNAUTHORIZED=0: TLS certificates are not checked");
    return { errors, warnings };
}
function assertBosEnv(env = process.env) {
    const { errors, warnings } = checkBosEnv(env);
    const downgrade = String(env.ENV_CHECK || "").trim().toLowerCase() === "warn";
    for (const warning of [...warnings, ...(downgrade ? errors : [])])
        console.warn(`[.env] warning: ${warning}`);
    if (errors.length && !downgrade) {
        console.error(`[.env] the API BOS cannot start:\n${errors.map((error) => `  - ${error}`).join("\n")}`);
        console.error("[.env] fix .env (npm run setup:env completes it), or set ENV_CHECK=warn to start anyway.");
        process.exit(1);
    }
}
//# sourceMappingURL=envCheck.js.map