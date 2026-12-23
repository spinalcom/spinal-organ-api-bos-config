const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { SpinalGraph, SpinalContext, SpinalNode, SpinalGraphService } = require("spinal-env-viewer-graph-service");
const { serviceDocumentation } = require("spinal-env-viewer-plugin-documentation-service");
const { SpinalBmsEndpoint } = require("spinal-model-bmsnetwork");
const { spinalControlPointService } = require("spinal-env-viewer-plugin-control-endpoint-service");
const { BuildingSummaryController } = require("../dist/controllers/buildingSummary.controller");
const { AuthentificationService } = require("../dist/services");
const SpinalAPIMiddleware = require("../dist/middlewares/SpinalAPIMiddleware").default;

const TICKET = "AuthPlatform aaa.bbb.ccc";
const request = (authorization) => ({ headers: authorization ? { authorization } : {} });
const middleware = SpinalAPIMiddleware.getInstance();
const authService = AuthentificationService.getInstance();
const originals = { getGraph: middleware.getGraph, verify: authService.verifyAuthPlatformRequest, origins: process.env.CORS_ALLOWED_ORIGINS };
let graph, building, asked;

before(async () => {
	process.env.CORS_ALLOWED_ORIGINS = "http://portal.test,http://wall.test/";
	graph = new SpinalGraph("twin");
	await SpinalGraphService.setGraph(graph);
	await graph.addContext(new SpinalContext("Other", "otherContext"));
	const context = new SpinalContext("Spatial", "geographicContext");
	await graph.addContext(context);
	building = new SpinalNode("Tower", "geographicBuilding");
	await context.addChildInContext(building, "hasGeographicBuilding", "PtrLst", context);
	for (const name of ["R0", "R1"]) await building.addChildInContext(new SpinalNode(name, "geographicFloor"), "hasGeographicFloor", "PtrLst", context);
	await serviceDocumentation.addAttributeByCategoryName(building, "Spatial", "area", "120.5");
	await serviceDocumentation.addAttributeByCategoryName(building, "Spinal Building Information", "Adresse", " 10 rue de Rivoli ");
	await serviceDocumentation.addAttributeByCategoryName(building, "Spinal Building Information", "Ville", "Paris");

	const profile = new SpinalNode("KPI", "controlPointGroup");
	await building.addChild(profile, spinalControlPointService.ROOM_TO_CONTROL_GROUP, "PtrLst");
	const endpoint = new SpinalBmsEndpoint("Power", "path", 42, "kW", "Real", "type", "id");
	await profile.addChild(new SpinalNode("Power", "BmsEndpoint", endpoint), SpinalBmsEndpoint.relationName, "PtrLst");

	middleware.getGraph = async () => graph;
	authService.verifyAuthPlatformRequest = async (token, operation) => {
		asked.push([token, operation]);
		return token === "aaa.bbb.ccc" && operation === "building-summary";
	};
});
after(() => {
	middleware.getGraph = originals.getGraph;
	authService.verifyAuthPlatformRequest = originals.verify;
	if (originals.origins === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
	else process.env.CORS_ALLOWED_ORIGINS = originals.origins;
});

async function read(authorization) {
	asked = [];
	const controller = new BuildingSummaryController();
	const body = await controller.getBuildingSummary(request(authorization));
	return { status: controller.getStatus(), body };
}

test("a signed building-summary request reads the building", async () => {
	const { status, body } = await read(TICKET);
	assert.equal(status, 200);
	assert.deepEqual(body, {
		name: "Tower",
		address: "10 rue de Rivoli, Paris",
		area: 120.5,
		floors: 2,
		indicators: [{ profileName: "KPI", endpoints: [{ name: "Power", currentValue: 42, unit: "kW" }] }],
		portalUrls: ["http://portal.test", "http://wall.test"],
	});
	assert.deepEqual(asked, [["aaa.bbb.ccc", "building-summary"]]);
});

test("without a valid signature nothing is read, whatever the other token", async () => {
	middleware.getGraph = async () => assert.fail("the graph must not be read");
	try {
		for (const authorization of [undefined, "Bearer aaa.bbb.ccc", "AuthPlatform other.bbb.ccc", "AuthPlatform nonsense"]) {
			const { status, body } = await read(authorization);
			assert.equal(status, 401, String(authorization));
			assert.deepEqual(Object.keys(body), ["message"]);
		}
	} finally {
		middleware.getGraph = async () => graph;
	}
});

test("a digital twin without building is a 404", async () => {
	middleware.getGraph = async () => new SpinalGraph("empty");
	try {
		assert.equal((await read(TICKET)).status, 404);
	} finally {
		middleware.getGraph = async () => graph;
	}
});

test("unreadable indicators do not hide the area and the floors", async () => {
	const original = SpinalGraphService.getChildren;
	SpinalGraphService.getChildren = async () => { throw new Error("broken endpoint"); };
	try {
		const { status, body } = await read(TICKET);
		assert.deepEqual([status, body.floors, body.area, body.indicators], [200, 2, 120.5, []]);
	} finally {
		SpinalGraphService.getChildren = original;
	}
});

test("the city is not repeated, and a building without address is still read", async () => {
	const attributes = await serviceDocumentation.getAttributesByCategory(building, "Spinal Building Information");
	const address = attributes.find((attribute) => attribute.label.get() === "Adresse");
	address.value.set("10 rue de Rivoli, 75001 PARIS");
	assert.equal((await read(TICKET)).body.address, "10 rue de Rivoli, 75001 PARIS");
	attributes.forEach((attribute) => attribute.value.set(""));
	assert.deepEqual([(await read(TICKET)).status, (await read(TICKET)).body.address], [200, ""]);
});

test("the placeholder of an address nobody filled in is not an address", async () => {
	const attributes = await serviceDocumentation.getAttributesByCategory(building, "Spinal Building Information");
	attributes.forEach((attribute) => attribute.value.set("To configure"));
	assert.equal((await read(TICKET)).body.address, "");
});
