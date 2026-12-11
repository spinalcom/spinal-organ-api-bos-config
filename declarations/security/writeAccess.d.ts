/**
 * Read or write access of the API request being served (audit 7.1.4.2).
 *
 * Every API request is classified once, here, from its method and route. During a write request
 * SpinalAPIMiddleware.load() requires write access on each object the route loads, so the routes
 * of spinal-organ-api-server need no change: creating, updating, moving, linking or deleting
 * always starts by loading the objects concerned.
 *
 * Refused by default: GET is a read; any other method is a write unless its route is listed in
 * READ_ONLY_ROUTES below (a POST that only reads, such as the *_multiple routes). A new route is
 * therefore a write until someone lists it here.
 */
export type AccessMode = "read" | "write";
/** routes with a method other than GET that only read: "METHOD /path/:param" */
export declare const READ_ONLY_ROUTES: string[];
export declare function getAccessMode(method: string, url: string): AccessMode;
/** serves the rest of the request with this access mode */
export declare function runWithAccess<T>(mode: AccessMode, callback: () => T): T;
/**
 * Access mode of the request being served. Outside any classified request (the context of the
 * request can be lost in a stream callback, such as an upload), it is a write: refused by default.
 */
export declare function currentAccessMode(): AccessMode;
