import * as express from "express";
import { AuthentificationService, UserListService } from "../../services";
import { HTTP_CODES } from "../../constant";
import { setSessionCookie } from "../../security/session";

export async function useLoginProxy(app: express.Application) {
	app.get("/login", async (req: express.Request, res: express.Response, next: express.NextFunction) => {
		try {
			const authPlatformInfo = await AuthentificationService.getInstance().getBosToAdminCredential();

			if (authPlatformInfo) {
				let server_url = authPlatformInfo.urlAdmin;
				const client_id = process.env.PAM_CLIENT_ID || authPlatformInfo.clientId;

				if (!server_url || !client_id) {
					return res.send({ status: HTTP_CODES.BAD_REQUEST, message: "Invalid auth server details" });
				}

				let endpoint = server_url.endsWith("/") ? `login/${client_id}` : `/login/${client_id}`;

				return res.status(HTTP_CODES.REDIRECT).redirect(server_url + endpoint);
			}

			/*
			 * If no auth server is found, redirect to the admin connect page
			 * Comment this part if you don't want to redirect to the admin page
			 */
			let client_uri = process.env.VUE_CLIENT_URI;
			let endpoint = client_uri!.endsWith("/") ? "admin" : "/admin";
			return res.status(HTTP_CODES.REDIRECT).redirect(client_uri + endpoint);

			/*
			 * Discomment this part if you comment the above part
			 * This will return a bad request if no auth server is found
			 */
			// res.status(HTTP_CODES.BAD_REQUEST).send({ status: HTTP_CODES.BAD_REQUEST, message: "No Authentification server url found, use /admin endpoint to connect as admin" });
		} catch (error: Error | any) {
			console.error(error.message);
			res.status(HTTP_CODES.INTERNAL_ERROR).send({ status: HTTP_CODES.INTERNAL_ERROR, message: error.message });
		}
	});

	app.post("/callback", async (req: express.Request, res: express.Response, next: express.NextFunction) => {
		try {
			const data = typeof req.body.data === "string" ? JSON.parse(req.body.data) : req.body.data;
			const formatData = await UserListService.getInstance().getUserDataFormatted(data, null, true);

			const token = formatData.token;
			const vue_client_uri = process.env.VUE_CLIENT_URI;
			setSessionCookie(req, res, token, formatData.expieredToken);

			let endpoint = vue_client_uri!.endsWith("/") ? "login" : "/login";
			return res.redirect(vue_client_uri + endpoint);

		} catch (error: Error | any) {
			console.error(error.message);
			res.status(HTTP_CODES.INTERNAL_ERROR).send({ status: HTTP_CODES.INTERNAL_ERROR, message: error.message });
		}
	});

	app.get("/getTokenByRef/:ref", async (req: express.Request, res: express.Response, next: express.NextFunction) => {
		return res.status(HTTP_CODES.GONE).send({ status: HTTP_CODES.GONE, message: "Token references are no longer supported" });
	});
}
