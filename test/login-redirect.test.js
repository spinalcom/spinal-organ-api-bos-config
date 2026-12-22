const assert = require("node:assert/strict");
const { test } = require("node:test");
const express = require("express");
const { useLoginProxy } = require("../dist/proxy/login");
const { AuthentificationService } = require("../dist/services");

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
