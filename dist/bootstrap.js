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
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runStartupTask = runStartupTask;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const axios_1 = __importDefault(require("axios"));
async function runStartupTask() {
    const logPath = path.resolve(__dirname, '../.admin.log');
    const logContent = fs.readFileSync(logPath, 'utf8');
    const lastLine = logContent.trim().split('\n').pop();
    if (!lastLine)
        throw new Error('No log line found');
    const match = lastLine.match(/->\s*(\{.*\})$/);
    if (!match)
        throw new Error('Could not extract credentials JSON');
    const credentials = JSON.parse(match[1]);
    const url = `${process.env.SERVER_PROTOCOL}://localhost:${process.env.SERVER_PORT}`;
    const authResponse = await axios_1.default.post(`${url}/api/v1/auth`, credentials);
    const token = authResponse.data.token;
    const configPath = path.resolve(__dirname, '../startupRoutes.json');
    const routes = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    for (const route of routes) {
        try {
            const res = await (0, axios_1.default)({
                method: route.method,
                url: url + route.url,
                headers: {
                    Authorization: `Bearer ${token}`,
                    ...(route.headers || {})
                },
                data: route.body || {}
            });
        }
        catch (err) {
            console.error(`Error on ${route.method} ${route.url}:`, err.response?.status, err.response?.data);
        }
    }
}
//# sourceMappingURL=bootstrap.js.map