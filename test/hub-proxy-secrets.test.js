const assert = require("node:assert/strict");
const { test } = require("node:test");
const express = require("express");
const bodyParser = require("body-parser");

const { hubGetRoutesWithSecrets, routesToProxy } = require("../dist/constant.js");
const { useHubProxy } = require("../dist/middlewares/expressMiddleware.js");

async function listen(app) {
	const server = app.listen(0, "127.0.0.1");
	await new Promise((resolve) => server.once("listening", resolve));
	return { server, url: `http://127.0.0.1:${server.address().port}` };
}

// a fake hub that records what reaches it
async function withHubAndApi(env, callback) {
	const received = [];
	const hub = express();
	hub.use(express.raw({ type: () => true }));
	hub.use((req, res) => {
		received.push({ method: req.method, url: req.originalUrl, contentType: req.headers["content-type"], body: req.body?.toString() || "" });
		res.send("hub");
	});
	const hubServer = await listen(hub);

	const previous = { ...process.env };
	Object.assign(process.env, { HUB_PROTOCOL: "http", HUB_HOST: "127.0.0.1", HUB_PORT: String(hubServer.server.address().port) }, env);
	const api = express();
	api.use(bodyParser.json());
	api.use(bodyParser.urlencoded({ extended: true }));
	useHubProxy(api);
	const apiServer = await listen(api);
	process.env = previous;

	try {
		await callback(apiServer.url, received);
	} finally {
		await new Promise((resolve) => apiServer.server.close(resolve));
		await new Promise((resolve) => hubServer.server.close(resolve));
	}
}

test("no GET route that takes a password is relayed to the hub", () => {
	for (const route of Object.keys(hubGetRoutesWithSecrets)) assert.ok(!routesToProxy.get.includes(route), route);
});

test("GET routes with passwords answer 410, name the POST route and never reach the hub", async () => {
	await withHubAndApi({}, async (url, received) => {
		const response = await fetch(`${url}/get_user_id?u=admin&p=secret`);
		const body = await response.json();
		assert.equal(response.status, 410);
		assert.equal(response.headers.get("cache-control"), "no-store");
		assert.deepEqual(body.replacement, { method: "POST", path: "/api/user_id" });
		assert.doesNotMatch(JSON.stringify(body), /secret/);

		for (const route of Object.keys(hubGetRoutesWithSecrets)) {
			assert.equal((await fetch(`${url}${route}?p=secret`)).status, 410, route);
		}
		assert.deepEqual(received, []);
	});
});

test("HUB_LEGACY_GET_AUTH_ROUTES=true relays the GET routes again, except /get_new_password", async () => {
	await withHubAndApi({ HUB_LEGACY_GET_AUTH_ROUTES: "true" }, async (url, received) => {
		assert.equal((await fetch(`${url}/get_user_id?u=admin&p=secret`)).status, 200);
		assert.equal((await fetch(`${url}/get_new_password?e=a`)).status, 410);
		assert.deepEqual(received.map((r) => r.url), ["/get_user_id?u=admin&p=secret"]);
	});
});

test("POST routes reach the hub with the credentials in the body, as JSON", async () => {
	await withHubAndApi({}, async (url, received) => {
		await fetch(`${url}/api/user_id`, {
			method: "POST",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body: "username=admin&password=s%26cret",
		});
		await fetch(`${url}/api/admin_id`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ username: "admin", password: "secret" }),
		});

		assert.equal(received.length, 2);
		assert.equal(received[0].url, "/api/user_id");
		assert.equal(received[0].contentType, "application/json");
		assert.deepEqual(JSON.parse(received[0].body), { username: "admin", password: "s&cret" });
		assert.equal(received[1].contentType, "application/json");
		assert.deepEqual(JSON.parse(received[1].body), { username: "admin", password: "secret" });
	});
});
