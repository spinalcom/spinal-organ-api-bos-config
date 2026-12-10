// node --test test/setup-env.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { readEnvValues } from "../scripts/env-tools.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = mkdtempSync(path.join(os.tmpdir(), "bos-env-"));
after(() => rmSync(root, { recursive: true, force: true }));

// a copy of the API BOS (the script works on its own repository) and the .env of a portal
const bos = path.join(root, "bos");
const portal = path.join(root, "portal");
mkdirSync(path.join(bos, "scripts"), { recursive: true });
mkdirSync(path.join(bos, "dist/utils"), { recursive: true });
mkdirSync(portal);
for (const file of ["scripts/setup-env.mjs", "scripts/env-tools.mjs", "dist/utils/envCheck.js", ".env copy"]) copyFileSync(path.join(repo, file), path.join(bos, file));
writeFileSync(path.join(portal, ".env"), 'SPINAL_API_URL="https://api-bos-demo.spinalcom.com/"\nAUTH_COOKIE_NAME="token_demo"\nAUTH_COOKIE_DOMAIN="spinalcom.com"\n');
const answers = path.join(root, "answers.json");
writeFileSync(answers, JSON.stringify({
	hubPort: "8880",
	hubUserId: "168",
	hubPassword: "test-hub-pass",
	portalUrl: "https://wall-demo.spinalcom.com",
}));

const run = (...args) => spawnSync(process.execPath, [path.join(bos, "scripts/setup-env.mjs"), ...args], { cwd: root, encoding: "utf8" });
const env = () => readEnvValues(path.join(bos, ".env"));

test("--from reuses the portal cookie and API URL; derives CORS, SameSite and Secure", () => {
	const result = run("--from", portal, "--answers", answers, "--yes");
	assert.equal(result.status, 0, result.stdout + result.stderr);
	assert.doesNotMatch(result.stdout, /test-hub-pass/, "the password is never printed");
	const values = env();
	assert.equal(values.USER_MDP, "test-hub-pass");
	assert.equal(values.HUB_PORT, "8880");
	assert.equal(values.SERVER_PORT, "8887");
	assert.equal(values.AUTH_COOKIE_NAME, "token_demo");
	assert.equal(values.AUTH_COOKIE_DOMAIN, "spinalcom.com");
	assert.equal(values.CORS_ALLOWED_ORIGINS, "https://wall-demo.spinalcom.com", "the template example origins are not kept");
	assert.equal(values.AUTH_COOKIE_SAME_SITE, "lax");
	assert.equal(values.AUTH_COOKIE_SECURE, "true");
	assert.equal(values.BOS_ALLOW_HTTP_LOOPBACK_AUTH, "false");
	assert.equal(values.BOS_TOKEN_SECRET, "", "left to the API, which checks the graph");
});

test("a second run changes nothing; --check --with confirms both .env agree", () => {
	const result = run("--from", portal, "--answers", answers, "--yes");
	assert.match(result.stdout, /nothing to change/);
	const check = run("--check", "--with", portal);
	assert.equal(check.status, 0, check.stdout);
});

test("existing CORS origins and an existing BOS_TOKEN_SECRET are kept", () => {
	const file = path.join(bos, ".env");
	writeFileSync(file, readFileSync(file, "utf8")
		.replace(/^CORS_ALLOWED_ORIGINS=.*$/m, 'CORS_ALLOWED_ORIGINS="http://localhost:1234"')
		.replace(/^BOS_TOKEN_SECRET=.*$/m, 'BOS_TOKEN_SECRET="existing-root-key"'));
	assert.equal(run("--from", portal, "--answers", answers, "--yes").status, 0);
	assert.equal(env().CORS_ALLOWED_ORIGINS, "https://wall-demo.spinalcom.com,http://localhost:1234");
	assert.equal(env().BOS_TOKEN_SECRET, "existing-root-key");
});

test("refuses a portal and an API on different sites without https", () => {
	writeFileSync(answers, JSON.stringify({ ...JSON.parse(readFileSync(answers, "utf8")), portalUrl: "http://wall.other.com", bosUrl: "http://api.spinalcom.com", cookieDomain: "" }));
	const refused = run("--answers", answers, "--yes");
	assert.equal(refused.status, 1);
	assert.match(refused.stderr, /different sites/);
});
