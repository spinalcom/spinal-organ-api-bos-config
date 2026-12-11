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

import { ADMIN_PROFILE_TYPE, PROFILE_WRITABLE_CONTEXTS_ATTRIBUTE, PTR_LST_TYPE, PROFILE_TO_AUTHORIZED_DIGITAL_TWIN_RELATION_NAME, PROFILE_TO_AUTHORIZED_APP, PROFILE_TO_AUTHORIZED_API, REF_TYPE, PROFILE_TO_AUTHORIZED_ADMIN_APP, PROFILE_TO_AUTHORIZED_SUB_APP, ADMIN_APP_TYPE } from "../constant";
import { SpinalContext, SpinalGraph, SpinalNode } from "spinal-env-viewer-graph-service";
import { Lst, Ptr } from "spinal-core-connectorjs_type";
import { DigitalTwinService } from "./digitalTwin.service";
import { AppService } from "./apps.service";
import apisController from "../controllers/apis.controller";
import { APIService } from "./apis.service";
import { findNodeBySearchKey, isNodeMatchSearchKey, searchById, TAppSearch } from "../utils/findNodeBySearchKey";

export default class AuthorizationService {
	private static instance: AuthorizationService;

	private constructor() {}

	public static getInstance(): AuthorizationService {
		if (!this.instance) this.instance = new AuthorizationService();
		return this.instance;
	}

	// public async profileHasAccess(profile: SpinalNode, node: SpinalNode | string): Promise<boolean> {
	//     return
	// }

	/////////////////////////////////////////////
	//               AUTHORIZE
	/////////////////////////////////////////////
	public async authorizeProfileToAccessContext(profile: SpinalNode, digitalTwinId: string, contextIds: string | string[]): Promise<SpinalContext[]> {
		if (!Array.isArray(contextIds)) contextIds = [contextIds];
		if (!digitalTwinId) {
			digitalTwinId = (await this._getActualDigitalTwinId()) as string;
			if (!digitalTwinId) throw "No digital twin is setup";
		}
		const node = await this.getAuthorizedDigitalTwinNode(profile, digitalTwinId, true);

		if (!node) throw `No digitalTwin found for ${digitalTwinId}`;

		const graph: SpinalGraph = await node.getElement(false);
		const contexts: SpinalContext[] = [];

		for (const contextId of contextIds) {
			const context = await DigitalTwinService.getInstance().findContextInDigitalTwin(digitalTwinId, contextId);
			if (context) {
				// add catch to avoid error if context already linked to the graph
				await graph.addContext(context).catch(() => null);
				contexts.push(context);
			}
		}

		return contexts;

		// return contextIds.reduce(async (prom, contextId) => {
		// 	const liste = await prom;
		// 	const context = await DigitalTwinService.getInstance().findContextInDigitalTwin(digitalTwinId, contextId);

		// 	if (context) {
		// 		try {
		// 			await graph.addContext(context);
		// 			liste.push(context);
		// 		} catch (error) {}

		// 		return liste;
		// 	}
		// }, Promise.resolve([]));
	}

	public async authorizeProfileToAccessApps(profile: SpinalNode, appIds: string | string[]): Promise<SpinalNode[]> {
		if (!Array.isArray(appIds)) appIds = [appIds];
		const appsNodes: SpinalNode[] = [];

		for (const appId of appIds) {
			const app = await AppService.getInstance().getApps(searchById, appId);
			if (!app) continue;

			const childrenIds = profile.getChildrenIds();
			const alreadyLinked = childrenIds.includes(app.getId().get());
			if (!alreadyLinked) {
				const relationName = app.getType().get() === ADMIN_APP_TYPE ? PROFILE_TO_AUTHORIZED_ADMIN_APP : PROFILE_TO_AUTHORIZED_APP;
				// add catch to avoid error
				await profile.addChild(app, relationName, PTR_LST_TYPE).catch(() => null);
			}

			appsNodes.push(app);
		}

		return appsNodes;

		// return appIds.reduce(async (prom, appId) => {
		// 	const liste: SpinalNode[] = await prom;
		// 	const app = await AppService.getInstance().getApps(searchById, appId);

		// 	if (!app) return liste;

		// 	try {
		// 		const childrenIds = profile.getChildrenIds();
		// 		const alreadyLinked = childrenIds.includes(app.getId().get());
		// 		if (!alreadyLinked) {
		// 			const relationName = app.getType().get() === ADMIN_APP_TYPE ? PROFILE_TO_AUTHORIZED_ADMIN_APP : PROFILE_TO_AUTHORIZED_APP;
		// 			await profile.addChild(app, relationName, PTR_LST_TYPE);
		// 		}
		// 		liste.push(app);
		// 	} catch (error) {}

		// 	return liste;
		// }, Promise.resolve([]));
	}

