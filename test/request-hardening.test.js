/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 */

// Counter-audit of 22/12/2026: download route in another case (7.5.4.1), N6, N9, N11, N12, N13, N14, 7.7.4.5
const assert = require("node:assert/strict");
const { test } = require("node:test");

require("ts-node/register/transpile-only");
const express = require("express");
const { SpinalAPIMiddleware } = require("../src/middlewares/SpinalAPIMiddleware.ts");
const X = require("../src/middlewares/expressMiddleware.ts");
const { useLoginProxy } = require("../src/proxy/login/index.ts");
const { AdminProfileService } = require("../src/services/adminProfile.service.ts");
const { AppProfileService, TokenService, UserProfileService } = require("../src/services");

const TYPES = { user: "UserProfile", admin: "AdminProfile" };
const profileNode = (id) => ({ getType: () => ({ get: () => TYPES[id] }), info: { type: { get: () => TYPES[id] } } });
AppProfileService.getInstance()._getAppProfileNode = async () => undefined;
UserProfileService.getInstance()._getUserProfileNode = async (id) => profileNode(id);
// the profile of the tests holds every admin application
UserProfileService.getInstance().profileHasAccessToAdminApp = async () => ({});
AdminProfileService.getInstance()._adminNode = { getId: () => ({ get: () => "admin" }) };
TokenService.getInstance().tokenIsValid = async (token) => (TYPES[token] ? { profile: { profileId: token }, userInfo: { name: token } } : null);

async function withApp(configure, callback) {
	const app = express();
	await configure(app);
	app.use(X.errorHandler);
	const server = app.listen(0, "127.0.0.1");
	await new Promise((resolve) => server.once("listening", resolve));
	try {
		await callback(`http://127.0.0.1:${server.address().port}`);
	} finally {
		await new Promise((resolve) => server.close(resolve));
	}
}
const bearer = (token) => ({ authorization: `Bearer ${token}` });

test("a downloaded file is never active content, whatever the case of the URL", async () => {
	await withApp(
		(app) => {
			X.preventActiveFileExecution(app);
			app.use("/api/v1/node/:id/download_file", (_req, res) => res.set("Content-Type", "text/html").send("<script></script>"));
		},
		async (url) => {
			for (const path of ["/api/v1/node/1/download_file", "/API/v1/node/1/download_file", "/api/v1/node/1/DOWNLOAD_FILE", "/api/v1/node/1/Download_File/x"]) {
				const response = await fetch(url + path);
				assert.match(response.headers.get("content-type"), /octet-stream/, path);
				assert.equal(response.headers.get("content-disposition"), "attachment", path);
			}
		},
	);
});

test("only the administrator reaches the monitoring of the services", async () => {
	await withApp(
		(app) => {
			// spinal-agent-monitoring gives the method alone to app.use
			app.use(SpinalAPIMiddleware.getInstance().checkMonitoringToken);
			app.use((_req, res) => res.send("reached"));
		},
		async (url) => {
			for (const path of ["/monitoring/vm/apps/stop", "/MONITORING/vm/apps/stop", "/monitoring/all_vms"]) {
				assert.equal((await fetch(url + path)).status, 401, path);
				assert.equal((await fetch(url + path, { headers: bearer("user") })).status, 403, path);
				assert.equal((await fetch(url + path, { headers: bearer("admin") })).status, 200, path);
			}
			assert.equal((await fetch(`${url}/monitoring/health`)).status, 200);
		},
	);
});

test("/callback no longer opens a session", async () => {
	await withApp(
		async (app) => {
			X.useApiMiddleWare(app);
			await useLoginProxy(app);
		},
		async (url) => {
			for (const path of ["/callback", "/api/v1/callback"]) {
				const response = await fetch(url + path, { method: "POST", headers: { origin: "https://evil.example" }, body: new URLSearchParams({ data: "v1.a.b.c" }), redirect: "manual" });
				assert.equal(response.status, 410, path);
				assert.equal(response.headers.get("set-cookie"), null);
			}
		},
	);
});

