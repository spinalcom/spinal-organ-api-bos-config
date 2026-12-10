import { hkdfSync, randomBytes } from "crypto";
import { mkdir, readFile, rename, rmdir, unlink, writeFile } from "fs/promises";
import { parse } from "dotenv";
import { HTTP_CODES } from "../constant";
import { OtherError } from "./AuthError";

export function readBosKey(name: "BOS_TOKEN_SECRET" | "BOS_AUTH_SECRET_KEY"): Buffer {
	const encoded = process.env[name];
	if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) {
		throw new OtherError(HTTP_CODES.INTERNAL_ERROR, `${name} must contain a 32-byte base64 key`);
	}
	return Buffer.from(encoded, "base64");
}

export function deriveBosKey(purpose: "jwt-signing" | "platform-client-secret" | "legacy-signing-key"): Buffer {
	return Buffer.from(hkdfSync("sha256", readBosKey("BOS_TOKEN_SECRET"), "", `bos-config/${purpose}/v1`, 32));
}

export async function provisionBosTokenSecret(envPath: string, canGenerate: () => Promise<boolean>): Promise<void> {
	if (process.env.BOS_TOKEN_SECRET) {
		readBosKey("BOS_TOKEN_SECRET");
		return;
	}

	const lock = `${envPath}.bos-key-lock`;
	const pending = `${lock}/env`;
	try {
		await mkdir(lock, { mode: 0o700 });
	} catch (error) {
		if (error.code === "EEXIST") throw new Error("BOS key provisioning is locked; start one process first and check for a stale lock if no process is provisioning");
		throw error;
	}

	try {
		let contents: string;
		try {
			contents = await readFile(envPath, "utf8");
		} catch (error) {
			if (error.code !== "ENOENT") throw error;
			contents = "";
		}

		const existing = parse(contents).BOS_TOKEN_SECRET;
		if (existing) {
			process.env.BOS_TOKEN_SECRET = existing;
			readBosKey("BOS_TOKEN_SECRET");
			return;
		}

		if (!(await canGenerate())) throw new Error("Restore the existing BOS_TOKEN_SECRET: the graph already uses a BOS root key");
		const key = randomBytes(32).toString("base64");
		const separator = contents && !contents.endsWith("\n") ? "\n" : "";
		await writeFile(pending, `${contents}${separator}BOS_TOKEN_SECRET=${key}\n`, { flag: "wx", mode: 0o600 });
		await rename(pending, envPath);
		process.env.BOS_TOKEN_SECRET = key;
	} finally {
		try {
			await unlink(pending);
		} catch (error) {
			if (error.code !== "ENOENT") throw error;
		} finally {
			await rmdir(lock);
		}
	}
}