	public async authorizeProfileToAccessSubApps(profile: SpinalNode, appNodes: SpinalNode[], subAppIds: string | string[]): Promise<SpinalNode[]> {
		if (!Array.isArray(subAppIds)) subAppIds = [subAppIds];

		const promises: Promise<SpinalNode | null>[] = [];
		for (const subAppId of subAppIds) {
			const subAppNode = await AppService.getInstance().findBuildingSubAppInApps(searchById, appNodes, subAppId);

			if (subAppNode) {
				promises.push(
					// Attempt to add the subApp to the profile as a child node. If the subApp is already added, catch the error and return the subApp node regardless.
					profile
						.addChild(subAppNode, PROFILE_TO_AUTHORIZED_SUB_APP, PTR_LST_TYPE)
						.catch(() => null)
						.finally(() => subAppNode),
				);
			}
		}

		return Promise.all(promises).then((results) => results.filter((node): node is SpinalNode => node !== null));
	}

	public async authorizeProfileToAccessAdminApps(profile: SpinalNode, appIds: string | string[]): Promise<SpinalNode[]> {
		if (!Array.isArray(appIds)) appIds = [appIds];

		const appsNodes: SpinalNode[] = [];

		for (const appId of appIds) {
			const app = await AppService.getInstance().getAdminApp(searchById, appId);
			if (!app) continue;

			await profile.addChild(app, PROFILE_TO_AUTHORIZED_ADMIN_APP, PTR_LST_TYPE).catch(() => null);
			appsNodes.push(app);
		}

		return appsNodes;

		// return appIds.reduce(async (prom, appId) => {
		// 	const liste = await prom;
		// 	const app = await AppService.getInstance().getAdminApp(searchById, appId);

		// 	if (app) {
		// 		try {
		// 			await profile.addChild(app, PROFILE_TO_AUTHORIZED_ADMIN_APP, PTR_LST_TYPE);
		// 			liste.push(app);
		// 		} catch (error) {}

		// 		return liste;
		// 	}
		// }, Promise.resolve([]));
	}

	public async authorizeProfileToAccessApis(profile: SpinalNode, apiIds: string | string[]): Promise<SpinalNode[]> {
		if (!Array.isArray(apiIds)) apiIds = [apiIds];

		const apiNodes: SpinalNode[] = [];
		for (const apiId of apiIds) {
			const api = await APIService.getInstance().getApiRouteById(apiId);
			if (!api) continue;
			await profile.addChild(api, PROFILE_TO_AUTHORIZED_API, PTR_LST_TYPE).catch(() => null);
			apiNodes.push(api);
		}

		return apiNodes;
		// return apiIds.reduce(async (prom, apiId) => {
		// 	const liste = await prom;
		// 	const api = await APIService.getInstance().getApiRouteById(apiId);

		// 	if (api) {
		// 		try {
		// 			await profile.addChild(api, PROFILE_TO_AUTHORIZED_API, PTR_LST_TYPE);
		// 			liste.push(api);
		// 		} catch (error) {}

		// 		return liste;
		// 	}
		// }, Promise.resolve([]));
	}

	/////////////////////////////////////////////
	//               GET AUTHORIZED
	/////////////////////////////////////////////

	public async getAuthorizedContexts(profile: SpinalNode, digitalTwinId: string): Promise<SpinalContext[]> {
		if (!digitalTwinId) {
			digitalTwinId = (await this._getActualDigitalTwinId()) as string;
			if (!digitalTwinId) return [];
		}
		const digitalTwin = await this.getAuthorizedDigitalTwinNode(profile, digitalTwinId);
		if (!digitalTwin) return [];

		const graph: SpinalGraph = await digitalTwin.getElement(true);
		if (!graph) return [];

		return graph.getChildren("hasContext");
	}

	public async getAuthorizedApps(profile: SpinalNode): Promise<SpinalNode[]> {
		return profile.getChildren(PROFILE_TO_AUTHORIZED_APP);
	}

	public async getAuthorizedSubApps(profile: SpinalNode): Promise<SpinalNode[]> {
		return profile.getChildren(PROFILE_TO_AUTHORIZED_SUB_APP);
	}

	public async getAuthorizedAdminApps(profile: SpinalNode): Promise<SpinalNode[]> {
		return profile.getChildren(PROFILE_TO_AUTHORIZED_ADMIN_APP);
	}

