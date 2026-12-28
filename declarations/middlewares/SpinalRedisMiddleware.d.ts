import Redis = require("redis");
/** the fingerprint used as a key: Redis never holds a token as a key, and Auth can name one without sending it */
export declare function hashToken(token: string): string;
export default class SpinalRedisMiddleware {
    private static _instance;
    private _redisClient;
    private _isEnabled;
    private constructor();
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    isEnabled(): boolean;
    static getInstance(): SpinalRedisMiddleware;
    set(key: string, value: any, options?: Redis.SetOptions): Promise<string | {}>;
    get(key: string): Promise<any>;
    delete(key: string): Promise<number>;
    /**
     * Forgets revoked tokens at once, given their fingerprints (see hashToken). They are never read from
     * the cache again, even when a verification that was under way writes them after this call.
     */
    revoke(hashes: string[]): Promise<void>;
    exists(key: string): Promise<number>;
    flushCache(): Promise<string>;
}
export { SpinalRedisMiddleware };
