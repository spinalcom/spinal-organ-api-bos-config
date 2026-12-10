type GraphSecretPurpose = "platform-client-secret" | "legacy-signing-key";
export declare function encryptGraphSecret(secret: string, purpose: GraphSecretPurpose, aad: string): string;
export declare function decryptGraphSecret(encrypted: string, purpose: GraphSecretPurpose, aad: string): string;
export declare function encryptPlatformClientSecret(secret: string, url: string, clientId: string): string;
export declare function decryptPlatformClientSecret(encrypted: string, url: string, clientId: string): string;
export {};
