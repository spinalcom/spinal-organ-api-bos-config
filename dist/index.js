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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const path = require("path");
const envPath = path.resolve(__dirname, "../.env");
const injectedBosTokenSecret = process.env.BOS_TOKEN_SECRET;
require("dotenv").config({
    override: true,
    path: envPath,
});
if (!process.env.BOS_TOKEN_SECRET && injectedBosTokenSecret)
    process.env.BOS_TOKEN_SECRET = injectedBosTokenSecret;
// before the other modules, which read the environment when they load
require("./utils/envCheck").assertBosEnv();
const spinal_core_connectorjs_type_1 = require("spinal-core-connectorjs_type");
const configFile_service_1 = require("./services/configFile.service");
const server_1 = require("./server");
const services_1 = require("./services");
const SpinalAPIMiddleware_1 = __importDefault(require("./middlewares/SpinalAPIMiddleware"));
const spinal_organ_api_server_1 = require("spinal-organ-api-server");
const SpinalIOMiddleware_1 = __importDefault(require("./middlewares/SpinalIOMiddleware"));
const spinal_lib_organ_monitoring_1 = __importDefault(require("spinal-lib-organ-monitoring"));
// import { runStartupTask } from './bootstrap';
const adminProfile_service_1 = require("./services/adminProfile.service");
const spinal_organ_api_server_2 = require("spinal-organ-api-server");
const expressMiddleware_1 = require("./middlewares/expressMiddleware");
const keepRunning_1 = require("./utils/keepRunning");
(0, keepRunning_1.keepRunningAfterRejections)();
const preload_config = require("../preload_config");
const connect_opt = process.env.HUB_PORT ? `${process.env.HUB_PROTOCOL}://${process.env.USER_ID}:${process.env.USER_MDP}@${process.env.HUB_HOST}:${process.env.HUB_PORT}/` : `${process.env.HUB_PROTOCOL}://${process.env.USER_ID}:${process.env.USER_MDP}@${process.env.HUB_HOST}/`;
const conn = spinal_core_connectorjs_type_1.spinalCore.connect(connect_opt);
configFile_service_1.configServiceInstance
    .init(conn, envPath)
    .then(async () => {
    const app = await (0, server_1.initExpress)();
    const spinalAPIMiddleware = SpinalAPIMiddleware_1.default.getInstance();
    const spinalIOMiddleware = SpinalIOMiddleware_1.default.getInstance();
    // Set the connection to the middlewares
    spinalAPIMiddleware.setConnection(conn);
    spinalIOMiddleware.setConnection(conn);
    // it is important to call this method after setting the connection to the middlewares
    // otherwise the digital twin will not be initialized correctly
    await services_1.DigitalTwinService.getInstance().getActualDigitalTwin(true);
    try {
        await spinalAPIMiddleware.getGraph();
    }
    catch (err) {
        console.error("Error getting graph:", err);
    }
    const log_body = ["1", "true", "yes"].includes((process.env.LOG_BODY || "").trim().toLowerCase());
    // create server + listen
    if (process.env.RUN_STARTUP_TASK === "1") {
        const adminId = adminProfile_service_1.AdminProfileService.getInstance().adminNode.getId().get();
        // picks its strategy from the startup role of the instance : a single
        // or fast instance resolves right away and preloads in the background,
        // a warm instance of a cluster awaits the preloading script.
        // The nodes are loaded as the admin profile, like the script.
        await (0, spinal_organ_api_server_2.runPreloading)(spinalAPIMiddleware, adminId, preload_config);
    }
    const server = (0, server_1.initServer)(app);
    const { io } = await (0, spinal_organ_api_server_1.runServerRest)(server, app, spinalAPIMiddleware, spinalIOMiddleware, log_body);
    // after the routes of spinal-organ-api-server, which runServerRest adds
    app.use(expressMiddleware_1.finalErrorHandler);
    (0, expressMiddleware_1.injectAdminRoutesIntoApiDocs)(["/api/v1/auth"]);
    services_1.WebsocketLogsService.getInstance().setIo(io);
    await spinal_lib_organ_monitoring_1.default.init(conn, process.env.ORGAN_NAME, "BOS_CONFIG_API", process.env.HUB_HOST, parseInt(process.env.HUB_PORT));
})
    .catch((err) => {
    console.error(err);
});
//# sourceMappingURL=index.js.map