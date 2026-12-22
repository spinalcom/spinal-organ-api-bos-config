/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 */

// Counter-audit of 22/12/2026, N10: password of the local administrator
const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const bcrypt = require("bcrypt");

require("ts-node/register/transpile-only");
const { UserListService } = require("../src/services/userList.services.ts");
const { TokenService } = require("../src/services/token.service.ts");
const { passwordChangeError } = require("../src/controllers/auth.controller.ts");

const CURRENT = "Current#Password1";
const service = UserListService.getInstance();
let element, revoked;

function attribute(value) {
	return { get: () => value, set: async (next) => (value = next) };
}

beforeEach(() => {
	revoked = [];
	element = { password: attribute(bcrypt.hashSync(CURRENT, 4)), mod_attr(name, value) { this[name] = attribute(value); } };
	service.getAdminUser = async () => ({ getId: () => ({ get: () => "admin-id" }), getElement: async () => element });
	TokenService.getInstance().revokeUserTokens = async (user, keptToken) => revoked.push([user.getId().get(), keptToken]);
});

const change = (newPassword) => service.updateAdminUserPassword({ username: "admin-abc123", oldPassword: CURRENT, newPassword }, "current-token");

test("a weak password is refused with its reason", async () => {
	const cases = { a: "PASSWORD_TOO_SHORT", "alllowercase1#": "PASSWORD_UPPERCASE_REQUIRED", "NoDigitsHere##": "PASSWORD_NUMBER_REQUIRED", "NoSpecialChar12": "PASSWORD_SPECIAL_CHARACTER_REQUIRED", "X#Admin-ABC1234": "PASSWORD_CONTAINS_USERNAME" };
	for (const [password, reason] of Object.entries(cases)) {
		await assert.rejects(change(password), (error) => passwordChangeError(error).message === reason && passwordChangeError(error).status === 400, password);
	}
	assert.ok(bcrypt.compareSync(CURRENT, element.password.get()));
});

test("the current password cannot be reused", async () => {
	await assert.rejects(change(CURRENT), { message: "PASSWORD_REUSED" });
});

test("a password change ends the other sessions of the administrator", async () => {
	assert.equal((await change("Another#Password2")).code, 200);
	assert.deepEqual(revoked, [["admin-id", "current-token"]]);
});

test("revokeUserTokens deletes every token of the user but the one kept", async () => {
	const tokens = TokenService.getInstance();
	delete tokens.revokeUserTokens;
	const deleted = [];
	const node = (name) => ({ getName: () => ({ get: () => name }) });
	tokens.deleteToken = async (token) => (deleted.push(token.getName().get()), true);
	await tokens.revokeUserTokens({ getChildren: async () => ["a", "b", "c"].map(node) }, "b");
	delete tokens.deleteToken;
	assert.deepEqual(deleted, ["a", "c"]);
});
