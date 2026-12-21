"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.initExpress = initExpress;
exports.initServer = initServer;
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
const express = require("express");
const morgan = require("morgan");
const routes_1 = require("./routes");
const https_1 = require("https");
const fs_1 = require("fs");
const expressMiddleware_1 = require("./middlewares/expressMiddleware");
const login_1 = require("./proxy/login");
const apiServerVersion = require("spinal-organ-api-server/package.json").version;
const bosConfigVersion = require("../package.json").version;
async function initExpress() {
    var app = express();
    // Express 5 parses the query string with the "simple" parser by default; keep the
    // Express 4 one (?a[b]=1, ?a[]=1) for these routes and the ones of spinal-organ-api-server
    app.set("query parser", "extended");
    app.use((_req, res, next) => {
        res.setHeader("X-API-Version", apiServerVersion);
        res.setHeader("X-API-BOS-CONFIG-Version", bosConfigVersion);
        next();
    });
    // the query string may carry secrets (hub routes /get_user_id?u=&p=, legacy ?token=): never log it
    morgan.token("path", (req) => (req.originalUrl || req.url || "").split("?")[0]);
    app.use(morgan(":method :path :status :response-time ms - :res[content-length]"));
    (0, expressMiddleware_1.useApiMiddleWare)(app);
    (0, expressMiddleware_1.preventActiveFileExecution)(app);
    // before every route that serves the documentation
    (0, expressMiddleware_1.useDocsAuthentication)(app);
    (0, expressMiddleware_1.useHubProxy)(app);
    (0, login_1.useLoginProxy)(app);
    (0, expressMiddleware_1.useClientMiddleWare)(app);
    (0, expressMiddleware_1.initSwagger)(app);
    // useLoginProxy(app);
    (0, expressMiddleware_1.authenticateRequest)(app);
    (0, routes_1.RegisterRoutes)(app);
    app.use(expressMiddleware_1.errorHandler);
    return app;
}
function initServer(app) {
    const serverProtocol = process.env.SERVER_PROTOCOL || "http"; // Default to http if not set
    const serverPort = process.env.SERVER_PORT || 2022;
    let server;
    // const server = app.listen(server_port, () => console.log(`api server listening on port ${server_port}!`));
    if (serverProtocol === "https") {
        // If using HTTPS, ensure SSL_KEY_PATH and SSL_CERT_PATH are set in the environment variables
        const sslOptions = {
            key: (0, fs_1.readFileSync)(process.env.SSL_KEY_PATH),
            cert: (0, fs_1.readFileSync)(process.env.SSL_CERT_PATH),
        };
        server = (0, https_1.createServer)(sslOptions, app).listen(serverPort, () => console.log(`app listening at https://localhost:${serverPort} ....`));
    }
    else if (serverProtocol === "http") {
        server = app.listen(serverPort, () => console.log(`app listening at http://localhost:${serverPort} ....`));
    }
    return server;
}
//# sourceMappingURL=server.js.map