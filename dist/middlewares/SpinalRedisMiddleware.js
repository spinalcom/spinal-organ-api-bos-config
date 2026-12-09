"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.SpinalRedisMiddleware = void 0;
const Redis = __importStar(require("redis"));
class SpinalRedisMiddleware {
    static _instance;
    _redisClient;
    _isEnabled = process.env.ENABLE_REDIS_CACHE == "1";
    constructor() {
        console.log(`SpinalRedisMiddleware initialized. Caching is ${this.isEnabled() ? "enabled" : "disabled"}.`);
        if (this.isEnabled()) {
            const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";
            this._redisClient = Redis.createClient({ url: redisUrl });
        }
    }
    async connect() {
        if (!this.isEnabled() || !this._redisClient)
            return;
        try {
            if (!this._redisClient?.isOpen)
                await this._redisClient.connect();
        }
        catch (error) {
            //console.error("Failed to connect to Redis:", error);
        }
    }
    async disconnect() {
        if (!this.isEnabled() || !this._redisClient)
            return;
        try {
            if (this._redisClient?.isOpen)
                await this._redisClient.close();
        }
        catch (error) {
            // console.error("Failed to disconnect from Redis:", error);
        }
    }
    isEnabled() {
        return this._isEnabled;
    }
    static getInstance() {
        if (!this._instance)
            this._instance = new SpinalRedisMiddleware();
        return this._instance;
    }
    async set(key, value, options = { expiration: { type: "EX", value: 3600 } }) {
        if (!this.isEnabled())
            return;
        await this.connect(); // Ensure connection before setting value
        const redisValue = { value };
        return this._redisClient?.set(key, JSON.stringify(redisValue), options);
    }
    async get(key) {
        if (!this.isEnabled())
            return;
        await this.connect(); // Ensure connection before getting value
        const data = await this._redisClient?.get(key);
        const parsedData = data ? JSON.parse(data) : null;
        // this.disconnect(); // Disconnect after getting value
        return parsedData ? parsedData.value : null;
    }
    async delete(key) {
        if (!this.isEnabled())
            return;
        await this.connect(); // Ensure connection before deleting value
        return this._redisClient?.del(key);
    }
    async exists(key) {
        if (!this.isEnabled())
            return;
        await this.connect(); // Ensure connection before checking existence
        return this._redisClient?.exists(key);
    }
    async flushCache() {
        if (!this.isEnabled())
            return;
        await this.connect(); // Ensure connection before flushing cache
        return this._redisClient?.flushAll();
    }
}
exports.default = SpinalRedisMiddleware;
exports.SpinalRedisMiddleware = SpinalRedisMiddleware;
//# sourceMappingURL=SpinalRedisMiddleware.js.map