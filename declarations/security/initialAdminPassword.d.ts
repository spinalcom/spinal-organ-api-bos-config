export declare const ADMIN_INITIAL_PASSWORD_FILE: string;
export declare function generateInitialAdminPassword(): string;
export declare function writeInitialAdminPassword(password: string, filePath?: string): void;
export declare function removeInitialAdminPassword(filePath?: string): void;
