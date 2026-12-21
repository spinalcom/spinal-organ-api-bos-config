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
exports.ADMIN_USERNAME_FILE = exports.ADMIN_INITIAL_PASSWORD_FILE = void 0;
exports.generateInitialAdminPassword = generateInitialAdminPassword;
exports.generateAdminUserName = generateAdminUserName;
exports.writeAdminUserName = writeAdminUserName;
exports.writeInitialAdminPassword = writeInitialAdminPassword;
exports.removeInitialAdminPassword = removeInitialAdminPassword;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const crypto_1 = require("crypto");
const constant_1 = require("../constant");
const PASSWORD_LENGTH = 20;
const LOWERCASE = "abcdefghijkmnopqrstuvwxyz";
const UPPERCASE = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%&*+-=?";
const ALL_CHARACTERS = LOWERCASE + UPPERCASE + DIGITS + SYMBOLS;
const USERNAME_SUFFIX_LENGTH = 6;
const USERNAME_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
exports.ADMIN_INITIAL_PASSWORD_FILE = path.resolve(__dirname, "../../.admin-initial-password");
/** name of the administrator, kept after the password change (unlike the initial password file) */
exports.ADMIN_USERNAME_FILE = path.resolve(__dirname, "../../.admin-username");
function randomCharacter(alphabet) {
    return alphabet[(0, crypto_1.randomInt)(alphabet.length)];
}
function shuffle(characters) {
    for (let index = characters.length - 1; index > 0; index--) {
        const target = (0, crypto_1.randomInt)(index + 1);
        [characters[index], characters[target]] = [characters[target], characters[index]];
    }
    return characters.join("");
}
function generateInitialAdminPassword() {
    const password = [randomCharacter(LOWERCASE), randomCharacter(UPPERCASE), randomCharacter(DIGITS), randomCharacter(SYMBOLS)];
    while (password.length < PASSWORD_LENGTH)
        password.push(randomCharacter(ALL_CHARACTERS));
    return shuffle(password);
}
/** a name that is not guessable from the product: admin-xxxxxx */
function generateAdminUserName() {
    let suffix = "";
    while (suffix.length < USERNAME_SUFFIX_LENGTH)
        suffix += randomCharacter(USERNAME_ALPHABET);
    return `${constant_1.ADMIN_USERNAME_PREFIX}-${suffix}`;
}
/** writes the administrator name(s), one per line, readable by the owner only */
function writeAdminUserName(userNames, filePath = exports.ADMIN_USERNAME_FILE) {
    const names = (Array.isArray(userNames) ? userNames : [userNames]).filter(Boolean);
    fs.writeFileSync(filePath, names.join("\n") + "\n", { mode: 0o600 });
    fs.chmodSync(filePath, 0o600);
}
function writeInitialAdminPassword(userName, password, filePath = exports.ADMIN_INITIAL_PASSWORD_FILE) {
    fs.writeFileSync(filePath, JSON.stringify({ userName, password }), { mode: 0o600 });
    fs.chmodSync(filePath, 0o600);
}
function removeInitialAdminPassword(filePath = exports.ADMIN_INITIAL_PASSWORD_FILE) {
    fs.rmSync(filePath, { force: true });
}
//# sourceMappingURL=initialAdminPassword.js.map