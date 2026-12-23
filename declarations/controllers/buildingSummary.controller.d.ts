import * as express from "express";
import { Controller } from "tsoa";
import { IBuildingSummary } from "../interfaces";
export declare class BuildingSummaryController extends Controller {
    constructor();
    /**
     * The address, area, floors and indicators of the building, for a building portfolio platform (PAM).
     * Only accepts the one-minute authorization that the authentication platform signs for it.
     */
    getBuildingSummary(req: express.Request): Promise<IBuildingSummary | {
        message: string;
    }>;
}
