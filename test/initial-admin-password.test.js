const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

require("ts-node/register/transpile-only");
const { generateInitialAdminPassword, writeInitialAdminPassword, removeInitialAdminPassword } = require("../src/security/initialAdminPassword.ts");

test("initial admin passwords are random and contain every required character class", () => {
	const passwords = new Set(Array.from({ length: 20 }, generateInitialAdminPassword));
	assert.equal(passwords.size, 20);
	for (const password of passwords) {
		assert.equal(password.length, 20);
		assert.match(password, /[a-z]/);
		assert.match(password, /[A-Z]/);
		assert.match(password, /[0-9]/);
		assert.match(password, /[!@#$%&*+\-=?]/);
	}
});

test("the initial admin password file is owner-only and removable", () => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "bos-admin-password-"));
	const filePath = path.join(directory, ".admin-initial-password");
	const password = generateInitialAdminPassword();

	try {
		writeInitialAdminPassword(password, filePath);
		assert.deepEqual(JSON.parse(fs.readFileSync(filePath, "utf8")), { userName: "admin", password });
		assert.equal(fs.statSync(filePath).mode & 0o777, 0o600);

		removeInitialAdminPassword(filePath);
		assert.equal(fs.existsSync(filePath), false);
	} finally {
		fs.rmSync(directory, { recursive: true, force: true });
	}
});
