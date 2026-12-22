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

import cors = require("cors");
import express = require("express");
import path = require("path");
import { HTTP_CODES, SECURITY_NAME, hubGetRoutesWithSecrets, routesToProxy } from "../constant";
var proxy = require("express-http-proxy");
import swaggerUi = require("swagger-ui-express");
import { ValidateError } from "tsoa";
import { AuthError } from "../security/AuthError";
import { checkAndGetTokenInfo, checkBeforeRedirectToApi } from "../security/authentication";
import { HubAuthAttempts, isHubCommandAccepted } from "../security/hubAuthAttempts";
import { assertRequestAccess } from "../security/requestAccess";
import { getAccessMode, runWithAccess } from "../security/writeAccess";
import swaggerJSON = require("../swagger/swagger.json");
import bodyParser = require("body-parser");
import { IDocsLogin, useDocsAuth } from "../security/docsAuth";
import { AuthentificationService, TokenService, UserListService } from "../services";
import { AdminProfileService } from "../services/adminProfile.service";
import SpinalAPIMiddleware from "./SpinalAPIMiddleware";
import SpinalRedisMiddleware from "./SpinalRedisMiddleware";
import { allowedBrowserOrigins, removeDuplicateSessionCookie, sessionCsrfProtection } from "../security/session";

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

export function useHubProxy(app: express.Express) {
	const HUB_HOST = `${process.env.HUB_PROTOCOL}://${process.env.HUB_HOST}:${process.env.HUB_PORT}`;
	const authAttempts = new HubAuthAttempts();
	const proxyHub = proxy(HUB_HOST, {
		limit: "1tb",
		proxyReqPathResolver: function (req: any) {
			return req.originalUrl;
		},
		// body-parser has already read the body: the proxy re-sends it as JSON, so say it is JSON
		// (a form-urlencoded login would otherwise reach the hub with a header that no longer matches)
		proxyReqOptDecorator: function (proxyReqOpts: any, srcReq: express.Request) {
			if (srcReq.method === "POST" && srcReq.body && typeof srcReq.body === "object" && !Buffer.isBuffer(srcReq.body)) {
				proxyReqOpts.headers["content-type"] = "application/json";
			}
			return proxyReqOpts;
		},
		userResDecorator: function (proxyRes: any, body: Buffer, userReq: express.Request) {
			if (userReq.method === "POST" && isHubCommandAccepted(proxyRes.statusCode, body)) authAttempts.registerSuccess(userReq);
			return body;
		},
	});

	for (const routeToProxy of routesToProxy.get) {
		app.get(routeToProxy, proxyHub);
	}
	for (const routeToProxy of routesToProxy.post) {
		app.post(routeToProxy, authAttempts.middleware, proxyHub);
	}
	useHubGetRoutesWithSecrets(app, proxyHub);
}

/**
 * The hub GET routes that take passwords in the query string (audit 7.7.4.5) answer 410 and name the
 * POST route to use instead. HUB_LEGACY_GET_AUTH_ROUTES=true relays them again, only for the time
 * needed to move old clients (spinal-core-connectorjs) to the POST routes.
 */
