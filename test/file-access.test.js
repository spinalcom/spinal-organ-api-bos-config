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

// A file is in no context: the profile can read it when it can read an object holding it (audit 7.1.4.3).
const assert = require("node:assert/strict");
const { test, before } = require("node:test");

require("ts-node/register/transpile-only");
const { Directory, File, FileSystem, Ptr } = require("spinal-core-connectorjs");
const { SpinalContext, SpinalGraph, SpinalNode } = require("spinal-env-viewer-graph-service");
const { SPINAL_RELATION_PTR_LST_TYPE } = require("spinal-model-graph");
const { SpinalAPIMiddleware } = require("../src/middlewares/SpinalAPIMiddleware.ts");
const { getAccessMode, runWithAccess } = require("../src/security/writeAccess.ts");

const middleware = SpinalAPIMiddleware.getInstance();
const PROFILE = "file-profile";
const ADMIN = "file-admin";
let lastServerId = 950000;
let readable, hidden, room, hiddenRoom;

const read = (file, profile = PROFILE) => {
	FileSystem._objects[++lastServerId] = file;
	return runWithAccess("read", () => middleware.load(lastServerId, profile));
};
const link = (parent, child, relation) => parent.addChild(child, relation, SPINAL_RELATION_PTR_LST_TYPE);

async function addRoom(context, name) {
	const node = new SpinalNode(name, "geographicRoom");
	await context.addChildInContext(node, "hasGeographicRoom", SPINAL_RELATION_PTR_LST_TYPE, context);
	return node;
}

/** the "hasFiles" directory node of an object */
async function directoryOf(holder) {
	const [existing] = await holder.getChildren("hasFiles");
	if (existing) return existing;
	const node = new SpinalNode("[Files]", "SpinalFiles", new Directory());
	await link(holder, node, "hasFiles");
	return node;
}

/** a file as documentation-service 1.6.3 stores it: it points to its node, linked under the directory */
async function documentIn(directory, name = "plan.pdf") {
	const file = new File(name);
	const node = new SpinalNode(name, "SpinalFile", file);
	file._info.add_attr({ node: new Ptr(node) });
	await link(directory, node, "DirectoryhasFiles");
	return file;
}

/** a file of the older format, once converted: it points to its document */
async function convertedFileIn(directory) {
	const file = new File("old.pdf");
	file._info.add_attr({ spinalDocument: new Ptr(await documentIn(directory, "old.pdf")) });
	return file;
}

/** a file of the older format, once listed by the api-server: it points to its directory node */
function listedFileIn(directory) {
	const file = new File("listed.pdf");
	file._info.add_attr({ directoryNode: new Ptr(directory) });
	return file;
}

before(async () => {
	readable = new SpinalContext("Spatial");
	hidden = new SpinalContext("Other");
	room = await addRoom(readable, "Room");
	hiddenRoom = await addRoom(hidden, "Hidden room");
	for (const [id, contexts] of [[PROFILE, [readable]], [ADMIN, [readable]]]) {
		const graph = new SpinalGraph(id);
		for (const context of contexts) await graph.addContext(context);
		middleware.addProfileToMap(id, graph);
	}
	middleware.isAdminProfile = async (profileId) => profileId === ADMIN;
});

test("a file of an object the profile can read is given", async () => {
	const file = await documentIn(await directoryOf(room));
	assert.equal(await read(file), file);
});

test("a file of an object outside the profile's contexts is refused", async () => {
	await assert.rejects(read(await documentIn(await directoryOf(hiddenRoom))), { code: 401 });
});

test("a converted file of the older format follows its object too", async () => {
	const file = await convertedFileIn(await directoryOf(room));
	assert.equal(await read(file), file);
	await assert.rejects(read(await convertedFileIn(await directoryOf(hiddenRoom))), { code: 401 });
});

test("a listed file of the older format follows its object too", async () => {
	const file = listedFileIn(await directoryOf(room));
	assert.equal(await read(file), file);
	await assert.rejects(read(listedFileIn(await directoryOf(hiddenRoom))), { code: 401 });
});

test("a file in a sub-folder follows the object holding the root folder", async () => {
	for (const [holder, allowed] of [[room, true], [hiddenRoom, false]]) {
		const folder = new SpinalNode("Folder", "SpinalDirectory");
		await link(await directoryOf(holder), folder, "DirectoryhasDirectory");
		const file = await documentIn(folder);
		if (allowed) assert.equal(await read(file), file);
		else await assert.rejects(read(file), { code: 401 });
	}
});

test("a file shared by two objects is given when one of them can be read", async () => {
	const file = await documentIn(await directoryOf(hiddenRoom));
	await link(await directoryOf(room), await file._info.node.load(), "DirectoryhasFiles");
	assert.equal(await read(file), file);
});

test("folders holding each other do not block the check", { timeout: 2000 }, async () => {
	const a = new SpinalNode("A", "SpinalDirectory");
	const b = new SpinalNode("B", "SpinalDirectory");
	await link(a, b, "DirectoryhasDirectory");
	await link(b, a, "DirectoryhasDirectory");
	await assert.rejects(read(await documentIn(a)), { code: 401 });
});

test("a file with no link to an object is given to the administrator only", { timeout: 2000 }, async () => {
	const file = new File("unknown.pdf");
	await assert.rejects(read(file), { code: 401 });
	assert.equal(await read(file, ADMIN), file);

	const emptyPointer = new File("empty.pdf");
	emptyPointer._info.add_attr({ node: new Ptr(0) });
	await assert.rejects(read(emptyPointer), { code: 401 });
});

test("downloading is a read, with POST too: the portal downloads with POST", () => {
	assert.equal(getAccessMode("POST", "/api/v1/node/42/download_file"), "read");
	assert.equal(getAccessMode("POST", "/api/v1/node/42/upload_file"), "write");
	assert.equal(getAccessMode("DELETE", "/api/v1/node/42/delete_file/43"), "write");
});
