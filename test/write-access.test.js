/*
 * Copyright 2022 SpinalCom - www.spinalcom.com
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


// Audit 7.1.4.2 (write access on the objects) and 7.1.4.3 (reads limited to the profile's graph):
// a standard profile reads the Spatial and Other contexts, and may modify Spatial only.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

require("ts-node/register/transpile-only");
const { FileSystem } = require("spinal-core-connectorjs");
const { SpinalContext, SpinalGraph, SpinalNode } = require("spinal-env-viewer-graph-service");
const { SPINAL_RELATION_PTR_LST_TYPE } = require("spinal-model-graph");
const nodeCreateRoute = require("spinal-organ-api-server/build/routes/nodes/nodeCreate");
const nodeDeleteRoute = require("spinal-organ-api-server/build/routes/nodes/nodeDelete");
const { SpinalAPIMiddleware } = require("../src/middlewares/SpinalAPIMiddleware.ts");
const { authorizationInstance } = require("../src/services/authorization.service.ts");
const { getAccessMode, runWithAccess, currentAccessMode, READ_ONLY_ROUTES } = require("../src/security/writeAccess.ts");
const { _formatAuthRes } = require("../src/utils/profileUtils.ts");

const middleware = SpinalAPIMiddleware.getInstance();
const STANDARD = "standard-profile";
const ADMIN = "admin-profile";

let lastServerId = 950000;
function inMemory(model) {
	FileSystem._objects[++lastServerId] = model;
	return lastServerId;
}

function fakeProfile(type) {
	return { getType: () => ({ get: () => type }) };
}

function fakeResponse() {
	return {
		statusCode: 200,
		status(code) {
			this.statusCode = code;
			return this;
		},
		json(body) {
			this.body = body;
			return this;
		},
		send(body) {
			this.body = body;
			return this;
		},
	};
}

function routeHandler(route, method, routePath) {
	const handlers = {};
	const app = { get() {}, post() {}, put() {}, patch() {}, delete() {}, use() {} };
	app[method] = (p, ...stack) => (handlers[p] = stack[stack.length - 1]);
	route(console, app, middleware);
	return handlers[routePath];
}

/** serves the request as the BOS does: classified from its method and URL */
async function serve(method, url, handler, req) {
	const res = fakeResponse();
	await runWithAccess(getAccessMode(method, url), () => handler(req, res));
	return res;
}

let spatial, other, building, hiddenBuilding, note, hiddenNote;

before(async () => {
	const graph = new SpinalGraph("graph");
	spatial = new SpinalContext("Spatial");
	other = new SpinalContext("Other");
	await graph.addContext(spatial);
	await graph.addContext(other);

	building = new SpinalNode("Building", "geographicBuilding");
	await spatial.addChildInContext(building, "hasGeographicBuilding", SPINAL_RELATION_PTR_LST_TYPE, spatial);
	hiddenBuilding = new SpinalNode("Hidden building", "geographicBuilding");
	const hiddenContext = new SpinalContext("Hidden");
	await graph.addContext(hiddenContext);
	await hiddenContext.addChildInContext(hiddenBuilding, "hasGeographicBuilding", SPINAL_RELATION_PTR_LST_TYPE, hiddenContext);

	// notes are in no context: they follow the node holding them
	note = new SpinalNode("note", "SpinalNote");
	await building.addChild(note, "hasNotes", SPINAL_RELATION_PTR_LST_TYPE);
	hiddenNote = new SpinalNode("hidden note", "SpinalNote");
	await hiddenBuilding.addChild(hiddenNote, "hasNotes", SPINAL_RELATION_PTR_LST_TYPE);

	const profileGraph = new SpinalGraph("standard profile graph");
	await profileGraph.addContext(spatial);
	await profileGraph.addContext(other);
	middleware.addProfileToMap(STANDARD, profileGraph);
	const adminGraph = new SpinalGraph("admin profile graph");
	await adminGraph.addContext(spatial);
	await adminGraph.addContext(other);
	middleware.addProfileToMap(ADMIN, adminGraph);

	middleware._getProfileNode = async (profileId) => fakeProfile(profileId === ADMIN ? "AdminProfile" : "UserProfile");
	authorizationInstance.getWritableContextIds = async (profile) => (profile.getType().get() === "UserProfile" ? [spatial.getId().get()] : []);
	middleware.setConnection({ load_ptr: (_serverId, callback) => callback(undefined) });
});

test("GET is a read, any other method a write unless its route only reads", () => {
	assert.equal(getAccessMode("GET", "/api/v1/node/12/read"), "read");
	assert.equal(getAccessMode("POST", "/api/v1/node/create"), "write");
	assert.equal(getAccessMode("PUT", "/api/v1/node/12/update"), "write");
	assert.equal(getAccessMode("DELETE", "/api/v1/node/12/delete"), "write");
	assert.equal(getAccessMode("POST", "/api/v1/node/read_multiple?x=1"), "read");
	assert.equal(getAccessMode("POST", "/api/v1/node/12/children"), "read");
	// refused by default: a route nobody classified is a write
	assert.equal(getAccessMode("POST", "/api/v1/some/new_route"), "write");
	assert.equal(getAccessMode("POST", "/api/v1/node/read_multiple/extra"), "write");
});

test("outside a classified request the access is a write", () => {
	assert.equal(currentAccessMode(), "write");
	assert.equal(runWithAccess("read", () => currentAccessMode()), "read");
});

