import Redis = require("redis");
import { createHash } from "crypto";

const CACHE_TTL_SECONDS = 3600;
// longer than the cache: a verification under way during the revocation may still cache the token
const REVOKED_TTL_SECONDS = 2 * CACHE_TTL_SECONDS;

/** the fingerprint used as a key: Redis never holds a token as a key, and Auth can name one without sending it */
export function hashToken(token: string): string {
	return createHash("sha256").update(token).digest("hex");
}

const cacheKey = (hash: string) => `bos-token:${hash}`;
const revokedKey = (hash: string) => `bos-token-revoked:${hash}`;

export default class SpinalRedisMiddleware {
	private static _instance: SpinalRedisMiddleware;
	private _redisClient: Redis.RedisClientType | undefined;
	private _isEnabled: boolean = process.env.ENABLE_REDIS_CACHE == "1";

	private constructor() {
		console.log(`SpinalRedisMiddleware initialized. Caching is ${this.isEnabled() ? "enabled" : "disabled"}.`);
		if (this.isEnabled()) {
			const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";
			this._redisClient = Redis.createClient({ url: redisUrl });
		}
	}

	public async connect() {
		if (!this.isEnabled() || !this._redisClient) return;

		try {
			if (!this._redisClient?.isOpen) await this._redisClient.connect();
		} catch (error) {
			//console.error("Failed to connect to Redis:", error);
		}
	}

	public async disconnect() {
		if (!this.isEnabled() || !this._redisClient) return;
		try {
			if (this._redisClient?.isOpen) await this._redisClient.close();
		} catch (error) {
			// console.error("Failed to disconnect from Redis:", error);
		}
	}

	public isEnabled(): boolean {
		return this._isEnabled;
	}

	public static getInstance(): SpinalRedisMiddleware {
		if (!this._instance) this._instance = new SpinalRedisMiddleware();
		return this._instance;
	}

	public async set(key: string, value: any, options: Redis.SetOptions = { expiration: { type: "EX", value: CACHE_TTL_SECONDS } }) {
		if (!this.isEnabled()) return;

		await this.connect(); // Ensure connection before setting value
		const redisValue = { value };
		return this._redisClient?.set(cacheKey(hashToken(key)), JSON.stringify(redisValue), options);
	}

	public async get(key: string) {
		if (!this.isEnabled()) return;

		await this.connect(); // Ensure connection before getting value
		const hash = hashToken(key);
		const [revoked, data] = (await this._redisClient?.mGet([revokedKey(hash), cacheKey(hash)])) || [];
		if (revoked) return null; // whatever was cached since

		const parsedData: { value: any } | null = data ? JSON.parse(data as string) : null;
		// this.disconnect(); // Disconnect after getting value
		return parsedData ? parsedData.value : null;
	}

	public async delete(key: string) {
		if (!this.isEnabled()) return;

		await this.connect(); // Ensure connection before deleting value
		return this._redisClient?.del(cacheKey(hashToken(key)));
	}

	/**
	 * Forgets revoked tokens at once, given their fingerprints (see hashToken). They are never read from
	 * the cache again, even when a verification that was under way writes them after this call.
	 */
	public async revoke(hashes: string[]): Promise<void> {
		if (!this.isEnabled() || hashes.length === 0) return;

		await this.connect();
		await Promise.all(hashes.map((hash) => this._redisClient?.set(revokedKey(hash), "1", { expiration: { type: "EX", value: REVOKED_TTL_SECONDS } })));
		await this._redisClient?.del(hashes.map(cacheKey));
	}

	public async exists(key: string) {
		if (!this.isEnabled()) return;

		await this.connect(); // Ensure connection before checking existence
		return this._redisClient?.exists(cacheKey(hashToken(key)));
	}

	public async flushCache() {
		if (!this.isEnabled()) return;

		await this.connect(); // Ensure connection before flushing cache
		return this._redisClient?.flushAll();
	}
}

export { SpinalRedisMiddleware };
