"use strict";
/*
 * Copyright 2022 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Free Software license Agreement ("Agreement")
 * carefully.
 *
 * This Agreement is a legally binding contract between
 * the Licensee (as defined below) and SpinalCom that
 * sets forth the terms and conditions that govern your
 * use of the Program. By installing and/or using the
 * Program, you agree to abide by all the terms and
 * conditions stated or referenced herein.
 *
 * If you do not agree to abide by these terms and
 * conditions, do not demonstrate your acceptance and do
 * not install or use the Program.
 * You should have received a copy of the license along
 * with this file. If not, see
 * <http://resources.spinalcom.com/licenses.pdf>.
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
/*
 * npm run grant:write-access [-- options]
 *
 * Since audit 7.1.4.2 a profile may modify only the contexts listed as writable in it, none by
 * default. Run this once when deploying it, so the profiles that create or change objects keep
 * doing it. Without --apply, it only shows each profile with its readable and writable contexts.
 *
 *   --profile "<name>"      the profile to change (user or application profile); repeat it for several
 *   --all-profiles          every profile but the admin one (which may modify everything anyway)
 *   --contexts all          every context the profile can read (the behavior before 7.1.4.2)
 *   --contexts "<a>,<b>"    these contexts, by name or id; they also become readable
 *   --revoke                take the write access on these contexts away instead
 *   --apply                 write the change
 */
const path = __importStar(require("path"));
const envPath = path.resolve(__dirname, "../../.env");
require("dotenv").config({ override: true, path: envPath });
const spinal_core_connectorjs_type_1 = require("spinal-core-connectorjs_type");
const configFile_service_1 = require("../services/configFile.service");
const services_1 = require("../services");
const authorization_service_1 = require("../services/authorization.service");
const constant_1 = require("../constant");
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const values = (flag) => args.flatMap((arg, index) => (arg === flag && args[index + 1] ? [args[index + 1]] : []));
const apply = has("--apply");
const revoke = has("--revoke");
const allProfiles = has("--all-profiles");
const profileNames = values("--profile");
const contextsArg = values("--contexts")[0];
function usage(message) {
    console.error(`${message}\nsee the header of src/scripts/grantWriteAccess.ts`);
    process.exit(64);
}
if ((profileNames.length > 0 || allProfiles) && !contextsArg)
    usage("--contexts is needed with --profile or --all-profiles");
if (contextsArg && profileNames.length === 0 && !allProfiles)
    usage("--profile or --all-profiles is needed with --contexts");
if (contextsArg === "all" && revoke)
    usage('use --contexts "<names>" with --revoke');
async function main() {
    const { HUB_PROTOCOL, USER_ID, USER_MDP, HUB_HOST, HUB_PORT } = process.env;
    if (!USER_ID || !USER_MDP || !HUB_HOST)
        usage("USER_ID, USER_MDP and HUB_HOST must be set in .env");
    const conn = spinal_core_connectorjs_type_1.spinalCore.connect(`${HUB_PROTOCOL || "http"}://${USER_ID}:${USER_MDP}@${HUB_HOST}${HUB_PORT ? `:${HUB_PORT}` : ""}/`);
    await configFile_service_1.configServiceInstance.init(conn, envPath);
    await services_1.DigitalTwinService.getInstance().getActualDigitalTwin();
    const profiles = [...(await services_1.UserProfileService.getInstance().getAllUserProfileNodes()), ...(await services_1.AppProfileService.getInstance().getAllAppProfileNodes())];
    const unknown = profileNames.filter((name) => !profiles.some((profile) => profile.getName().get() === name));
    if (unknown.length > 0)
        usage(`no profile named ${unknown.map((name) => `"${name}"`).join(", ")}`);
    let changed = 0;
    for (const profile of profiles) {
        const name = profile.getName().get();
        const isAdmin = profile.getType().get() === constant_1.ADMIN_PROFILE_TYPE;
        const readable = await authorization_service_1.authorizationInstance.getAuthorizedContexts(profile, undefined);
        const writable = new Set(await authorization_service_1.authorizationInstance.getWritableContextIds(profile));
        const label = (ids) => (ids.length ? ids.map((id) => readable.find((context) => context.getId().get() === id)?.getName().get() || id).join(", ") : "none");
        console.log(`${name}${isAdmin ? " (admin: modifies every context)" : ""}`);
        console.log(`  reads:     ${readable.map((context) => context.getName().get()).join(", ") || "none"}`);
        console.log(`  modifies:  ${label([...writable])}`);
        const selected = !isAdmin && (allProfiles || profileNames.includes(name));
        if (!selected || !contextsArg)
            continue;
        const targets = contextsArg === "all"
            ? readable.map((context) => context.getId().get())
            : contextsArg.split(",").map((item) => item.trim()).filter(Boolean).map((item) => readable.find((context) => context.getName().get() === item)?.getId().get() || item);
        const toChange = revoke ? targets.filter((id) => writable.has(id)) : targets.filter((id) => !writable.has(id));
        if (toChange.length === 0)
            continue;
        console.log(`  ${apply ? "" : "would "}${revoke ? "stop modifying" : "also modify"}: ${label(toChange)}`);
        if (!apply)
            continue;
        if (revoke)
            await authorization_service_1.authorizationInstance.unauthorizeProfileToWriteContext(profile, undefined, toChange);
        else
            await authorization_service_1.authorizationInstance.authorizeProfileToWriteContext(profile, undefined, toChange);
        changed++;
    }
    if (!apply) {
        if (contextsArg)
            console.log("\nnothing changed: run again with --apply");
        process.exit(0);
    }
    console.log(`\n${changed} profile(s) changed; sending the changes to the hub...`);
    // leave the connector the time to send them
    setTimeout(() => process.exit(0), 5000);
}
main().catch((error) => {
    console.error(error?.message || error);
    process.exit(1);
});
//# sourceMappingURL=grantWriteAccess.js.map