export function useHubGetRoutesWithSecrets(app: express.Express, proxyHub: express.RequestHandler) {
	const legacyEnabled = process.env.HUB_LEGACY_GET_AUTH_ROUTES === "true";
	if (legacyEnabled) console.warn("HUB_LEGACY_GET_AUTH_ROUTES=true: hub passwords are accepted in URLs (audit 7.7.4.5), disable it once the clients use the POST routes");

	for (const [getRoute, postRoute] of Object.entries(hubGetRoutesWithSecrets)) {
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

export function useClientMiddleWare(app: express.Express) {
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
export function useDocsAuthentication(app: express.Express) {
	useDocsAuth(app, {
		login: loginToDocs,
		getProfileId: async (token) => {
			const tokenInfo: any = await TokenService.getInstance().tokenIsValid(token);
			const profile = tokenInfo?.profile;
			return profile?.profileId || profile?.userProfileBosConfigId || profile?.appProfileBosConfigId || null;
		},
		isAdminProfile: (profileId) => AdminProfileService.getInstance().adminNode.getId().get() === profileId,
	});
}

/**
 * The same login as POST /api/v1/auth (the admin account), then the users of
 * the authentication platform when one is registered.
 */
async function loginToDocs(userName: string, password: string): Promise<IDocsLogin | null> {
	const credential = { userName, password };
	let data: any = (await AuthentificationService.getInstance().authenticate(credential)).data;

	if (!data?.token) {
		try {
			const result = await UserListService.getInstance().authenticateUserViaAuthPlateform(credential);
			data = await result.data;
		} catch (error) {
			// no authentication platform registered
			data = null;
		}
	}
	if (!data?.token) return null;

	SpinalRedisMiddleware.getInstance().set(data.token, data);
	return { token: data.token, expiresAt: data.expieredToken };
}

export function initSwagger(app: express.Express) {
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
export function injectAdminRoutesIntoApiDocs(routeKeys: string[] = ["/api/v1/auth"]): void {
	let getSwaggerDocs: () => any;
	try {
		({ getSwaggerDocs } = require("spinal-organ-api-server/build/swagger"));
	} catch (err) {
		console.warn("[swagger] spinal-organ-api-server swagger docs unavailable; skipping admin route injection", err);
		return;
	}

	const target: any = getSwaggerDocs();
	const source: any = swaggerJSON;
	if (!target || typeof target !== "object") return;

	target.paths ??= {};
	target.components ??= {};
	target.components.schemas ??= {};

	const copyReferencedSchemas = (obj: any): void => {
		if (!obj || typeof obj !== "object") return;
		if (Array.isArray(obj)) return obj.forEach(copyReferencedSchemas);
		for (const [key, value] of Object.entries(obj)) {
			const name = key === "$ref" && typeof value === "string" && value.match(/^#\/components\/schemas\/(.+)$/)?.[1];
			if (name && source.components?.schemas?.[name]) target.components.schemas[name] ??= source.components.schemas[name];
			else copyReferencedSchemas(value);
		}
	};

	const injectedTags = new Set<string>();
	for (const routeKey of routeKeys) {
		const path = source.paths?.[routeKey];
		if (!path) {
			console.warn(`[swagger] admin route "${routeKey}" not found in swagger.json; skipping`);
			continue;
		}
		target.paths[routeKey] = path;
		copyReferencedSchemas(path);
		for (const method of ["get", "put", "post", "delete", "options", "head", "patch", "trace"]) {
			for (const tag of path[method]?.tags ?? []) injectedTags.add(tag);
		}
	}

	const existingTags: { name: string; [key: string]: unknown }[] = target.tags ?? [];
	target.tags = [...Array.from(injectedTags, (name) => existingTags.find((tag) => tag.name === name) ?? source.tags?.find((tag) => tag.name === name) ?? { name }), ...existingTags.filter((tag) => !injectedTags.has(tag.name))];
}

export function useApiMiddleWare(app: express.Express) {
	const allowedOrigins = allowedBrowserOrigins();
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
	app.use(removeDuplicateSessionCookie);
	app.use(sessionCsrfProtection);

	const bodyParserTicket = bodyParser.json({ limit: "500mb" });

	// these routes take images in base64: such a body is only read for a valid session (audit N11)
	app.use(async (req, res, next) => {
		if (!LARGE_BODY_ROUTES.test(req.path)) return bodyParser.json()(req, res, next);
		try {
			await checkAndGetTokenInfo(req);
		} catch (error) {
			return next(error);
		}
		return bodyParserTicket(req, res, next);
	});

	// app.use(express.json());
	app.use(bodyParser.urlencoded({ extended: true }));
	// body-parser 2 leaves req.body undefined when nothing was parsed (no body, another
	// content type); the routes were written for the {} of body-parser 1
	app.use((req, _res, next) => {
		if (req.body === undefined) req.body = {};
		next();
	});
}

/**
 * Uploaded documents must never be rendered as active browser content. This
 * middleware runs before the download route supplied by spinal-organ-api-server
 * and prevents that route from restoring a browser-executable MIME type.
 */
export function preventActiveFileExecution(app: express.Express): void {
	// case-insensitive, like the route it protects (see authenticateRequest)
	app.use(/^\/api\/v1\/node\/[^/]+\/download_file(?=\/|$)/i, enforceSafeFileDownload);
}

export function enforceSafeFileDownload(_req: express.Request, res: express.Response, next: express.NextFunction): void {
	const setHeader = res.setHeader.bind(res);

	res.setHeader = ((name: string, value: number | string | readonly string[]) => {
		if (name.toLowerCase() === "content-type") value = "application/octet-stream";
		return setHeader(name, value);
	}) as typeof res.setHeader;

	res.setHeader("Content-Type", "application/octet-stream");
	res.setHeader("Content-Disposition", "attachment");
	res.setHeader("X-Content-Type-Options", "nosniff");
	res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
	next();
}

export function errorHandler(err: unknown, req: express.Request, res: express.Response, next: express.NextFunction): express.Response | void {
	if (err instanceof ValidateError) {
		return res.status(HTTP_CODES.BAD_REQUEST).send(_formatValidationError(err));
	}

	if (err instanceof AuthError) {
		return res.status(err.code || HTTP_CODES.UNAUTHORIZED).send({ message: err.message });
	}

	if (err instanceof Error) {
		return res.status(HTTP_CODES.INTERNAL_ERROR).json({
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
export function finalErrorHandler(err: unknown, req: express.Request, res: express.Response, next: express.NextFunction): express.Response | void {
	if (res.headersSent) {
		console.error(`error after the answer to ${req.method} ${(req.originalUrl || "").split("?")[0]}:`, (err as any)?.message ?? err);
		return;
	}
	return errorHandler(err, req, res, next);
}

export function _formatValidationError(err: ValidateError) {
	err;
	return {
		message: "Validation Failed",
		details: err?.fields,
	};
}

export async function authenticateMiddleware(req: express.Request, res: express.Response, next: express.NextFunction) {
	let err;
	try {
		const isAdmin = isAdminRoute(req.url);
		if (isAdmin) return next();

		await checkBeforeRedirectToApi(req, SECURITY_NAME.profile);
		if (!(req as any).isFromMonitoring) {
			await assertRequestAccess(req, (req as any).profileId, getAccessMode(req.method, req.originalUrl || req.url), SpinalAPIMiddleware.getInstance());
		}
	} catch (error) {
		if ((req as any).isFromMonitoring) return res.status(401).json({ error: `Unauthorized` });
		err = error;
	}
	if (err) return next(err);
	// the route runs knowing whether it is a read or a write (audit 7.1.4.2)
	runWithAccess(getAccessMode(req.method, req.originalUrl || req.url), () => next());
}

export function authenticateRequest(app: express.Application) {
	// Case-insensitive, like Express' own string routing: the spinal-organ-api-server handlers are
	// registered as string routes (case sensitive routing is off), so /API/v1/... or /bim/file/...
	// reach them. The guard must match the same casings, or it is bypassed (audit N1).
	app.all(/\/api\/v1\//i, authenticateMiddleware);
	app.all(/\/api\/v2\//i, authenticateMiddleware);
	app.all(/\/BIM\/file\//i, authenticateMiddleware);
}

function isAdminRoute(apiRoute: string): boolean {
	const route = apiRoute.includes("?") ? apiRoute.substring(0, apiRoute.indexOf("?")) : apiRoute;

	return adminRoutes.some((api) => {
		const routeFormatted = api.replace(/\{(.*?)\}/g, (el) => "(.*?)");
		const regex = new RegExp(`^${routeFormatted}$`);
		return route.match(regex);
	});
}
