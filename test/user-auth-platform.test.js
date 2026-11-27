const assert = require("node:assert/strict");
const { afterEach, test } = require("node:test");
const axiosModule = require("axios");
const axios = axiosModule.default || axiosModule;
const { HTTP_CODES } = require("../dist/constant.js");
const { AuthentificationService } = require("../dist/services/authentification.service.js");
const { UserListService } = require("../dist/services/userList.services.js");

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
