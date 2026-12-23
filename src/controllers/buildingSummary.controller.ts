import * as express from "express";
import { Controller, Get, Request, Route, Security, Tags } from "tsoa";
import { HTTP_CODES, SECURITY_MESSAGES, SECURITY_NAME } from "../constant";
import { IBuildingSummary } from "../interfaces";
import { AuthError } from "../security/AuthError";
import { checkIfItIsAuthPlateform } from "../security/authentication";
import { BuildingSummaryService } from "../services/buildingSummary.service";

@Route("/api/v1")
@Tags("Building summary")
export class BuildingSummaryController extends Controller {
	public constructor() {
		super();
	}

	/**
	 * The address, area, floors and indicators of the building, for a building portfolio platform (PAM).
	 * Only accepts the one-minute authorization that the authentication platform signs for it.
	 */
	@Security(SECURITY_NAME.all)
	@Get("/building_summary")
	public async getBuildingSummary(@Request() req: express.Request): Promise<IBuildingSummary | { message: string }> {
		try {
			if (!(await checkIfItIsAuthPlateform(req, "building-summary"))) throw new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);

			const summary = await BuildingSummaryService.getInstance().getSummary();
			this.setStatus(HTTP_CODES.OK);
			return summary;
		} catch (error: Error | any) {
			this.setStatus(error.code || HTTP_CODES.INTERNAL_ERROR);
			return { message: error.message };
		}
	}
}
