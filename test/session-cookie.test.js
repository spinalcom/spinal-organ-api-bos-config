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

test("after a change of AUTH_COOKIE_DOMAIN, the newest session cookie is read and the former one is removed", async () => {
	const session = require("../dist/security/session.js");
	const originalDomain = process.env.AUTH_COOKIE_DOMAIN;
	process.env.AUTH_COOKIE_DOMAIN = "spinalcom.test";
	try {
		await withServer(
			(app) => {
				app.use(session.removeDuplicateSessionCookie);
				app.get("/read", (req, res) => res.json({ token: session.readCookie(req, AUTH_COOKIE_NAME) }));
				app.get("/login", (req, res) => {
					session.setSessionCookie(req, res, "new-token", Math.floor(Date.now() / 1000) + 60);
					res.sendStatus(204);
				});
				app.get("/logout", (req, res) => {
					session.clearSessionCookie(req, res);
					res.sendStatus(204);
				});
			},
			async (url) => {
				// the browser sends the former cookie (without domain, older) first
				const duplicated = { cookie: `${AUTH_COOKIE_NAME}=former-token; ${AUTH_COOKIE_NAME}=new-token` };
				const read = await fetch(`${url}/read`, { headers: duplicated });
				assert.deepEqual(await read.json(), { token: "new-token" });
				const cleanup = read.headers.getSetCookie();
				assert.equal(cleanup.length, 1);
				assert.match(cleanup[0], new RegExp(`^${AUTH_COOKIE_NAME}=;`));
				assert.doesNotMatch(cleanup[0], /Domain=/i);

				const single = await fetch(`${url}/read`, { headers: { cookie: `${AUTH_COOKIE_NAME}=new-token` } });
				assert.equal(single.headers.getSetCookie().length, 0);

				// login: the cookie without domain is removed, the one of the domain is set
				const login = (await fetch(`${url}/login`)).headers.getSetCookie().filter((c) => c.startsWith(`${AUTH_COOKIE_NAME}=`));
				assert.equal(login.length, 2);
				assert.ok(login.some((c) => /^[^=]+=;/.test(c) && !/Domain=/i.test(c)));
				assert.ok(login.some((c) => c.includes("new-token") && /Domain=spinalcom\.test/i.test(c)));

				// logout: both are removed
				const logout = (await fetch(`${url}/logout`)).headers.getSetCookie().filter((c) => c.startsWith(`${AUTH_COOKIE_NAME}=;`));
				assert.equal(logout.length, 2);
				assert.ok(logout.some((c) => /Domain=spinalcom\.test/i.test(c)));
				assert.ok(logout.some((c) => !/Domain=/i.test(c)));
			},
		);
	} finally {
		if (originalDomain === undefined) delete process.env.AUTH_COOKIE_DOMAIN;
		else process.env.AUTH_COOKIE_DOMAIN = originalDomain;
	}
});
