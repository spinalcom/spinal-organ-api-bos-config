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
exports.useLoginProxy = useLoginProxy;
const services_1 = require("../../services");
const constant_1 = require("../../constant");
const globalCache = __importStar(require("global-cache"));
const uuid_1 = require("uuid");
const SpinalRedisMiddleware_1 = __importDefault(require("../../middlewares/SpinalRedisMiddleware"));
async function useLoginProxy(app) {
    app.get("/login", async (req, res, next) => {
        try {
            const authPlatformInfo = await services_1.AuthentificationService.getInstance().getBosToAdminCredential();
            if (authPlatformInfo) {
                let server_url = authPlatformInfo.urlAdmin;
                const client_id = process.env.PAM_CLIENT_ID || authPlatformInfo.clientId;
                if (!server_url || !client_id) {
                    return res.send({ status: constant_1.HTTP_CODES.BAD_REQUEST, message: "Invalid auth server details" });
                }
                let endpoint = server_url.endsWith("/") ? `login/${client_id}` : `/login/${client_id}`;
                return res.status(constant_1.HTTP_CODES.REDIRECT).redirect(server_url + endpoint);
            }
            /*
             * If no auth server is found, redirect to the admin connect page
             * Comment this part if you don't want to redirect to the admin page
             */
            let client_uri = process.env.VUE_CLIENT_URI;
            let endpoint = client_uri.endsWith("/") ? "admin" : "/admin";
            return res.status(constant_1.HTTP_CODES.REDIRECT).redirect(client_uri + endpoint);
            /*
             * Discomment this part if you comment the above part
             * This will return a bad request if no auth server is found
             */
            // res.status(HTTP_CODES.BAD_REQUEST).send({ status: HTTP_CODES.BAD_REQUEST, message: "No Authentification server url found, use /admin endpoint to connect as admin" });
        }
        catch (error) {
            console.error(error.message);
            res.status(constant_1.HTTP_CODES.INTERNAL_ERROR).send({ status: constant_1.HTTP_CODES.INTERNAL_ERROR, message: error.message });
        }
    });
    app.post("/callback", async (req, res, next) => {
        try {
            const data = typeof req.body.data === "string" ? JSON.parse(req.body.data) : req.body.data;
            const formatData = await services_1.UserListService.getInstance().getUserDataFormatted(data, null, true);
            const profileId = formatData.profile.userProfileBosConfigId || data.profile.profileId;
            const token = formatData.token;
            const user = Buffer.from(JSON.stringify(formatData.userInfo)).toString("base64");
            const vue_client_uri = process.env.VUE_CLIENT_URI;
            /**
             * Sending cookies doesn't work when the client and server are on different origins.
             * I implemented this temporary method.
             */
            const cookiesId = (0, uuid_1.v4)();
            const dataToCache = { uri: vue_client_uri, profileId, token, user };
            // Store the data in Redis with an expiration time of 30 seconds
            SpinalRedisMiddleware_1.default.getInstance().set(cookiesId, dataToCache, { expiration: { type: "EX", value: 30 } }); //store data for 30seconds
            globalCache.set(cookiesId, dataToCache, 30 * 1000); //store data for 30seconds
            let endpoint = vue_client_uri.endsWith("/") ? "login" : "/login";
            return res.redirect(`${vue_client_uri + endpoint}?ref=${cookiesId}`);
            /**
             * found a way to send cookies with a redirect, but it doesn't work in all browsers
             */
            // const options: express.CookieOptions = {
            //     httpOnly: true,
            //     secure: false,
            //     sameSite: 'none',
            // }
            // res.cookie("profileId", profileId, options);
            // res.cookie("token", token, options);
            // res.cookie("user", user, options);
            // console.log(res.getHeaders());
            // return res.redirect(`${vue_client_uri}?ref=${cookiesId}`);
        }
        catch (error) {
            console.error(error.message);
            res.status(constant_1.HTTP_CODES.INTERNAL_ERROR).send({ status: constant_1.HTTP_CODES.INTERNAL_ERROR, message: error.message });
        }
    });
    app.get("/getTokenByRef/:ref", async (req, res, next) => {
        const cookiesId = req.params.ref; // a ":ref" parameter is always a string
        if (!cookiesId)
            return res.status(constant_1.HTTP_CODES.BAD_REQUEST).send({ status: constant_1.HTTP_CODES.BAD_REQUEST, message: "No id provided" });
        const dataFromRedis = await SpinalRedisMiddleware_1.default.getInstance().get(cookiesId);
        const data = dataFromRedis || globalCache.get(cookiesId); // Retrieve the data from the cache using the cookiesId
        if (!data)
            return res.status(constant_1.HTTP_CODES.NOT_FOUND).send({ status: constant_1.HTTP_CODES.NOT_FOUND, message: "No found" });
        // Clear the cache after retrieving the data
        globalCache.delete(cookiesId);
        await SpinalRedisMiddleware_1.default.getInstance().delete(cookiesId);
        return res.status(constant_1.HTTP_CODES.OK).send(data);
    });
}
//# sourceMappingURL=index.js.map