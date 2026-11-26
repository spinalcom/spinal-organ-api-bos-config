"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.useLoginProxy = useLoginProxy;
const services_1 = require("../../services");
const constant_1 = require("../../constant");
const session_1 = require("../../security/session");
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
            const token = formatData.token;
            const vue_client_uri = process.env.VUE_CLIENT_URI;
            (0, session_1.setSessionCookie)(req, res, token, formatData.expieredToken);
            let endpoint = vue_client_uri.endsWith("/") ? "login" : "/login";
            return res.redirect(vue_client_uri + endpoint);
        }
        catch (error) {
            console.error(error.message);
            res.status(constant_1.HTTP_CODES.INTERNAL_ERROR).send({ status: constant_1.HTTP_CODES.INTERNAL_ERROR, message: error.message });
        }
    });
    app.get("/getTokenByRef/:ref", async (req, res, next) => {
        return res.status(constant_1.HTTP_CODES.GONE).send({ status: constant_1.HTTP_CODES.GONE, message: "Token references are no longer supported" });
    });
}
//# sourceMappingURL=index.js.map