"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.encryptGraphSecret = encryptGraphSecret;
exports.decryptGraphSecret = decryptGraphSecret;
exports.encryptPlatformClientSecret = encryptPlatformClientSecret;
exports.decryptPlatformClientSecret = decryptPlatformClientSecret;
const crypto_1 = require("crypto");
const constant_1 = require("../constant");
const AuthError_1 = require("./AuthError");
const bosKeys_1 = require("./bosKeys");
function encryptGraphSecret(secret, purpose, aad) {
    const iv = (0, crypto_1.randomBytes)(12);
    const cipher = (0, crypto_1.createCipheriv)("aes-256-gcm", (0, bosKeys_1.deriveBosKey)(purpose), iv);
    cipher.setAAD(Buffer.from(aad));
    const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
    return `v2.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ciphertext.toString("base64url")}`;
}
function decryptGraphSecret(encrypted, purpose, aad) {
    const [version, iv, tag, ciphertext, ...extra] = encrypted.split(".");
    const legacyClientSecret = version === "v1" && purpose === "platform-client-secret";
    if ((!legacyClientSecret && version !== "v2") || !iv || !tag || !ciphertext || extra.length) {
        throw new AuthError_1.OtherError(constant_1.HTTP_CODES.INTERNAL_ERROR, `Invalid stored ${purpose}`);
    }
    const key = legacyClientSecret ? (0, bosKeys_1.readBosKey)("BOS_AUTH_SECRET_KEY") : (0, bosKeys_1.deriveBosKey)(purpose);
    try {
        const decipher = (0, crypto_1.createDecipheriv)("aes-256-gcm", key, Buffer.from(iv, "base64url"));
        decipher.setAAD(Buffer.from(aad));
        decipher.setAuthTag(Buffer.from(tag, "base64url"));
        return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
    }
    catch (error) {
        throw new AuthError_1.OtherError(constant_1.HTTP_CODES.INTERNAL_ERROR, `Unable to decrypt the stored ${purpose}`);
    }
}
function encryptPlatformClientSecret(secret, url, clientId) {
    return encryptGraphSecret(secret, "platform-client-secret", JSON.stringify([url, clientId]));
}
function decryptPlatformClientSecret(encrypted, url, clientId) {
    return decryptGraphSecret(encrypted, "platform-client-secret", JSON.stringify([url, clientId]));
}
//# sourceMappingURL=platformClientSecret.js.map