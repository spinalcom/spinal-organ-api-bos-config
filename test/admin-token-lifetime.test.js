const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const { mkdtemp, readFile, rmdir, stat, unlink, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { parse } = require("dotenv");
const jwt = require("jsonwebtoken");

require("ts-node/register/transpile-only");
const { DEFAULT_ADMIN_TOKEN_TTL_MINUTES, getAdminTokenTtlMinutes, TokenService } = require("../src/services/token.service.ts");
const { deriveBosKey, provisionBosTokenSecret } = require("../src/security/bosKeys.ts");
const { configServiceInstance } = require("../src/services/configFile.service.ts");
const { TOKEN_LIST_CONTEXT_NAME } = require("../src/constant.ts");
const { AuthError } = require("../src/security/AuthError.ts");
const { SpinalContext } = require("spinal-env-viewer-graph-service");
const RedisMiddleware = require("../src/middlewares/SpinalRedisMiddleware.ts").default;

const originalValue = process.env.ADMIN_TOKEN_TTL_MINUTES;

afterEach(() => {
	if (originalValue === undefined) delete process.env.ADMIN_TOKEN_TTL_MINUTES;
	else process.env.ADMIN_TOKEN_TTL_MINUTES = originalValue;
});

test("admin tokens default to 24 hours", () => {
	delete process.env.ADMIN_TOKEN_TTL_MINUTES;
	assert.equal(DEFAULT_ADMIN_TOKEN_TTL_MINUTES, 24 * 60);
	assert.equal(getAdminTokenTtlMinutes(), 24 * 60);
});

test("admin token duration can be shortened but never exceeds 24 hours", () => {
	process.env.ADMIN_TOKEN_TTL_MINUTES = "30";
	assert.equal(getAdminTokenTtlMinutes(), 30);
	process.env.ADMIN_TOKEN_TTL_MINUTES = "26280000";
	assert.equal(getAdminTokenTtlMinutes(), 24 * 60);
});

test("a token issued for longer before the limit stops working after 24 hours", async (t) => {
	configureRoot(t);
	const start = 1_800_000_000_000;
	let now = start;
	t.mock.method(Date, "now", () => now);
	const service = new TokenService();
	service.context = new SpinalContext("test-tokens");
	t.mock.method(RedisMiddleware.getInstance(), "set", async () => {});
	const key = deriveBosKey("jwt-signing");

	for (const options of [{ expiresIn: "50y" }, {}]) {
		now = start;
		const token = jwt.sign({ userId: "local-admin" }, key, options);
		await service.addTokenToContext(token, {});
		assert.equal((await service.tokenIsValid(token)).exp, start / 1000 + 24 * 60 * 60);
		now = start + 24 * 60 * 60 * 1000;
		await assert.rejects(service.tokenIsValid(token), AuthError);
		await assert.rejects(service.verifyTokenForAdmin(token), { name: "TokenExpiredError" });
	}
});

test("invalid admin token durations fall back to 24 hours", () => {
	for (const value of ["", "invalid", "0", "-1", "1.5"]) {
		process.env.ADMIN_TOKEN_TTL_MINUTES = value;
		assert.equal(getAdminTokenTtlMinutes(), 24 * 60);
	}
});

function configureRoot(t) {
	const previous = process.env.BOS_TOKEN_SECRET;
	const root = Buffer.alloc(32, 1);
	process.env.BOS_TOKEN_SECRET = root.toString("base64");
	t.after(() => {
		if (previous === undefined) delete process.env.BOS_TOKEN_SECRET;
		else process.env.BOS_TOKEN_SECRET = previous;
	});
	return root;
}

async function temporaryEnv(t) {
	configureRoot(t);
	delete process.env.BOS_TOKEN_SECRET;
	const directory = await mkdtemp(join(tmpdir(), "bos-key-test-"));
	const envPath = join(directory, ".env");
	t.after(async () => {
		await unlink(envPath);
		await rmdir(directory);
	});
	return envPath;
}

test("startup creates a private .env and reuses the saved signing root across restarts", async (t) => {
	const envPath = await temporaryEnv(t);
	await provisionBosTokenSecret(envPath, async () => true);
	const saved = await readFile(envPath, "utf8");
	const root = process.env.BOS_TOKEN_SECRET;
	assert.equal(Buffer.from(root, "base64").length, 32);
	assert.equal(parse(saved).BOS_TOKEN_SECRET, root);
	assert.equal((await stat(envPath)).mode & 0o777, 0o600);
	delete process.env.BOS_TOKEN_SECRET;
	await provisionBosTokenSecret(envPath, async () => assert.fail("must not generate a replacement"));
	assert.equal(process.env.BOS_TOKEN_SECRET, root);
	assert.equal(await readFile(envPath, "utf8"), saved);
});

test("startup fills an empty root without changing other .env settings", async (t) => {
	const envPath = await temporaryEnv(t);
	await writeFile(envPath, 'ORGAN_NAME="example"\nBOS_TOKEN_SECRET=""');
	await provisionBosTokenSecret(envPath, async () => true);
	assert.deepEqual(parse(await readFile(envPath, "utf8")), {
		ORGAN_NAME: "example",
		BOS_TOKEN_SECRET: process.env.BOS_TOKEN_SECRET,
	});
});

test("startup does not replace a missing root when the graph already uses one", async (t) => {
	const envPath = await temporaryEnv(t);
	const contents = "ORGAN_NAME=example\n";
	await writeFile(envPath, contents);
	const tokens = new SpinalContext(TOKEN_LIST_CONTEXT_NAME);
	const graph = { getContext: async (name) => name === TOKEN_LIST_CONTEXT_NAME ? tokens : undefined };
	const originalGraph = configServiceInstance.graph;
	const originalConnection = configServiceInstance.hubConnect;
	t.after(() => {
		configServiceInstance.graph = originalGraph;
		configServiceInstance.hubConnect = originalConnection;
	});
	t.mock.method(configServiceInstance, "loadOrMakeConfigFile", async () => graph);
	await assert.rejects(configServiceInstance.init({}, envPath), /Restore the existing BOS_TOKEN_SECRET/);
	assert.equal(process.env.BOS_TOKEN_SECRET, undefined);
	assert.equal(await readFile(envPath, "utf8"), contents);
});

test("reissuing a local session uses the derived signing key and cannot reuse a revoked JWT", async (t) => {
	const root = configureRoot(t);
	const service = new TokenService();
	t.mock.method(Date, "now", () => 1_800_000_000_000);

	const claims = { userId: "local-admin" };
	const first = service._generateToken(claims);
	const replacement = service._generateToken(claims);

	assert.equal(jwt.decode(first).iat, jwt.decode(replacement).iat);
	assert.notEqual(first, replacement);
	assert.equal((await service.verifyTokenForAdmin(replacement)).userId, "local-admin");
	assert.throws(() => jwt.verify(replacement, root), /invalid signature/);
	assert.throws(() => jwt.verify(replacement, deriveBosKey("platform-client-secret")), /invalid signature/);
});

test("legacy local sessions require their graph token and expire at the original migration cutoff", async (t) => {
	configureRoot(t);
	const start = 1_800_000_000_000;
	const cutoff = start + 24 * 60 * 60 * 1000;
	let now = start;
	t.mock.method(Date, "now", () => now);
	const legacyKey = "test-legacy-key";
	const context = new SpinalContext("test-tokens");
	context.info.add_attr({ secret: legacyKey });
	t.mock.method(configServiceInstance, "getContext", async () => context);
	const token = jwt.sign({ userId: "local-admin" }, legacyKey, { expiresIn: "7d" });
	const shortToken = jwt.sign({ userId: "local-admin" }, legacyKey, { expiresIn: "1m" });
	const cache = new Map();
	t.mock.method(RedisMiddleware.getInstance(), "set", async (key, value) => cache.set(key, value));

	const first = new TokenService();
	t.mock.method(first, "_scheduleTokenPurge", () => {});
	await first.init();
	assert.equal(context.info.secret, undefined);
	const wrapped = context.info.encryptedLegacySigningKey.get();
	assert.match(wrapped, /^v2\./);
	await first.addTokenToContext(shortToken, {});
	await assert.rejects(first.tokenIsValid(token), AuthError);
	await first.addTokenToContext(token, {});
	assert.equal((await first.tokenIsValid(token)).exp, cutoff / 1000);
	assert.ok(cache.has(token));

	now = start + 60_000;
	const restarted = new TokenService();
	t.mock.method(restarted, "_scheduleTokenPurge", () => {});
	const fallback = t.mock.method(restarted, "verifyTokenInAuthPlatform", async (key) => cache.get(key));
	await restarted.init();
	assert.equal(context.info.encryptedLegacySigningKey.get(), wrapped);
	await assert.rejects(restarted.tokenIsValid(shortToken), AuthError);
	now = cutoff - 1000;
	assert.equal((await restarted.tokenIsValid(token)).userId, "local-admin");
	now = cutoff;
	await assert.rejects(restarted.verifyTokenForAdmin(token), { name: "TokenExpiredError" });
	await assert.rejects(restarted.tokenIsValid(token), AuthError);
	assert.equal(fallback.mock.callCount(), 0);
});
