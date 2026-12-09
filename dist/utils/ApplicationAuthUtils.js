"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.authenticateApplication = authenticateApplication;
exports._getProfileInfo = _getProfileInfo;
exports._addUserToContext = _addUserToContext;
const axios_1 = __importDefault(require("axios"));
const constant_1 = require("../constant");
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const SpinalRedisMiddleware_1 = __importDefault(require("../middlewares/SpinalRedisMiddleware"));
const redisServiceInstance = SpinalRedisMiddleware_1.default.getInstance();
function authenticateApplication(urlAdmin, idPlateform, application, context) {
    //  throw new AuthError(`This authentication method is deprecated. Please use the new authentication method.`);
    const url = `${urlAdmin}/applications/login`;
    return axios_1.default
        .post(url, application)
        .then(async (result) => {
        const data = result.data;
        data.profile = await _getProfileInfo(data.token, urlAdmin, idPlateform);
        data.userInfo = await _getApplicationInfo(data.applicationId, urlAdmin, data.token);
        /* const type = USER_TYPES.APP;
         const info = { clientId: application.clientId, type, userType: type };

         const node = await _addUserToContext(context, info);
         await TokenService.getInstance().(node, data.token, data);
        */
        redisServiceInstance.set(data.token, data);
        return { code: constant_1.HTTP_CODES.OK, data };
    })
        .catch((err) => {
        const statusCode = err?.response?.status || constant_1.HTTP_CODES.BAD_REQUEST;
        const message = err?.response?.data?.message || err?.message || "Unable to update user password";
        return {
            code: statusCode,
            data: message,
        };
    });
}
function _getProfileInfo(userToken, urlAdmin, idPlateform) {
    let endpoint = "/tokens/getAppProfileByToken";
    return axios_1.default
        .post(urlAdmin + endpoint, {
        platformId: idPlateform,
        token: userToken,
    })
        .then((result) => {
        if (!result.data)
            return;
        const data = result.data;
        delete data.password;
        return data;
    })
        .catch((err) => {
        return {};
    });
}
function _getApplicationInfo(applicationId, adminUrl, userToken) {
    const config = {
        headers: {
            "Content-Type": "application/json",
            // "x-access-token": adminCredential.tokenBosAdmin
            "x-access-token": userToken,
        },
    };
    return axios_1.default
        .get(`${adminUrl}/applications/${applicationId}`, config)
        .then((result) => {
        return result.data;
    })
        .catch((err) => {
        console.error(err);
    });
}
async function _addUserToContext(context, info, element) {
    const users = await context.getChildrenInContext();
    const found = users.find((el) => el.info.clientId?.get() === info.clientId);
    if (found)
        return found;
    const nodeId = spinal_env_viewer_graph_service_1.SpinalGraphService.createNode(info, element);
    const node = spinal_env_viewer_graph_service_1.SpinalGraphService.getRealNode(nodeId);
    return context.addChildInContext(node, constant_1.CONTEXT_TO_APP_RELATION_NAME, constant_1.PTR_LST_TYPE, context);
}
//# sourceMappingURL=ApplicationAuthUtils.js.map