test("every read-only route exists in spinal-organ-api-server", () => {
	const root = path.dirname(require.resolve("spinal-organ-api-server/build/routes/nodes/nodeCreate"));
	const routesDir = path.resolve(root, "..");
	const declared = new Set();
	const walk = (dir) => {
		for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
			const full = path.join(dir, entry.name);
			if (entry.isDirectory()) walk(full);
			else if (entry.name.endsWith(".js")) {
				for (const match of fs.readFileSync(full, "utf8").matchAll(/app\.(post|put|patch|delete)\(\s*['"`]([^'"`]+)/g)) declared.add(`${match[1].toUpperCase()} ${match[2]}`);
				// app.use answers every method (download_file)
				for (const match of fs.readFileSync(full, "utf8").matchAll(/app\.use\(\s*['"`]([^'"`]+)/g)) declared.add(`POST ${match[1]}`);
			}
		}
	};
	walk(routesDir);
	const missing = READ_ONLY_ROUTES.filter((route) => !declared.has(route));
	assert.deepEqual(missing, [], "listed as read-only but not served by spinal-organ-api-server");
});

test("a read loads an object of a context the profile reads but may not modify", async () => {
	const node = new SpinalNode("Room", "geographicRoom");
	await other.addChildInContext(node, "hasRoom", SPINAL_RELATION_PTR_LST_TYPE, other);
	assert.equal(await middleware.load(inMemory(node), STANDARD, "read"), node);
	await assert.rejects(middleware.load(inMemory(node), STANDARD, "write"), { code: 401 });
	assert.equal(await middleware.load(inMemory(building), STANDARD, "write"), building);
});

test("the admin profile may modify every context it reads", async () => {
	const node = new SpinalNode("Room 2", "geographicRoom");
	await other.addChildInContext(node, "hasRoom", SPINAL_RELATION_PTR_LST_TYPE, other);
	assert.equal(await middleware.load(inMemory(node), ADMIN, "write"), node);
});

test("POST /api/v1/node/create under a read-only context is refused, under a writable one accepted", async () => {
	const handler = routeHandler(nodeCreateRoute, "post", "/api/v1/node/create");
	const body = (parent) => ({ parentId: inMemory(parent), parentToChildRelationName: "hasChild", parentToChildRelationType: SPINAL_RELATION_PTR_LST_TYPE, name: "created", type: "test" });

	const readOnlyParent = new SpinalNode("read-only parent", "geographicFloor");
	await other.addChildInContext(readOnlyParent, "hasFloor", SPINAL_RELATION_PTR_LST_TYPE, other);
	const refused = await serve("POST", "/api/v1/node/create", handler, { body: body(readOnlyParent), profileId: STANDARD });
	assert.equal(refused.statusCode, 401);
	assert.equal(readOnlyParent.getChildrenIds().length, 0, "nothing created");

	const accepted = await serve("POST", "/api/v1/node/create", handler, { body: body(building), profileId: STANDARD });
	assert.equal(accepted.statusCode, 201);
});

test("DELETE /api/v1/node/:id/delete of an object of a read-only context is refused", async () => {
	const handler = routeHandler(nodeDeleteRoute, "delete", "/api/v1/node/:id/delete");
	const node = new SpinalNode("kept", "geographicRoom");
	await other.addChildInContext(node, "hasRoom", SPINAL_RELATION_PTR_LST_TYPE, other);
	const id = inMemory(node);

	const res = await serve("DELETE", `/api/v1/node/${id}/delete`, handler, { params: { id: String(id) }, profileId: STANDARD });
	assert.equal(res.statusCode, 401);
	assert.ok(other.getChildrenIds().includes(node.getId().get()) || (await other.getChildren("hasRoom")).includes(node), "still in its context");
});

test("a note follows the node holding it, for reads and writes (it used to be given to any profile)", async () => {
	assert.equal(await middleware.load(inMemory(note), STANDARD, "read"), note);
	assert.equal(await middleware.load(inMemory(note), STANDARD, "write"), note);
	await assert.rejects(middleware.load(inMemory(hiddenNote), STANDARD, "read"), { code: 401 });
});

test("an object outside the profile's graph is refused, read or write", async () => {
	await assert.rejects(middleware.load(inMemory(hiddenBuilding), STANDARD, "read"), { code: 401 });
	await assert.rejects(middleware.load(inMemory(hiddenBuilding), STANDARD, "write"), { code: 401 });
	const orphan = new SpinalNode(".config", "SpinalBOSConfig");
	await assert.rejects(middleware.load(inMemory(orphan), STANDARD, "read"), { code: 401 });
});

test("writable contexts are kept as one JSON string, and removed with the read access", () => {
	const twin = new SpinalNode("twin ref", "digitalTwin");
	authorizationInstance._writeWritableContextIds(twin, ["a", "b", "a"]);
	assert.equal(typeof twin.info.writableContextIds.get(), "string");
	assert.deepEqual(authorizationInstance._readWritableContextIds(twin), ["a", "b"]);
	authorizationInstance._removeWritableContextIds(twin, ["a"]);
	assert.deepEqual(authorizationInstance._readWritableContextIds(twin), ["b"]);
	twin.info.writableContextIds.set("not json");
	assert.deepEqual(authorizationInstance._readWritableContextIds(twin), []);
});

test("the profile answer says which contexts are writable", async () => {
	const res = await _formatAuthRes({ contexts: [spatial, other], writableContextIds: [spatial.getId().get()] });
	assert.deepEqual(res.contexts.map((context) => [context.name, context.writable]), [["Spatial", true], ["Other", false]]);
});
