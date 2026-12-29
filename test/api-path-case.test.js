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

const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");

require("ts-node/register/transpile-only");
const express = require("express");
const { authenticateRequest, errorHandler } = require("../src/middlewares/expressMiddleware.ts");

let server, baseUrl;
let reached = [];

before(async () => {
	const app = express();
	authenticateRequest(app);

	// string routes, like the ones of spinal-organ-api-server: Express matches them in any case
	for (const route of ["/api/v1/node/:id/read", "/api/v2/node/:id/read", "/BIM/file/:name"]) {
		app.get(route, (req, res) => {
			reached.push(req.originalUrl);
			res.send("reached");
		});
	}
	app.use(errorHandler);

	server = app.listen(0, "127.0.0.1");
	await new Promise((resolve) => server.once("listening", resolve));
	baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

for (const path of [
	"/api/v1/node/1/read",
	"/Api/v1/node/1/read",
	"/API/V1/node/1/read",
	"/api/v2/node/1/read",
	"/Api/v2/node/1/read",
	"/BIM/file/scene.glb",
	"/bim/file/scene.glb",
	"/Bim/File/scene.glb",
]) {
	test(`${path} is refused without a token`, async () => {
		reached = [];
		const response = await fetch(baseUrl + path);
		assert.equal(response.status, 401);
		assert.deepEqual(reached, []);
	});
}
