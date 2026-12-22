import express = require("express");
import { SpinalNode } from "spinal-env-viewer-graph-service";
/** the token of the request; a token bound to a browser counts only when that browser sends it */
export declare function getToken(request: express.Request): string;
export declare function profileHasAccessToApi(profile: SpinalNode, apiUrl: string, method: string): Promise<SpinalNode | undefined>;
