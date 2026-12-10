const assert = require("node:assert/strict");
const { test } = require("node:test");
const { checkBosEnv } = require("../dist/utils/envCheck.js");

const valid = {
	USER_ID: "168",
	USER_MDP: "test-password",
	HUB_PROTOCOL: "http",
	HUB_HOST: "127.0.0.1",
	HUB_PORT: "8880",
	SERVER_PORT: "8887",
	AUTH_COOKIE_NAME: "token_demo",
	CORS_ALLOWED_ORIGINS: "https://wall-demo.test",
	BOS_TOKEN_SECRET: "test-secret",
	BOS_ALLOW_HTTP_LOOPBACK_AUTH: "false",
};

test("accepts a complete .env", () => {
	assert.deepEqual(checkBosEnv(valid), { errors: [], warnings: [] });
});

test("refuses the template values that would break the hub connection", () => {
	const { errors } = checkBosEnv({ ...valid, USER_ID: "xxx", USER_MDP: "", HUB_PORT: "xxxx0", HUB_PROTOCOL: "" });
	for (const pattern of [/USER_ID is still the template value/, /USER_MDP is missing/, /HUB_PORT is not a number/, /HUB_PROTOCOL is missing/]) assert.match(errors.join("\n"), pattern);
});

test("refuses a CORS entry that is not an origin and a wrong SameSite", () => {
	const { errors } = checkBosEnv({ ...valid, CORS_ALLOWED_ORIGINS: "https://wall-demo.test/,wall", AUTH_COOKIE_SAME_SITE: "loose" });
	assert.equal(errors.length, 3);
});

test("warns on the settings to change in production", () => {
	const { errors, warnings } = checkBosEnv({ ...valid, AUTH_COOKIE_NAME: "", BOS_TOKEN_SECRET: "", BOS_ALLOW_HTTP_LOOPBACK_AUTH: "true", LOG_BODY: "yes", HUB_LEGACY_GET_AUTH_ROUTES: "true" });
	assert.equal(errors.length, 0);
	assert.equal(warnings.length, 5);
});
