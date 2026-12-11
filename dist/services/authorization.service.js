"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthorizationService = exports.authorizationInstance = void 0;
const constant_1 = require("../constant");
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const spinal_core_connectorjs_type_1 = require("spinal-core-connectorjs_type");
const digitalTwin_service_1 = require("./digitalTwin.service");
const apps_service_1 = require("./apps.service");
const apis_service_1 = require("./apis.service");
const findNodeBySearchKey_1 = require("../utils/findNodeBySearchKey");
class AuthorizationService {
    static instance;
    constructor() { }
    static getInstance() {
        if (!this.instance)
            this.instance = new AuthorizationService();
        return this.instance;
    }
    // public async profileHasAccess(profile: SpinalNode, node: SpinalNode | string): Promise<boolean> {
    //     return
    // }
    /////////////////////////////////////////////
    //               AUTHORIZE
    /////////////////////////////////////////////
    async authorizeProfileToAccessContext(profile, digitalTwinId, contextIds) {
        if (!Array.isArray(contextIds))
            contextIds = [contextIds];
        if (!digitalTwinId) {
            digitalTwinId = (await this._getActualDigitalTwinId());
            if (!digitalTwinId)
                throw "No digital twin is setup";
        }
        const node = await this.getAuthorizedDigitalTwinNode(profile, digitalTwinId, true);
        if (!node)
            throw `No digitalTwin found for ${digitalTwinId}`;
        const graph = await node.getElement(false);
        const contexts = [];
        for (const contextId of contextIds) {
            const context = await digitalTwin_service_1.DigitalTwinService.getInstance().findContextInDigitalTwin(digitalTwinId, contextId);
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
    async authorizeProfileToAccessApps(profile, appIds) {
        if (!Array.isArray(appIds))
            appIds = [appIds];
        const appsNodes = [];
        for (const appId of appIds) {
            const app = await apps_service_1.AppService.getInstance().getApps(findNodeBySearchKey_1.searchById, appId);
            if (!app)
                continue;
            const childrenIds = profile.getChildrenIds();
            const alreadyLinked = childrenIds.includes(app.getId().get());
            if (!alreadyLinked) {
                const relationName = app.getType().get() === constant_1.ADMIN_APP_TYPE ? constant_1.PROFILE_TO_AUTHORIZED_ADMIN_APP : constant_1.PROFILE_TO_AUTHORIZED_APP;
                // add catch to avoid error
                await profile.addChild(app, relationName, constant_1.PTR_LST_TYPE).catch(() => null);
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
    async authorizeProfileToAccessSubApps(profile, appNodes, subAppIds) {
        if (!Array.isArray(subAppIds))
            subAppIds = [subAppIds];
        const promises = [];
        for (const subAppId of subAppIds) {
            const subAppNode = await apps_service_1.AppService.getInstance().findBuildingSubAppInApps(findNodeBySearchKey_1.searchById, appNodes, subAppId);
            if (subAppNode) {
                promises.push(
                // Attempt to add the subApp to the profile as a child node. If the subApp is already added, catch the error and return the subApp node regardless.
                profile
                    .addChild(subAppNode, constant_1.PROFILE_TO_AUTHORIZED_SUB_APP, constant_1.PTR_LST_TYPE)
                    .catch(() => null)
                    .finally(() => subAppNode));
            }
        }
        return Promise.all(promises).then((results) => results.filter((node) => node !== null));
    }
    async authorizeProfileToAccessAdminApps(profile, appIds) {
        if (!Array.isArray(appIds))
            appIds = [appIds];
        const appsNodes = [];
        for (const appId of appIds) {
            const app = await apps_service_1.AppService.getInstance().getAdminApp(findNodeBySearchKey_1.searchById, appId);
            if (!app)
                continue;
            await profile.addChild(app, constant_1.PROFILE_TO_AUTHORIZED_ADMIN_APP, constant_1.PTR_LST_TYPE).catch(() => null);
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
    async authorizeProfileToAccessApis(profile, apiIds) {
        if (!Array.isArray(apiIds))
            apiIds = [apiIds];
        const apiNodes = [];
        for (const apiId of apiIds) {
            const api = await apis_service_1.APIService.getInstance().getApiRouteById(apiId);
            if (!api)
                continue;
            await profile.addChild(api, constant_1.PROFILE_TO_AUTHORIZED_API, constant_1.PTR_LST_TYPE).catch(() => null);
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
    async getAuthorizedContexts(profile, digitalTwinId) {
        if (!digitalTwinId) {
            digitalTwinId = (await this._getActualDigitalTwinId());
            if (!digitalTwinId)
                return [];
        }
        const digitalTwin = await this.getAuthorizedDigitalTwinNode(profile, digitalTwinId);
        if (!digitalTwin)
            return [];
        const graph = await digitalTwin.getElement(true);
        if (!graph)
            return [];
        return graph.getChildren("hasContext");
    }
    async getAuthorizedApps(profile) {
        return profile.getChildren(constant_1.PROFILE_TO_AUTHORIZED_APP);
    }
    async getAuthorizedSubApps(profile) {
        return profile.getChildren(constant_1.PROFILE_TO_AUTHORIZED_SUB_APP);
    }
    async getAuthorizedAdminApps(profile) {
        return profile.getChildren(constant_1.PROFILE_TO_AUTHORIZED_ADMIN_APP);
    }
    async getAuthorizedApis(profile) {
        return profile.getChildren(constant_1.PROFILE_TO_AUTHORIZED_API);
    }
    async getAuthorizedDigitalTwinNode(profile, digitalTwinId, createIfNotExist = false) {
        if (!digitalTwinId) {
            digitalTwinId = (await this._getActualDigitalTwinId());
        }
        const digitalTwins = await profile.getChildren(constant_1.PROFILE_TO_AUTHORIZED_DIGITAL_TWIN_RELATION_NAME);
        const found = digitalTwins.find((el) => el.getId().get() === digitalTwinId || el.info.refId?.get() === digitalTwinId);
        if (found)
            return found;
        if (createIfNotExist) {
            const digitalTwin = await digitalTwin_service_1.DigitalTwinService.getInstance().getDigitalTwin(digitalTwinId);
            if (!digitalTwin)
                return;
            const ref = await this._createNodeReference(digitalTwin);
            return profile.addChild(ref, constant_1.PROFILE_TO_AUTHORIZED_DIGITAL_TWIN_RELATION_NAME, constant_1.PTR_LST_TYPE);
        }
    }
    /////////////////////////////////////////////
    //               UNAUTHORIZE
    /////////////////////////////////////////////
    async unauthorizeProfileToAccessContext(profile, digitalTwinId, contextIds) {
        if (!Array.isArray(contextIds))
            contextIds = [contextIds];
        if (!digitalTwinId) {
            digitalTwinId = (await this._getActualDigitalTwinId());
            if (!digitalTwinId)
                throw "No digital twin is setup";
        }
        const node = await this.getAuthorizedDigitalTwinNode(profile, digitalTwinId, true);
        if (!node)
            throw `No digitalTwin found for ${digitalTwinId}`;
        const graph = await node.getElement(false);
        const contexts = [];
        for (const contextId of contextIds) {
            const context = await digitalTwin_service_1.DigitalTwinService.getInstance().findContextInDigitalTwin(digitalTwinId, contextId);
            if (!context)
                continue;
            await graph.removeChild(context, "hasContext", constant_1.REF_TYPE).catch(() => null);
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
    async unauthorizeProfileToAccessApps(profile, appIds) {
        if (!Array.isArray(appIds))
            appIds = [appIds];
        const appNodes = [];
        for (const appId of appIds) {
            const app = await apps_service_1.AppService.getInstance().getApps(findNodeBySearchKey_1.searchById, appId);
            if (!app)
                continue;
            const relationName = app.getType().get() === constant_1.ADMIN_APP_TYPE ? constant_1.PROFILE_TO_AUTHORIZED_ADMIN_APP : constant_1.PROFILE_TO_AUTHORIZED_APP;
            await profile.removeChild(app, relationName, constant_1.PTR_LST_TYPE).catch(() => null);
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
    async unauthorizeProfileToAccessSubApps(profile, subAppIds) {
        if (!Array.isArray(subAppIds))
            subAppIds = [subAppIds];
        const result = [];
        const apps = await apps_service_1.AppService.getInstance().getAllBuildingAppsAndSubApp();
        for (const subAppId of subAppIds) {
            const subApp = apps.find((app) => app.info.id.get() === subAppId);
            if (subApp) {
                try {
                    await profile.removeChild(subApp, constant_1.PROFILE_TO_AUTHORIZED_SUB_APP, constant_1.PTR_LST_TYPE);
                    result.push(subApp);
                }
                catch (error) { }
            }
        }
        return result;
    }
    async unauthorizeProfileToAccessApis(profile, apiIds) {
        if (!Array.isArray(apiIds))
            apiIds = [apiIds];
        const apiNodes = [];
        for (const apiId of apiIds) {
            const api = await apis_service_1.APIService.getInstance().getApiRouteById(apiId);
            if (!api)
                continue;
            await profile.removeChild(api, constant_1.PROFILE_TO_AUTHORIZED_API, constant_1.PTR_LST_TYPE).catch(() => null);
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
    async profileHasAccessToContext(profile, digitalTwinId, contextId) {
        const contexts = await this.getAuthorizedContexts(profile, digitalTwinId);
        return contexts.find((el) => el.getId().get() === contextId);
    }
    async profileHasAccessToApp(searchKeys, profile, appNameId) {
        const contexts = await Promise.all([this.getAuthorizedApps(profile), this.getAuthorizedSubApps(profile), this.getAuthorizedAdminApps(profile)]);
        return contexts.flat().find(findNodeBySearchKey_1.isNodeMatchSearchKey.bind(null, searchKeys, appNameId));
    }
    /**
     * The admin app, when the profile was given access to it.
     *
     * Unlike profileHasAccessToApp, only the admin apps count : the app is
     * first found among the admin apps of the BOS, then looked for (by its id)
     * in the admin apps of the profile. A building app or a sub app that has
     * the name of an admin app, or its type, gives no access.
     */
    async profileHasAccessToAdminApp(searchKeys, profile, appNameId) {
        const adminApp = await apps_service_1.AppService.getInstance().getAdminApp(searchKeys, appNameId);
        if (!adminApp)
            return undefined;
        const adminAppId = adminApp.getId().get();
        const authorized = await this.getAuthorizedAdminApps(profile);
        return authorized.find((app) => app.getId().get() === adminAppId);
    }
    async profileHasAccessToSubApp(searchKeys, profile, appId, subAppId) {
        const [subApp, subAppsFromProfile] = await Promise.all([
            // subApp from context App
            apps_service_1.AppService.getInstance().getBuildingSubApp(searchKeys, appId, subAppId),
            // subApps from profile
            this.getAuthorizedSubApps(profile),
        ]);
        if (!subApp)
            return;
        return (0, findNodeBySearchKey_1.findNodeBySearchKey)(subAppsFromProfile, ["id"], subApp.info.id.get());
    }
    async profileHasAccessToApi(profile, apiId) {
        const contexts = await this.getAuthorizedApis(profile);
        return contexts.find((el) => el.getId().get() === apiId);
    }
    ///////////////////////////////////////////////
    //             PRIVATE
    ///////////////////////////////////////////////
    async _createNodeReference(node) {
        const refNode = new spinal_env_viewer_graph_service_1.SpinalNode(node.getName().get(), node.getType().get(), new spinal_env_viewer_graph_service_1.SpinalGraph());
        refNode.info.add_attr({ refId: node.getId().get() });
        refNode.info.name.set(node.info.name);
        await this._addRefToNode(node, refNode);
        return refNode;
    }
    _addRefToNode(node, ref) {
        if (node.info.references) {
            return new Promise((resolve, reject) => {
                node.info.references.load((lst) => {
                    lst.push(ref);
                    resolve(ref);
                });
            });
        }
        else {
            node.info.add_attr({
                references: new spinal_core_connectorjs_type_1.Ptr(new spinal_core_connectorjs_type_1.Lst([ref])),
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
    async authorizeProfileToWriteContext(profile, digitalTwinId, contextIds) {
        if (!Array.isArray(contextIds))
            contextIds = [contextIds];
        const contexts = await this.authorizeProfileToAccessContext(profile, digitalTwinId, contextIds);
        if (contexts.length === 0)
            return contexts;
        const node = await this.getAuthorizedDigitalTwinNode(profile, digitalTwinId, true);
        if (!node)
            throw `No digitalTwin found for ${digitalTwinId}`;
        const ids = new Set(this._readWritableContextIds(node));
        for (const context of contexts)
            ids.add(context.getId().get());
        this._writeWritableContextIds(node, [...ids]);
        return contexts;
    }
    /** the contexts stay readable, they can no longer be modified */
    async unauthorizeProfileToWriteContext(profile, digitalTwinId, contextIds) {
        if (!Array.isArray(contextIds))
            contextIds = [contextIds];
        const node = await this.getAuthorizedDigitalTwinNode(profile, digitalTwinId);
        if (!node)
            return [];
        const contextIdsToRemove = [...contextIds];
        for (const contextId of contextIds) {
            const context = await digitalTwin_service_1.DigitalTwinService.getInstance().findContextInDigitalTwin(digitalTwinId || (await this._getActualDigitalTwinId()), contextId).catch(() => undefined);
            if (context)
                contextIdsToRemove.push(context.getId().get());
        }
        this._removeWritableContextIds(node, contextIdsToRemove);
        return this._readWritableContextIds(node);
    }
    /** ids of the contexts the profile may modify; the admin profile may modify all of them */
    async getWritableContextIds(profile, digitalTwinId) {
        if (profile.getType().get() === constant_1.ADMIN_PROFILE_TYPE) {
            const contexts = await this.getAuthorizedContexts(profile, digitalTwinId);
            return contexts.map((context) => context.getId().get());
        }
        const node = await this.getAuthorizedDigitalTwinNode(profile, digitalTwinId);
        if (!node)
            return [];
        // only the contexts that are still readable
        const readable = new Set((await this.getAuthorizedContexts(profile, digitalTwinId)).map((context) => context.getId().get()));
        return this._readWritableContextIds(node).filter((id) => readable.has(id));
    }
    _readWritableContextIds(digitalTwinNode) {
        const value = digitalTwinNode.info[constant_1.PROFILE_WRITABLE_CONTEXTS_ATTRIBUTE]?.get?.();
        if (typeof value !== "string")
            return [];
        try {
            const ids = JSON.parse(value);
            return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
        }
        catch (error) {
            return [];
        }
    }
    _writeWritableContextIds(digitalTwinNode, ids) {
        // one string, not a list of models: nothing in it can be lost by the hub
        const value = JSON.stringify([...new Set(ids)]);
        const attribute = digitalTwinNode.info[constant_1.PROFILE_WRITABLE_CONTEXTS_ATTRIBUTE];
        if (attribute)
            attribute.set(value);
        else
            digitalTwinNode.info.add_attr({ [constant_1.PROFILE_WRITABLE_CONTEXTS_ATTRIBUTE]: value });
    }
    _removeWritableContextIds(digitalTwinNode, contextIds) {
        const current = this._readWritableContextIds(digitalTwinNode);
        if (current.length === 0)
            return;
        const toRemove = new Set(contextIds);
        const kept = current.filter((id) => !toRemove.has(id));
        if (kept.length !== current.length)
            this._writeWritableContextIds(digitalTwinNode, kept);
    }
    _getRealNode(refNode) {
        return refNode.getElement(false);
    }
    async _getActualDigitalTwinId() {
        const actualDigitalTwin = await digitalTwin_service_1.DigitalTwinService.getInstance().getActualDigitalTwin();
        if (actualDigitalTwin)
            return actualDigitalTwin.getId().get();
    }
}
exports.default = AuthorizationService;
exports.AuthorizationService = AuthorizationService;
const authorizationInstance = AuthorizationService.getInstance();
exports.authorizationInstance = authorizationInstance;
//# sourceMappingURL=authorization.service.js.map