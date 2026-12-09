"use strict";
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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createDefaultAdminApps = createDefaultAdminApps;
const services_1 = require("../services");
const adminApps_json_1 = __importDefault(require("./adminApps.json"));
function createDefaultAdminApps() {
    const adminApps = Object.values(adminApps_json_1.default);
    return adminApps.reduce(async (prom, app) => {
        const liste = await prom;
        const node = await services_1.AppService.getInstance().createOrUpadteAdminApp(app);
        liste.push(node);
        return liste;
    }, Promise.resolve([]));
}
//# sourceMappingURL=adminApps.js.map