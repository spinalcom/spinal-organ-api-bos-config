import { FileSystem, Model } from "spinal-core-connectorjs";
import { SpinalGraph, SpinalNode } from "spinal-env-viewer-graph-service";
import { IConfig, ISpinalAPIMiddleware } from "spinal-organ-api-server";
import { AccessMode } from "../security/writeAccess";
import { Request, Response, NextFunction } from "express";
export default class SpinalAPIMiddleware implements ISpinalAPIMiddleware {
    config: IConfig;
    conn: FileSystem | undefined;
    loadedPtr: Map<number, any>;
    iteratorGraph: AsyncGenerator<SpinalGraph<any>, never>;
    profilesToGraph: Map<string, SpinalGraph>;
    private static instance;
    graph: SpinalGraph | undefined;
    private constructor();
    static getInstance(): SpinalAPIMiddleware;
    setConnection(conn: spinal.FileSystem): void;
    getGraph(): Promise<SpinalGraph<any>>;
    getProfileGraph(profileId: string): Promise<SpinalGraph>;
    addProfileToMap(profileId: string, graph: SpinalGraph): void;
    /**
     * Loads an object for the profile. In a write request (see security/writeAccess) the object must
     * be in a context the profile may modify, not only read (audit 7.1.4.2).
     */
    load<T extends Model>(server_id: number, profileId: string, mode?: AccessMode): Promise<T>;
    /** true when the profile may read the node, or modify it in "write" mode: the check made by load */
    canAccessNode(node: SpinalNode, profileId: string, mode: AccessMode): Promise<boolean>;
    hasWritableContext(profileId: string): Promise<boolean>;
    /** every context of the digital twin with this name or static id, visible to the profile or not */
    findContexts(nameOrId: string): Promise<SpinalNode[]>;
    loadPtr<T extends Model>(ptr: spinal.File<T> | spinal.Ptr<T> | spinal.Pbr<T>): Promise<T>;
    private _geneGraph;
    setGraph(actualDigitalTwin?: SpinalNode): Promise<SpinalGraph<any>>;
    private _loadNewGraph;
    private _loadwithConnect;
    /** true when the profile can read an object holding the file, directly or through folders (audit 7.1.4.3) */
    private _canReadFile;
    /**
     * The graph nodes a file points to:
     * - directoryNode: its directory, written by the api-server when it lists the files of an object;
     * - node: its own node, in the format of documentation-service 1.6.3;
     * - spinalDocument: the document that version made from it.
     */
    private _getFileNodes;
    private _nodeIsBelongUserContext;
    /** the profile's contexts it may modify; all of them for the admin profile */
    private _getWritableContexts;
    isAdminProfile(profileId: string): Promise<boolean>;
    private _getProfileNode;
    private _getProfileContexts;
    checkMonitoringToken(req: Request, res: Response, next: NextFunction): void | Response<any, Record<string, any>>;
}
export { SpinalAPIMiddleware };
