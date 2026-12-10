const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const axiosModule = require("axios");
const axios = axiosModule.default || axiosModule;
require("ts-node/register/transpile-only");
const { HTTP_CODES } = require("../src/constant.ts");
const { AuthentificationService } = require("../src/services/authentification.service.ts");
const { UserListService } = require("../src/services/userList.services.ts");

const service = UserListService.getInstance();
const authenticationService = AuthentificationService.getInstance();
const originals = {
	authenticateAdmin: service.authenticateAdmin,
	authenticateUserViaAuthPlateform: service.authenticateUserViaAuthPlateform,
	getUserDataFormatted: service.getUserDataFormatted,
	getBosToAdminCredential: authenticationService.getBosToAdminCredential,
	post: axios.post,
};

afterEach(() => {
	service.authenticateAdmin = originals.authenticateAdmin;
	service.authenticateUserViaAuthPlateform = originals.authenticateUserViaAuthPlateform;
	service.getUserDataFormatted = originals.getUserDataFormatted;
	authenticationService.getBosToAdminCredential = originals.getBosToAdminCredential;
	axios.post = originals.post;
});

test("invalid user input is rejected before contacting Auth", async () => {
	let called = false;
	service.authenticateAdmin = async () => {
		called = true;
	};
	service.authenticateUserViaAuthPlateform = async () => {
		called = true;
	};

	const result = await service.authenticateUser({ userName: "   ", password: "" });

	assert.equal(result.code, HTTP_CODES.UNAUTHORIZED);
	assert.equal(called, false);
});

test("a non-admin login is verified by the Auth platform", async () => {
	service.authenticateAdmin = async () => ({ code: HTTP_CODES.UNAUTHORIZED, data: "bad credential", isAdmin: false });
	let forwardedCredentials;
	service.authenticateUserViaAuthPlateform = async (credentials) => {
		forwardedCredentials = credentials;
		return { code: HTTP_CODES.OK, data: { token: "jwt" } };
	};

	const result = await service.authenticateUser({ userName: " alice ", password: "secret" });

	assert.equal(result.code, HTTP_CODES.OK);
	assert.deepEqual(forwardedCredentials, { userName: "alice", password: "secret" });
});

test("an existing local admin never falls back to Auth", async () => {
	const adminResult = { code: HTTP_CODES.UNAUTHORIZED, data: "locked", isAdmin: true };
	service.authenticateAdmin = async () => adminResult;
	service.authenticateUserViaAuthPlateform = async () => {
		throw new Error("Auth must not be called for a local admin");
	};

	assert.equal(await service.authenticateUser({ userName: "admin", password: "wrong" }), adminResult);
});

test("Auth receives the platform token and its response is fully validated", async () => {
	authenticationService.getBosToAdminCredential = async () => ({
		urlAdmin: "https://auth.example.test/",
		tokenBosToAdmin: "bos-platform-token",
	});
	let request;
	axios.post = async (...args) => {
		request = args;
		return { data: { token: "user-jwt", userId: "user-id" } };
	};
	service.getUserDataFormatted = async (data) => ({
		...data,
		profile: { userProfileBosConfigId: "profile-id" },
		userInfo: { userName: "alice" },
	});

	const result = await service.authenticateUserViaAuthPlateform({ userName: "alice", password: "secret" });

	assert.equal(result.code, HTTP_CODES.OK);
	assert.equal(result.data.token, "user-jwt");
	assert.equal(request[0], "https://auth.example.test/users/login");
	assert.deepEqual(request[1], { userName: "alice", password: "secret" });
	assert.equal(request[2].headers["x-access-token"], "bos-platform-token");
	assert.equal(request[2].timeout, 10_000);
});

test("an Auth response without a token is rejected", async () => {
	authenticationService.getBosToAdminCredential = async () => ({
		urlAdmin: "https://auth.example.test",
		tokenBosToAdmin: "bos-platform-token",
	});
	axios.post = async () => ({ data: { userId: "user-id" } });
	service.getUserDataFormatted = async () => {
		throw new Error("Malformed responses must not be enriched");
	};

	const result = await service.authenticateUserViaAuthPlateform({ userName: "alice", password: "secret" });

	assert.equal(result.code, HTTP_CODES.UNAUTHORIZED);
});

function authRefusal(status, error) {
	return Object.assign(new axios.AxiosError(error), { response: { status, data: { error } } });
}

test("Auth rejects the old platform token, then accepts login after BOS renews and stores it", async (t) => {
	let storedToken = "old-platform-token";
	authenticationService.getBosToAdminCredential = async () => ({
		urlAdmin: "https://auth.example.test/",
		clientId: "bos-client",
		tokenBosToAdmin: storedToken,
	});
	t.mock.method(authenticationService, "_saveOrEditBosCredentials", async ({ token }) => {
		storedToken = token;
	});
	service.getUserDataFormatted = async (data) => ({ ...data, userInfo: { userName: "alice" }, profile: { userProfileBosConfigId: "profile-id" } });

	const credentials = { userName: "alice", password: "new-password" };
	const calls = [];
	axios.post = async (url, body, config) => {
		calls.push(new URL(url).pathname);
		if (calls.length === 2) {
			assert.deepEqual(body, { clientId: "bos-client", token: "old-platform-token" });
			return { data: { code: 200, token: "new-platform-token" } };
		}
		assert.deepEqual(body, credentials);
		assert.equal(config.headers["x-access-token"], storedToken);
		if (calls.length === 1) throw authRefusal(401, "INVALID_TOKEN");
		assert.equal(storedToken, "new-platform-token");
		return { data: { token: "new-user-token", userId: "user-id" } };
	};

	const result = await service.authenticateUserViaAuthPlateform(credentials);
	assert.equal(result.code, HTTP_CODES.OK);
	assert.equal(result.data.token, "new-user-token");
	assert.deepEqual(calls, ["/users/login", "/platforms/updatePlatformToken", "/users/login"]);
});

test("a second invalid platform-token response does not trigger a retry loop", async (t) => {
	authenticationService.getBosToAdminCredential = async () => ({ urlAdmin: "https://auth.example.test", tokenBosToAdmin: "old-platform-token" });
	const renew = t.mock.method(authenticationService, "updateBosTokenInAuthPlatform", async () => ({ token: "new-platform-token", code: 200 }));
	let loginCount = 0;
	axios.post = async () => {
		loginCount++;
		throw authRefusal(401, "INVALID_TOKEN");
	};

	assert.equal((await service.authenticateUserViaAuthPlateform({ userName: "alice", password: "secret" })).code, HTTP_CODES.UNAUTHORIZED);
	assert.equal(renew.mock.callCount(), 1);
	assert.equal(loginCount, 2);

	axios.post = async () => { throw authRefusal(401, "ACCOUNT_LOCKED"); };
	assert.equal((await service.authenticateUserViaAuthPlateform({ userName: "alice", password: "secret" })).code, HTTP_CODES.UNAUTHORIZED);
	assert.equal(renew.mock.callCount(), 1);
});
