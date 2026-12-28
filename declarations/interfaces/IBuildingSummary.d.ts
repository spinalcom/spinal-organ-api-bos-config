export interface IBuildingIndicators {
    /** name of the control-point profile holding the endpoints */
    profileName: string;
    endpoints: {
        name: string;
        currentValue?: any;
        unit?: string;
    }[];
}
/** what a building portfolio platform (PAM) shows of this building */
export interface IBuildingSummary {
    name: string;
    /** empty when the digital twin does not have it */
    address: string;
    area: number;
    floors: number;
    indicators: IBuildingIndicators[];
    /** the interfaces allowed to use this API (CORS_ALLOWED_ORIGINS) */
    portalUrls: string[];
}
/** what the authentication platform may ask with a request it signs */
export type AuthPlatformOperation = "sync" | "login-config" | "building-summary" | "token-revocation";
