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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.useHubProxy = useHubProxy;
exports.useHubGetRoutesWithSecrets = useHubGetRoutesWithSecrets;
exports.useClientMiddleWare = useClientMiddleWare;
exports.useDocsAuthentication = useDocsAuthentication;
exports.initSwagger = initSwagger;
exports.injectAdminRoutesIntoApiDocs = injectAdminRoutesIntoApiDocs;
exports.useApiMiddleWare = useApiMiddleWare;
exports.preventActiveFileExecution = preventActiveFileExecution;
exports.enforceSafeFileDownload = enforceSafeFileDownload;
exports.errorHandler = errorHandler;
exports.finalErrorHandler = finalErrorHandler;
exports._formatValidationError = _formatValidationError;
exports.authenticateMiddleware = authenticateMiddleware;
exports.authenticateRequest = authenticateRequest;
const cors = require("cors");
const express = require("express");
const path = require("path");
const constant_1 = require("../constant");
var proxy = require("express-http-proxy");
const swaggerUi = require("swagger-ui-express");
const tsoa_1 = require("tsoa");
const AuthError_1 = require("../security/AuthError");
const authentication_1 = require("../security/authentication");
const hubAuthAttempts_1 = require("../security/hubAuthAttempts");
const requestAccess_1 = require("../security/requestAccess");
const writeAccess_1 = require("../security/writeAccess");
const swaggerJSON = require("../swagger/swagger.json");
const bodyParser = require("body-parser");
const docsAuth_1 = require("../security/docsAuth");
const services_1 = require("../services");
const adminProfile_service_1 = require("../services/adminProfile.service");
const SpinalAPIMiddleware_1 = __importDefault(require("./SpinalAPIMiddleware"));
const SpinalRedisMiddleware_1 = __importDefault(require("./SpinalRedisMiddleware"));
const session_1 = require("../security/session");
const adminRoutes = Object.keys(swaggerJSON.paths);
const LARGE_BODY_ROUTES = /^\/api\/v1\/(node\/convert_base_64|ticket\/create_ticket)\/?$/i;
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
    const authAttempts = new hubAuthAttempts_1.HubAuthAttempts();
    const proxyHub = proxy(HUB_HOST, {
        limit: "1tb",
        proxyReqPathResolver: function (req) {
            return req.originalUrl;
        },
        // body-parser has already read the body: the proxy re-sends it as JSON, so say it is JSON
        // (a form-urlencoded login would otherwise reach the hub with a header that no longer matches)
        proxyReqOptDecorator: function (proxyReqOpts, srcReq) {
            if (srcReq.method === "POST" && srcReq.body && typeof srcReq.body === "object" && !Buffer.isBuffer(srcReq.body)) {
                proxyReqOpts.headers["content-type"] = "application/json";
            }
            return proxyReqOpts;
        },
        userResDecorator: function (proxyRes, body, userReq) {
            if (userReq.method === "POST" && (0, hubAuthAttempts_1.isHubCommandAccepted)(proxyRes.statusCode, body))
                authAttempts.registerSuccess(userReq);
            return body;
        },
    });
    for (const routeToProxy of constant_1.routesToProxy.get) {
        app.get(routeToProxy, proxyHub);
    }
    for (const routeToProxy of constant_1.routesToProxy.post) {
        app.post(routeToProxy, authAttempts.middleware, proxyHub);
    }
    useHubGetRoutesWithSecrets(app, proxyHub);
}
/**
 * The hub GET routes that take passwords in the query string (audit 7.7.4.5) answer 410 and name the
 * POST route to use instead. HUB_LEGACY_GET_AUTH_ROUTES=true relays them again, only for the time
 * needed to move old clients (spinal-core-connectorjs) to the POST routes.
 */
