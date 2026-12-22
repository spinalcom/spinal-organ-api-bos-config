import express = require("express");
export declare class HubAuthAttempts {
    private readonly attempts;
    private readonly maxAttempts;
    private readonly lockoutMs;
    /** counts the attempt before it is sent (parallel attempts are counted too); 429 once too many failed */
    middleware: (req: express.Request, res: express.Response, next: express.NextFunction) => void;
    /** the hub accepted the password: the failures of this caller on this account are forgotten */
    registerSuccess(req: express.Request): void;
    private _key;
}
/** the hub answers -1, or an HTTP error, when it refuses a command */
export declare function isHubCommandAccepted(status: number | undefined, body: Buffer | string): boolean;
