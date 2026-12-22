// End-to-end test of 22/12/2026: a route of spinal-organ-api-server that answers twice rejected its
// promise, and one malformed request of any connected user stopped the whole API
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const guard = path.resolve(__dirname, "../dist/utils/keepRunning.js");

test("a rejected promise without a handler is logged and the process goes on", () => {
	const script = `require(${JSON.stringify(guard)}).keepRunningAfterRejections(); Promise.reject(new Error("route failed")); setTimeout(() => console.log("still running"), 50);`;
	const { status, stdout, stderr } = spawnSync(process.execPath, ["-e", script], { encoding: "utf8" });
	assert.equal(status, 0, stderr);
	assert.match(stdout, /still running/);
	assert.match(stderr, /route failed/);
});

test("the API installs it before connecting to the hub", () => {
	const index = fs.readFileSync(path.resolve(__dirname, "../dist/index.js"), "utf8");
	const call = index.indexOf("keepRunningAfterRejections)(");
	assert.ok(call > 0 && call < index.indexOf(".connect("));
});
