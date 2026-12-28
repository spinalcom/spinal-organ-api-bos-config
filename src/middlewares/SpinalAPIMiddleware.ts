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
import { SpinalRelationLstPtr, SpinalRelationPtrLst, SpinalRelationRef } from "spinal-model-graph";
import type { AnySpinalRelation } from "spinal-model-graph";
import { IConfig, ISpinalAPIMiddleware } from "spinal-organ-api-server";
import { ADMIN_PROFILE_TYPE, EXCLUDES_TYPES, HTTP_CODES } from "../constant";
import { authorizationInstance } from "../services/authorization.service";
import { AccessMode, currentAccessMode } from "../security/writeAccess";
import { AppProfileService, AppService, DigitalTwinService, UserProfileService } from "../services";
import { parseDuration } from "../utils/parseTime";
import { Request, Response, NextFunction } from "express";
import { authenticateMiddleware } from "./expressMiddleware";

// a note or an attribute category is held by a node, at most a few levels up
const MAX_HOLDER_DEPTH = 3;

// from an object to its root folder, then to the sub-folders and files (documentation-service)
const FILE_HOLDER_RELATIONS = ["hasFiles", "DirectoryhasDirectory", "DirectoryhasFiles"];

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

	/**
	 * Loads an object for the profile. In a write request (see security/writeAccess) the object must
	 * be in a context the profile may modify, not only read (audit 7.1.4.2).
	 */
	async load<T extends Model>(server_id: number, profileId: string, mode: AccessMode = currentAccessMode()): Promise<T> {
		if (!server_id) return Promise.reject({ code: 406, message: "Invalid serverId" });

		if (!profileId) return Promise.reject({ code: HTTP_CODES.UNAUTHORIZED, message: "Unauthorized" });

		let node = FileSystem._objects[server_id];
		if (!node) node = await this._loadwithConnect(server_id);

		// a file is in no context: it follows the objects holding it, and is never modified through its own id
		if (node instanceof SpinalFile) {
			const allowed = (mode === "read" && (await this._canReadFile(node, profileId))) || (await this.isAdminProfile(profileId));
			if (!allowed) return Promise.reject({ code: HTTP_CODES.UNAUTHORIZED, message: "Unauthorized" });
			return <any>node;
		}
		const found = await this._nodeIsBelongUserContext(<SpinalNode>node, profileId, mode);
		if (!found) return Promise.reject({ code: HTTP_CODES.UNAUTHORIZED, message: "Unauthorized" });

		// SpinalGraphService keeps nodes only (it reads node.info.id): a relation has no info
		// @ts-ignore
		if (!isSpinalRelation(node)) SpinalGraphService._addNode(node);
		// @ts-ignore
		return Promise.resolve(node);
	}

	/** true when the profile may read the node, or modify it in "write" mode: the check made by load */
	canAccessNode(node: SpinalNode, profileId: string, mode: AccessMode): Promise<boolean> {
		return this._nodeIsBelongUserContext(node, profileId, mode);
	}

	async hasWritableContext(profileId: string): Promise<boolean> {
		return (await this._getWritableContexts(profileId)).length > 0;
	}

	/** every context of the digital twin with this name or static id, visible to the profile or not */
	async findContexts(nameOrId: string): Promise<SpinalNode[]> {
		const graph = await this.getGraph();
		const contexts = await graph.getChildren(["hasContext"]);
		return contexts.filter((context) => context.getName().get() === nameOrId || context.getId().get() === nameOrId);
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

	/** true when the profile can read an object holding the file, directly or through folders (audit 7.1.4.3) */
	private async _canReadFile(file: SpinalFile, profileId: string): Promise<boolean> {
		// a Set is also walked over what is added on the way, each node once: folders may hold each other
		const toCheck = new Set<SpinalNode>(await this._getFileNodes(file));
		for (const node of toCheck) {
			if (await this._nodeIsBelongUserContext(node, profileId, "read")) return true;
			for (const holder of await node.getParents(FILE_HOLDER_RELATIONS)) toCheck.add(holder);
		}
		return false;
	}

	/**
	 * The graph nodes a file points to:
	 * - directoryNode: its directory, written by the api-server when it lists the files of an object;
	 * - node: its own node, in the format of documentation-service 1.6.3;
	 * - spinalDocument: the document that version made from it.
	 */
	private async _getFileNodes(file: SpinalFile): Promise<SpinalNode[]> {
		// an empty pointer is not loaded: the hub never answers it
		const follow = async (ptr?: spinal.Ptr<any>): Promise<any> => (ptr?.data?.model || ptr?.data?.value ? ptr.load() : undefined);
		const info = (<any>file)._info;
		const document = await follow(info?.spinalDocument);
		const nodes = await Promise.all([follow(info?.directoryNode), follow(info?.node), follow(document?._info?.node)]);
		return nodes.filter((node) => node instanceof SpinalNode);
	}

	private async _nodeIsBelongUserContext(node: SpinalNode<any> | AnySpinalRelation, profileId: string, mode: AccessMode = "read", depth = 0): Promise<boolean> {
		// A relation's getType() is its kind (Ref, LstPtr, PtrLst), not a node type:
		// the profile can read a relation when it can read the relation's parent node.
		if (isSpinalRelation(node)) {
			const parent = await node.getParent();
			return parent ? this._nodeIsBelongUserContext(parent, profileId, mode, depth + 1) : false;
		}

		const type = node.getType().get();
		// notes, URLs, attribute categories and time series are in no context: they follow the
		// object that holds them (audit 7.1.4.3: they used to be given to any profile)
		if (EXCLUDES_TYPES.indexOf(type) !== -1) {
			if (depth >= MAX_HOLDER_DEPTH) return false;
			const holders = await node.getParents().catch((): SpinalNode[] => []);
			for (const holder of holders) {
				if (holder && (await this._nodeIsBelongUserContext(holder, profileId, mode, depth + 1))) return true;
			}
			return false;
		}

		const contexts = mode === "write" ? await this._getWritableContexts(profileId) : await this._getProfileContexts(profileId);

		const found = contexts.find((context) => {
			if (node instanceof SpinalContext) return node.getId().get() === context.getId().get();
			return node.belongsToContext(context);
		});
		return found ? true : false;
	}

	/** the profile's contexts it may modify; all of them for the admin profile */
	private async _getWritableContexts(profileId: string): Promise<SpinalNode<any>[]> {
		const contexts = await this._getProfileContexts(profileId);
		const profile = await this._getProfileNode(profileId);
		if (!profile) return [];
		if (profile.getType().get() === ADMIN_PROFILE_TYPE) return contexts;

		const writable = new Set(await authorizationInstance.getWritableContextIds(profile));
		return contexts.filter((context) => writable.has(context.getId().get()));
	}

	public async isAdminProfile(profileId: string): Promise<boolean> {
		const profile = await this._getProfileNode(profileId);
		return profile?.getType().get() === ADMIN_PROFILE_TYPE;
	}

	private async _getProfileNode(profileId: string): Promise<SpinalNode | undefined> {
		return (await AppProfileService.getInstance()._getAppProfileNode(profileId)) || (await UserProfileService.getInstance()._getUserProfileNode(profileId));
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

			// spinal-agent-monitoring stops, restarts and deletes the services and reads their logs:
			// for the administrator only (audit N6). It calls this method without its instance.
			authenticateMiddleware(req, res, async (error?: unknown) => {
				if (error) return next(error);
				if (!/^\/monitoring(\/|$)/i.test(req.path)) return next();
				const isAdmin = await SpinalAPIMiddleware.getInstance()
					.isAdminProfile((req as any).profileId)
					.catch(() => false);
				if (!isAdmin) return res.status(HTTP_CODES.FORBIDDEN).json({ error: "Forbidden" });
				next();
			});
		} catch (error) {
			return res.status(401).json({ error: `Unauthorized` });
		}
	}
}

export { SpinalAPIMiddleware };
