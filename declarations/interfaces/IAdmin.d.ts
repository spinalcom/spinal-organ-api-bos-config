export interface IAdmin {
    name: string;
    urlAdmin: string;
    clientId: string;
    clientSecret: string;
}
export interface IBosInfo {
    name: string;
    url: string;
    address?: string;
    statusPlatform?: "online" | "fail" | 'stop';
}
export interface IBosCredential {
    id: string;
    type: string;
    name: string;
    statusPlatform: string;
    address: string;
    tokenBosToAdmin: string;
    pamName?: string;
    idPlateform?: string;
    urlAdmin?: string;
    clientId?: string;
    hasClientSecret?: boolean;
}
export interface IAdminCredential {
    idPlatformOfAdmin: string;
}
export interface IAdminUserProfile {
    userProfileId: string;
    label: string;
}
export interface IAdminAppProfile {
    appProfileId: string;
    label: string;
}
export interface IAdminOrgan {
    label: string;
    type: string;
}
export interface IJsonData {
    userProfileList?: IAdminUserProfile[];
    appProfileList?: IAdminAppProfile[];
    organList?: IAdminOrgan[];
    appList?: any[];
}
export interface IUserCredential {
    userName: string;
    password: string;
}
export interface IAppCredential {
    clientId: string;
    clientSecret: string;
}
export interface IOAuth2Credential {
    client_id: string;
    client_secret: string;
    [key: string]: string;
}
