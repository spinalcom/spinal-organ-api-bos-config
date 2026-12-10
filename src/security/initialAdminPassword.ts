import * as fs from "fs";
import * as path from "path";
import { randomInt } from "crypto";
import { ADMIN_USERNAME } from "../constant";

const PASSWORD_LENGTH = 20;
const LOWERCASE = "abcdefghijkmnopqrstuvwxyz";
const UPPERCASE = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%&*+-=?";
const ALL_CHARACTERS = LOWERCASE + UPPERCASE + DIGITS + SYMBOLS;

export const ADMIN_INITIAL_PASSWORD_FILE = path.resolve(__dirname, "../../.admin-initial-password");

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

export function writeInitialAdminPassword(password: string, filePath = ADMIN_INITIAL_PASSWORD_FILE): void {
	fs.writeFileSync(filePath, JSON.stringify({ userName: ADMIN_USERNAME, password }), { mode: 0o600 });
	fs.chmodSync(filePath, 0o600);
}

export function removeInitialAdminPassword(filePath = ADMIN_INITIAL_PASSWORD_FILE): void {
	fs.rmSync(filePath, { force: true });
}