	public async getAuthorizedApis(profile: SpinalNode): Promise<SpinalNode[]> {
		return profile.getChildren(PROFILE_TO_AUTHORIZED_API);
	}

	public async getAuthorizedDigitalTwinNode(profile: SpinalNode, digitalTwinId?: string, createIfNotExist: boolean = false) {
		if (!digitalTwinId) {
			digitalTwinId = (await this._getActualDigitalTwinId()) as string;
		}

		const digitalTwins = await profile.getChildren(PROFILE_TO_AUTHORIZED_DIGITAL_TWIN_RELATION_NAME);
		const found = digitalTwins.find((el) => el.getId().get() === digitalTwinId || el.info.refId?.get() === digitalTwinId);
		if (found) return found;

		if (createIfNotExist) {
			const digitalTwin = await DigitalTwinService.getInstance().getDigitalTwin(digitalTwinId);
			if (!digitalTwin) return;
			const ref = await this._createNodeReference(digitalTwin);
			return profile.addChild(ref, PROFILE_TO_AUTHORIZED_DIGITAL_TWIN_RELATION_NAME, PTR_LST_TYPE);
		}
	}

	/////////////////////////////////////////////
	//               UNAUTHORIZE
	/////////////////////////////////////////////

	public async unauthorizeProfileToAccessContext(profile: SpinalNode, digitalTwinId: string, contextIds: string | string[]): Promise<SpinalContext[]> {
		if (!Array.isArray(contextIds)) contextIds = [contextIds];
		if (!digitalTwinId) {
			digitalTwinId = (await this._getActualDigitalTwinId()) as string;
			if (!digitalTwinId) throw "No digital twin is setup";
		}
		const node = await this.getAuthorizedDigitalTwinNode(profile, digitalTwinId, true);

		if (!node) throw `No digitalTwin found for ${digitalTwinId}`;

		const graph: SpinalGraph = await node.getElement(false);
		const contexts: SpinalContext[] = [];

		for (const contextId of contextIds) {
			const context = await DigitalTwinService.getInstance().findContextInDigitalTwin(digitalTwinId, contextId);
			if (!context) continue;
			await graph.removeChild(context, "hasContext", REF_TYPE).catch(() => null);
			contexts.push(context);
		}

		// a context that can no longer be read can no longer be modified either
		this._removeWritableContextIds(node, [...contextIds, ...contexts.map((context) => context.getId().get())]);
		return contexts;

		// return contextIds.reduce(async (prom, contextId) => {
		// 	const liste = await prom;
		// 	const context = await DigitalTwinService.getInstance().findContextInDigitalTwin(digitalTwinId, contextId);

		// 	if (context) {
		// 		try {
		// 			await graph.removeChild(context, "hasContext", REF_TYPE);
		// 			liste.push(context);
		// 		} catch (error) {}

		// 		return liste;
		// 	}
		// }, Promise.resolve([]));
	}

	public async unauthorizeProfileToAccessApps(profile: SpinalNode, appIds: string | string[]): Promise<SpinalNode[]> {
		if (!Array.isArray(appIds)) appIds = [appIds];
		const appNodes: SpinalNode[] = [];

		for (const appId of appIds) {
			const app = await AppService.getInstance().getApps(searchById, appId);
			if (!app) continue;

			const relationName = app.getType().get() === ADMIN_APP_TYPE ? PROFILE_TO_AUTHORIZED_ADMIN_APP : PROFILE_TO_AUTHORIZED_APP;
			await profile.removeChild(app, relationName, PTR_LST_TYPE).catch(() => null);
			appNodes.push(app);
		}

		return appNodes;

		// return appIds.reduce(async (prom, appId) => {
		// 	const liste: any = await prom;
		// 	const app = await AppService.getInstance().getApps(searchById, appId);
		// 	if (!app) return liste;

		// 	const relationName = app.getType().get() === ADMIN_APP_TYPE ? PROFILE_TO_AUTHORIZED_ADMIN_APP : PROFILE_TO_AUTHORIZED_APP;
		// 	try {
		// 		await profile.removeChild(app, relationName, PTR_LST_TYPE);
		// 		liste.push(app);
		// 	} catch (error) {}

		// 	return liste;
		// }, Promise.resolve([]));
	}

	public async unauthorizeProfileToAccessSubApps(profile: SpinalNode, subAppIds: string | string[]): Promise<SpinalNode[]> {
		if (!Array.isArray(subAppIds)) subAppIds = [subAppIds];

		const result: SpinalNode[] = [];
		const apps = await AppService.getInstance().getAllBuildingAppsAndSubApp();
		for (const subAppId of subAppIds) {
			const subApp = apps.find((app) => app.info.id.get() === subAppId);
			if (subApp) {
				try {
					await profile.removeChild(subApp, PROFILE_TO_AUTHORIZED_SUB_APP, PTR_LST_TYPE);
					result.push(subApp);
				} catch (error) {}
			}
		}
		return result;
	}

