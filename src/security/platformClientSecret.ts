import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
import { HTTP_CODES } from "../constant";
import { OtherError } from "./AuthError";
import { deriveBosKey, readBosKey } from "./bosKeys";

type GraphSecretPurpose = "platform-client-secret" | "legacy-signing-key";

export function encryptGraphSecret(secret: string, purpose: GraphSecretPurpose, aad: string): string {
	const iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", deriveBosKey(purpose), iv);
	cipher.setAAD(Buffer.from(aad));
	const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
	return `v2.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ciphertext.toString("base64url")}`;
}

export function decryptGraphSecret(encrypted: string, purpose: GraphSecretPurpose, aad: string): string {
	const [version, iv, tag, ciphertext, ...extra] = encrypted.split(".");
	const legacyClientSecret = version === "v1" && purpose === "platform-client-secret";
	if ((!legacyClientSecret && version !== "v2") || !iv || !tag || !ciphertext || extra.length) {
		throw new OtherError(HTTP_CODES.INTERNAL_ERROR, `Invalid stored ${purpose}`);
	}
	const key = legacyClientSecret ? readBosKey("BOS_AUTH_SECRET_KEY") : deriveBosKey(purpose);
	try {
		const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
		decipher.setAAD(Buffer.from(aad));
		decipher.setAuthTag(Buffer.from(tag, "base64url"));
		return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
	} catch (error) {
		throw new OtherError(HTTP_CODES.INTERNAL_ERROR, `Unable to decrypt the stored ${purpose}`);
	}
}

export function encryptPlatformClientSecret(secret: string, url: string, clientId: string): string {
	return encryptGraphSecret(secret, "platform-client-secret", JSON.stringify([url, clientId]));
}

export function decryptPlatformClientSecret(encrypted: string, url: string, clientId: string): string {
	return decryptGraphSecret(encrypted, "platform-client-secret", JSON.stringify([url, clientId]));
}