test("a large body is only read after the authentication", async () => {
	await withApp(
		(app) => {
			X.useApiMiddleWare(app);
			app.use((req, res) => res.json({ length: req.body?.imageString?.length }));
		},
		async (url) => {
			const body = JSON.stringify({ imageString: "x".repeat(2 * 1024 * 1024) });
			for (const path of ["/api/v1/node/convert_base_64", "/api/v1/ticket/create_ticket", "/api/v1/ticket/create_ticket?mode=fast"]) {
				const headers = { "content-type": "application/json" };
				assert.equal((await fetch(url + path, { method: "POST", headers, body })).status, 401, path);
				const accepted = await fetch(url + path, { method: "POST", headers: { ...headers, ...bearer("user") }, body });
				assert.equal(accepted.status, 200, path);
				assert.equal((await accepted.json()).length, 2 * 1024 * 1024);
			}
		},
	);
});

test("only the administrator updates the server", async () => {
	const childProcess = require("node:child_process");
	const originalExec = childProcess.exec;
	const commands = [];
	childProcess.exec = (command, _options, callback) => (commands.push(command), callback(null, "done", ""));
	try {
		const { UpdateServerController } = require("../src/controllers/updateServer.controller.ts");
		await new UpdateServerController().updateServer({ headers: bearer("user"), body: {} });
		assert.deepEqual(commands, []);
		await new UpdateServerController().updateServer({ headers: bearer("admin"), body: {} });
		assert.equal(commands.length, 1);
	} finally {
		childProcess.exec = originalExec;
	}
});

test("the hub session of the service account is for the administrator, unless configured", async (t) => {
	const { HubSessionController } = require("../src/controllers/hubSession.controller.ts");
	const { HubSessionService } = require("../src/services/hubSession.service.ts");
	HubSessionService.getInstance().createSession = async () => "42";
	SpinalAPIMiddleware.getInstance().addProfileToMap("user", { _server_id: 1 });
	SpinalAPIMiddleware.getInstance().addProfileToMap("admin", { _server_id: 2 });
	t.after(() => delete process.env.HUB_SESSION_FOR_ALL_PROFILES);
	const session = (token) => new HubSessionController().createSession({ headers: bearer(token), body: {} });

	assert.equal((await session("user")).sessionNumber, undefined);
	assert.equal((await session("admin")).sessionNumber, 42);
	process.env.HUB_SESSION_FOR_ALL_PROFILES = "true";
	assert.equal((await session("user")).sessionNumber, 42);
});

test("repeated failures on a hub account route are blocked, successes are not counted", async () => {
	const hub = express();
	let calls = 0;
	hub.use(express.json());
	hub.use((req, res) => {
		calls++;
		if (req.body.password === "good") return res.send("168");
		return req.body.password === "refused" ? res.status(401).send("no") : res.send("-1");
	});
	const hubServer = hub.listen(0, "127.0.0.1");
	await new Promise((resolve) => hubServer.once("listening", resolve));
	const previous = { ...process.env };
	Object.assign(process.env, { HUB_PROTOCOL: "http", HUB_HOST: "127.0.0.1", HUB_PORT: String(hubServer.address().port), HUB_AUTH_MAX_ATTEMPTS: "3" });
	try {
		await withApp(
			(app) => {
				app.use(express.json());
				X.useHubProxy(app);
			},
			async (url) => {
				const login = async (username, password) => {
					const response = await fetch(`${url}/api/user_id`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password }) });
					return { status: response.status, text: await response.text() };
				};
				for (let i = 0; i < 5; i++) assert.deepEqual(await login("bob", "good"), { status: 200, text: "168" });
				assert.equal((await login("alice", "wrong")).text, "-1");
				assert.equal((await login("alice", "refused")).status, 401);
				assert.equal((await login("alice", "wrong")).text, "-1");
				const before = calls;
				assert.equal((await login("alice", "good")).status, 429);
				assert.equal((await login("ALICE ", "good")).status, 429);
				assert.equal(calls, before, "the hub is not asked while blocked");
				assert.equal((await login("bob", "good")).status, 200);
			},
		);
	} finally {
		process.env = previous;
		await new Promise((resolve) => hubServer.close(resolve));
	}
});

test("the error log carries no query string", () => {
	const lines = [];
	const original = console.error;
	console.error = (...args) => lines.push(args.join(" "));
	try {
		X.finalErrorHandler(new Error("late"), { method: "GET", originalUrl: "/x?p=secret" }, { headersSent: true }, () => {});
	} finally {
		console.error = original;
	}
	assert.match(lines[0], /GET \/x/);
	assert.doesNotMatch(lines[0], /secret/);
});
