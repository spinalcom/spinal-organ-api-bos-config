import express = require("express");
import { ValidateError } from "tsoa";
export declare function useHubProxy(app: express.Express): void;
/**
 * The hub GET routes that take passwords in the query string (audit 7.7.4.5) answer 410 and name the
 * POST route to use instead. HUB_LEGACY_GET_AUTH_ROUTES=true relays them again, only for the time
 * needed to move old clients (spinal-core-connectorjs) to the POST routes.
 */
export declare function useHubGetRoutesWithSecrets(app: express.Express, proxyHub: express.RequestHandler): void;
export declare function useClientMiddleWare(app: express.Express): void;
/**
 * Puts a login in front of the documentation pages and of the swagger files
 * they are built from : any valid login for the API documentation, the admin
 * only for the documentation of the admin routes.
 *
 * Call this before the documentation routes are registered (initSwagger,
 * the static folder and runServerRest of spinal-organ-api-server).
 */
export declare function useDocsAuthentication(app: express.Express): void;
export declare function initSwagger(app: express.Express): void;
/**
 * Inject selected admin routes (from the local tsoa `swagger.json`) into the
 * `spinal-organ-api-server` OpenAPI document served at `/spinalcom-api-docs`.
 * Display the injected routes' tags before the existing API sections.
 *
 * Call this once, after `runServerRest()`.
 *
 */
export declare function injectAdminRoutesIntoApiDocs(routeKeys?: string[]): void;
export declare function useApiMiddleWare(app: express.Express): void;
/**
 * Uploaded documents must never be rendered as active browser content. This
 * middleware runs before the download route supplied by spinal-organ-api-server
 * and prevents that route from restoring a browser-executable MIME type.
 */
export declare function preventActiveFileExecution(app: express.Express): void;
export declare function enforceSafeFileDownload(_req: express.Request, res: express.Response, next: express.NextFunction): void;
export declare function errorHandler(err: unknown, req: express.Request, res: express.Response, next: express.NextFunction): express.Response | void;
/**
 * Last error handler, after the routes of spinal-organ-api-server (call it after
 * runServerRest). Express 5 hands the rejections of async routes to the error
 * handlers: one that comes after the route already answered (a route answering
 * twice) is only logged, the others get the answer of errorHandler.
 */
export declare function finalErrorHandler(err: unknown, req: express.Request, res: express.Response, next: express.NextFunction): express.Response | void;
export declare function _formatValidationError(err: ValidateError): {
    message: string;
    details: import("tsoa").FieldErrors;
};
export declare function authenticateMiddleware(req: express.Request, res: express.Response, next: express.NextFunction): Promise<void | express.Response<any, Record<string, any>>>;
export declare function authenticateRequest(app: express.Application): void;
