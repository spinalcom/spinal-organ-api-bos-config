/*
 * Copyright 2026 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 */

import express = require("express");
import { SpinalGraphService, SpinalNode } from "spinal-env-viewer-graph-service";
import { SECURITY_MESSAGES } from "../constant";
import { AuthError } from "./AuthError";
import type { AccessMode } from "./writeAccess";

/** what the guard needs from SpinalAPIMiddleware */
export interface IGraphAccess {
	isAdminProfile(profileId: string): Promise<boolean>;
	hasWritableContext(profileId: string): Promise<boolean>;
	canAccessNode(node: SpinalNode, profileId: string, mode: AccessMode): Promise<boolean>;
	findContexts(nameOrId: string): Promise<SpinalNode[]>;
}

/** routes acting on the whole platform, not on an object of the graph: for the administrator only */
const ADMIN_ONLY_ROUTES: { methods: string[]; path: RegExp }[] = [
	{ methods: ["POST"], path: /^\/api\/v1\/snapshot\/nodes\/?$/i },
	{ methods: ["PUT", "POST", "DELETE"], path: /^\/api\/v1\/analysis\/organs\//i },
];

/** body fields in which spinal-organ-api-server accepts the name or the static id of a context */
const CONTEXT_FIELDS = new Set(["context", "workflow"]);

interface IReferences {
	strings: Set<string>;
	contexts: Set<string>;
}

function collect(value: unknown, references: IReferences, isContext = false): void {
	const pending: { value: unknown; isContext: boolean }[] = [{ value, isContext }];
	while (pending.length) {
		const current = pending.pop()!;
		if (typeof current.value === "string") {
			references.strings.add(current.value);
			if (current.isContext) references.contexts.add(current.value);
		} else if (Array.isArray(current.value)) {
			for (const item of current.value) pending.push({ value: item, isContext: current.isContext });
		} else if (current.value && typeof current.value === "object") {
			for (const [key, item] of Object.entries(current.value)) pending.push({ value: item, isContext: CONTEXT_FIELDS.has(key) });
		}
	}
}

function decodeSegment(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch (_error) {
		return segment;
	}
}

/**
 * Checks, before the routes of spinal-organ-api-server, what they do not check themselves.
 * SpinalAPIMiddleware.load controls the objects given by dynamic id, but some routes find a node by
 * its static id, or a context by its name, straight in SpinalGraphService (counter-audit N5, N8):
 * every such reference of the request must be one the profile may read, or modify in a write request.
 * A profile that may modify no context sends no write request at all: creating a context goes
 * through no object to check.
 */
export async function assertRequestAccess(req: express.Request, profileId: string, mode: AccessMode, access: IGraphAccess): Promise<void> {
	if (await access.isAdminProfile(profileId)) return;
	const refuse = () => new AuthError(SECURITY_MESSAGES.UNAUTHORIZED);

	const path = (req.originalUrl || req.url || "").split("?")[0];
	if (ADMIN_ONLY_ROUTES.some((route) => route.methods.includes(req.method) && route.path.test(path))) throw refuse();
	if (mode === "write" && !(await access.hasWritableContext(profileId))) throw refuse();

	const references: IReferences = { strings: new Set(), contexts: new Set() };
	for (const segment of path.split("/")) references.strings.add(decodeSegment(segment));
	collect(req.query, references);
	collect(req.body, references);

	const nodes = new Set<SpinalNode>();
	for (const value of references.strings) {
		const node = SpinalGraphService.getRealNode(value);
		if (node) nodes.add(node);
	}
	for (const value of references.contexts) {
		// a number is a dynamic id, checked by SpinalAPIMiddleware.load
		if (value.trim() !== "" && !Number.isNaN(Number(value))) continue;
		for (const context of await access.findContexts(value)) nodes.add(context);
	}
	for (const node of nodes) {
		if (!(await access.canAccessNode(node, profileId, mode))) throw refuse();
	}
}
