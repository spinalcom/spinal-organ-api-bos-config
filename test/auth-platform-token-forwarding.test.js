const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const { createCipheriv } = require("node:crypto");
const axiosModule = require("axios");
const axios = axiosModule.default || axiosModule;
const jwt = require("jsonwebtoken");
require("ts-node/register/transpile-only");
const { AuthentificationService } = require("../src/services/authentification.service.ts");
const { TokenService } = require("../src/services/token.service.ts");

const tokenService = TokenService.getInstance();
const authenticationService = AuthentificationService.getInstance();
const originals = {
	verifyFromCache: tokenService.verifyFromCache,
	getBosToAdminCredential: authenticationService.getBosToAdminCredential,
	post: axios.post,
};

afterEach(() => {
	tokenService.verifyFromCache = originals.verifyFromCache;
	authenticationService.getBosToAdminCredential = originals.getBosToAdminCredential;
	axios.post = originals.post;
});

function mockBosCredential() {
	authenticationService.getBosToAdminCredential = async () => ({
		urlAdmin: "https://auth.example.test/",
		idPlateform: "platform-id",
		tokenBosToAdmin: "bos-platform-token",
	});
}

test("token verification authenticates with the BOS platform token", async () => {
	tokenService.verifyFromCache = async () => ({ exists: false, valid: false, data: null });
	mockBosCredential();
	let request;
	axios.post = async (...args) => {
		request = args;
		return { data: { token: "user-token", userId: "user-id" } };
	};

	await tokenService.verifyTokenInAuthPlatform("user-token", "user");

	assert.equal(request[0], "https://auth.example.test/tokens/verifyToken");
	assert.deepEqual(request[1], { tokenParam: "user-token", platformId: "platform-id", actor: "user" });
	assert.equal(request[2].headers.Authorization, "Bearer bos-platform-token");
});

test("token revocation authenticates with the BOS platform token", async () => {
	mockBosCredential();
	let request;
	axios.post = async (...args) => {
		request = args;
		return { data: { message: "Token revoked" } };
	};

	assert.equal(await tokenService.revokeTokenInAuthPlatform("user-token"), true);
	assert.equal(request[0], "https://auth.example.test/tokens/revokeToken");
	assert.deepEqual(request[1], { token: "user-token" });
	assert.equal(request[2].headers.Authorization, "Bearer bos-platform-token");
});

function authRefusal(data) {
	return Object.assign(new axios.AxiosError(data.error), { response: { status: 401, data } });
}

test("verification retries after Auth rejects the platform credential, not the user token", async (t) => {
	mockBosCredential();
	tokenService.verifyFromCache = async () => ({ exists: false, valid: false, data: null });
	const renew = t.mock.method(authenticationService, "updateBosTokenInAuthPlatform", async () => ({ token: "new-platform-token", code: 200 }));
	const headers = [];
	axios.post = async (_url, body, config) => {
		assert.equal(body.tokenParam, "user-token");
		headers.push(config.headers.Authorization);
		if (headers.length === 1) throw authRefusal({ errorCode: "AUTH_ERROR", error: "jwt expired" });
		return { data: { userId: "user-id" } };
	};

	assert.equal((await tokenService.verifyTokenInAuthPlatform("user-token")).userId, "user-id");
	assert.deepEqual(headers, ["Bearer bos-platform-token", "Bearer new-platform-token"]);

	axios.post = async () => { throw authRefusal({ error: "INVALID_TOKEN" }); };
	await assert.rejects(tokenService.verifyTokenInAuthPlatform("invalid-user-token"));
	assert.equal(renew.mock.callCount(), 1);
});

