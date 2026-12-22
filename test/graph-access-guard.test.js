/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 */

// Counter-audit of 22/12/2026, N5 and N8: some routes of spinal-organ-api-server find a node by its
// static id or its name, without the check made on a dynamic id. The requests go through the real
// middlewares and routes, on a graph in memory.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");

require("ts-node/register/transpile-only");
const express = require("express");
const { FileSystem } = require("spinal-core-connectorjs");
const { SpinalContext, SpinalGraph, SpinalGraphService, SpinalNode } = require("spinal-env-viewer-graph-service");
const { SPINAL_RELATION_PTR_LST_TYPE } = require("spinal-model-graph");
const { SpinalAPIMiddleware } = require("../src/middlewares/SpinalAPIMiddleware.ts");
const { authenticateRequest, errorHandler, useApiMiddleWare } = require("../src/middlewares/expressMiddleware.ts");
const { authorizationInstance } = require("../src/services/authorization.service.ts");
const { AppProfileService, TokenService, UserProfileService } = require("../src/services");

const middleware = SpinalAPIMiddleware.getInstance();
const PROFILES = { writer: "UserProfile", reader: "UserProfile", admin: "AdminProfile" };
let server, writable, readable, hidden, reached;
const rooms = {};

function profileNode(id) {
	return { id, getType: () => ({ get: () => PROFILES[id] }), info: { type: { get: () => PROFILES[id] } } };
}

async function room(context, name) {
	const node = new SpinalNode(name, "geographicRoom");
	await context.addChildInContext(node, "hasRoom", SPINAL_RELATION_PTR_LST_TYPE, context);
	return node;
}

before(async () => {
	const graph = new SpinalGraph("graph");
	[writable, readable, hidden] = ["Writable", "Readable", "Hidden"].map((name) => new SpinalContext(name));
	for (const context of [writable, readable, hidden]) await graph.addContext(context);
	rooms.writable = await room(writable, "Room W");
	rooms.readable = await room(readable, "Room R");
	rooms.hidden = await room(hidden, "Room H");
	for (const node of [writable, readable, hidden, ...Object.values(rooms)]) SpinalGraphService._addNode(node);
	// known by the graph only, not loaded in SpinalGraphService
	const unloaded = await room(hidden, "Room not loaded");
	delete SpinalGraphService.nodes[unloaded.getId().get()];
	rooms.unloaded = unloaded;

	for (const id of ["writer", "reader"]) {
		const profileGraph = new SpinalGraph(id);
		await profileGraph.addContext(writable);
		await profileGraph.addContext(readable);
		middleware.addProfileToMap(id, profileGraph);
	}
	middleware.addProfileToMap("admin", graph);
	middleware.getGraph = async () => graph;
	middleware._getProfileNode = async (id) => profileNode(id);
	AppProfileService.getInstance()._getAppProfileNode = async () => undefined;
	UserProfileService.getInstance()._getUserProfileNode = async (id) => profileNode(id);
	authorizationInstance.getWritableContextIds = async (profile) => (profile.id === "writer" ? [writable.getId().get()] : []);
	TokenService.getInstance().tokenIsValid = async (token) => (PROFILES[token] ? { profile: { profileId: token }, userInfo: { name: token } } : null);

	const app = express();
	useApiMiddleWare(app);
	authenticateRequest(app);
	require("spinal-organ-api-server/build/routes/contexts/findInContext")(console, app, middleware);
	// stands for the routes behind the guard: tells whether the request reached them
	app.use((req, res) => {
		reached = `${req.method} ${req.path}`;
		res.status(200).json({ reached });
	});
	app.use(errorHandler);
	server = app.listen(0, "127.0.0.1");
	await new Promise((resolve) => server.once("listening", resolve));
});

after(() => server.close());

async function send(profile, method, path, body) {
	reached = undefined;
	const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
		method,
		headers: { authorization: `Bearer ${profile}`, "content-type": "application/json" },
		...(body !== undefined && { body: JSON.stringify(body) }),
	});
	return { status: response.status, text: await response.text(), reached };
}

