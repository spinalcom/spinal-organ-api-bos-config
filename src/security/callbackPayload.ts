import { createDecipheriv, createHash } from "crypto";

const ENCRYPTION_VERSION = "v1";
const ENCRYPTION_ALGORITHM = "aes-256-gcm";

function decodeBase64Url(value: string): Buffer {
	if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("INVALID_CALLBACK_PAYLOAD");
	const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
	return Buffer.from(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="), "base64");
}

export function decryptCallbackPayload(payload: unknown, clientId: string): { [key: string]: any } {
	if (typeof payload !== "string" || typeof clientId !== "string" || clientId.trim().length === 0) {
		throw new Error("INVALID_CALLBACK_PAYLOAD");
	}

	const parts = payload.split(".");
	if (parts.length !== 4 || parts[0] !== ENCRYPTION_VERSION) throw new Error("INVALID_CALLBACK_PAYLOAD");

	try {
		const key = createHash("sha256").update(clientId, "utf8").digest();
		const decipher = createDecipheriv(ENCRYPTION_ALGORITHM, key, decodeBase64Url(parts[1]));
		decipher.setAuthTag(decodeBase64Url(parts[2]));
		const plaintext = Buffer.concat([decipher.update(decodeBase64Url(parts[3])), decipher.final()]).toString("utf8");
		const data = JSON.parse(plaintext);
		if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("INVALID_CALLBACK_PAYLOAD");
		return data;
	} catch (error) {
		throw new Error("INVALID_CALLBACK_PAYLOAD");
	}
}
