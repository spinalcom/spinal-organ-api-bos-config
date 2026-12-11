import { SpinalContext, SpinalNode } from "spinal-env-viewer-graph-service";
export interface IProfile extends IProfileAuth {
    name: string;
}
export interface IProfileAuth {
    appsIds?: string[];
    subAppsIds?: string[];
    apisIds?: string[];
    contextIds?: string[];
    /** contexts the profile may modify (create, update, move, link, delete); each one is also readable. None by default (audit 7.1.4.2) */
    writableContextIds?: string[];
}
export interface IProfileRes extends IProfileAuthRes {
    node: SpinalNode;
}
export interface IProfileAuthRes {
    contexts?: SpinalContext[];
    apps?: SpinalNode[];
    subApps?: SpinalNode[];
    apis?: SpinalNode[];
    adminApps?: SpinalNode[];
    writableContextIds?: string[];
}
export interface IProfileAuthEdit extends IProfileAuth {
    name?: string;
    unauthorizeAppsIds?: string[];
    unauthorizeSubAppsIds?: string[];
    unauthorizeApisIds?: string[];
    unauthorizeContextIds?: string[];
    /** contexts that stay readable but can no longer be modified */
    unauthorizeWriteContextIds?: string[];
}
