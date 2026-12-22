/*
 * Copyright 2023 SpinalCom - www.spinalcom.com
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

import { FileSystem } from "spinal-core-connectorjs";
import { ISpinalIOMiddleware, IConfig } from "spinal-organ-api-pubsub";
import SpinalAPIMiddleware from "./SpinalAPIMiddleware";
import { Socket, Server } from "socket.io";
import * as express from "express";
import { SpinalContext, SpinalGraph, SpinalNode, SpinalGraphService } from "spinal-env-viewer-graph-service";
import { SECURITY_MESSAGES } from "../constant";
import { TokenService, WebsocketLogsService } from "../services";
import { AUTH_COOKIE_NAME, isAllowedBrowserOrigin, isTokenUsableFromRequest, readCookie } from "../security/session";
import { isPasswordChangeRequired } from "../security/authentication";

export default class SpinalIOMiddleware implements ISpinalIOMiddleware {
	config: IConfig = {
		spinalConnector: {
			protocol: process.env.HUB_PROTOCOL || "http",
			user: process.env.USER_ID || "",
			password: process.env.USER_MDP || "",
			host: process.env.HUB_HOST || "",
			port: process.env.HUB_PORT || "",
		},
		api: {
			port: process.env.SERVER_PORT || 2027,
		},
		file: {
			path: process.env.CONFIG_DIRECTORY_PATH || "",
		},
	};

	conn: FileSystem | undefined;

	logService = WebsocketLogsService.getInstance();

	private static instance: SpinalIOMiddleware;

	private constructor() {}

	static getInstance(): SpinalIOMiddleware {
		if (!this.instance) this.instance = new SpinalIOMiddleware();
		return this.instance;
	}

	public setConnection(conn: FileSystem) {
		this.conn = conn;
	}

	public tokenCheckMiddleware(io: Server): void {
		io.use(async (socket: Socket, next) => {
			let err;

			try {
				const origin = typeof socket.handshake.headers.origin === "string" ? socket.handshake.headers.origin : undefined;
				if (origin && !isAllowedBrowserOrigin(origin)) throw new Error("Untrusted websocket origin");
				await this._getTokenInfo(socket);
			} catch (error) {
				err = error;
			}

			next(err);
		});
	}

	public getGraph(): Promise<SpinalGraph> {
		return SpinalAPIMiddleware.getInstance().getGraph();
	}

	public async getProfileGraph(socket?: Socket): Promise<SpinalGraph> {
		let profileId = await this._getProfileId(socket);

		return SpinalAPIMiddleware.getInstance().getProfileGraph(profileId);
	}

	public async getContext(contextId: number | string, socket?: Socket): Promise<SpinalNode | undefined> {
		const profileId = await this._getProfileId(socket);
		if (typeof contextId === "undefined") return;
		if (!isNaN(contextId as any)) return SpinalAPIMiddleware.getInstance().load(<number>contextId, profileId, "read");

		const graph = await SpinalAPIMiddleware.getInstance().getProfileGraph(profileId);
		if (!graph) return;

		const contexts = await graph.getChildren();
		return contexts.find((el) => {
			if (el.getId().get() === contextId || el._server_id == contextId) {
				return true;
			}
			return false;
		});
	}

	public async getNodeWithServerId(server_id: number, socket?: Socket): Promise<SpinalNode | undefined> {
		const profileId = await this._getProfileId(socket);
		return SpinalAPIMiddleware.getInstance().load(server_id, profileId, "read");
	}

	public async getNodeWithStaticId(nodeId: string, contextId: string | number, socket?: Socket): Promise<SpinalNode | undefined> {
		if (nodeId === contextId) {
			return this.getContext(nodeId, socket);
		}

		const context = await this.getContext(contextId, socket);
		if (context instanceof SpinalContext) {
			const found = await context.findInContext(context, (node, stop) => {
				if (node.getId().get() === nodeId) {
					if (stop && typeof stop === "function") stop();
					return true;
				}

				return false;
			});

			return Array.isArray(found) ? found[0] : found;
		}
	}

	public async getNode(nodeId: string | number, contextId?: string | number, socket?: Socket): Promise<SpinalNode | undefined> {
		if (!isNaN(nodeId as any)) {
			const node = await this.getNodeWithServerId(<number>nodeId, socket);
			if (node && node instanceof SpinalNode) SpinalGraphService._addNode(node);

			return node;
		}

		return this.getNodeWithStaticId(nodeId?.toString(), contextId!, socket);
	}

	private async _getTokenInfo(socket: Socket) {
		const { header, auth } = <any>socket.handshake;
		const token = readCookie({ headers: socket.handshake.headers } as express.Request, AUTH_COOKIE_NAME) || auth?.token || header?.token;
		if (!token) throw new Error(SECURITY_MESSAGES.INVALID_TOKEN);
		if (!isTokenUsableFromRequest({ headers: socket.handshake.headers } as express.Request, token)) throw new Error(SECURITY_MESSAGES.INVALID_TOKEN);

		const tokenInfo: any = await TokenService.getInstance().tokenIsValid(token);
		if (!tokenInfo) throw new Error(SECURITY_MESSAGES.INVALID_TOKEN);
		if (isPasswordChangeRequired(tokenInfo)) throw new Error(SECURITY_MESSAGES.PASSWORD_CHANGE_REQUIRED);

		const sessionId = tokenInfo.userInfo?.id;
		(socket as any).sessionId = sessionId;
		(socket as any).userInfo = {
			id: tokenInfo.userInfo?.id,
			name: tokenInfo.userInfo?.userName,
		};

		return tokenInfo;
	}

	private async _getProfileId(socket?: Socket): Promise<string> {
		if (!socket) throw new Error(SECURITY_MESSAGES.INVALID_TOKEN);
		const tokenInfo = await this._getTokenInfo(socket);
		return tokenInfo.profile.profileId || tokenInfo.profile.userProfileBosConfigId || tokenInfo.profile.appProfileBosConfigId;
	}
}
