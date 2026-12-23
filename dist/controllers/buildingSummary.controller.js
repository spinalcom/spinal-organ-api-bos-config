"use strict";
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
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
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
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BuildingSummaryController = void 0;
const express = __importStar(require("express"));
const tsoa_1 = require("tsoa");
const constant_1 = require("../constant");
const AuthError_1 = require("../security/AuthError");
const authentication_1 = require("../security/authentication");
const buildingSummary_service_1 = require("../services/buildingSummary.service");
let BuildingSummaryController = class BuildingSummaryController extends tsoa_1.Controller {
    constructor() {
        super();
    }
    /**
     * The address, area, floors and indicators of the building, for a building portfolio platform (PAM).
     * Only accepts the one-minute authorization that the authentication platform signs for it.
     */
    async getBuildingSummary(req) {
        try {
            if (!(await (0, authentication_1.checkIfItIsAuthPlateform)(req, "building-summary")))
                throw new AuthError_1.AuthError(constant_1.SECURITY_MESSAGES.UNAUTHORIZED);
            const summary = await buildingSummary_service_1.BuildingSummaryService.getInstance().getSummary();
            this.setStatus(constant_1.HTTP_CODES.OK);
            return summary;
        }
        catch (error) {
            this.setStatus(error.code || constant_1.HTTP_CODES.INTERNAL_ERROR);
            return { message: error.message };
        }
    }
};
exports.BuildingSummaryController = BuildingSummaryController;
__decorate([
    (0, tsoa_1.Security)(constant_1.SECURITY_NAME.all),
    (0, tsoa_1.Get)("/building_summary"),
    __param(0, (0, tsoa_1.Request)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], BuildingSummaryController.prototype, "getBuildingSummary", null);
exports.BuildingSummaryController = BuildingSummaryController = __decorate([
    (0, tsoa_1.Route)("/api/v1"),
    (0, tsoa_1.Tags)("Building summary"),
    __metadata("design:paramtypes", [])
], BuildingSummaryController);
//# sourceMappingURL=buildingSummary.controller.js.map