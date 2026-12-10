export declare function readBosKey(name: "BOS_TOKEN_SECRET" | "BOS_AUTH_SECRET_KEY"): Buffer;
export declare function deriveBosKey(purpose: "jwt-signing" | "platform-client-secret" | "legacy-signing-key"): Buffer;
export declare function provisionBosTokenSecret(envPath: string, canGenerate: () => Promise<boolean>): Promise<void>;
