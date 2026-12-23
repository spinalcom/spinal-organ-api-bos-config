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

const path = require("path");

require("dotenv").config({
  override: true,
  path: path.resolve(__dirname, "../.env"),
});
import { graphReady } from "spinal-model-graph";
import { spinalCore } from "spinal-core-connectorjs_type";
import { configServiceInstance } from "./services/configFile.service";
import { initExpress, initServer } from "./server";
import { DigitalTwinService, WebsocketLogsService } from "./services";
import SpinalAPIMiddleware from "./middlewares/SpinalAPIMiddleware";
import { runServerRest } from "spinal-organ-api-server";
import SpinalIOMiddleware from "./middlewares/SpinalIOMiddleware";
import ConfigFile from "spinal-lib-organ-monitoring";
// import { runStartupTask } from './bootstrap';
import { AdminProfileService } from "./services/adminProfile.service";
import { runPreloading } from "spinal-organ-api-server";
import { injectAdminRoutesIntoApiDocs } from "./middlewares/expressMiddleware";

const preload_config = require("../preload_config");

const connect_opt = process.env.HUB_PORT ? `${process.env.HUB_PROTOCOL}://${process.env.USER_ID}:${process.env.USER_MDP}@${process.env.HUB_HOST}:${process.env.HUB_PORT}/` : `${process.env.HUB_PROTOCOL}://${process.env.USER_ID}:${process.env.USER_MDP}@${process.env.HUB_HOST}/`;
const conn = spinalCore.connect(connect_opt);

// what the hub keeps (its nodes as models of the hub when it was converted) before anything is loaded
graphReady(conn)
  .catch((e) => console.error("graphReady:", e?.message || e))
  .then(() => configServiceInstance.init(conn))
  .then(async () => {
    const app = await initExpress();

    const spinalAPIMiddleware = SpinalAPIMiddleware.getInstance();
    const spinalIOMiddleware = SpinalIOMiddleware.getInstance();

    // Set the connection to the middlewares
    spinalAPIMiddleware.setConnection(conn);
    spinalIOMiddleware.setConnection(conn);


    // it is important to call this method after setting the connection to the middlewares
    // otherwise the digital twin will not be initialized correctly
    await DigitalTwinService.getInstance().getActualDigitalTwin(true);
    try {
      await spinalAPIMiddleware.getGraph();
    } catch (err) {
      console.error("Error getting graph:", err);
    }
    const log_body = Number(process.env.LOG_BODY) == 1 ? true : false;

    // create server + listen
    if (process.env.RUN_STARTUP_TASK === "1") {
      const adminId = AdminProfileService.getInstance().adminNode.getId().get();
      // picks its strategy from the time of day : during the work hours the
      // node snapshot is loaded in the background, in the idle time between
      // requests ; otherwise the preloading script runs and is awaited.
      // The nodes are loaded as the admin profile, like the script.
      await runPreloading(spinalAPIMiddleware, adminId, preload_config);
    }

    const server = initServer(app);
    const { io } = await runServerRest(server, app, spinalAPIMiddleware, spinalIOMiddleware, log_body);

    injectAdminRoutesIntoApiDocs(["/api/v1/auth"]);

    WebsocketLogsService.getInstance().setIo(io);
    await ConfigFile.init(conn, process.env.ORGAN_NAME, "BOS_CONFIG_API", process.env.HUB_HOST, parseInt(process.env.HUB_PORT));
  })
  .catch((err: Error) => {
    console.error(err);
  });
