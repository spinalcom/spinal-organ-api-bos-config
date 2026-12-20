"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.useLoginProxy = useLoginProxy;
const services_1 = require("../../services");
const constant_1 = require("../../constant");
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
            const redisCache = SpinalRedisMiddleware_1.default.getInstance();
            // Store the data in Redis with an expiration time of 30 seconds
            if (redisCache.isEnabled()) {
                redisCache.set(cookiesId, dataToCache, { expiration: { type: "EX", value: 30 } }); //store data for 30seconds
            }
            else {
                services_1.TokenService.getInstance().addTokenToCache(cookiesId, dataToCache);
            }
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
        const cookiesId = req.params.ref;
        if (!cookiesId)
            return res.status(constant_1.HTTP_CODES.BAD_REQUEST).send({ status: constant_1.HTTP_CODES.BAD_REQUEST, message: "No id provided" });
        let dataFromRedis = await SpinalRedisMiddleware_1.default.getInstance().get(cookiesId);
        if (dataFromRedis) {
            await SpinalRedisMiddleware_1.default.getInstance().delete(cookiesId);
            return res.status(constant_1.HTTP_CODES.OK).send(dataFromRedis);
        }
        const dataFromGraph = services_1.TokenService.getInstance().getTokenFromCache(cookiesId); // Retrieve the data from the cache using the cookiesId
        if (!dataFromGraph)
            return res.status(constant_1.HTTP_CODES.NOT_FOUND).send({ status: constant_1.HTTP_CODES.NOT_FOUND, message: "No found" });
        await services_1.TokenService.getInstance().deleteTokenFromCache(cookiesId);
        return res.status(constant_1.HTTP_CODES.OK).send(dataFromGraph);
    });
}
//# sourceMappingURL=index.js.map