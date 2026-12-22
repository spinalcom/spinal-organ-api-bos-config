"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.useLoginProxy = useLoginProxy;
const services_1 = require("../../services");
const constant_1 = require("../../constant");
const session_1 = require("../../security/session");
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
            // No auth client registered: redirect to the admin page with a specific error
            const adminQuery = new URLSearchParams({
                error: "NO_AUTH_CLIENT_REGISTERED",
                message: "No authentication client is registered on this server. Use /admin to connect as admin.",
            });
            return res.status(constant_1.HTTP_CODES.REDIRECT).redirect(`${clientUrl}/admin?${adminQuery.toString()}`);
        }
        catch (error) {
            console.error(error.message);
            res.status(constant_1.HTTP_CODES.INTERNAL_ERROR).send({ status: constant_1.HTTP_CODES.INTERNAL_ERROR, message: error.message });
        }
    });
    // Auth sets the session cookie itself and redirects to the interface. This former way opened the
    // session named by a payload encrypted with the clientId, which is public: any site could open the
    // session of its choice in the browser of a visitor (audit N9).
    app.post(["/callback", "/api/v1/callback"], (_req, res) => {
        return res.status(constant_1.HTTP_CODES.GONE).send({ status: constant_1.HTTP_CODES.GONE, message: "The login callback is no longer supported: update the authentication platform" });
    });
    app.get("/getTokenByRef/:ref", async (req, res, next) => {
        return res.status(constant_1.HTTP_CODES.GONE).send({ status: constant_1.HTTP_CODES.GONE, message: "Token references are no longer supported" });
    });
}
//# sourceMappingURL=index.js.map