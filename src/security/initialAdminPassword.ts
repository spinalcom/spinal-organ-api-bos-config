import * as fs from "fs";
import * as path from "path";
import { randomInt } from "crypto";
import { ADMIN_USERNAME_PREFIX } from "../constant";

const PASSWORD_LENGTH = 20;
const LOWERCASE = "abcdefghijkmnopqrstuvwxyz";
const UPPERCASE = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%&*+-=?";
const ALL_CHARACTERS = LOWERCASE + UPPERCASE + DIGITS + SYMBOLS;

const USERNAME_SUFFIX_LENGTH = 6;
const USERNAME_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";

export const ADMIN_INITIAL_PASSWORD_FILE = path.resolve(__dirname, "../../.admin-initial-password");
/** name of the administrator, kept after the password change (unlike the initial password file) */
export const ADMIN_USERNAME_FILE = path.resolve(__dirname, "../../.admin-username");

function randomCharacter(alphabet: string): string {
	return alphabet[randomInt(alphabet.length)];
}

function shuffle(characters: string[]): string {
	for (let index = characters.length - 1; index > 0; index--) {
		const target = randomInt(index + 1);
		[characters[index], characters[target]] = [characters[target], characters[index]];
	}
	return characters.join("");
}

export function generateInitialAdminPassword(): string {
	const password = [randomCharacter(LOWERCASE), randomCharacter(UPPERCASE), randomCharacter(DIGITS), randomCharacter(SYMBOLS)];
	while (password.length < PASSWORD_LENGTH) password.push(randomCharacter(ALL_CHARACTERS));
	return shuffle(password);
}

/** a name that is not guessable from the product: admin-xxxxxx */
export function generateAdminUserName(): string {
	let suffix = "";
	while (suffix.length < USERNAME_SUFFIX_LENGTH) suffix += randomCharacter(USERNAME_ALPHABET);
	return `${ADMIN_USERNAME_PREFIX}-${suffix}`;
}

/** writes the administrator name(s), one per line, readable by the owner only */
export function writeAdminUserName(userNames: string | string[], filePath = ADMIN_USERNAME_FILE): void {
	const names = (Array.isArray(userNames) ? userNames : [userNames]).filter(Boolean);
	fs.writeFileSync(filePath, names.join("\n") + "\n", { mode: 0o600 });
	fs.chmodSync(filePath, 0o600);
}

export function writeInitialAdminPassword(userName: string, password: string, filePath = ADMIN_INITIAL_PASSWORD_FILE): void {
	fs.writeFileSync(filePath, JSON.stringify({ userName, password }), { mode: 0o600 });
	fs.chmodSync(filePath, 0o600);
}

export function removeInitialAdminPassword(filePath = ADMIN_INITIAL_PASSWORD_FILE): void {
	fs.rmSync(filePath, { force: true });
}
