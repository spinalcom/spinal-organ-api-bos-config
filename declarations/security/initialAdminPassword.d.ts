export declare const ADMIN_INITIAL_PASSWORD_FILE: string;
/** name of the administrator, kept after the password change (unlike the initial password file) */
export declare const ADMIN_USERNAME_FILE: string;
export declare function generateInitialAdminPassword(): string;
/** a name that is not guessable from the product: admin-xxxxxx */
export declare function generateAdminUserName(): string;
/** writes the administrator name(s), one per line, readable by the owner only */
export declare function writeAdminUserName(userNames: string | string[], filePath?: string): void;
export declare function writeInitialAdminPassword(userName: string, password: string, filePath?: string): void;
export declare function removeInitialAdminPassword(filePath?: string): void;
