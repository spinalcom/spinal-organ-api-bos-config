/*
 * Copyright 2022 SpinalCom - www.spinalcom.com
 *
 * This file is part of SpinalCore.
 *
 * Please read all of the following terms and conditions
 * of the Free Software license Agreement ("Agreement")
 * carefully.
 *
 * This Agreement is a legally binding contract between
 * the Licensee (as defined below) and SpinalCom that
 * sets forth the terms and conditions that govern your
 * use of the Program. By installing and/or using the
 * Program, you agree to abide by all the terms and
 * conditions stated or referenced herein.
 *
 * If you do not agree to abide by these terms and
 * conditions, do not demonstrate your acceptance and do
 * not install or use the Program.
 * You should have received a copy of the license along
 * with this file. If not, see
 * <http://resources.spinalcom.com/licenses.pdf>.
 */


import { AsyncLocalStorage } from "async_hooks";

/**
 * Read or write access of the API request being served (audit 7.1.4.2).
 *
 * Every API request is classified once, here, from its method and route. During a write request
 * SpinalAPIMiddleware.load() requires write access on each object the route loads, so the routes
 * of spinal-organ-api-server need no change: creating, updating, moving, linking or deleting
 * always starts by loading the objects concerned.
 *
 * Refused by default: GET is a read; any other method is a write unless its route is listed in
 * READ_ONLY_ROUTES below (a POST that only reads, such as the *_multiple routes). A new route is
 * therefore a write until someone lists it here.
 */
export type AccessMode = "read" | "write";

const requestAccess = new AsyncLocalStorage<AccessMode>();

/** routes with a method other than GET that only read: "METHOD /path/:param" */
export const READ_ONLY_ROUTES: string[] = [
	"POST /api/v1/BIM/getBimObjectsInfo",
	"POST /api/v1/building/inventory",
	"POST /api/v1/context/:id/node/children_multiple",
	"POST /api/v1/context/:id/node/parents_multiple",
	"POST /api/v1/context/:idContext/node/:idNode/children",
	"POST /api/v1/context/:idContext/node/:idNode/parents",
	"POST /api/v1/endpoint/read_multiple",
	"POST /api/v1/endpoint/timeSeries/readCurrentDay_multiple",
	"POST /api/v1/endpoint/timeSeries/readCurrentMonth_multiple",
	"POST /api/v1/endpoint/timeSeries/readCurrentWeek_multiple",
	"POST /api/v1/endpoint/timeSeries/readCurrentYear_multiple",
	"POST /api/v1/endpoint/timeSeries/readFromLast24H_multiple",
	"POST /api/v1/endpoint/timeSeries/read_multiple/:begin/:end",
	"POST /api/v1/equipment/get_position_multiple",
	"POST /api/v1/equipment/read_static_details_multiple",
	"POST /api/v1/event/read_multiple",
	"POST /api/v1/find_node_in_context",
	"POST /api/v1/find_node_in_context_by_date",
	"POST /api/v1/floor/:id/inventory",
	"POST /api/v1/geographicContext/viewInfo",
	"POST /api/v1/geographicContext/viewInfo2",
	"POST /api/v1/node/:id/children",
	"POST /api/v1/node/:id/parents",
	"POST /api/v1/node/:id/download_file",
	"POST /api/v1/node/attribute_list_multiple",
	"POST /api/v1/node/categoriesByName/read_multiple",
	"POST /api/v1/node/categoryByName/:categoryName/read_multiple",
	"POST /api/v1/node/children_multiple",
	"POST /api/v1/node/control_endpoint_list_multiple",
	"POST /api/v1/node/endpoint_list_multiple",
	"POST /api/v1/node/event_list_multiple",
	"POST /api/v1/node/parents_multiple",
	"POST /api/v1/node/read_control_endpoint",
	"POST /api/v1/node/read_multiple",
	"POST /api/v1/node/ticket_list_multiple",
	"POST /api/v1/room/:id/event_list",
	"POST /api/v1/room/:id/inventory",
	"POST /api/v1/room/equipment_list_multiple",
	"POST /api/v1/room/get_position_multiple",
	"POST /api/v1/room/inventory_multiple",
	"POST /api/v1/room/read_details_multiple",
	"POST /api/v1/room/read_static_details_multiple",
	"POST /api/v1/room/reference_object_list_multiple",
	"POST /api/v1/ticket/:ticketDynamicId/event_list",
	"POST /api/v1/ticket/find_entity_multiple",
	"POST /api/v1/ticket/read_details_multiple",
	"POST /api/v1/user/multiple",
	"POST /api/v2/equipment/search",
	"POST /api/v2/node/children/search",
	"POST /api/v2/room/search",
];

function toRegExp(route: string): RegExp {
	const path = route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:[A-Za-z0-9_]+/g, "[^/]+");
	return new RegExp(`^${path}/?$`);
}

const readOnlyRoutes = READ_ONLY_ROUTES.map((entry) => {
	const [method, route] = entry.split(" ");
	return { method, regExp: toRegExp(route) };
});

export function getAccessMode(method: string, url: string): AccessMode {
	const verb = (method || "").toUpperCase();
	if (verb === "GET" || verb === "HEAD" || verb === "OPTIONS") return "read";
	const path = (url || "").split("?")[0];
	return readOnlyRoutes.some((route) => route.method === verb && route.regExp.test(path)) ? "read" : "write";
}

/** serves the rest of the request with this access mode */
export function runWithAccess<T>(mode: AccessMode, callback: () => T): T {
	return requestAccess.run(mode, callback);
}

/**
 * Access mode of the request being served. Outside any classified request (the context of the
 * request can be lost in a stream callback, such as an upload), it is a write: refused by default.
 */
export function currentAccessMode(): AccessMode {
	return requestAccess.getStore() || "write";
}
