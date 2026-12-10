/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 */

const assert = require("node:assert/strict");
const { test } = require("node:test");
const bcrypt = require("bcrypt");

require("ts-node/register/transpile-only");
const { UserListService } = require("../src/services/userList.services.ts");
const { TokenService } = require("../src/services/token.service.ts");

function attribute(initialValue) {
	let value = initialValue;
	return {
		get: () => value,
		set: async (nextValue) => {
			value = nextValue;
		},
	};
}

function adminFixture(password) {
	const element = {
		password: attribute(bcrypt.hashSync(password, 4)),
		mod_attr(name, value) {
			this[name] = attribute(value);
		},
	};
	const node = {
		getId: () => ({ get: () => "admin-id" }),
		getElement: async () => element,
	};
	return { element, node };
}

test("the admin account is locked after repeated authentication failures", async (t) => {
	const service = UserListService.getInstance();
	const tokenService = TokenService.getInstance();
	const { element, node } = adminFixture("correct-password");
	const originalGetAdminUser = service.getAdminUser;
	const originalGenerateToken = tokenService.generateTokenForAdmin;
	const originalMaxAttempts = process.env.ADMIN_LOGIN_MAX_ATTEMPTS;
	const originalLockoutMs = process.env.ADMIN_LOGIN_LOCKOUT_MS;

	service.getAdminUser = async (userName) => (userName === "admin" ? node : undefined);
	tokenService.generateTokenForAdmin = async () => ({ token: "admin-token" });
	process.env.ADMIN_LOGIN_MAX_ATTEMPTS = "3";
	process.env.ADMIN_LOGIN_LOCKOUT_MS = "60000";

	t.after(() => {
		service.getAdminUser = originalGetAdminUser;
		tokenService.generateTokenForAdmin = originalGenerateToken;
		if (originalMaxAttempts === undefined) delete process.env.ADMIN_LOGIN_MAX_ATTEMPTS;
		else process.env.ADMIN_LOGIN_MAX_ATTEMPTS = originalMaxAttempts;
		if (originalLockoutMs === undefined) delete process.env.ADMIN_LOGIN_LOCKOUT_MS;
		else process.env.ADMIN_LOGIN_LOCKOUT_MS = originalLockoutMs;
	});

	for (let attempt = 1; attempt <= 2; attempt++) {
		const response = await service.authenticateAdmin({ userName: "admin", password: "wrong" });
		assert.equal(response.code, 401);
		assert.equal(response.data, "bad username and/or password");
		assert.equal(element.failedLoginAttempts.get(), attempt);
	}

	const lockResponse = await service.authenticateAdmin({ userName: "admin", password: "wrong" });
	assert.equal(lockResponse.code, 401);
	assert.equal(lockResponse.data, "Admin account temporarily locked");
	assert.ok(element.lockedUntil.get() > Date.now());

	const correctButLocked = await service.authenticateAdmin({ userName: "admin", password: "correct-password" });
	assert.equal(correctButLocked.code, 401);
	assert.equal(correctButLocked.data, "Admin account temporarily locked");

	await element.lockedUntil.set(Date.now() - 1);
	const success = await service.authenticateAdmin({ userName: "admin", password: "correct-password" });
	assert.equal(success.code, 200);
	assert.deepEqual(success.data, { token: "admin-token" });
	assert.equal(element.failedLoginAttempts.get(), 0);
	assert.equal(element.lockedUntil.get(), 0);
});

test("parallel failures are all counted", async (t) => {
	const service = UserListService.getInstance();
	const { element, node } = adminFixture("correct-password");
	const originalGetAdminUser = service.getAdminUser;
	const originalMaxAttempts = process.env.ADMIN_LOGIN_MAX_ATTEMPTS;
	service.getAdminUser = async () => node;
	process.env.ADMIN_LOGIN_MAX_ATTEMPTS = "3";

	t.after(() => {
		service.getAdminUser = originalGetAdminUser;
		if (originalMaxAttempts === undefined) delete process.env.ADMIN_LOGIN_MAX_ATTEMPTS;
		else process.env.ADMIN_LOGIN_MAX_ATTEMPTS = originalMaxAttempts;
	});

	await Promise.all([
		service.authenticateAdmin({ userName: "admin", password: "wrong" }),
		service.authenticateAdmin({ userName: "admin", password: "wrong" }),
		service.authenticateAdmin({ userName: "admin", password: "wrong" }),
	]);

	assert.equal(element.failedLoginAttempts.get(), 3);
	assert.ok(element.lockedUntil.get() > Date.now());
});

test("wrong old passwords on admin password change count toward the lockout", async (t) => {
	const service = UserListService.getInstance();
	const { element, node } = adminFixture("correct-password");
	const originalGetAdminUser = service.getAdminUser;
	const originalMaxAttempts = process.env.ADMIN_LOGIN_MAX_ATTEMPTS;
	service.getAdminUser = async () => node;
	process.env.ADMIN_LOGIN_MAX_ATTEMPTS = "2";

	t.after(() => {
		service.getAdminUser = originalGetAdminUser;
		if (originalMaxAttempts === undefined) delete process.env.ADMIN_LOGIN_MAX_ATTEMPTS;
		else process.env.ADMIN_LOGIN_MAX_ATTEMPTS = originalMaxAttempts;
	});

	const change = (oldPassword) => service.updateAdminUserPassword({ username: "admin", oldPassword, newPassword: "new-password" });

	await assert.rejects(change("wrong"), { code: 403 });
	await assert.rejects(change("wrong"), { message: "Admin account temporarily locked" });
	await assert.rejects(change("correct-password"), { message: "Admin account temporarily locked" });
	assert.ok(bcrypt.compareSync("correct-password", element.password.get()));
});
