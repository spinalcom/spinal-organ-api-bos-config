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
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DigitalTwinService = void 0;
const spinal_env_viewer_graph_service_1 = require("spinal-env-viewer-graph-service");
const configFile_service_1 = require("./configFile.service");
const spinal_core_connectorjs_type_1 = require("spinal-core-connectorjs_type");
const path = __importStar(require("path"));
const constant_1 = require("../constant");
const adminProfile_service_1 = require("./adminProfile.service");
const SpinalAPIMiddleware_1 = __importDefault(require("../middlewares/SpinalAPIMiddleware"));
class DigitalTwinService {
    static instance;
    _actualDigitalTwin;
    attrName = "defaultDigitalTwin";
    context;
    constructor() { }
    static getInstance() {
        if (!this.instance)
            this.instance = new DigitalTwinService();
        return this.instance;
    }
    async init() {
        this.context = await configFile_service_1.configServiceInstance.getContext(constant_1.DIGITALTWIN_CONTEXT_NAME);
        if (!this.context)
            this.context = await configFile_service_1.configServiceInstance.addContext(constant_1.DIGITALTWIN_CONTEXT_NAME, constant_1.DIGITALTWIN_CONTEXT_TYPE);
        return this.context;
    }
    /**
     * Retrieves the graph element associated with the provided digital twin node.
     *
     * @param digitalTwin - The SpinalNode instance representing the digital twin.
     * @returns A promise that resolves to the corresponding SpinalGraph.
     * @throws Will throw an error if the retrieval fails.
     */
    async getDigitalTwinGraph(digitalTwin) {
        try {
            return digitalTwin.getElement(true);
        }
        catch (error) { }
    }
    /**
     * Retrieves the list of contexts associated with a digital twin.
     *
     * If a `digitalTwinId` is provided, it fetches the contexts for the specified digital twin.
     * Otherwise, it fetches the contexts for the currently active digital twin.
     * Returns an empty array if the digital twin or its graph cannot be found.
     *
     * @param digitalTwinId - (Optional) The ID of the digital twin to retrieve contexts for.
     * @returns A promise that resolves to an array of `SpinalContext` objects associated with the digital twin.
     */
    async getDigitalTwinContexts(digitalTwinId) {
        const digitalTwin = await (digitalTwinId ? this.getDigitalTwin(digitalTwinId) : this.getActualDigitalTwin());
        if (!digitalTwin)
            return [];
        const graph = await this.getDigitalTwinGraph(digitalTwin);
        if (!graph)
            return [];
        return graph.getChildren("hasContext");
    }
    /**
     * Finds and returns a specific context within a digital twin by its context ID.
     *
     * @param digitalTwinId - The unique identifier of the digital twin to search within.
     * @param contextId - The unique identifier of the context to find.
     * @returns A promise that resolves to the found `SpinalContext` if it exists, or `undefined` if not found.
     */
    async findContextInDigitalTwin(digitalTwinId, contextId) {
        const contexts = await this.getDigitalTwinContexts(digitalTwinId);
        return contexts.find((el) => el.getId().get() === contextId);
    }
    /**
     * Creates a new digital twin node and its associated graph file.
     *
     * If the graph file already exists at the specified directory path, it will use the existing graph.
     * Otherwise, it creates a new graph file and node. Optionally sets the created node as the default digital twin.
     *
     * @param name - The name of the digital twin.
     * @param directoryPath - The directory path where the digital twin graph file should be stored.
     * @param setAsDefault - (Optional) Whether to set the created digital twin as the default. Defaults to false.
     * @returns A promise that resolves to the created `SpinalNode` instance.
     */
    createDigitalTwin(name, directoryPath, setAsDefault = false) {
        if (directoryPath[directoryPath.length - 1] != "/")
            directoryPath += "/";
        return this._getOrCreateDigitalTwin(name, directoryPath).then(async (graph) => {
            return this._createDigitalTwinNode(name, `${directoryPath}${name}`, graph, setAsDefault);
        });
    }
    /**
     * Retrieves all digital twin nodes from the current context.
     *
     * @returns {Promise<SpinalNode[]>} A promise that resolves to an array of `SpinalNode` instances representing all digital twins.
     *
     * @throws Will propagate any errors thrown by the underlying context's `getChildren` method.
     */
    async getAllDigitalTwins() {
        const children = await this.context.getChildren(constant_1.CONTEXT_TO_DIGITALTWIN_RELATION_NAME);
        return children.map((el) => el);
    }
    /**
     * Retrieves a specific digital twin node by its unique identifier.
     *
     * @param digitaltwinId - The unique identifier of the digital twin to retrieve.
     * @returns A promise that resolves to the matching `SpinalNode` if found, or `void` if not found.
     */
    async getDigitalTwin(digitaltwinId) {
        const allDigitalTwins = await this.getAllDigitalTwins();
        return allDigitalTwins.find((el) => el.getId().get() === digitaltwinId);
    }
    /**
     * Updates the properties of a digital twin node with new data.
     *
     * @param digitalTwinId - The unique identifier of the digital twin to edit.
     * @param newData - An object containing the properties to update. Supported keys are `name` and `url`.
     * @returns A promise that resolves to the updated `SpinalNode` if found, otherwise `undefined`.
     *
     * @throws Will throw an error if the digital twin cannot be retrieved.
     */
    async editDigitalTwin(digitalTwinId, newData) {
        const node = await this.getDigitalTwin(digitalTwinId);
        if (node) {
            for (const key in newData) {
                if (node.info[key]) {
                    node.info[key].set(newData[key]);
                }
            }
            return node;
        }
    }
    /**
     * Removes a digital twin from the graph by its ID.
     *
     * @param digitalTwinId - The unique identifier of the digital twin to remove.
     * @returns A promise that resolves to `true` if the digital twin was found and removed, or `false` if not found.
     */
    async removeDigitalTwin(digitalTwinId) {
        const node = await this.getDigitalTwin(digitalTwinId);
        if (node) {
            await node.removeFromGraph();
            return true;
        }
        return false;
    }
    /**
     * Sets the specified digital twin as the actual (default) digital twin.
     *
     * Updates the context and the digital twin node to reflect the new default.
     * Removes the previous default digital twin if it exists.
     *
     * @param digitalTwinId - The unique identifier of the digital twin to set as actual.
     * @returns A promise that resolves to the set `SpinalNode` if successful, or `undefined` if not found.
     */
    async setActualDigitalTwin(digitalTwinId) {
        const digitalTwinNode = await this.getDigitalTwin(digitalTwinId);
        if (digitalTwinNode) {
            if (this.context.info[this.attrName]) {
                await this.removeActualDigitaTwin();
            }
            digitalTwinNode.info.add_attr({ [this.attrName]: true });
            this.context.info.add_attr({ [this.attrName]: new spinal_core_connectorjs_type_1.Ptr(digitalTwinNode) });
            this._actualDigitalTwin = digitalTwinNode;
            await SpinalAPIMiddleware_1.default.getInstance().setGraph(digitalTwinNode);
            return digitalTwinNode;
        }
        return undefined;
    }
    /**
     * Retrieves the current digital twin node associated with the context.
     *
     * If the digital twin node is already loaded and cached, it resolves immediately with the cached node.
     * If the node does not exist and `createIfNotExist` is `true`, it creates a new digital twin node and resolves with it.
     * If the node does not exist and `createIfNotExist` is `false`, it resolves with `undefined`.
     * Otherwise, it loads the node asynchronously and resolves with the loaded node.
     *
     * @param createIfNotExist - Whether to create the digital twin node if it does not exist. Defaults to `false`.
     * @returns A promise that resolves with the `SpinalNode` representing the digital twin, or `undefined` if not found and not created.
     */
    getActualDigitalTwin(createIfNotExist = false) {
        return new Promise(async (resolve, reject) => {
            if (this._actualDigitalTwin instanceof spinal_env_viewer_graph_service_1.SpinalNode)
                return resolve(this._actualDigitalTwin);
            if (!this.context.info[this.attrName]) {
                if (!createIfNotExist)
                    return resolve(undefined);
                const defaultName = "Digital twin";
                const defaultDirectory = "/__users__/admin/";
                const graph = await this._getOrCreateDigitalTwin(defaultName, defaultDirectory, createIfNotExist);
                const node = await this._createDigitalTwinNode(defaultName, `${defaultDirectory}${defaultName}`, graph, true);
                this._actualDigitalTwin = node;
                return resolve(node);
            }
            this.context.info[this.attrName].load((node) => {
                this._actualDigitalTwin = node;
                resolve(node);
            });
        });
    }
    /**
     * Removes the current actual (default) digital twin association from the context.
     *
     * This method clears the reference to the default digital twin in both the context and the digital twin node itself.
     *
     * @returns A promise that resolves to `true` if the association was removed, or `false` if no default was set.
     */
    async removeActualDigitaTwin() {
        if (!this.context.info[this.attrName])
            return false;
        const defaultDigitalTwin = await this.getActualDigitalTwin();
        if (!defaultDigitalTwin)
            return false;
        defaultDigitalTwin.info.rem_attr(this.attrName);
        this.context.info.rem_attr(this.attrName);
        return true;
    }
    /////////////////////////////////////////////////////////
    //                      PRIVATE                        //
    /////////////////////////////////////////////////////////
    _getOrCreateDigitalTwin(name, directoryPath, createIfNotExist = false) {
        if (directoryPath[directoryPath.length - 1] != "/")
            directoryPath += "/";
        const file_path = path.resolve(`${directoryPath}${name}`);
        const connect = configFile_service_1.configServiceInstance.hubConnect;
        return new Promise((resolve, reject) => {
            try {
                spinal_core_connectorjs_type_1.spinalCore.load(connect, file_path, (graph) => {
                    resolve(graph);
                }, () => {
                    if (createIfNotExist) {
                        connect.load_or_make_dir(directoryPath, (directory) => {
                            resolve(this._createFile(directory, name, directoryPath));
                        });
                    }
                    else {
                        reject(`digitaltwin not found`);
                    }
                });
            }
            catch (error) {
                reject(`Something went wrong please check your digitaltwin path`);
            }
        });
    }
    _createFile(directory, fileName, folderPath) {
        const graph = new spinal_env_viewer_graph_service_1.SpinalGraph(fileName);
        directory.force_add_file(fileName, graph, { model_type: constant_1.DIGITALTWIN_TYPE, path: `${folderPath}/${fileName}`, icon: "" });
        return graph;
    }
    async _createDigitalTwinNode(name, directoryPath, graph, setAsDefault = false) {
        const node = new spinal_env_viewer_graph_service_1.SpinalNode(name, constant_1.DIGITALTWIN_TYPE, graph);
        node.info.add_attr({
            url: directoryPath,
        });
        await this.context.addChildInContext(node, constant_1.CONTEXT_TO_DIGITALTWIN_RELATION_NAME, constant_1.PTR_LST_TYPE, this.context);
        if (setAsDefault) {
            await this.setActualDigitalTwin(node.getId().get());
        }
        await adminProfile_service_1.AdminProfileService.getInstance().addDigitalTwinToAdminProfile(node);
        return node;
    }
}
exports.DigitalTwinService = DigitalTwinService;
//# sourceMappingURL=digitalTwin.service.js.map