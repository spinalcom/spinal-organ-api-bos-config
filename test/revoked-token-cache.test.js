const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { test, beforeEach, afterEach } = require("node:test");
const axiosModule = require("axios");
const axios = axiosModule.default || axiosModule;
process.env.BOS_TOKEN_SECRET = Buffer.alloc(32, 7).toString("base64");
require("ts-node/register/transpile-only");
const SpinalRedisMiddleware = require("../src/middlewares/SpinalRedisMiddleware.ts").default;
const { AuthentificationService } = require("../src/services/authentification.service.ts");
const { TokenService } = require("../src/services/token.service.ts");
const { AuthController } = require("../src/controllers/auth.controller.ts");

const redis = SpinalRedisMiddleware.getInstance();
const tokenService = TokenService.getInstance();
const authService = AuthentificationService.getInstance();
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const originals = { enabled: redis._isEnabled, client: redis._redisClient, credential: authService.getBosToAdminCredential, verify: authService.verifyAuthPlatformRequest, post: axios.post };
let store, asked, revokedInAuth, asking;

/** the few Redis commands used, on a Map */
function fakeClient() {
	return {
		isOpen: true,
		set: async (key, value, options) => (store.set(key, { value, ttl: options?.expiration?.value }), "OK"),
		get: async (key) => store.get(key)?.value ?? null,
		mGet: async (keys) => keys.map((key) => store.get(key)?.value ?? null),
		del: async (keys) => [keys].flat().filter((key) => store.delete(key)).length,
	};
}

beforeEach(() => {
	store = new Map();
	asked = 0;
	revokedInAuth = new Set();
	asking = async () => undefined;
	redis._isEnabled = true;
	redis._redisClient = fakeClient();
	authService.getBosToAdminCredential = async () => ({ urlAdmin: "https://auth.test", idPlateform: "p", tokenBosToAdmin: "bos" });
	authService.verifyAuthPlatformRequest = async (token, operation) => token === "aaa.bbb.ccc" && operation === "token-revocation";
	axios.post = async (url, body) => {
		if (url.endsWith("/tokens/revokeToken")) return revokedInAuth.add(body.token), { data: {} };
		asked++;
		if (revokedInAuth.has(body.tokenParam)) throw new Error("TOKEN_EXPIRED");
		const data = { token: body.tokenParam, userId: "u", expieredToken: Math.floor(Date.now() / 1000) + 3600 };
		await asking();
		return { data };
	};
});
afterEach(() => {
	redis._isEnabled = originals.enabled;
	redis._redisClient = originals.client;
	authService.getBosToAdminCredential = originals.credential;
	authService.verifyAuthPlatformRequest = originals.verify;
	axios.post = originals.post;
});

async function notify(body, authorization = "AuthPlatform aaa.bbb.ccc") {
	const controller = new AuthController();
	await controller.receiveRevokedTokens({ headers: { authorization } }, body);
	return controller.getStatus();
}

test("a verified token is served from Redis, whose keys do not contain it", async () => {
	await tokenService.tokenIsValid("user-token");
	assert.equal((await tokenService.tokenIsValid("user-token")).userId, "u");
	assert.equal(asked, 1);
	assert.equal([...store.keys()].some((key) => key.includes("user-token")), false);
});

test("a token revoked in Auth is refused as soon as Auth tells it", async () => {
	await tokenService.tokenIsValid("user-token");
	await tokenService.tokenIsValid("other-token");
	revokedInAuth.add("user-token");
	assert.equal(await notify({ hashes: [sha256("user-token")] }), 200);
	await assert.rejects(tokenService.tokenIsValid("user-token"));
	asked = 0;
	await tokenService.tokenIsValid("other-token");
	assert.equal(asked, 0);
});

test("a verification under way cannot put a revoked token back", async () => {
	let release;
	asking = () => new Promise((resolve) => (release = resolve));
	const pending = tokenService.tokenIsValid("user-token");
	for (let i = 0; !release && i < 1000; i++) await new Promise((resolve) => setImmediate(resolve));
	revokedInAuth.add("user-token");
	await notify({ hashes: [sha256("user-token")] });
	release();
	await pending;
	await assert.rejects(tokenService.tokenIsValid("user-token"));
});

test("a logout on this BOS is immediate, even against a verification under way", async () => {
	await tokenService.tokenIsValid("user-token");
	assert.equal(await tokenService.revokeToken("user-token"), true);
	await redis.set("user-token", { userId: "u" });
	await assert.rejects(tokenService.tokenIsValid("user-token"));
});

test("the revocation mark outlives everything cached before or just after it", async () => {
	await tokenService.tokenIsValid("user-token");
	const cached = Math.max(...[...store.values()].map(({ ttl }) => ttl));
	store.clear();
	await notify({ hashes: [sha256("user-token")] });
	assert.equal(store.size, 1);
	assert.ok([...store.values()][0].ttl > cached);
});

test("only Auth may announce revoked tokens, with valid fingerprints", async () => {
	const hashes = [sha256("user-token")];
	assert.equal(await notify({ hashes }, "Bearer aaa.bbb.ccc"), 401);
	assert.equal(await notify({ hashes }, "AuthPlatform x.y.z"), 401);
	assert.equal(await notify({ hashes: ["user-token"] }), 400);
	assert.equal(await notify({ hashes: Array(1001).fill(hashes[0]) }), 400);
	assert.equal(store.size, 0);
});

test("without Redis the announcement is accepted and Auth is asked each time", async () => {
	redis._isEnabled = false;
	assert.equal(await notify({ hashes: [sha256("user-token")] }), 200);
	await tokenService.tokenIsValid("user-token");
	await tokenService.tokenIsValid("user-token");
	assert.equal(asked, 2);
});
