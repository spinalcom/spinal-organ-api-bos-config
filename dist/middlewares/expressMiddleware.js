"use strict";
/*
 * Copyright 2023 SpinalCom - www.spinalcom.com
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.useHubProxy = useHubProxy;
exports.useClientMiddleWare = useClientMiddleWare;
exports.useDocsAuthentication = useDocsAuthentication;
exports.initSwagger = initSwagger;
exports.injectAdminRoutesIntoApiDocs = injectAdminRoutesIntoApiDocs;
exports.useApiMiddleWare = useApiMiddleWare;
exports.errorHandler = errorHandler;
exports._formatValidationError = _formatValidationError;
exports.authenticateMiddleware = authenticateMiddleware;
exports.authenticateRequest = authenticateRequest;
const cors = require("cors");
const express = __importStar(require("express"));
const path = __importStar(require("path"));
const constant_1 = require("../constant");
var proxy = require("express-http-proxy");
const swaggerUi = __importStar(require("swagger-ui-express"));
const tsoa_1 = require("tsoa");
const AuthError_1 = require("../security/AuthError");
const authentication_1 = require("../security/authentication");
const swagger_json_1 = __importDefault(require("../swagger/swagger.json"));
const bodyParser = __importStar(require("body-parser"));
const docsAuth_1 = require("../security/docsAuth");
const services_1 = require("../services");
const adminProfile_service_1 = require("../services/adminProfile.service");
const SpinalRedisMiddleware_1 = __importDefault(require("./SpinalRedisMiddleware"));
const adminRoutes = Object.keys(swagger_json_1.default.paths);
const swaggerOption = {
    swaggerOptions: {
        swaggerDefinition: {
            info: {
                "x-logo": {
                    url: "/admin/logo",
                },
                "x-favicon": {
                    url: "/admin/favicon",
                },
            },
        },
    },
    customCss: ".topbar-wrapper img {content: url(/admin/logo);} .swagger-ui .topbar {background: #dbdbdb;}",
};
function useHubProxy(app) {
    const HUB_HOST = `${process.env.HUB_PROTOCOL}://${process.env.HUB_HOST}:${process.env.HUB_PORT}`;
    const proxyHub = proxy(HUB_HOST, {
        limit: "1tb",
        proxyReqPathResolver: function (req) {
            return req.originalUrl;
        },
    });
    for (const routeToProxy of constant_1.routesToProxy.get) {
        app.get(routeToProxy, proxyHub);
    }
    for (const routeToProxy of constant_1.routesToProxy.post) {
        app.post(routeToProxy, proxyHub);
    }
}
function useClientMiddleWare(app) {
    const root = process.env.PATH_DIR_STATIC_HTML || path.resolve(__dirname, "..");
    app.use(express.static(root));
    app.get("/", (req, res) => {
        res.redirect("/spinalcom-api-docs");
    });
}
/**
 * Puts a login in front of the documentation pages and of the swagger files
 * they are built from : any valid login for the API documentation, the admin
 * only for the documentation of the admin routes.
 *
 * Call this before the documentation routes are registered (initSwagger,
 * the static folder and runServerRest of spinal-organ-api-server).
 */
function useDocsAuthentication(app) {
    (0, docsAuth_1.useDocsAuth)(app, {
        login: loginToDocs,
        getProfileId: async (token) => {
            const tokenInfo = await services_1.TokenService.getInstance().tokenIsValid(token);
            const profile = tokenInfo?.profile;
            return profile?.profileId || profile?.userProfileBosConfigId || profile?.appProfileBosConfigId || null;
        },
        isAdminProfile: (profileId) => adminProfile_service_1.AdminProfileService.getInstance().adminNode.getId().get() === profileId,
    });
}
/**
 * The same login as POST /api/v1/auth (the admin account), then the users of
 * the authentication platform when one is registered.
 */
async function loginToDocs(userName, password) {
    const credential = { userName, password };
    let data = (await services_1.AuthentificationService.getInstance().authenticate(credential)).data;
    if (!data?.token) {
        try {
            const result = await services_1.UserListService.getInstance().authenticateUserViaAuthPlateform(credential);
            data = await result.data;
        }
        catch (error) {
            // no authentication platform registered
            data = null;
        }
    }
    if (!data?.token)
        return null;
    SpinalRedisMiddleware_1.default.getInstance().set(data.token, data);
    return { token: data.token, expiresAt: data.expieredToken };
}
function initSwagger(app) {
    app.use("/admin/swagger.json", (req, res) => {
        res.sendFile(path.resolve(__dirname, "../swagger/swagger.json"));
    });
    app.get("/admin/logo", (req, res) => {
        res.sendFile("spinalcore.png", {
            root: path.resolve(__dirname, "../../assets"),
        });
    });
    // app.use("/admin_docs", swaggerUi.serve, async (req, res) => {
    // return res.send(swaggerUi.generateHTML(await import("../swagger/swagger.json"), swaggerOption))
    // });
    app.use("/admin_docs", swaggerUi.serve, async (req, res, next) => {
        return swaggerUi.setup(swagger_json_1.default, swaggerOption)(req, res, next);
    });
}
/**
 * Inject selected admin routes (from the local tsoa `swagger.json`) into the
 * `spinal-organ-api-server` OpenAPI document served at `/spinalcom-api-docs`.
 * Display the injected routes' tags before the existing API sections.
 *
 * Call this once, after `runServerRest()`.
 *
 */