test("simultaneous sync and revocation renew an expired platform credential once", async (t) => {
	let token = jwt.sign({}, "test-key", { expiresIn: -1 });
	authenticationService.getBosToAdminCredential = async () => ({ urlAdmin: "https://auth.example.test", tokenBosToAdmin: token, clientId: "bos-client" });
	t.mock.method(authenticationService, "_saveOrEditBosCredentials", async ({ token: replacement }) => { token = replacement; });
	t.mock.method(authenticationService, "getAdminCredential", async () => ({ idPlatformOfAdmin: "bos-id" }));
	t.mock.method(authenticationService, "getJsonData", async () => ({ organList: [], userProfileList: [], appProfileList: [] }));
	const calls = [];
	axios.post = async (url, body, config) => {
		const path = new URL(url).pathname;
		calls.push(path);
		if (path === "/platforms/updatePlatformToken") return { data: { code: 200, token: "new-platform-token" } };
		assert.equal(config.headers.Authorization, "Bearer new-platform-token");
		return { data: { message: "Token revoked" } };
	};
	t.mock.method(axios, "put", async (url, data) => {
		calls.push(new URL(url).pathname);
		assert.equal(JSON.parse(data).TokenBosAdmin, "new-platform-token");
		assert.equal(JSON.parse(data).idPlatformOfAdmin, "bos-id");
		assert.equal("TokenAdminBos" in JSON.parse(data), false);
		return { status: 200 };
	});

	const [sync, revoked] = await Promise.all([authenticationService.sendBosInfoToAuth(), tokenService.revokeTokenInAuthPlatform("user-token")]);
	assert.equal(sync.status, 200);
	assert.equal(revoked, true);
	assert.equal(calls[0], "/platforms/updatePlatformToken");
	assert.deepEqual(calls.sort(), ["/platforms/updatePlatformToken", "/register", "/tokens/revokeToken"]);
});

function setKey(t, name, key) {
	const previousKey = process.env[name];
	process.env[name] = key.toString("base64");
	t.after(() => {
		if (previousKey === undefined) delete process.env[name];
		else process.env[name] = previousKey;
	});
}

test("BOS migrates an existing client secret and can read it without the old encryption key", async (t) => {
	const { SpinalContext } = require("spinal-env-viewer-graph-service");
	const { configServiceInstance } = require("../src/services/configFile.service.ts");
	setKey(t, "BOS_TOKEN_SECRET", Buffer.alloc(32, 1));
	setKey(t, "BOS_AUTH_SECRET_KEY", Buffer.alloc(32, 2));
	const urlAdmin = "https://auth.example.test";
	const clientId = "bos-client";
	const secret = "test-client-secret";
	const iv = Buffer.alloc(12);
	const cipher = createCipheriv("aes-256-gcm", Buffer.alloc(32, 3), iv);
	cipher.setAAD(Buffer.from(JSON.stringify([urlAdmin, clientId])));
	const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
	const legacy = ["v1", iv, cipher.getAuthTag(), ciphertext].map(part => part.toString("base64url")).join(".");
	const context = new SpinalContext("test-credentials");
	context.info.add_attr({ urlAdmin, clientId, encryptedClientSecret: legacy });
	t.mock.method(configServiceInstance, "getContext", async () => context);

	await assert.rejects(authenticationService.init(), /Unable to decrypt/);
	assert.equal(context.info.encryptedClientSecret.get(), legacy);
	process.env.BOS_AUTH_SECRET_KEY = Buffer.alloc(32, 3).toString("base64");
	await authenticationService.init();
	const migrated = context.info.encryptedClientSecret.get();
	assert.match(migrated, /^v2\./);

	delete process.env.BOS_AUTH_SECRET_KEY;
	await authenticationService.init();
	assert.equal(context.info.encryptedClientSecret.get(), migrated);
	assert.equal(await authenticationService._readPlatformClientSecret(urlAdmin, clientId), secret);
});

