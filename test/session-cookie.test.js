const assert = require("node:assert/strict");
const { test } = require("node:test");
const express = require("express");

process.env.CORS_ALLOWED_ORIGINS = "http://portal.test,http://second-portal.test";
const {
	AUTH_COOKIE_NAME,
	readCookie,
	setSessionCookie,
	sessionCsrfProtection,
} = require("../dist/security/session.js");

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

test("the application session cookie is HttpOnly and contains no profile id", async () => {
	await withServer(
		(app) => app.get("/login", (req, res) => {
			setSessionCookie(req, res, "secret-token", Math.floor(Date.now() / 1000) + 60);
			res.json({ code: 200, userInfo: { name: "Admin" } });
		}),
		async (url) => {
			const response = await fetch(`${url}/login`);
			const cookie = response.headers.get("set-cookie") || "";
			const body = await response.text();

			assert.match(cookie, new RegExp(`^${AUTH_COOKIE_NAME}=secret-token`));
			assert.match(cookie, /HttpOnly/i);
			assert.match(cookie, /SameSite=Lax/i);
			assert.match(cookie, /profileId=;[^,]*Expires=Thu, 01 Jan 1970/i);
			assert.doesNotMatch(body, /secret-token|profileId/);
		},
	);
});

test("cookie-authenticated writes require a trusted Origin", async () => {
	await withServer(
		(app) => {
			app.use(sessionCsrfProtection);
			app.post("/write", (_req, res) => res.sendStatus(204));
			app.post("/api/v1/session/login", (_req, res) => res.sendStatus(204));
		},
		async (url) => {
			const cookie = `${AUTH_COOKIE_NAME}=secret-token`;
			assert.equal((await fetch(`${url}/write`, { method: "POST", headers: { cookie, origin: "https://evil.test" } })).status, 403);
			assert.equal((await fetch(`${url}/write`, { method: "POST", headers: { cookie, origin: "http://portal.test" } })).status, 204);
			assert.equal((await fetch(`${url}/write`, { method: "POST", headers: { cookie, origin: "https://evil.test", authorization: "Bearer api-client-token" } })).status, 204);
			assert.equal((await fetch(`${url}/api/v1/session/login`, { method: "POST", headers: { origin: "https://evil.test" } })).status, 403);
			assert.equal((await fetch(`${url}/api/v1/session/login`, { method: "POST", headers: { origin: "http://portal.test" } })).status, 204);
		},
	);
});

test("the server can read the HttpOnly cookie without exposing it to clients", () => {
	const request = { headers: { cookie: `theme=dark; ${AUTH_COOKIE_NAME}=secret%20token` } };
	assert.equal(readCookie(request, AUTH_COOKIE_NAME), "secret token");
});

test("the application cookie name can be configured per project", () => {
	const sessionPath = require.resolve("../dist/security/session.js");
	const originalName = process.env.AUTH_COOKIE_NAME;
	process.env.AUTH_COOKIE_NAME = "token_project_a";
	delete require.cache[sessionPath];
	assert.equal(require(sessionPath).AUTH_COOKIE_NAME, "token_project_a");
	if (originalName === undefined) delete process.env.AUTH_COOKIE_NAME;
	else process.env.AUTH_COOKIE_NAME = originalName;
	delete require.cache[sessionPath];
});
