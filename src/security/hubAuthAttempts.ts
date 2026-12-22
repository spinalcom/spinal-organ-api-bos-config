/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 */

import express = require("express");
import { HTTP_CODES } from "../constant";

// Failed passwords on the hub account routes relayed without a session (counter-audit N14). Counted
// per caller and per account whose password is tried; in memory, so per process.
const DEFAULT_MAX_ATTEMPTS = 10;
const DEFAULT_LOCKOUT_MS = 15 * 60 * 1000;
const MAX_TRACKED_KEYS = 10_000;

/** the body field naming the account whose password each hub route checks */
const ACCOUNT_FIELDS: { [route: string]: string } = {
	"/api/user_id": "username",
	"/api/admin_id": "username",
	"/api/change_user_password": "username",
	"/api/delete_account": "userId",
	"/api/new_account": "adminId",
	"/api/change_user_password_by_admin": "adminId",
	"/api/delete_account_by_admin": "adminId",
	"/api/change_account_rights_by_admin": "adminId",
};

function positiveInteger(value: string | undefined, fallback: number): number {
	const parsed = Number(value);
	return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export class HubAuthAttempts {
	private readonly attempts = new Map<string, { count: number; since: number }>();
	private readonly maxAttempts = positiveInteger(process.env.HUB_AUTH_MAX_ATTEMPTS, DEFAULT_MAX_ATTEMPTS);
	private readonly lockoutMs = positiveInteger(process.env.HUB_AUTH_LOCKOUT_MS, DEFAULT_LOCKOUT_MS);

	/** counts the attempt before it is sent (parallel attempts are counted too); 429 once too many failed */
	public middleware = (req: express.Request, res: express.Response, next: express.NextFunction): void => {
		const now = Date.now();
		const key = this._key(req);
		let state = this.attempts.get(key);
		if (state && now - state.since >= this.lockoutMs) state = undefined;

		if (state && state.count >= this.maxAttempts) {
			res.set("Retry-After", String(Math.ceil((state.since + this.lockoutMs - now) / 1000)));
			res.status(HTTP_CODES.TOO_MANY_REQUESTS).send({ status: HTTP_CODES.TOO_MANY_REQUESTS, message: "Too many failed attempts, try again later" });
			return;
		}

		this.attempts.delete(key);
		if (this.attempts.size >= MAX_TRACKED_KEYS) this.attempts.delete(this.attempts.keys().next().value!);
		// the delay runs from the last attempt
		this.attempts.set(key, { count: (state?.count || 0) + 1, since: now });
		next();
	};

	/** the hub accepted the password: the failures of this caller on this account are forgotten */
	public registerSuccess(req: express.Request): void {
		this.attempts.delete(this._key(req));
	}

	private _key(req: express.Request): string {
		const field = ACCOUNT_FIELDS[req.path.toLowerCase().replace(/\/+$/, "")];
		const account = field ? req.body?.[field] : undefined;
		return JSON.stringify([req.ip, field, String(account ?? "").trim().toLowerCase()]);
	}
}

/** the hub answers -1, or an HTTP error, when it refuses a command */
export function isHubCommandAccepted(status: number | undefined, body: Buffer | string): boolean {
	return (status || 500) < 400 && parseInt(body.toString()) !== -1;
}
