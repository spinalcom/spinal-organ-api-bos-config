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
Object.defineProperty(exports, "__esModule", { value: true });
exports.INTERNAL_ERR = exports.NOT_ALLOWED_ERR = exports.BAD_REQUEST_ERR = exports.DATABASE_ERR = exports.TEMPLATE_PATH = exports.NOREPLY_MAIL = exports.PROD_IP = exports.DEV_IP = exports.DEV_PORT = exports.PORT = exports.CONFIG_PATH = exports.API_URI = exports.BASE_URI = void 0;
const dotenv = __importStar(require("dotenv"));
const path = __importStar(require("path"));
dotenv.config();
exports.BASE_URI = `/v1`;
exports.API_URI = process.env.API_URI || 'http://localhost:8082';
exports.CONFIG_PATH = path.resolve(__dirname, 'config/');
exports.PORT = normalizePort(process.env.HTTPS_PORT || 3005);
exports.DEV_PORT = normalizePort(process.env.HTTP_PORT || 8082);
exports.DEV_IP = '192.168.1.4';
exports.PROD_IP = '94.23.9.157';
exports.NOREPLY_MAIL = 'noreply@spinalcom.com';
exports.TEMPLATE_PATH = require('path').resolve(__dirname, 'core/email-template');
exports.DATABASE_ERR = `Database error`;
exports.BAD_REQUEST_ERR = `Bad Request`;
exports.NOT_ALLOWED_ERR = `Unauthorized`;
exports.INTERNAL_ERR = `Internal Server Error`;
function normalizePort(val) {
    const port = typeof val === 'string' ? parseInt(val, 10) : val;
    if (isNaN(port))
        return val;
    else if (port >= 0)
        return port;
    else
        return false;
}
//# sourceMappingURL=constants.js.map