test("BOS stores the client secret on registration and recovers a missing token from the graph", async (t) => {
	const { configServiceInstance } = require("../src/services/configFile.service.ts");
	setKey(t, "BOS_TOKEN_SECRET", Buffer.alloc(32, 1));

	const fields = {};
	const info = new Proxy({
		get: () => ({ ...fields }),
		mod_attr: (key, value) => typeof key === "string" ? fields[key] = value : Object.assign(fields, key),
	}, { get: (target, key) => key in target ? target[key] : key in fields ? { get: () => fields[key] } : undefined });
	t.mock.method(configServiceInstance, "getContext", async () => ({ info }));
	const clientSecret = "test-client-secret";
	const calls = [];
	axios.post = async (url, body, config) => {
		const path = new URL(url).pathname;
		calls.push(path);
		assert.equal(config.maxRedirects, 0);
		assert.equal(body.clientId, "bos-client");
		if (path === "/register") {
			assert.equal(body.clientSecret, clientSecret);
			return { data: { id: "platform-id", TokenBosAdmin: "initial-token" } };
		}
		assert.equal(path, "/platforms/renewPlatformToken");
		if (body.clientSecret === "wrong") throw authRefusal({ error: "UNAUTHORIZED" });
		assert.ok([clientSecret, "replacement-secret"].includes(body.clientSecret));
		return { data: { token: "recovered-platform-token" } };
	};
	const registered = await authenticationService.registerToAdmin("https://auth.example.test/", "bos-client", clientSecret);
	const encrypted = fields.encryptedClientSecret;
	assert.match(encrypted, /^v2\./);
	assert.equal(JSON.stringify(fields).includes(clientSecret), false);
	assert.equal(registered.hasClientSecret, true);
	assert.equal("encryptedClientSecret" in registered, false);
	assert.equal("clientSecret" in await authenticationService.getBosToAdminCredential(), false);
	fields.tokenBosToAdmin = "";

	const observedToken = await authenticationService.withPlatformToken(async ({ tokenBosToAdmin }) => tokenBosToAdmin);
	assert.equal(observedToken, "recovered-platform-token");
	assert.equal(fields.tokenBosToAdmin, observedToken);

	await assert.rejects(authenticationService.savePlatformClientSecret("wrong"), /rejected the configured platform client credentials/);
	assert.equal(fields.encryptedClientSecret, encrypted);
	const updated = await authenticationService.savePlatformClientSecret("replacement-secret");
	assert.notEqual(fields.encryptedClientSecret, encrypted);
	assert.equal(updated.idPlateform, "platform-id");
	assert.equal("encryptedClientSecret" in updated, false);

	fields.tokenBosToAdmin = "";
	fields.urlAdmin = "https://different-auth.example.test";
	await assert.rejects(authenticationService.withPlatformToken(async () => {}), /Unable to decrypt/);
	fields.urlAdmin = "http://auth.example.test";
	await assert.rejects(authenticationService.savePlatformClientSecret("replacement-secret"), /require HTTPS/);
	assert.deepEqual(calls, ["/register", "/platforms/renewPlatformToken", "/platforms/renewPlatformToken", "/platforms/renewPlatformToken"]);
});

test("an existing HTTP localhost registration can recover by default unless explicitly disabled", async (t) => {
	const { SpinalContext } = require("spinal-env-viewer-graph-service");
	const { configServiceInstance } = require("../src/services/configFile.service.ts");
	setKey(t, "BOS_TOKEN_SECRET", Buffer.alloc(32, 1));
	const previous = process.env.BOS_ALLOW_HTTP_LOOPBACK_AUTH;
	process.env.BOS_ALLOW_HTTP_LOOPBACK_AUTH = "false";
	t.after(() => {
		if (previous === undefined) delete process.env.BOS_ALLOW_HTTP_LOOPBACK_AUTH;
		else process.env.BOS_ALLOW_HTTP_LOOPBACK_AUTH = previous;
	});

	const context = new SpinalContext("test-credentials");
	context.info.add_attr({ urlAdmin: "http://localhost:8066", clientId: "bos-client", idPlateform: "existing-platform" });
	t.mock.method(configServiceInstance, "getContext", async () => context);
	const calls = [];
	axios.post = async (url, body, config) => {
		calls.push(new URL(url).pathname);
		assert.equal(url, "http://127.0.0.1:8066/platforms/renewPlatformToken");
		assert.deepEqual(body, { clientId: "bos-client", clientSecret: "replacement-secret" });
		assert.equal(config.proxy, false);
		assert.equal(config.maxRedirects, 0);
		return { data: { token: "replacement-token" } };
	};

	await assert.rejects(authenticationService.savePlatformClientSecret("replacement-secret"), /require HTTPS/);
	delete process.env.BOS_ALLOW_HTTP_LOOPBACK_AUTH;
	context.info.mod_attr("urlAdmin", "http://auth.example.test");
	await assert.rejects(authenticationService.savePlatformClientSecret("replacement-secret"), /require HTTPS/);
	assert.deepEqual(calls, []);

	context.info.mod_attr("urlAdmin", "http://localhost:8066");
	const credential = await authenticationService.savePlatformClientSecret("replacement-secret");
	assert.equal(credential.idPlateform, "existing-platform");
	assert.equal(credential.urlAdmin, "http://localhost:8066");
	assert.equal(credential.hasClientSecret, true);
	context.info.mod_attr("tokenBosToAdmin", "");
	assert.equal(await authenticationService.withPlatformToken(async ({ tokenBosToAdmin }) => tokenBosToAdmin), "replacement-token");
	assert.deepEqual(calls, ["/platforms/renewPlatformToken", "/platforms/renewPlatformToken"]);
});

