import express = require("express");
import { SpinalNode } from "spinal-env-viewer-graph-service";
import type { AccessMode } from "./writeAccess";
/** what the guard needs from SpinalAPIMiddleware */
export interface IGraphAccess {
    isAdminProfile(profileId: string): Promise<boolean>;
    hasWritableContext(profileId: string): Promise<boolean>;
    canAccessNode(node: SpinalNode, profileId: string, mode: AccessMode): Promise<boolean>;
    findContexts(nameOrId: string): Promise<SpinalNode[]>;
}
/**
 * Checks, before the routes of spinal-organ-api-server, what they do not check themselves.
 * SpinalAPIMiddleware.load controls the objects given by dynamic id, but some routes find a node by
 * its static id, or a context by its name, straight in SpinalGraphService (counter-audit N5, N8):
 * every such reference of the request must be one the profile may read, or modify in a write request.
 * A profile that may modify no context sends no write request at all: creating a context goes
 * through no object to check.
 */
export declare function assertRequestAccess(req: express.Request, profileId: string, mode: AccessMode, access: IGraphAccess): Promise<void>;
