const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createCipheriv, createHash, randomBytes } = require("node:crypto");
const { decryptCallbackPayload } = require("../dist/security/callbackPayload");
const express = require("express");
const { useLoginProxy } = require("../dist/proxy/login");
const { AuthentificationService, UserListService } = require("../dist/services");
const { useApiMiddleWare } = require("../dist/middlewares/expressMiddleware");

function encodeBase64Url(value) {
	return value.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function encrypt(data, clientId) {
	const key = createHash("sha256").update(clientId, "utf8").digest();
	const iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", key, iv);
	const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
	return ["v1", encodeBase64Url(iv), encodeBase64Url(cipher.getAuthTag()), encodeBase64Url(ciphertext)].join(".");
}

async function withServer(configure, callback) {
	const app = express();
	configure(app);
	const server = app.listen(0, "127.0.0.1");
	await new Promise((resolve) => server.once("listening", resolve));
	try {
		await callback(`http://127.0.0.1:${server.address().port}`);
	} finally {
		await new Promise((resolve) => server.close(resolve));
	}
}

test("decrypts the Auth callback payload with the platform clientId", () => {
	const payload = encrypt({ token: "secret-token", vueClientUrl: "https://wall.example.com" }, "project-client-id");
	assert.deepEqual(decryptCallbackPayload(payload, "project-client-id"), {
		token: "secret-token",
		vueClientUrl: "https://wall.example.com",
	});
});

test("rejects a callback payload encrypted for another clientId", () => {
	const payload = encrypt({ token: "secret-token" }, "project-client-id");
	assert.throws(() => decryptCallbackPayload(payload, "another-client-id"), /INVALID_CALLBACK_PAYLOAD/);
});

test("rejects plaintext and malformed callback payloads", () => {
	assert.throws(() => decryptCallbackPayload(JSON.stringify({ token: "secret-token" }), "project-client-id"), /INVALID_CALLBACK_PAYLOAD/);
	assert.throws(() => decryptCallbackPayload("v1.invalid", "project-client-id"), /INVALID_CALLBACK_PAYLOAD/);
});

test("/login forwards the allowed requesting interface and rejects unknown interfaces", async () => {
	const authService = AuthentificationService.getInstance();
	const originalGetCredential = authService.getBosToAdminCredential;
	const originalAllowedOrigins = process.env.CORS_ALLOWED_ORIGINS;
	authService.getBosToAdminCredential = async () => ({
		urlAdmin: "https://auth.example.com",
		clientId: "platform-client-id",
	});
	process.env.CORS_ALLOWED_ORIGINS = "https://wall-a.example.com,https://wall-b.example.com";

	try {
		await withServer(
			(app) => useLoginProxy(app),
			async (url) => {
				const allowed = await fetch(`${url}/login?clientUrl=${encodeURIComponent("https://wall-b.example.com")}`, { redirect: "manual" });
				assert.equal(allowed.status, 302);
				assert.equal(allowed.headers.get("location"), "https://auth.example.com/login/platform-client-id?clientUrl=https%3A%2F%2Fwall-b.example.com");

				const refused = await fetch(`${url}/login?clientUrl=${encodeURIComponent("https://evil.example.com")}`, { redirect: "manual" });
				assert.equal(refused.status, 400);
			},
		);
	} finally {
		authService.getBosToAdminCredential = originalGetCredential;
		if (originalAllowedOrigins === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
		else process.env.CORS_ALLOWED_ORIGINS = originalAllowedOrigins;
	}
});

test("/api/v1/callback uses PAM_CLIENT_ID and the decrypted vueClientUrl", async () => {
	const authService = AuthentificationService.getInstance();
	const userService = UserListService.getInstance();
	const originalGetCredential = authService.getBosToAdminCredential;
	const originalFormatUser = userService.getUserDataFormatted;
	const originalPamClientId = process.env.PAM_CLIENT_ID;
	const originalAllowedOrigins = process.env.CORS_ALLOWED_ORIGINS;
	process.env.PAM_CLIENT_ID = "configured-client-id";
	process.env.CORS_ALLOWED_ORIGINS = "https://wall.example.com,https://second-wall.example.com";
	authService.getBosToAdminCredential = async () => ({ clientId: "graph-client-id" });
	userService.getUserDataFormatted = async (data) => ({ token: data.token, expieredToken: Math.floor(Date.now() / 1000) + 60 });

	try {
		await withServer(
			(app) => {
				useApiMiddleWare(app);
				useLoginProxy(app);
			},
			async (url) => {
				const payload = encrypt({ token: "secret-token", vueClientUrl: "https://wall.example.com" }, "configured-client-id");
				const response = await fetch(`${url}/api/v1/callback`, {
					method: "POST",
					headers: { origin: "https://auth.example.com" },
					body: new URLSearchParams({ data: payload }),
					redirect: "manual",
				});
				assert.equal(response.status, 302);
				assert.equal(response.headers.get("location"), "https://wall.example.com/login");
				assert.match(response.headers.get("set-cookie") || "", /secret-token/);
			},
		);
	} finally {
		authService.getBosToAdminCredential = originalGetCredential;
		userService.getUserDataFormatted = originalFormatUser;
		if (originalPamClientId === undefined) delete process.env.PAM_CLIENT_ID;
		else process.env.PAM_CLIENT_ID = originalPamClientId;
		if (originalAllowedOrigins === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
		else process.env.CORS_ALLOWED_ORIGINS = originalAllowedOrigins;
	}
});
