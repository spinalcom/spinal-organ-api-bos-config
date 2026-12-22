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

import express = require("express");
import { SpinalNode } from "spinal-env-viewer-graph-service";
import { AppProfileService } from "../services/appProfile.service";
import { APIService } from "../services/apis.service";
import { getBrowserAuthToken, isTokenUsableFromRequest } from "./session";

/** the token of the request; a token bound to a browser counts only when that browser sends it */
export function getToken(request: express.Request): string {
	const token = readRequestToken(request);
	return isTokenUsableFromRequest(request, token) ? token : undefined;
}

function readRequestToken(request: express.Request): string {
	const header = request.headers.authorization || request.headers.Authorization;
	if (header) {
		const [, token] = (<string>header).split(" ");
		if (token) return token;
	}

	return getBrowserAuthToken(request) || request.body?.token || request.headers["x-access-token"];
}

export async function profileHasAccessToApi(profile: SpinalNode, apiUrl: string, method: string): Promise<SpinalNode | undefined> {
	const api = await APIService.getInstance().getApiRouteByRoute(<any>{ route: apiUrl, method });
	if (!api) return;

	return AppProfileService.getInstance().profileHasAccessToApi(profile, api.getId().get());
}

// async function getProfileNode(profileId: string): Promise<SpinalNode> {
//     let profile = await UserProfileService.getInstance().getUserProfile(profileId);
//     if (profile) return profile.node;

//     profile = await AppProfileService.getInstance().getAppProfile(profileId);
//     if (profile) return profile.node;
// }

// export async function checkIfProfileHasAccess(req: Request, profileId: string): Promise<boolean> {
//     // const params = (<any>req).params;
//     // const profile = await getProfileNode(profileId);

//     // if (!profile) return false;

//     // for (const key in params) {
//     //     if (Object.prototype.hasOwnProperty.call(params, key)) {
//     //         const element = params[key];
//     //         if (element === profileId) continue;

//     //         const access = await authorizationInstance.profileHasAccess(profile, element);
//     //         if (!access) return false

//     //     }
//     // }

//     return true;
// }
