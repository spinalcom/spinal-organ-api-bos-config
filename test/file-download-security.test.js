const assert = require("node:assert/strict");
const { test } = require("node:test");

require("ts-node/register/transpile-only");
const { enforceSafeFileDownload } = require("../src/middlewares/expressMiddleware.ts");

test("download responses cannot restore an active browser MIME type", () => {
	const headers = new Map();
	const response = {
		setHeader(name, value) {
			headers.set(name.toLowerCase(), value);
			return this;
		},
	};

	enforceSafeFileDownload({}, response, () => {
		// Simulates the upstream route guessing text/html from an uploaded filename.
		response.setHeader("Content-Type", "text/html");
	});

	assert.equal(headers.get("content-type"), "application/octet-stream");
	assert.equal(headers.get("content-disposition"), "attachment");
	assert.equal(headers.get("x-content-type-options"), "nosniff");
	assert.equal(headers.get("content-security-policy"), "default-src 'none'; sandbox");
});
