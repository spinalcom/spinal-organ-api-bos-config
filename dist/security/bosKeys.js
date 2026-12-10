"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readBosKey = readBosKey;
exports.deriveBosKey = deriveBosKey;
exports.provisionBosTokenSecret = provisionBosTokenSecret;
const crypto_1 = require("crypto");
const promises_1 = require("fs/promises");
const dotenv_1 = require("dotenv");
const constant_1 = require("../constant");
const AuthError_1 = require("./AuthError");
function readBosKey(name) {
    const encoded = process.env[name];
    if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) {
        throw new AuthError_1.OtherError(constant_1.HTTP_CODES.INTERNAL_ERROR, `${name} must contain a 32-byte base64 key`);
    }
    return Buffer.from(encoded, "base64");
}
function deriveBosKey(purpose) {
    return Buffer.from((0, crypto_1.hkdfSync)("sha256", readBosKey("BOS_TOKEN_SECRET"), "", `bos-config/${purpose}/v1`, 32));
}
async function provisionBosTokenSecret(envPath, canGenerate) {
    if (process.env.BOS_TOKEN_SECRET) {
        readBosKey("BOS_TOKEN_SECRET");
        return;
    }
    const lock = `${envPath}.bos-key-lock`;
    const pending = `${lock}/env`;
    try {
        await (0, promises_1.mkdir)(lock, { mode: 0o700 });
    }
    catch (error) {
        if (error.code === "EEXIST")
            throw new Error("BOS key provisioning is locked; start one process first and check for a stale lock if no process is provisioning");
        throw error;
    }
    try {
        let contents;
        try {
            contents = await (0, promises_1.readFile)(envPath, "utf8");
        }
        catch (error) {
            if (error.code !== "ENOENT")
                throw error;
            contents = "";
        }
        const existing = (0, dotenv_1.parse)(contents).BOS_TOKEN_SECRET;
        if (existing) {
            process.env.BOS_TOKEN_SECRET = existing;
            readBosKey("BOS_TOKEN_SECRET");
            return;
        }
        if (!(await canGenerate()))
            throw new Error("Restore the existing BOS_TOKEN_SECRET: the graph already uses a BOS root key");
        const key = (0, crypto_1.randomBytes)(32).toString("base64");
        const separator = contents && !contents.endsWith("\n") ? "\n" : "";
        await (0, promises_1.writeFile)(pending, `${contents}${separator}BOS_TOKEN_SECRET=${key}\n`, { flag: "wx", mode: 0o600 });
        await (0, promises_1.rename)(pending, envPath);
        process.env.BOS_TOKEN_SECRET = key;
    }
    finally {
        try {
            await (0, promises_1.unlink)(pending);
        }
        catch (error) {
            if (error.code !== "ENOENT")
                throw error;
        }
        finally {
            await (0, promises_1.rmdir)(lock);
        }
    }
}
//# sourceMappingURL=bosKeys.js.map