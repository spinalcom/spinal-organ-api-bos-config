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
exports.SpinalAPIMiddleware = void 0;
const spinal_core_connectorjs_1 = require("spinal-core-connectorjs");
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const spinal_model_graph_1 = require("spinal-model-graph");
const constant_1 = require("../constant");
const authorization_service_1 = require("../services/authorization.service");
const writeAccess_1 = require("../security/writeAccess");
const services_1 = require("../services");
const parseTime_1 = require("../utils/parseTime");
const expressMiddleware_1 = require("./expressMiddleware");
// a note or an attribute category is held by a node, at most a few levels up
const MAX_HOLDER_DEPTH = 3;
// from an object to its root folder, then to the sub-folders and files (documentation-service)
const FILE_HOLDER_RELATIONS = ["hasFiles", "DirectoryhasDirectory", "DirectoryhasFiles"];
function isSpinalRelation(model) {
    return model instanceof spinal_model_graph_1.SpinalRelationRef || model instanceof spinal_model_graph_1.SpinalRelationLstPtr || model instanceof spinal_model_graph_1.SpinalRelationPtrLst;
}
class SpinalAPIMiddleware {
    config = {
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
            idleDelay: (0, parseTime_1.parseDuration)(process.env.PRELOAD_IDLE_DELAY, 2000),
            batchSize: (0, parseTime_1.parseDuration)(process.env.PRELOAD_BATCH_SIZE, 20) || 20,
            batchDelay: (0, parseTime_1.parseDuration)(process.env.PRELOAD_BATCH_DELAY, 50),
        },
    };
    conn;
    loadedPtr = new Map();
    iteratorGraph = this._geneGraph();
    profilesToGraph = new Map();
    static instance;
    graph;
    constructor() { }
    static getInstance() {
        if (!this.instance)
            this.instance = new SpinalAPIMiddleware();
        return this.instance;
    }
    setConnection(conn) {
        this.conn = conn;
    }
    async getGraph() {
        const next = await this.iteratorGraph.next();
        return next.value;
    }
    async getProfileGraph(profileId) {
        let graph = this.profilesToGraph.get(profileId);
        if (graph)
            return graph;
        graph = await services_1.AppProfileService.getInstance().getAppProfileNodeGraph(profileId);
        if (!graph)
            graph = await services_1.UserProfileService.getInstance().getUserProfileNodeGraph(profileId);
        if (!graph)
            throw { code: 401, message: `No graph found for ${profileId}` };
        this.profilesToGraph.set(profileId, graph);
        return graph;
    }
    addProfileToMap(profileId, graph) {
        this.profilesToGraph.set(profileId, graph);
    }
    /**
     * Loads an object for the profile. In a write request (see security/writeAccess) the object must
     * be in a context the profile may modify, not only read (audit 7.1.4.2).
     */
    async load(server_id, profileId, mode = (0, writeAccess_1.currentAccessMode)()) {
        if (!server_id)
            return Promise.reject({ code: 406, message: "Invalid serverId" });
        if (!profileId)
            return Promise.reject({ code: constant_1.HTTP_CODES.UNAUTHORIZED, message: "Unauthorized" });
        let node = spinal_core_connectorjs_1.FileSystem._objects[server_id];
        if (!node)
            node = await this._loadwithConnect(server_id);
        // a file is in no context: it follows the objects holding it, and is never modified through its own id
        if (node instanceof spinal_core_connectorjs_1.File) {
            const allowed = (mode === "read" && (await this._canReadFile(node, profileId))) || (await this.isAdminProfile(profileId));
            if (!allowed)
                return Promise.reject({ code: constant_1.HTTP_CODES.UNAUTHORIZED, message: "Unauthorized" });
            return node;
        }
        const found = await this._nodeIsBelongUserContext(node, profileId, mode);
        if (!found)
            return Promise.reject({ code: constant_1.HTTP_CODES.UNAUTHORIZED, message: "Unauthorized" });
        // SpinalGraphService keeps nodes only (it reads node.info.id): a relation has no info
        // @ts-ignore
        if (!isSpinalRelation(node))
            spinal_env_viewer_graph_service_1.SpinalGraphService._addNode(node);
        // @ts-ignore
        return Promise.resolve(node);
    }
    /** true when the profile may read the node, or modify it in "write" mode: the check made by load */
    canAccessNode(node, profileId, mode) {
        return this._nodeIsBelongUserContext(node, profileId, mode);
    }
    async hasWritableContext(profileId) {
        return (await this._getWritableContexts(profileId)).length > 0;
    }
    /** every context of the digital twin with this name or static id, visible to the profile or not */
    async findContexts(nameOrId) {
        const graph = await this.getGraph();
        const contexts = await graph.getChildren(["hasContext"]);
        return contexts.filter((context) => context.getName().get() === nameOrId || context.getId().get() === nameOrId);
    }
    loadPtr(ptr) {
        if (ptr instanceof spinal_core_connectorjs_1.spinalCore._def["File"])
            return this.loadPtr(ptr._ptr);
        const server_id = ptr.data.value;
        if (this.loadedPtr.has(server_id)) {
            return this.loadedPtr.get(server_id);
        }
        const prom = new Promise((resolve, reject) => {
            try {
                if (!this.conn)
                    return reject(new Error("No connection available"));
                this.conn.load_ptr(server_id, (model) => {
                    if (!model) {
                        reject(new Error(`LoadedPtr Error server_id: '${server_id}'`));
                    }
                    else {
                        resolve(model);
                    }
                });
            }
            catch (e) {
                reject(e);
            }
        });
        this.loadedPtr.set(server_id, prom);
        return prom;
    }
    //////////////////////////////////////////////
    //               PRIVATES                   //
    //////////////////////////////////////////////
    async *_geneGraph() {
        await this.setGraph();
        while (true) {
            yield this.graph;
        }
    }
    async setGraph(actualDigitalTwin) {
        if (!actualDigitalTwin) {
            actualDigitalTwin = await services_1.DigitalTwinService.getInstance().getActualDigitalTwin();
        }
        const url = actualDigitalTwin.info.url.get();
        const graph = await this._loadNewGraph(url);
        this.graph = graph;
        await spinal_env_viewer_graph_service_1.SpinalGraphService.setGraph(graph);
        return graph;
    }
    _loadNewGraph(path) {
        return new Promise((resolve, reject) => {
            if (!this.conn)
                return reject(new Error("No connection available"));
            spinal_core_connectorjs_1.spinalCore.load(this.conn, path, (graph) => resolve(graph), () => {
                console.error(`File does not exist in location ${path}`);
                reject();
            });
        });
    }
    // Loads only: the access check is done by load, out of the load_ptr callback where its errors were lost.
    _loadwithConnect(server_id) {
        return new Promise((resolve, reject) => {
            if (!this.conn)
                return reject(new Error("No connection available"));
            this.conn.load_ptr(server_id, (model) => {
                if (!model)
                    return reject({ code: 404, message: "Node is not found" });
                resolve(model);
            });
        });
    }
    /** true when the profile can read an object holding the file, directly or through folders (audit 7.1.4.3) */
    async _canReadFile(file, profileId) {
        // a Set is also walked over what is added on the way, each node once: folders may hold each other
        const toCheck = new Set(await this._getFileNodes(file));
        for (const node of toCheck) {
            if (await this._nodeIsBelongUserContext(node, profileId, "read"))
                return true;
            for (const holder of await node.getParents(FILE_HOLDER_RELATIONS))
                toCheck.add(holder);
        }
        return false;
    }
    /**
     * The graph nodes a file points to:
     * - directoryNode: its directory, written by the api-server when it lists the files of an object;
     * - node: its own node, in the format of documentation-service 1.6.3;
     * - spinalDocument: the document that version made from it.
     */
    async _getFileNodes(file) {
        // an empty pointer is not loaded: the hub never answers it
        const follow = async (ptr) => (ptr?.data?.model || ptr?.data?.value ? ptr.load() : undefined);
        const info = file._info;
        const document = await follow(info?.spinalDocument);
        const nodes = await Promise.all([follow(info?.directoryNode), follow(info?.node), follow(document?._info?.node)]);
        return nodes.filter((node) => node instanceof spinal_env_viewer_graph_service_1.SpinalNode);
    }
    async _nodeIsBelongUserContext(node, profileId, mode = "read", depth = 0) {
        // A relation's getType() is its kind (Ref, LstPtr, PtrLst), not a node type:
        // the profile can read a relation when it can read the relation's parent node.
        if (isSpinalRelation(node)) {
            const parent = await node.getParent();
            return parent ? this._nodeIsBelongUserContext(parent, profileId, mode, depth + 1) : false;
        }
        const type = node.getType().get();
        // notes, URLs, attribute categories and time series are in no context: they follow the
        // object that holds them (audit 7.1.4.3: they used to be given to any profile)
        if (constant_1.EXCLUDES_TYPES.indexOf(type) !== -1) {
            if (depth >= MAX_HOLDER_DEPTH)
                return false;
            const holders = await node.getParents().catch(() => []);
            for (const holder of holders) {
                if (holder && (await this._nodeIsBelongUserContext(holder, profileId, mode, depth + 1)))
                    return true;
            }
            return false;
        }
        const contexts = mode === "write" ? await this._getWritableContexts(profileId) : await this._getProfileContexts(profileId);
        const found = contexts.find((context) => {
            if (node instanceof spinal_env_viewer_graph_service_1.SpinalContext)
                return node.getId().get() === context.getId().get();
            return node.belongsToContext(context);
        });
        return found ? true : false;
    }
    /** the profile's contexts it may modify; all of them for the admin profile */
    async _getWritableContexts(profileId) {
        const contexts = await this._getProfileContexts(profileId);
        const profile = await this._getProfileNode(profileId);
        if (!profile)
            return [];
        if (profile.getType().get() === constant_1.ADMIN_PROFILE_TYPE)
            return contexts;
        const writable = new Set(await authorization_service_1.authorizationInstance.getWritableContextIds(profile));
        return contexts.filter((context) => writable.has(context.getId().get()));
    }
    async isAdminProfile(profileId) {
        const profile = await this._getProfileNode(profileId);
        return profile?.getType().get() === constant_1.ADMIN_PROFILE_TYPE;
    }
    async _getProfileNode(profileId) {
        return (await services_1.AppProfileService.getInstance()._getAppProfileNode(profileId)) || (await services_1.UserProfileService.getInstance()._getUserProfileNode(profileId));
    }
    async _getProfileContexts(profileId) {
        const graph = await this.getProfileGraph(profileId);
        if (!graph)
            throw new Error("no graph found");
        const contexts = await graph.getChildren(["hasContext"]);
        //addContext to SpinalNode map
        return contexts.map((context) => {
            //@ts-ignore
            spinal_env_viewer_graph_service_1.SpinalGraphService._addNode(context);
            return context;
        });
    }
    checkMonitoringToken(req, res, next) {
        try {
            const start = "/monitoring/api-docs";
            const originalUrl = (req.url || "").replace(/\/+$/, "");
            const urlStartWithSlash = originalUrl.startsWith("/") ? originalUrl : `/${originalUrl}`;
            if (urlStartWithSlash.startsWith(start) || urlStartWithSlash.startsWith("/monitoring/health"))
                return next();
            req.isFromMonitoring = true;
            // spinal-agent-monitoring stops, restarts and deletes the services and reads their logs:
            // for the administrator only (audit N6). It calls this method without its instance.
            (0, expressMiddleware_1.authenticateMiddleware)(req, res, async (error) => {
                if (error)
                    return next(error);
                if (!/^\/monitoring(\/|$)/i.test(req.path))
                    return next();
                const isAdmin = await SpinalAPIMiddleware.getInstance()
                    .isAdminProfile(req.profileId)
                    .catch(() => false);
                if (!isAdmin)
                    return res.status(constant_1.HTTP_CODES.FORBIDDEN).json({ error: "Forbidden" });
                next();
            });
        }
        catch (error) {
            return res.status(401).json({ error: `Unauthorized` });
        }
    }
}
exports.default = SpinalAPIMiddleware;
exports.SpinalAPIMiddleware = SpinalAPIMiddleware;
//# sourceMappingURL=SpinalAPIMiddleware.js.map