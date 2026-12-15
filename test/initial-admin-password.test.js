const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

require("ts-node/register/transpile-only");
const { generateInitialAdminPassword, generateAdminUserName, writeAdminUserName, writeInitialAdminPassword, removeInitialAdminPassword } = require("../src/security/initialAdminPassword.ts");
const { UserListService } = require("../src/services/userList.services.ts");
const UserAuthUtils = require("../src/utils/UserAuthUtils.ts");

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
		writeInitialAdminPassword("admin-k7m2qx", password, filePath);
		assert.deepEqual(JSON.parse(fs.readFileSync(filePath, "utf8")), { userName: "admin-k7m2qx", password });
		assert.equal(fs.statSync(filePath).mode & 0o777, 0o600);

		removeInitialAdminPassword(filePath);
		assert.equal(fs.existsSync(filePath), false);
	} finally {
		fs.rmSync(directory, { recursive: true, force: true });
	}
});

test("admin names start with admin- and a random suffix", () => {
	const names = new Set(Array.from({ length: 20 }, generateAdminUserName));
	assert.equal(names.size, 20);
	for (const name of names) assert.match(name, /^admin-[a-z2-9]{6}$/);
});

test("the admin name file keeps the names, owner-only", () => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "bos-admin-name-"));
	const filePath = path.join(directory, ".admin-username");
	try {
		writeAdminUserName(["admin", "admin-k7m2qx"], filePath);
		assert.equal(fs.readFileSync(filePath, "utf8"), "admin\nadmin-k7m2qx\n");
		assert.equal(fs.statSync(filePath).mode & 0o777, 0o600);
	} finally {
		fs.rmSync(directory, { recursive: true, force: true });
	}
});

test("the first admin gets a generated name, stored with its initial password; an existing admin is kept", async () => {
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), "bos-admin-create-"));
	const files = { userName: path.join(directory, ".admin-username"), initialPassword: path.join(directory, ".admin-initial-password") };
	const service = UserListService.getInstance();
	const originalContext = service.context;
	const originalAdd = UserAuthUtils._addUserToContext;
	const originalLog = console.log;
	const created = [];
	let admins = [];
	service.context = { getChildren: async () => admins };
	UserAuthUtils._addUserToContext = async (context, info) => {
		created.push(info.userName);
		admins = [{ info: { userName: { get: () => info.userName } } }];
		return admins[0];
	};
	console.log = () => undefined;

	try {
		await service.createAdminUser(files);
		assert.equal(created.length, 1);
		assert.match(created[0], /^admin-[a-z2-9]{6}$/);
		assert.equal(fs.readFileSync(files.userName, "utf8"), `${created[0]}\n`);
		assert.equal(JSON.parse(fs.readFileSync(files.initialPassword, "utf8")).userName, created[0]);

		// at the next start: no new admin, the name file is written again if it was deleted
		fs.rmSync(files.userName);
		assert.equal(await service.createAdminUser(files), undefined);
		assert.equal(created.length, 1);
		assert.equal(fs.readFileSync(files.userName, "utf8"), `${created[0]}\n`);
	} finally {
		service.context = originalContext;
		UserAuthUtils._addUserToContext = originalAdd;
		console.log = originalLog;
		fs.rmSync(directory, { recursive: true, force: true });
	}
});
