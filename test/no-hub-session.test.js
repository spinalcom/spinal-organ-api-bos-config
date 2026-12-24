/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Free Software license Agreement ("Agreement")
 * carefully.
 *
 * This Agreement is a legally binding contract between
 * the Licensee (as defined below) and SpinalCom that
 * sets forth the terms and conditions that govern your
 * use of the Program. By installing and/or using the
 * Program, you agree to abide by all the terms and
 * conditions stated or referenced herein.
 *
 * If you do not agree to abide by these terms and
 * conditions, do not demonstrate your acceptance and do
 * not install or use the Program.
 * You should have received a copy of the license along
 * with this file. If not, see
 * <http://resources.spinalcom.com/licenses.pdf>.
 */

// GET /api/v1/createSession opened a hub session with the API's own hub
// account and gave its number to the caller. It is gone: the path answers
// like any unknown path, and nothing in the API opens a hub session to give away.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test, before, after } = require("node:test");
const express = require("express");
const axios = require("axios");

require("ts-node/register/transpile-only");
const { SpinalNode } = require("spinal-env-viewer-graph-service");
const { TokenService } = require("../src/services/token.service.ts");
const { UserProfileService } = require("../src/services/userProfile.service.ts");
const { AppProfileService } = require("../src/services/appProfile.service.ts");
const { USER_PROFILE_TYPE } = require("../src/constant.ts");
const initExpress = require("../src/server.ts").default;

const OLD_PATH = "/api/v1/createSession";
const UNKNOWN_PATH = "/api/v1/no-such-route-for-this-test";
const TOKEN = "test-token-of-a-user-profile";
const SRC = path.resolve(__dirname, "../src");

const hubRequests = [];
let server;
let baseUrl;

before(async () => {
	// a valid token of a user profile, without Auth, Redis or a hub
	TokenService.getInstance().tokenIsValid = async (token) => (token === TOKEN ? { profile: { profileId: "profile-of-the-test" }, userInfo: { name: "test" } } : undefined);
	UserProfileService.getInstance()._getUserProfileNode = async () => new SpinalNode("profile", USER_PROFILE_TYPE);
	AppProfileService.getInstance()._getAppProfileNode = async () => undefined;

	// any request to the hub protocol path is recorded and never leaves
	for (const method of ["post", "get", "request"]) {
		const original = axios[method];
		axios[method] = function (...args) {
			const target = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
			if (String(target).includes("/sceen")) {
				hubRequests.push(`${method} ${target}`);
				return Promise.reject(new Error("no hub in this test"));
			}
			return original.apply(this, args);
		};
	}

	// this initExpress listens by itself on SERVER_PORT: a free port, plain http
	process.env.SERVER_PROTOCOL = "http";
	process.env.SERVER_PORT = "0";
	({ server } = await initExpress(undefined));
	if (!server.listening) await new Promise((resolve) => server.once("listening", resolve));
	baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

async function call(pathName, token) {
	const response = await fetch(new URL(pathName, baseUrl), {
		headers: token ? { Authorization: `Bearer ${token}` } : {},
		signal: AbortSignal.timeout(5000),
	});
	const body = (await response.text()).split(pathName).join("<path>");
	return { status: response.status, body };
}

test("the swagger and the generated routes no longer hold the route", () => {
	const swagger = require("../src/swagger/swagger.json");
	const paths = Object.keys(swagger.paths);

	assert.ok(paths.length > 0);
	assert.ok(!paths.some((p) => /createSession/i.test(p)), "a createSession path is still in the swagger");

	// the admin route list of expressMiddleware is built from these paths
	const adminRouteMatches = paths.filter((p) => new RegExp(`^${p.replace(/\{(.*?)\}/g, "(.*?)")}$`).test(OLD_PATH));
	assert.deepEqual(adminRouteMatches, []);

	const tags = Object.values(swagger.paths).flatMap((ops) => Object.values(ops).flatMap((op) => op.tags || []));
	assert.ok(!tags.includes("Hub session"));

	const routes = fs.readFileSync(path.join(SRC, "routes.ts"), "utf8");
	assert.ok(!routes.includes(`'${OLD_PATH}'`));
	assert.ok(!/HubSession/.test(routes));
});

test("without a token the old path answers like an unknown path", async () => {
	const unknown = await call(UNKNOWN_PATH);
	const old = await call(OLD_PATH);

	assert.equal(unknown.status, 401);
	assert.deepEqual(old, unknown);
});

test("with a valid token the old path is a plain 404, like an unknown path", async () => {
	const unknown = await call(UNKNOWN_PATH, TOKEN);
	const old = await call(OLD_PATH, TOKEN);

	assert.equal(unknown.status, 404);
	assert.deepEqual(old, unknown);
	assert.deepEqual(hubRequests, [], "a request went to the hub protocol path");
});

test("no source file opens a hub session to give it away", () => {
	const files = [];
	const walk = (dir) => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (/\.(ts|js)$/.test(entry.name)) files.push(full);
		}
	};
	walk(SRC);

	const offenders = files.filter((file) => {
		const text = fs.readFileSync(file, "utf8");
		// the hub protocol path, the login command of the hub protocol, the session id of its answer
		return /sceen\/_/.test(text) || /`U \$\{/.test(text) || /sessionNumber|_session_num/.test(text);
	});

	assert.deepEqual(offenders.map((f) => path.relative(SRC, f)), []);
	assert.ok(!fs.existsSync(path.join(SRC, "controllers/hubSession.controller.ts")));
	assert.ok(!fs.existsSync(path.join(SRC, "services/hubSession.service.ts")));
});
