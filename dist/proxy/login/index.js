"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.useLoginProxy = useLoginProxy;
const services_1 = require("../../services");
const constant_1 = require("../../constant");
const session_1 = require("../../security/session");
const callbackPayload_1 = require("../../security/callbackPayload");
async function useLoginProxy(app) {
    app.get("/login", async (req, res, next) => {
        try {
            const clientUrl = typeof req.query.clientUrl === "string" ? req.query.clientUrl.trim().replace(/\/$/, "") : "";
            if (!clientUrl || !(0, session_1.isAllowedBrowserOrigin)(clientUrl)) {
                return res.status(constant_1.HTTP_CODES.BAD_REQUEST).send({ status: constant_1.HTTP_CODES.BAD_REQUEST, message: "Invalid or unauthorized client URL" });
            }
            const authPlatformInfo = await services_1.AuthentificationService.getInstance().getBosToAdminCredential();
            if (authPlatformInfo) {
                let server_url = authPlatformInfo.urlAdmin;
                const client_id = process.env.PAM_CLIENT_ID || authPlatformInfo.clientId;
                if (!server_url || !client_id) {
                    return res.send({ status: constant_1.HTTP_CODES.BAD_REQUEST, message: "Invalid auth server details" });
                }
                let endpoint = server_url.endsWith("/") ? `login/${client_id}` : `/login/${client_id}`;
                endpoint += `?clientUrl=${encodeURIComponent(clientUrl)}`;
                return res.status(constant_1.HTTP_CODES.REDIRECT).redirect(server_url + endpoint);
            }
            /*
             * If no auth server is found, redirect to the admin connect page
             * Comment this part if you don't want to redirect to the admin page
             */
            return res.status(constant_1.HTTP_CODES.REDIRECT).redirect(`${clientUrl}/admin`);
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
    app.post(["/callback", "/api/v1/callback"], async (req, res, next) => {
        try {
            const authPlatformInfo = await services_1.AuthentificationService.getInstance().getBosToAdminCredential();
            const clientId = process.env.PAM_CLIENT_ID?.trim() || authPlatformInfo?.clientId;
            if (!clientId)
                return res.status(constant_1.HTTP_CODES.BAD_REQUEST).send({ status: constant_1.HTTP_CODES.BAD_REQUEST, message: "Invalid auth server details" });
            const data = (0, callbackPayload_1.decryptCallbackPayload)(req.body.data, clientId);
            const formatData = await services_1.UserListService.getInstance().getUserDataFormatted(data, null, true);
            const token = formatData.token;
            const vue_client_uri = data.vueClientUrl;
            if (typeof vue_client_uri !== "string" || !(0, session_1.isAllowedBrowserOrigin)(vue_client_uri)) {
                return res.status(constant_1.HTTP_CODES.BAD_REQUEST).send({ status: constant_1.HTTP_CODES.BAD_REQUEST, message: "Invalid Vue client URL" });
            }
            (0, session_1.setSessionCookie)(req, res, token, formatData.expieredToken);
            let endpoint = vue_client_uri.endsWith("/") ? "login" : "/login";
            return res.redirect(vue_client_uri + endpoint);
        }
        catch (error) {
            console.error(error.message);
            const invalidPayload = error?.message === "INVALID_CALLBACK_PAYLOAD";
            const status = invalidPayload ? constant_1.HTTP_CODES.BAD_REQUEST : constant_1.HTTP_CODES.INTERNAL_ERROR;
            res.status(status).send({ status, message: invalidPayload ? "Invalid callback payload" : error.message });
        }
    });
    app.get("/getTokenByRef/:ref", async (req, res, next) => {
        return res.status(constant_1.HTTP_CODES.GONE).send({ status: constant_1.HTTP_CODES.GONE, message: "Token references are no longer supported" });
    });
}
//# sourceMappingURL=index.js.map