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
exports.Utils = void 0;
const api_exception_1 = require("./api_exception");
const UTILS = __importStar(require("./constants"));
const chalk = require("chalk");
class Utils {
    static getDuplicateError(errmsg) {
        if (errmsg.includes("username") || errmsg.includes("email")) {
            return "ERROR-DUPLICATE_ENTRY_EMAIL";
        }
        if (errmsg.includes("phoneNumber")) {
            return "ERROR-DUPLICATE_ENTRY_PHONE";
        }
        return "ERROR-DUPLICATE_ENTRY";
    }
    static getReturnObj(err, data = undefined, type = "READ", msg = "") {
        let result;
        switch (type) {
            case "ADD":
                result = new api_exception_1.APIException("Created");
                break;
            case "DEL":
                result = new api_exception_1.APIException(`Deleted Successfully`, msg);
                break;
            default:
                result = new api_exception_1.APIException("OK");
                break;
        }
        if (err !== null && err !== undefined && err.code === 11000) {
            err = Utils.getDuplicateError(err.errmsg);
            throw new api_exception_1.APIException("Database error", err);
        }
        if (err) {
            throw new api_exception_1.APIException(UTILS.DATABASE_ERR, err._message);
        }
        if (data !== undefined) {
            result.setData(data);
        }
        return result.getAll();
    }
    static getErrObj(e, functionName = "") {
        const result = { code: 500, msg: null };
        const errorPrefix = `SPINAL-API [${functionName}] => `;
        if (e.constructor.name === "APIException") {
            result.code = e.getAll().code;
            result.msg = e.getAll();
            Utils.logger("error", errorPrefix, e.getAll());
        }
        else if (e !== null && e !== undefined && e.code === 11000) {
            e = Utils.getDuplicateError(e.errmsg);
            result.msg = new api_exception_1.APIException(UTILS.INTERNAL_ERR, e).getAll();
        }
        else if (e.errors !== undefined && e.errors.name === "ValidatorError" && e.errors.kind === "required") {
            const err = Utils.getDuplicateError(e.errors.path);
            result.msg = new api_exception_1.APIException(UTILS.INTERNAL_ERR, err).getAll();
            Utils.logger("error", errorPrefix, err);
        }
        else {
            result.msg = new api_exception_1.APIException(UTILS.INTERNAL_ERR, e.message).getAll();
            Utils.logger("error", errorPrefix, e.message);
        }
        return result;
    }
    /*public static replaceCompanyTemplate(company, _mailTemplate, url = "#") {
        _mailTemplate = _mailTemplate.replace("\{\{logo\}\}", company.logo);
        _mailTemplate = _mailTemplate.replace("\{\{company_url\}\}", company.url);
        while (_mailTemplate.search("\{\{company_name\}\}") !== -1) {
            _mailTemplate = _mailTemplate.replace("\{\{company_name\}\}", company.name);
        }
        _mailTemplate = _mailTemplate.replace("\{\{company_address\}\}", company.address);
        _mailTemplate = _mailTemplate.replace("\{\{site_url\}\}", url);

        return _mailTemplate;
    }*/
    static logger(sType = "log", ...aMsg) {
        const now = new Date();
        let loggerTime;
        // if (process.env.NODE_ENV === "dev") {
        switch (sType) {
            case "debug":
                loggerTime = chalk.bgBlack.green.bold(`${now} : `);
                break;
            case "info":
                loggerTime = chalk.bgBlack.blue.bold(`${now} : `);
                break;
            case "error":
                loggerTime = chalk.bgBlack.red.bold(`${now} : `);
                break;
            default:
                loggerTime = chalk.bgBlack.bold(`${now} : `);
                break;
        }
        console.log(loggerTime, ...aMsg);
        // }
    }
    static preg_quote(str, delimiter) {
        return (str + "").replace(new RegExp("[.\\\\+?\\[\\^\\]$(){}=!<>|:\\" + (delimiter || "") + "-]", "g"), "\\$&");
    }
    static strpos(haystack, needle, offset) {
        const i = (haystack + "").indexOf(needle, offset || 0);
        return i === -1 ? false : i;
    }
    static isOnGoing(begin, end) {
        const now = new Date();
        if (end === null || (now.getTime() >= begin.getTime() && now.getTime() <= end.getTime())) {
            return true;
        }
        return false;
    }
}
exports.Utils = Utils;
//# sourceMappingURL=utils.js.map