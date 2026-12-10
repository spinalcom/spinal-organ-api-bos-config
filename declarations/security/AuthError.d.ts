export declare class AuthError extends Error {
    code: number;
    constructor(message: string);
}
export declare class PasswordChangeRequiredError extends AuthError {
    code: number;
}
export declare class OtherError extends Error {
    code: number;
    constructor(code: number, message: string);
}
