#!/usr/bin/env node
// Completes the .env of the API BOS (npm run setup:env).
const USAGE = `Usage: npm run setup:env -- [options]

Completes .env from ".env copy": asks the missing values, keeps the ones already set,
copies the previous .env to .env.bak-<date>.

  --from <dir>      folder of the portal (spinal-apps-portail-bos): its cookie name and
                    domain and the API URL it uses are reused instead of asked again
  --answers <file>  JSON answers (ids in brackets), for scripted installs
  --yes             write without confirmation, keep the defaults
  --dry-run         show the changes, write nothing
  --check           check .env (and, with --with <portal dir>, that both .env agree)`;

import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
	checkPortalAndBos, commonCookieDomain, createAsker, hostInCookieDomain, isYes, loadEnv, originOf, parseArgs,
	readEnvValues, real, report, siteOf, splitOrigins, validators, writeChanges,
} from "./env-tools.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const SECRET_KEYS = new Set(["USER_MDP", "BOS_TOKEN_SECRET", "BOS_AUTH_SECRET_KEY"]);

// the startup check of the API (src/utils/envCheck.ts), once built
function checkBosEnv(values) {
	const compiled = path.join(repo, "dist/utils/envCheck.js");
	if (!existsSync(compiled)) return { errors: [], warnings: ["dist/utils/envCheck.js not built: run npm run build for the full check"] };
	return require(compiled).checkBosEnv(values);
}

async function main() {
	const args = parseArgs(process.argv.slice(2), USAGE);
	const service = loadEnv({ name: "API BOS", env: path.join(repo, ".env"), template: path.join(repo, ".env copy") });
	const b = service.current;

	if (args.check) {
		let code = report(`API BOS: ${service.isNew ? "no .env yet" : ".env"}`, service.isNew ? { errors: ["no .env: run npm run setup:env"] } : checkBosEnv(b));
		if (args.with) code |= report(`portal (${args.with}) and API BOS`, { errors: checkPortalAndBos(readEnvValues(path.join(args.with, ".env")), b) });
		process.exit(code);
	}

	const portal = args.from ? readEnvValues(path.join(args.from, ".env")) : {};
	if (args.from && !Object.keys(portal).length) throw new Error(`--from: no .env in ${args.from}`);
	const { ask, close } = createAsker(args);
	console.log("API BOS .env. Enter keeps the value in parentheses; ids in brackets go in an --answers file.\n");

	// hub
	const hubHost = await ask("hubHost", "Hub host (ip or name, without http://)", { fallback: real(b.HUB_HOST) || "127.0.0.1", validate: validators.required });
	const hubPort = await ask("hubPort", "Hub port (empty = URL without port)", { fallback: real(b.HUB_PORT) || "", validate: validators.optionalPort });
	const hubProtocol = await ask("hubProtocol", "Hub protocol", { fallback: real(b.HUB_PROTOCOL) || "http", validate: validators.oneOf("http", "https") });
	const hubUserId = await ask("hubUserId", "Hub user id", { fallback: real(b.USER_ID) || "", validate: validators.required });
	const hubPassword = await ask("hubPassword", "Hub user password", { fallback: service.isNew ? "" : real(b.USER_MDP) || "", validate: validators.required, hidden: true });
	const serverPort = await ask("serverPort", "Listening port of the API", { fallback: real(b.SERVER_PORT) || (hubPort ? String(Number(hubPort) + 7) : "2022"), validate: validators.port });

	// portal and session cookie
	const knownCookie = real(portal.AUTH_COOKIE_NAME) || real(b.AUTH_COOKIE_NAME);
	const cookieName = await ask("cookieName", "Session cookie name, the same as on the portal (token_<project>)", {
		fallback: knownCookie && knownCookie !== "token" ? knownCookie : "",
		validate: (v) => validators.required(v) || validators.project(v),
	});
	const existingOrigins = service.isNew ? [] : splitOrigins(b.CORS_ALLOWED_ORIGINS).filter((origin) => real(origin));
	const portalUrl = await ask("portalUrl", "Public URL of the portal", {
		fallback: existingOrigins[0] || "",
		validate: (v) => validators.required(v) || validators.url(v),
	});
	const bosUrl = await ask("bosUrl", "Public URL of this API", {
		fallback: originOf(real(portal.SPINAL_API_URL)) || "",
		validate: (v) => validators.required(v) || validators.url(v),
	});
	const portalOrigin = originOf(portalUrl);
	const bosOrigin = originOf(bosUrl);
	const portalHost = new URL(portalOrigin).hostname;
	const bosHost = new URL(bosOrigin).hostname;
	const cookieDomain = await ask("cookieDomain", "Cookie domain, the same as on the portal (empty = host of the API only)", {
		fallback: args.from ? portal.AUTH_COOKIE_DOMAIN || "" : real(b.AUTH_COOKIE_DOMAIN) || commonCookieDomain(portalHost, bosHost),
		validate: (v) => (!v || hostInCookieDomain(bosHost, v) ? undefined : `must contain the API host ${bosHost}`),
	});
	const https = portalOrigin.startsWith("https:") && bosOrigin.startsWith("https:");
	const sameSite = siteOf(portalHost) === siteOf(bosHost);
	if (!sameSite && !https) throw new Error("the portal and the API are on different sites: both need https (SameSite=none cookie)");
	const production = await ask("production", "Production platform? (yes/no)", { fallback: https ? "yes" : "no", validate: validators.yesNo });

	const values = {
		USER_ID: hubUserId,
		USER_MDP: hubPassword,
		HUB_PROTOCOL: hubProtocol,
		HUB_HOST: hubHost,
		HUB_PORT: hubPort,
		SERVER_PORT: serverPort,
		AUTH_COOKIE_NAME: cookieName,
		AUTH_COOKIE_DOMAIN: cookieDomain,
		AUTH_COOKIE_SECURE: https ? "true" : "false",
		AUTH_COOKIE_SAME_SITE: sameSite ? "lax" : "none",
		// the portal first; other origins already allowed in an existing .env are kept
		CORS_ALLOWED_ORIGINS: [portalOrigin, ...existingOrigins.filter((origin) => origin !== portalOrigin)].join(","),
		BOS_ALLOW_HTTP_LOOPBACK_AUTH: isYes(production) ? "false" : real(b.BOS_ALLOW_HTTP_LOOPBACK_AUTH) || "true",
		...(isYes(production) ? { LOG_BODY: "0" } : {}),
	};
	const written = await writeChanges(service, values, { args, ask, close, secretKeys: SECRET_KEYS, addedBy: "npm run setup:env" });

	const result = checkBosEnv(written ? readEnvValues(service.env) : { ...b, ...values });
	if (args.from) result.errors.push(...checkPortalAndBos(portal, values));
	else console.log("\nThe portal .env must use the same AUTH_COOKIE_NAME and AUTH_COOKIE_DOMAIN, and SPINAL_API_URL=" + bosOrigin + ".");
	const code = report("\ncheck:", result);
	if (written) {
		// BOS_TOKEN_SECRET is not written here: on its first start the API generates it only when the
		// graph has no root key yet, and refuses to start with a new one when it has (src/security/bosKeys.ts)
		console.log("\nNext: restart the API. When BOS_TOKEN_SECRET is empty, the API writes it to .env on its first");
		console.log("start: back it up outside the graph. Then register the platform with Auth on the admin page");
		console.log("(Auth URL and its register key).");
	}
	process.exit(code);
}

main().catch((error) => {
	console.error(`setup:env: ${error.message}`);
	process.exit(1);
});
