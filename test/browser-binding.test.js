const assert = require("node:assert/strict");
const { test } = require("node:test");
const express = require("express");
const jwt = require("jsonwebtoken");

const session = require("../dist/security/session.js");
const { getToken } = require("../dist/security/utils.js");

const { AUTH_COOKIE_NAME, BROWSER_BINDING_COOKIE_NAME, createBrowserBinding, findBrowserBindingSecret, isTokenUsableFromRequest } = session;
const sign = (payload) => jwt.sign(payload, "browser-binding-test-secret");
const request = (headers = {}, body = {}) => ({ headers, body });

test("a token bound to a browser is only accepted with its binding secret", () => {
	const binding = createBrowserBinding();
	const bound = sign({ userId: "alice", platformId: "platform-1", bnd: binding.hash });
	const bindingCookie = `${BROWSER_BINDING_COOKIE_NAME}=${binding.secret}`;

	// copied out of the browser and sent alone: refused, as a header, a cookie or a body field
	assert.equal(getToken(request({ authorization: `Bearer ${bound}` })), undefined);
	assert.equal(getToken(request({ cookie: `${AUTH_COOKIE_NAME}=${bound}` })), undefined);
	assert.equal(getToken(request({}, { token: bound })), undefined);
	assert.equal(getToken(request({ cookie: `${AUTH_COOKIE_NAME}=${bound}; ${BROWSER_BINDING_COOKIE_NAME}=${createBrowserBinding().secret}` })), undefined);

	// from the browser that holds it, even with a former binding cookie sent first
	assert.equal(getToken(request({ cookie: `${AUTH_COOKIE_NAME}=${bound}; ${bindingCookie}` })), bound);
	assert.equal(getToken(request({ cookie: `${BROWSER_BINDING_COOKIE_NAME}=former; ${AUTH_COOKIE_NAME}=${bound}; ${bindingCookie}` })), bound);

	// the portal server gives the secret it received in the body of getTokenData
	assert.equal(isTokenUsableFromRequest(request(), bound), false);
	assert.equal(isTokenUsableFromRequest(request(), bound, [binding.secret]), true);
	assert.equal(findBrowserBindingSecret(bound, ["other", binding.secret]), binding.secret);
});

test("tokens bound to nothing (applications, scripts, sessions opened before) work as before", () => {
	const unbound = sign({ userId: "alice", platformId: "platform-1" });
	assert.equal(getToken(request({ authorization: `Bearer ${unbound}` })), unbound);
	assert.equal(getToken(request({ cookie: `${AUTH_COOKIE_NAME}=${unbound}` })), unbound);
	assert.equal(getToken(request({}, { token: unbound })), unbound);
});

test("the binding cookie is set with the session cookie and removed at logout", async () => {
	const app = express();
	app.get("/login", (req, res) => {
		session.setSessionCookie(req, res, "the-token", Math.floor(Date.now() / 1000) + 60, "the-secret");
		res.sendStatus(204);
	});
	app.get("/legacy", (req, res) => {
		session.setSessionCookie(req, res, "the-token", Math.floor(Date.now() / 1000) + 60);
		res.sendStatus(204);
	});
	app.get("/logout", (req, res) => {
		session.clearSessionCookie(req, res);
		res.sendStatus(204);
	});
	const server = app.listen(0, "127.0.0.1");
	await new Promise((resolve) => server.once("listening", resolve));
	const url = `http://127.0.0.1:${server.address().port}`;
	try {
		const login = (await fetch(`${url}/login`)).headers.getSetCookie();
		const binding = login.find((cookie) => cookie.startsWith(`${BROWSER_BINDING_COOKIE_NAME}=`));
		assert.match(binding, /^[^=]+=the-secret;/);
		assert.match(binding, /HttpOnly/i);
		assert.match(binding, /SameSite=Lax/i);

		const legacy = (await fetch(`${url}/legacy`)).headers.getSetCookie();
		assert.ok(!legacy.some((cookie) => cookie.startsWith(`${BROWSER_BINDING_COOKIE_NAME}=`)));

		const logout = (await fetch(`${url}/logout`)).headers.getSetCookie();
		assert.ok(logout.some((cookie) => cookie.startsWith(`${BROWSER_BINDING_COOKIE_NAME}=;`)));
		assert.ok(logout.some((cookie) => cookie.startsWith(`${AUTH_COOKIE_NAME}=;`)));
	} finally {
		await new Promise((resolve) => server.close(resolve));
	}
});