	public async unauthorizeProfileToAccessApis(profile: SpinalNode, apiIds: string | string[]): Promise<SpinalNode[]> {
		if (!Array.isArray(apiIds)) apiIds = [apiIds];
		const apiNodes: SpinalNode[] = [];

		for (const apiId of apiIds) {
			const api = await APIService.getInstance().getApiRouteById(apiId);
			if (!api) continue;

			await profile.removeChild(api, PROFILE_TO_AUTHORIZED_API, PTR_LST_TYPE).catch(() => null);
			apiNodes.push(api);
		}

		return apiNodes;

		// return apiIds.reduce(async (prom, apiId) => {
		// 	const liste = await prom;
		// 	const api = await APIService.getInstance().getApiRouteById(apiId);

		// 	if (api) {
		// 		try {
		// 			await profile.removeChild(api, PROFILE_TO_AUTHORIZED_API, PTR_LST_TYPE);
		// 			liste.push(api);
		// 		} catch (error) {}

		// 		return liste;
		// 	}
		// }, Promise.resolve([]));
	}

	///////////////////////////////////////////////
	//             VERIFICATION
	///////////////////////////////////////////////

	public async profileHasAccessToContext(profile: SpinalNode, digitalTwinId: string, contextId: string): Promise<SpinalNode | undefined> {
		const contexts = await this.getAuthorizedContexts(profile, digitalTwinId);
		return contexts.find((el) => el.getId().get() === contextId);
	}

	public async profileHasAccessToApp(searchKeys: TAppSearch, profile: SpinalNode, appNameId: string): Promise<SpinalNode | undefined> {
		const contexts = await Promise.all([this.getAuthorizedApps(profile), this.getAuthorizedSubApps(profile), this.getAuthorizedAdminApps(profile)]);
		return contexts.flat().find(isNodeMatchSearchKey.bind(null, searchKeys, appNameId));
	}

	/**
	 * The admin app, when the profile was given access to it.
	 *
	 * Unlike profileHasAccessToApp, only the admin apps count : the app is
	 * first found among the admin apps of the BOS, then looked for (by its id)
	 * in the admin apps of the profile. A building app or a sub app that has
	 * the name of an admin app, or its type, gives no access.
	 */
	public async profileHasAccessToAdminApp(searchKeys: TAppSearch, profile: SpinalNode, appNameId: string): Promise<SpinalNode | undefined> {
		const adminApp = await AppService.getInstance().getAdminApp(searchKeys, appNameId);
		if (!adminApp) return undefined;

		const adminAppId = adminApp.getId().get();
		const authorized = await this.getAuthorizedAdminApps(profile);
		return authorized.find((app) => app.getId().get() === adminAppId);
	}

	public async profileHasAccessToSubApp(searchKeys: TAppSearch, profile: SpinalNode, appId: string, subAppId: string): Promise<SpinalNode | undefined> {
		const [subApp, subAppsFromProfile] = await Promise.all([
			// subApp from context App
			AppService.getInstance().getBuildingSubApp(searchKeys, appId, subAppId),
			// subApps from profile
			this.getAuthorizedSubApps(profile),
		]);
		if (!subApp) return;
		return findNodeBySearchKey(subAppsFromProfile, ["id"], subApp.info.id.get());
	}

	public async profileHasAccessToApi(profile: SpinalNode, apiId: string): Promise<SpinalNode | undefined> {
		const contexts = await this.getAuthorizedApis(profile);
		return contexts.find((el) => el.getId().get() === apiId);
	}

	///////////////////////////////////////////////
	//             PRIVATE
	///////////////////////////////////////////////
	private async _createNodeReference(node: SpinalNode): Promise<SpinalNode> {
		const refNode = new SpinalNode(node.getName().get(), node.getType().get(), new SpinalGraph());

		refNode.info.add_attr({ refId: node.getId().get() });
		refNode.info.name.set(node.info.name);
		await this._addRefToNode(node, refNode);
		return refNode;
	}

	private _addRefToNode(node: SpinalNode, ref: SpinalNode) {
		if (node.info.references) {
			return new Promise((resolve, reject) => {
				node.info.references.load((lst) => {
					lst.push(ref);
					resolve(ref);
				});
			});
		} else {
			node.info.add_attr({
				references: new Ptr(new Lst([ref])),
			});
			return Promise.resolve(ref);
		}
	}