const id = (node) => node.getId().get();
const command = (node, context) => ({ context, propertyReference: [{ dynamicId: "", staticId: id(node), keys: [{ key: "COMMAND_LIGHT", value: 1 }] }] });

test("a command by static id is refused on a context the profile may not modify", async () => {
	for (const [node, context] of [[rooms.readable, readable], [rooms.hidden, hidden]]) {
		const response = await send("writer", "POST", "/api/v1/node/command", command(node, id(context)));
		assert.equal(response.status, 401, context.getName().get());
		assert.equal(response.reached, undefined);
	}
});

test("a command by static id is accepted on a context the profile may modify", async () => {
	assert.equal((await send("writer", "POST", "/api/v1/node/command", command(rooms.writable, id(writable)))).status, 200);
});

test("a hidden context is refused by its name, even for a node that is not loaded", async () => {
	for (const context of ["Hidden", ["Hidden"], id(hidden), [[id(hidden)]]]) {
		assert.equal((await send("writer", "POST", "/api/v1/node/command", command(rooms.unloaded, context))).status, 401, JSON.stringify(context));
	}
});

test("a static id in the URL or the query string is checked too", async () => {
	assert.equal((await send("writer", "GET", `/api/v1/IoTNetworkContext/1/node/${id(rooms.hidden)}/find`)).status, 401);
	assert.equal((await send("writer", "GET", `/api/v1/any?node=${encodeURIComponent(id(rooms.hidden))}`)).status, 401);
	assert.equal((await send("writer", "GET", `/api/v1/any?node=${encodeURIComponent(id(rooms.readable))}`)).status, 200);
});

test("find_node_in_context reads the visible contexts only", async () => {
	const search = (context, name) => ({ context: id(context), optionSearchNodes: "name", array: [name] });
	const refused = await send("reader", "POST", "/api/v1/find_node_in_context", search(hidden, "Room H"));
	assert.equal(refused.status, 401);
	assert.doesNotMatch(refused.text, /Room H/);
	const accepted = await send("reader", "POST", "/api/v1/find_node_in_context", search(readable, "Room R"));
	assert.equal(accepted.status, 200);
	assert.match(accepted.text, /Room R/);
});

test("create_ticket is refused in a workflow named without the right to modify it", async () => {
	assert.equal((await send("writer", "POST", "/api/v1/ticket/create_ticket", { workflow: "Readable", process: "p", name: "t" })).status, 401);
	assert.equal((await send("writer", "POST", "/api/v1/ticket/create_ticket", { workflow: "Writable", process: "p", name: "Hidden" })).status, 200);
});

test("a profile that may modify no context sends no write request", async () => {
	for (const [method, path] of [["POST", "/api/v2/context"], ["POST", "/api/v1/workflow/create"], ["POST", "/API/v1/groupContext/create"]]) {
		assert.equal((await send("reader", method, path, { name: "new" })).status, 401, path);
		assert.equal((await send("writer", method, path, { name: "new" })).status, 200, path);
	}
	assert.equal((await send("reader", "POST", "/api/v1/node/read_multiple", [1])).status, 200);
});

test("the snapshot and the assignment of the analysis organs are for the administrator", async () => {
	const routes = [
		["POST", "/api/v1/snapshot/nodes"],
		["POST", "/API/v1/snapshot/nodes/"],
		["PUT", "/api/v1/analysis/organs/organ/assignment"],
		["POST", "/api/v1/analysis/organs/organ/analytics/1"],
		["DELETE", "/api/v1/analysis/organs/organ/analytics/1"],
	];
	for (const [method, path] of routes) {
		assert.equal((await send("writer", method, path, method === "DELETE" ? undefined : { enabled: false })).status, 401, path);
		assert.equal((await send("admin", method, path, method === "DELETE" ? undefined : { enabled: false })).status, 200, path);
	}
	assert.equal((await send("writer", "GET", "/api/v1/analysis/organs/organ/assignment")).status, 200);
});

test("the administrator is not limited", async () => {
	assert.equal((await send("admin", "POST", "/api/v1/node/command", command(rooms.hidden, id(hidden)))).status, 200);
});