function useHubGetRoutesWithSecrets(app, proxyHub) {
    const legacyEnabled = process.env.HUB_LEGACY_GET_AUTH_ROUTES === "true";
    if (legacyEnabled)
        console.warn("HUB_LEGACY_GET_AUTH_ROUTES=true: hub passwords are accepted in URLs (audit 7.7.4.5), disable it once the clients use the POST routes");
    for (const [getRoute, postRoute] of Object.entries(constant_1.hubGetRoutesWithSecrets)) {
        if (legacyEnabled && postRoute) {
            app.get(getRoute, proxyHub);
            continue;
        }
        app.get(getRoute, (_req, res) => {
            res.set("Cache-Control", "no-store");
            res.status(410).send({
                status: 410,
                message: postRoute ? `${getRoute} is no longer available: send the credentials in the body of POST ${postRoute}` : `${getRoute} is no longer available`,
                ...(postRoute ? { replacement: { method: "POST", path: postRoute } } : {}),
            });
        });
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
    app.use("/admin_docs", swaggerUi.serve, (req, res, next) => {
        return swaggerUi.setup(swaggerJSON, swaggerOption)(req, res, next);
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
    const source = swaggerJSON;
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
    const allowedOrigins = (0, session_1.allowedBrowserOrigins)();
    const corsMiddleware = cors({
        credentials: true,
        exposedHeaders: ["X-API-Version", "X-API-BOS-CONFIG-Version"],
        origin(origin, callback) {
            // An origin outside the list only gets no CORS headers, so the browser blocks
            // the cross-origin response itself. Passing an Error here would turn every
            // request carrying an Origin header (e.g. Swagger UI served by this API on its
            // own origin) into a 500. CSRF on cookie sessions is handled by sessionCsrfProtection.
            callback(null, !origin || allowedOrigins.includes(origin.replace(/\/$/, "")));
        },
    });
    app.use(corsMiddleware);
    app.use(session_1.removeDuplicateSessionCookie);
    app.use(session_1.sessionCsrfProtection);
    const bodyParserTicket = bodyParser.json({ limit: "500mb" });
    // these routes take images in base64: such a body is only read for a valid session (audit N11)
    app.use(async (req, res, next) => {
        if (!LARGE_BODY_ROUTES.test(req.path))
            return bodyParser.json()(req, res, next);
        try {
            await (0, authentication_1.checkAndGetTokenInfo)(req);
        }
        catch (error) {
            return next(error);
        }
        return bodyParserTicket(req, res, next);
    });
    // app.use(express.json());
    app.use(bodyParser.urlencoded({ extended: true }));
    // body-parser 2 leaves req.body undefined when nothing was parsed (no body, another
    // content type); the routes were written for the {} of body-parser 1
    app.use((req, _res, next) => {
        if (req.body === undefined)
            req.body = {};
        next();
    });
}
/**
 * Uploaded documents must never be rendered as active browser content. This
 * middleware runs before the download route supplied by spinal-organ-api-server
 * and prevents that route from restoring a browser-executable MIME type.
 */
function preventActiveFileExecution(app) {
    // case-insensitive, like the route it protects (see authenticateRequest)
    app.use(/^\/api\/v1\/node\/[^/]+\/download_file(?=\/|$)/i, enforceSafeFileDownload);
}
function enforceSafeFileDownload(_req, res, next) {
    const setHeader = res.setHeader.bind(res);
    res.setHeader = ((name, value) => {
        if (name.toLowerCase() === "content-type")
            value = "application/octet-stream";
        return setHeader(name, value);
    });
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", "attachment");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    next();
}
function errorHandler(err, req, res, next) {
    if (err instanceof tsoa_1.ValidateError) {
        return res.status(constant_1.HTTP_CODES.BAD_REQUEST).send(_formatValidationError(err));
    }
    if (err instanceof AuthError_1.AuthError) {
        return res.status(err.code || constant_1.HTTP_CODES.UNAUTHORIZED).send({ message: err.message });
    }
    if (err instanceof Error) {
        return res.status(constant_1.HTTP_CODES.INTERNAL_ERROR).json({
            message: "Internal Server Error",
        });
    }
    next();
}
/**
 * Last error handler, after the routes of spinal-organ-api-server (call it after
 * runServerRest). Express 5 hands the rejections of async routes to the error
 * handlers: one that comes after the route already answered (a route answering
 * twice) is only logged, the others get the answer of errorHandler.
 */
function finalErrorHandler(err, req, res, next) {
    if (res.headersSent) {
        console.error(`error after the answer to ${req.method} ${(req.originalUrl || "").split("?")[0]}:`, err?.message ?? err);
        return;
    }
    return errorHandler(err, req, res, next);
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
        if (!req.isFromMonitoring) {
            await (0, requestAccess_1.assertRequestAccess)(req, req.profileId, (0, writeAccess_1.getAccessMode)(req.method, req.originalUrl || req.url), SpinalAPIMiddleware_1.default.getInstance());
        }
    }
    catch (error) {
        if (req.isFromMonitoring)
            return res.status(401).json({ error: `Unauthorized` });
        err = error;
    }
    if (err)
        return next(err);
    // the route runs knowing whether it is a read or a write (audit 7.1.4.2)
    (0, writeAccess_1.runWithAccess)((0, writeAccess_1.getAccessMode)(req.method, req.originalUrl || req.url), () => next());
}
function authenticateRequest(app) {
    // Case-insensitive, like Express' own string routing: the spinal-organ-api-server handlers are
    // registered as string routes (case sensitive routing is off), so /API/v1/... or /bim/file/...
    // reach them. The guard must match the same casings, or it is bypassed (audit N1).
    app.all(/\/api\/v1\//i, authenticateMiddleware);
    app.all(/\/api\/v2\//i, authenticateMiddleware);
    app.all(/\/BIM\/file\//i, authenticateMiddleware);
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