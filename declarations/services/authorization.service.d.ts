import { SpinalContext, SpinalNode } from "spinal-env-viewer-graph-service";
import { TAppSearch } from "../utils/findNodeBySearchKey";
export default class AuthorizationService {
    private static instance;
    private constructor();
    static getInstance(): AuthorizationService;
    authorizeProfileToAccessContext(profile: SpinalNode, digitalTwinId: string, contextIds: string | string[]): Promise<SpinalContext[]>;
    authorizeProfileToAccessApps(profile: SpinalNode, appIds: string | string[]): Promise<SpinalNode[]>;
    authorizeProfileToAccessSubApps(profile: SpinalNode, appNodes: SpinalNode[], subAppIds: string | string[]): Promise<SpinalNode[]>;
    authorizeProfileToAccessAdminApps(profile: SpinalNode, appIds: string | string[]): Promise<SpinalNode[]>;
    authorizeProfileToAccessApis(profile: SpinalNode, apiIds: string | string[]): Promise<SpinalNode[]>;
    getAuthorizedContexts(profile: SpinalNode, digitalTwinId: string): Promise<SpinalContext[]>;
    getAuthorizedApps(profile: SpinalNode): Promise<SpinalNode[]>;
    getAuthorizedSubApps(profile: SpinalNode): Promise<SpinalNode[]>;
    getAuthorizedAdminApps(profile: SpinalNode): Promise<SpinalNode[]>;
    getAuthorizedApis(profile: SpinalNode): Promise<SpinalNode[]>;
    getAuthorizedDigitalTwinNode(profile: SpinalNode, digitalTwinId?: string, createIfNotExist?: boolean): Promise<SpinalNode<any>>;
    unauthorizeProfileToAccessContext(profile: SpinalNode, digitalTwinId: string, contextIds: string | string[]): Promise<SpinalContext[]>;
    unauthorizeProfileToAccessApps(profile: SpinalNode, appIds: string | string[]): Promise<SpinalNode[]>;
    unauthorizeProfileToAccessSubApps(profile: SpinalNode, subAppIds: string | string[]): Promise<SpinalNode[]>;
    unauthorizeProfileToAccessApis(profile: SpinalNode, apiIds: string | string[]): Promise<SpinalNode[]>;
    profileHasAccessToContext(profile: SpinalNode, digitalTwinId: string, contextId: string): Promise<SpinalNode | undefined>;
    profileHasAccessToApp(searchKeys: TAppSearch, profile: SpinalNode, appNameId: string): Promise<SpinalNode | undefined>;
    /**
     * The admin app, when the profile was given access to it.
     *
     * Unlike profileHasAccessToApp, only the admin apps count : the app is
     * first found among the admin apps of the BOS, then looked for (by its id)
     * in the admin apps of the profile. A building app or a sub app that has
     * the name of an admin app, or its type, gives no access.
     */
    profileHasAccessToAdminApp(searchKeys: TAppSearch, profile: SpinalNode, appNameId: string): Promise<SpinalNode | undefined>;
    profileHasAccessToSubApp(searchKeys: TAppSearch, profile: SpinalNode, appId: string, subAppId: string): Promise<SpinalNode | undefined>;
    profileHasAccessToApi(profile: SpinalNode, apiId: string): Promise<SpinalNode | undefined>;
    private _createNodeReference;
    private _addRefToNode;
    /**
     * Lets the profile modify the objects of these contexts. Writing implies reading: the contexts
     * are also made readable. The ids are kept on the profile's digital twin node as one JSON string.
     */
    authorizeProfileToWriteContext(profile: SpinalNode, digitalTwinId: string, contextIds: string | string[]): Promise<SpinalContext[]>;
    /** the contexts stay readable, they can no longer be modified */
    unauthorizeProfileToWriteContext(profile: SpinalNode, digitalTwinId: string, contextIds: string | string[]): Promise<string[]>;
    /** ids of the contexts the profile may modify; the admin profile may modify all of them */
    getWritableContextIds(profile: SpinalNode, digitalTwinId?: string): Promise<string[]>;
    private _readWritableContextIds;
    private _writeWritableContextIds;
    private _removeWritableContextIds;
    private _getRealNode;
    private _getActualDigitalTwinId;
}
declare const authorizationInstance: AuthorizationService;
export { authorizationInstance, AuthorizationService };
