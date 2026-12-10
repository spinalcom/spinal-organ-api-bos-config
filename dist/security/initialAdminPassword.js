"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ADMIN_INITIAL_PASSWORD_FILE = void 0;
exports.generateInitialAdminPassword = generateInitialAdminPassword;
exports.writeInitialAdminPassword = writeInitialAdminPassword;
exports.removeInitialAdminPassword = removeInitialAdminPassword;
const fs = require("fs");
const path = require("path");
const crypto_1 = require("crypto");
const constant_1 = require("../constant");
const PASSWORD_LENGTH = 20;
const LOWERCASE = "abcdefghijkmnopqrstuvwxyz";
const UPPERCASE = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%&*+-=?";
const ALL_CHARACTERS = LOWERCASE + UPPERCASE + DIGITS + SYMBOLS;
exports.ADMIN_INITIAL_PASSWORD_FILE = path.resolve(__dirname, "../../.admin-initial-password");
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
function writeInitialAdminPassword(password, filePath = exports.ADMIN_INITIAL_PASSWORD_FILE) {
    fs.writeFileSync(filePath, JSON.stringify({ userName: constant_1.ADMIN_USERNAME, password }), { mode: 0o600 });
    fs.chmodSync(filePath, 0o600);
}
function removeInitialAdminPassword(filePath = exports.ADMIN_INITIAL_PASSWORD_FILE) {
    fs.rmSync(filePath, { force: true });
}
//# sourceMappingURL=initialAdminPassword.js.map