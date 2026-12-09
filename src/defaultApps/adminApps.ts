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

import { SpinalNode } from "spinal-model-graph";
import { AppService } from "../services";
import ADMIN_APPS = require("./adminApps.json");

export function createDefaultAdminApps() {
	const adminApps = Object.values(ADMIN_APPS);
	return adminApps.reduce<Promise<SpinalNode[]>>(async (prom, app) => {
		const liste: SpinalNode[] = await prom;
		const node = await AppService.getInstance().createOrUpadteAdminApp(app);
		liste.push(node);
		return liste;
	}, Promise.resolve<SpinalNode[]>([]));
}
