"use strict";
/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPasswordPolicyError = getPasswordPolicyError;
const MIN_LENGTH = 12;
// bcrypt ignores what comes after 72 bytes
const MAX_BYTES = 72;
/** The first rule the password breaks, or null. Same rules and codes as the authentication platform (Auth, passwordPolicy.ts). */
function getPasswordPolicyError(password, userName) {
    if (typeof password !== "string")
        return "PASSWORD_INVALID_FORMAT";
    if (password.length < MIN_LENGTH)
        return "PASSWORD_TOO_SHORT";
    if (Buffer.byteLength(password, "utf8") > MAX_BYTES)
        return "PASSWORD_TOO_LONG";
    if (/\s/.test(password))
        return "PASSWORD_WHITESPACE_FORBIDDEN";
    if (!/[a-z]/.test(password))
        return "PASSWORD_LOWERCASE_REQUIRED";
    if (!/[A-Z]/.test(password))
        return "PASSWORD_UPPERCASE_REQUIRED";
    if (!/[0-9]/.test(password))
        return "PASSWORD_NUMBER_REQUIRED";
    if (!/[^A-Za-z0-9\s]/.test(password))
        return "PASSWORD_SPECIAL_CHARACTER_REQUIRED";
    const name = userName?.trim().toLowerCase();
    if (name && name.length >= 3 && password.toLowerCase().includes(name))
        return "PASSWORD_CONTAINS_USERNAME";
    return null;
}
//# sourceMappingURL=passwordPolicy.js.map