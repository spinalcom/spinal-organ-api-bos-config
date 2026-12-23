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

import { FileSystem, Model, spinalCore, File as SpinalFile } from "spinal-core-connectorjs";
import { SpinalContext, SpinalGraph, SpinalGraphService, SpinalNode } from "spinal-env-viewer-graph-service";
import { ensureContextsLoaded, SpinalRelationLstPtr, SpinalRelationPtrLst, SpinalRelationRef } from "spinal-model-graph";
import type { AnySpinalRelation } from "spinal-model-graph";
import { IConfig, ISpinalAPIMiddleware } from "spinal-organ-api-server";
import { EXCLUDES_TYPES, HTTP_CODES } from "../constant";
import { AppProfileService, AppService, DigitalTwinService, UserProfileService } from "../services";
import { parseTimeOfDay, parseDuration } from "../utils/parseTime";
import { Request, Response, NextFunction } from "express";
import { authenticateMiddleware } from "./expressMiddleware";

function isSpinalRelation(model: unknown): model is AnySpinalRelation {
	return model instanceof SpinalRelationRef || model instanceof SpinalRelationLstPtr || model instanceof SpinalRelationPtrLst;
}

export default class SpinalAPIMiddleware implements ISpinalAPIMiddleware {
	config: IConfig = {
		spinalConnector: {
			protocol: process.env.HUB_PROTOCOL || "http",
			user: process.env.USER_ID,
			password: process.env.USER_MDP,
			host: process.env.HUB_HOST,
			port: process.env.HUB_PORT,
		},
		api: {
			port: process.env.SERVER_PORT,
		},
		file: {
			path: process.env.CONFIG_DIRECTORY_PATH,
		},
		preload: {
			workHoursStart: parseTimeOfDay(process.env.WORK_HOURS_START, 8 * 60),
			workHoursEnd: parseTimeOfDay(process.env.WORK_HOURS_END, 19 * 60),
			idleDelay: parseDuration(process.env.PRELOAD_IDLE_DELAY, 2000),
			batchSize: parseDuration(process.env.PRELOAD_BATCH_SIZE, 20) || 20,
			batchDelay: parseDuration(process.env.PRELOAD_BATCH_DELAY, 50),
		},
	};

	conn: FileSystem | undefined;

	loadedPtr: Map<number, any> = new Map();
	iteratorGraph: AsyncGenerator<SpinalGraph<any>, never> = this._geneGraph();
	profilesToGraph: Map<string, SpinalGraph> = new Map();
	private static instance: SpinalAPIMiddleware;
	graph: SpinalGraph | undefined;

	private constructor() { }

	static getInstance(): SpinalAPIMiddleware {
		if (!this.instance) this.instance = new SpinalAPIMiddleware();
		return this.instance;
	}

	public setConnection(conn: spinal.FileSystem) {
		this.conn = conn;
	}

	async getGraph(): Promise<SpinalGraph<any>> {
		const next = await this.iteratorGraph.next();
		return next.value;
	}

	async getProfileGraph(profileId: string): Promise<SpinalGraph> {
		let graph: any = this.profilesToGraph.get(profileId);
		if (graph) return graph;

		graph = await AppProfileService.getInstance().getAppProfileNodeGraph(profileId);
		if (!graph) graph = await UserProfileService.getInstance().getUserProfileNodeGraph(profileId);

		if (!graph) throw { code: 401, message: `No graph found for ${profileId}` };

		this.profilesToGraph.set(profileId, graph);
		return graph;
	}

	addProfileToMap(profileId: string, graph: SpinalGraph) {
		this.profilesToGraph.set(profileId, graph);
	}

	async load<T extends Model>(server_id: number, profileId: string): Promise<T> {
		if (!server_id) return Promise.reject({ code: 406, message: "Invalid serverId" });

		if (!profileId) return Promise.reject({ code: HTTP_CODES.UNAUTHORIZED, message: "Unauthorized" });

		let node = FileSystem._objects[server_id];
		if (!node) node = await this._loadwithConnect(server_id);

		if (node instanceof SpinalFile) return <any>node;
		// a node of a converted hub loaded by its dynamic id: the contexts it is in, for belongsToContext below (nothing
		// to do on a hub that was not converted)
		if (node instanceof SpinalNode) await ensureContextsLoaded([node]);
		const found = await this._nodeIsBelongUserContext(<SpinalNode>node, profileId);
		if (!found) return Promise.reject({ code: HTTP_CODES.UNAUTHORIZED, message: "Unauthorized" });

		// SpinalGraphService keeps nodes only (it reads node.info.id): a relation has no info
		// @ts-ignore
		if (!isSpinalRelation(node)) SpinalGraphService._addNode(node);
		// @ts-ignore
		return Promise.resolve(node);
	}