function injectAdminRoutesIntoApiDocs(routeKeys = ["/api/v1/auth"]) {
    let getSwaggerDocs;
    try {
        ({ getSwaggerDocs } = require("spinal-organ-api-server/build/swagger"));
    }
    catch (err) {
        console.warn("[swagger] spinal-organ-api-server swagger docs unavailable; skipping admin route injection", err);
        return;
    }
    const target = getSwaggerDocs();
    const source = swagger_json_1.default;
    if (!target || typeof target !== "object")
        return;
    target.paths ??= {};
    target.components ??= {};
    target.components.schemas ??= {};
    const copyReferencedSchemas = (obj) => {
        if (!obj || typeof obj !== "object")
            return;
        if (Array.isArray(obj))
            return obj.forEach(copyReferencedSchemas);
        for (const [key, value] of Object.entries(obj)) {
            const name = key === "$ref" && typeof value === "string" && value.match(/^#\/components\/schemas\/(.+)$/)?.[1];
            if (name && source.components?.schemas?.[name])
                target.components.schemas[name] ??= source.components.schemas[name];
            else
                copyReferencedSchemas(value);
        }
    };
    const injectedTags = new Set();
    for (const routeKey of routeKeys) {
        const path = source.paths?.[routeKey];
        if (!path) {
            console.warn(`[swagger] admin route "${routeKey}" not found in swagger.json; skipping`);
            continue;
        }
        target.paths[routeKey] = path;
        copyReferencedSchemas(path);
        for (const method of ["get", "put", "post", "delete", "options", "head", "patch", "trace"]) {
            for (const tag of path[method]?.tags ?? [])
                injectedTags.add(tag);
        }
    }
    const existingTags = target.tags ?? [];
    target.tags = [...Array.from(injectedTags, (name) => existingTags.find((tag) => tag.name === name) ?? source.tags?.find((tag) => tag.name === name) ?? { name }), ...existingTags.filter((tag) => !injectedTags.has(tag.name))];
}
function useApiMiddleWare(app) {
    app.use(cors({ origin: "*", exposedHeaders: ["X-API-Version", "X-API-BOS-CONFIG-Version"] }));
    const bodyParserTicket = bodyParser.json({ limit: "500mb" });
    app.use((req, res, next) => {
        if (req.originalUrl === "/api/v1/node/convert_base_64" || req.originalUrl === "/api/v1/ticket/create_ticket")
            return bodyParserTicket(req, res, next);
        return bodyParser.json()(req, res, next);
    });
    // app.use(express.json());
    app.use(bodyParser.urlencoded({ extended: true }));
    // body-parser 2 leaves req.body undefined when no parser read the body ;
    // body-parser 1 gave {}, which the routes expect
    app.use((req, res, next) => {
        if (req.body === undefined)
            req.body = {};
        next();
    });
}
function errorHandler(err, req, res, next) {
    // an error raised after the route has answered : nothing more can be sent
    // (Express 5 would close the connection), log it only
    if (res.headersSent) {
        console.error("[error after the response]", req.method, req.originalUrl, err instanceof Error ? err.message : err);
        return;
    }
    if (err instanceof tsoa_1.ValidateError) {
        return res.status(constant_1.HTTP_CODES.BAD_REQUEST).send(_formatValidationError(err));
    }
    if (err instanceof AuthError_1.AuthError) {
        return res.status(constant_1.HTTP_CODES.UNAUTHORIZED).send({ message: err.message });
    }
    if (err instanceof Error) {
        return res.status(constant_1.HTTP_CODES.INTERNAL_ERROR).json({
            message: "Internal Server Error",
        });
    }
    next();
}
function _formatValidationError(err) {
    err;
    return {
        message: "Validation Failed",
        details: err?.fields,
    };
}
async function authenticateMiddleware(req, res, next) {
    let err;
    try {
        const isAdmin = isAdminRoute(req.url);
        if (isAdmin)
            return next();
        await (0, authentication_1.checkBeforeRedirectToApi)(req, constant_1.SECURITY_NAME.profile);
    }
    catch (error) {
        if (req.isFromMonitoring)
            return res.status(401).json({ error: `Unauthorized` });
        err = error;
    }
    next(err);
}
function authenticateRequest(app) {
    app.all(/\/api\/v1\/*/, authenticateMiddleware);
    app.all(/\/api\/v2\/*/, authenticateMiddleware);
    app.all(/\/BIM\/file\/*/, authenticateMiddleware);
}
function isAdminRoute(apiRoute) {
    const route = apiRoute.includes("?") ? apiRoute.substring(0, apiRoute.indexOf("?")) : apiRoute;
    return adminRoutes.some((api) => {
        const routeFormatted = api.replace(/\{(.*?)\}/g, (el) => "(.*?)");
        const regex = new RegExp(`^${routeFormatted}$`);
        return route.match(regex);
    });
}
//# sourceMappingURL=expressMiddleware.js.map