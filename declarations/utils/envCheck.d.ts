export interface EnvCheckResult {
    errors: string[];
    warnings: string[];
}
export declare function checkBosEnv(env?: NodeJS.ProcessEnv): EnvCheckResult;
export declare function assertBosEnv(env?: NodeJS.ProcessEnv): void;