	loadPtr<T extends Model>(ptr: spinal.File<T> | spinal.Ptr<T> | spinal.Pbr<T>): Promise<T> {
		if (ptr instanceof spinalCore._def["File"]) return this.loadPtr(ptr._ptr);
		const server_id = ptr.data.value;

		if (this.loadedPtr.has(server_id)) {
			return this.loadedPtr.get(server_id);
		}

		const prom: Promise<T> = new Promise((resolve, reject) => {
			try {
				if (!this.conn) return reject(new Error("No connection available"));

				this.conn.load_ptr(server_id, (model: T) => {
					if (!model) {
						reject(new Error(`LoadedPtr Error server_id: '${server_id}'`));
					} else {
						resolve(model);
					}
				});
			} catch (e) {
				reject(e);
			}
		});
		this.loadedPtr.set(server_id, prom);
		return prom;
	}

	//////////////////////////////////////////////
	//               PRIVATES                   //
	//////////////////////////////////////////////

	private async *_geneGraph(): AsyncGenerator<SpinalGraph, never> {
		await this.setGraph();
		while (true) {
			yield this.graph!;
		}
	}

	async setGraph(actualDigitalTwin?: SpinalNode) {
		if (!actualDigitalTwin) {
			actualDigitalTwin = await DigitalTwinService.getInstance().getActualDigitalTwin();
		}
		const url = actualDigitalTwin.info.url.get();
		const graph = await this._loadNewGraph(url);
		this.graph = graph;
		await SpinalGraphService.setGraph(graph);
		return graph;
	}

	private _loadNewGraph(path: string): Promise<SpinalGraph> {
		return new Promise<SpinalGraph<any>>((resolve, reject) => {
			if (!this.conn) return reject(new Error("No connection available"));

			spinalCore.load(
				this.conn,
				path,
				(graph: any) => resolve(graph),
				() => {
					console.error(`File does not exist in location ${path}`);
					reject();
				},
			);
		});
	}

	// Loads only: the access check is done by load, out of the load_ptr callback where its errors were lost.
	private _loadwithConnect<T extends spinal.Model>(server_id: number): Promise<T> {
		return new Promise((resolve, reject) => {
			if (!this.conn) return reject(new Error("No connection available"));

			this.conn.load_ptr(server_id, (model: T) => {
				if (!model) return reject({ code: 404, message: "Node is not found" });
				resolve(model);
			});
		});
	}

	private async _nodeIsBelongUserContext(node: SpinalNode<any> | AnySpinalRelation, profileId: string): Promise<boolean> {
		// A relation's getType() is its kind (Ref, LstPtr, PtrLst), not a node type:
		// the profile can read a relation when it can read the relation's parent node.
		if (isSpinalRelation(node)) {
			const parent = await node.getParent();
			return parent ? this._nodeIsBelongUserContext(parent, profileId) : false;
		}

		const type = node.getType().get();
		if (EXCLUDES_TYPES.indexOf(type) !== -1) return true;

		const contexts = await this._getProfileContexts(profileId);

		const found = contexts.find((context) => {
			if (node instanceof SpinalContext) return node.getId().get() === context.getId().get();
			return node.belongsToContext(context);
		});
		return found ? true : false;
	}

	private async _getProfileContexts(profileId: string): Promise<SpinalNode<any>[]> {
		const graph = await this.getProfileGraph(profileId);
		if (!graph) throw new Error("no graph found");

		const contexts = await graph.getChildren(["hasContext"]);

		//addContext to SpinalNode map
		return contexts.map((context) => {
			//@ts-ignore
			SpinalGraphService._addNode(context);
			return context;
		});
	}

	checkMonitoringToken(req: Request, res: Response, next: NextFunction) {
		try {
			const start = "/monitoring/api-docs";
			const originalUrl = (req.url || "").replace(/\/+$/, "");
			const urlStartWithSlash = originalUrl.startsWith("/") ? originalUrl : `/${originalUrl}`;

			if (urlStartWithSlash.startsWith(start) || urlStartWithSlash.startsWith("/monitoring/health")) return next();

			(req as any).isFromMonitoring = true;

			authenticateMiddleware(req, res, next);
		} catch (error) {
			return res.status(401).json({ error: `Unauthorized` });
		}
	}
}

export { SpinalAPIMiddleware };