	/////////////////////////////////////////////
	//     WRITE ACCESS (audit 7.1.4.2)
	/////////////////////////////////////////////

	/**
	 * Lets the profile modify the objects of these contexts. Writing implies reading: the contexts
	 * are also made readable. The ids are kept on the profile's digital twin node as one JSON string.
	 */
	public async authorizeProfileToWriteContext(profile: SpinalNode, digitalTwinId: string, contextIds: string | string[]): Promise<SpinalContext[]> {
		if (!Array.isArray(contextIds)) contextIds = [contextIds];
		const contexts = await this.authorizeProfileToAccessContext(profile, digitalTwinId, contextIds);
		if (contexts.length === 0) return contexts;

		const node = await this.getAuthorizedDigitalTwinNode(profile, digitalTwinId, true);
		if (!node) throw `No digitalTwin found for ${digitalTwinId}`;
		const ids = new Set(this._readWritableContextIds(node));
		for (const context of contexts) ids.add(context.getId().get());
		this._writeWritableContextIds(node, [...ids]);
		return contexts;
	}

	/** the contexts stay readable, they can no longer be modified */
	public async unauthorizeProfileToWriteContext(profile: SpinalNode, digitalTwinId: string, contextIds: string | string[]): Promise<string[]> {
		if (!Array.isArray(contextIds)) contextIds = [contextIds];
		const node = await this.getAuthorizedDigitalTwinNode(profile, digitalTwinId);
		if (!node) return [];
		const contextIdsToRemove = [...contextIds];
		for (const contextId of contextIds) {
			const context = await DigitalTwinService.getInstance().findContextInDigitalTwin(digitalTwinId || ((await this._getActualDigitalTwinId()) as string), contextId).catch(() => undefined);
			if (context) contextIdsToRemove.push(context.getId().get());
		}
		this._removeWritableContextIds(node, contextIdsToRemove);
		return this._readWritableContextIds(node);
	}

	/** ids of the contexts the profile may modify; the admin profile may modify all of them */
	public async getWritableContextIds(profile: SpinalNode, digitalTwinId?: string): Promise<string[]> {
		if (profile.getType().get() === ADMIN_PROFILE_TYPE) {
			const contexts = await this.getAuthorizedContexts(profile, digitalTwinId as string);
			return contexts.map((context) => context.getId().get());
		}
		const node = await this.getAuthorizedDigitalTwinNode(profile, digitalTwinId);
		if (!node) return [];
		// only the contexts that are still readable
		const readable = new Set((await this.getAuthorizedContexts(profile, digitalTwinId as string)).map((context) => context.getId().get()));
		return this._readWritableContextIds(node).filter((id) => readable.has(id));
	}

	private _readWritableContextIds(digitalTwinNode: SpinalNode): string[] {
		const value = digitalTwinNode.info[PROFILE_WRITABLE_CONTEXTS_ATTRIBUTE]?.get?.();
		if (typeof value !== "string") return [];
		try {
			const ids = JSON.parse(value);
			return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
		} catch (error) {
			return [];
		}
	}

	private _writeWritableContextIds(digitalTwinNode: SpinalNode, ids: string[]): void {
		// one string, not a list of models: nothing in it can be lost by the hub
		const value = JSON.stringify([...new Set(ids)]);
		const attribute = digitalTwinNode.info[PROFILE_WRITABLE_CONTEXTS_ATTRIBUTE];
		if (attribute) attribute.set(value);
		else digitalTwinNode.info.add_attr({ [PROFILE_WRITABLE_CONTEXTS_ATTRIBUTE]: value });
	}

	private _removeWritableContextIds(digitalTwinNode: SpinalNode, contextIds: string[]): void {
		const current = this._readWritableContextIds(digitalTwinNode);
		if (current.length === 0) return;
		const toRemove = new Set(contextIds);
		const kept = current.filter((id) => !toRemove.has(id));
		if (kept.length !== current.length) this._writeWritableContextIds(digitalTwinNode, kept);
	}

	private _getRealNode(refNode: SpinalNode): Promise<SpinalNode> {
		return refNode.getElement(false);
	}

	private async _getActualDigitalTwinId(): Promise<string | undefined> {
		const actualDigitalTwin = await DigitalTwinService.getInstance().getActualDigitalTwin();
		if (actualDigitalTwin) return actualDigitalTwin.getId().get();
	}
}

const authorizationInstance = AuthorizationService.getInstance();
export { authorizationInstance, AuthorizationService };