test("a new registration over HTTP is accepted for an Auth of this machine only, unless disabled", async (t) => {
	const { SpinalContext } = require("spinal-env-viewer-graph-service");
	const { configServiceInstance } = require("../src/services/configFile.service.ts");
	setKey(t, "BOS_TOKEN_SECRET", Buffer.alloc(32, 1));
	const previous = process.env.BOS_ALLOW_HTTP_LOOPBACK_AUTH;
	t.after(() => {
		if (previous === undefined) delete process.env.BOS_ALLOW_HTTP_LOOPBACK_AUTH;
		else process.env.BOS_ALLOW_HTTP_LOOPBACK_AUTH = previous;
	});
	const context = new SpinalContext("test-credentials");
	t.mock.method(configServiceInstance, "getContext", async () => context);
	const calls = [];
	axios.post = async (url, body, config) => {
		calls.push([url, config.proxy, config.maxRedirects]);
		return { data: { id: "platform-id", TokenBosAdmin: "initial-token" } };
	};
	const register = (url) => authenticationService.registerToAdmin(url, "bos-client", "test-client-secret");

	process.env.BOS_ALLOW_HTTP_LOOPBACK_AUTH = "false";
	await assert.rejects(register("http://localhost:8066"), /require HTTPS/);
	delete process.env.BOS_ALLOW_HTTP_LOOPBACK_AUTH;
	for (const url of ["http://auth.example.test", "http://192.168.1.20:8066", "http://localhost.example.test", "http://localhost@auth.example.test"]) {
		await assert.rejects(register(url), /require HTTPS/, url);
	}
	assert.deepEqual(calls, []);

	const registered = await register("http://localhost:8066/");
	assert.equal(registered.urlAdmin, "http://localhost:8066");
	assert.equal(registered.hasClientSecret, true);
	await register("http://127.0.0.1:8066");
	await register("http://[::1]:8066");
	assert.deepEqual(calls, [
		["http://127.0.0.1:8066/register", false, 0],
		["http://127.0.0.1:8066/register", false, 0],
		["http://[::1]:8066/register", false, 0],
	]);
});

test("only short-lived Auth request tokens can read the BOS login configuration", async (t) => {
	const { AuthController } = require("../src/controllers/auth.controller.ts");
	mockBosCredential();
	const calls = [];
	axios.post = async (url, body, config) => {
		calls.push(body);
		assert.equal(url, "https://auth.example.test/platforms/verifyBosRequest");
		assert.equal(config.headers.Authorization, "Bearer bos-platform-token");
		if (body.token === "bad.jwt.sig") throw Object.assign(new axios.AxiosError("forbidden"), { response: { status: 403 } });
		return { data: { valid: true } };
	};
	const previousOrigins = process.env.CORS_ALLOWED_ORIGINS;
	process.env.CORS_ALLOWED_ORIGINS = "https://portal.example.test";
	t.after(() => {
		if (previousOrigins === undefined) delete process.env.CORS_ALLOWED_ORIGINS;
		else process.env.CORS_ALLOWED_ORIGINS = previousOrigins;
	});

	const controller = new AuthController();
	const request = { headers: { authorization: "Bearer legacy-token" }, query: { clientUrl: "https://portal.example.test" } };
	await controller.getAuthCookieName(request);
	assert.equal(controller.getStatus(), 401);
	assert.deepEqual(calls, []);
	request.headers.authorization = "AuthPlatform bad.jwt.sig";
	await controller.getAuthCookieName(request);
	assert.equal(controller.getStatus(), 401);
	request.headers.authorization = "AuthPlatform good.jwt.sig";
	assert.equal((await controller.getAuthCookieName(request)).clientUrl, "https://portal.example.test");
	assert.equal(controller.getStatus(), 200);
	assert.deepEqual(calls, [{ token: "bad.jwt.sig", operation: "login-config" }, { token: "good.jwt.sig", operation: "login-config" }]);
});
