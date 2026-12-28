"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.READ_ONLY_ROUTES = void 0;
exports.getAccessMode = getAccessMode;
exports.runWithAccess = runWithAccess;
exports.currentAccessMode = currentAccessMode;
const async_hooks_1 = require("async_hooks");
const requestAccess = new async_hooks_1.AsyncLocalStorage();
/** routes with a method other than GET that only read: "METHOD /path/:param" */
exports.READ_ONLY_ROUTES = [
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
function toRegExp(route) {
    const path = route.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/:[A-Za-z0-9_]+/g, "[^/]+");
    return new RegExp(`^${path}/?$`);
}
const readOnlyRoutes = exports.READ_ONLY_ROUTES.map((entry) => {
    const [method, route] = entry.split(" ");
    return { method, regExp: toRegExp(route) };
});
function getAccessMode(method, url) {
    const verb = (method || "").toUpperCase();
    if (verb === "GET" || verb === "HEAD" || verb === "OPTIONS")
        return "read";
    const path = (url || "").split("?")[0];
    return readOnlyRoutes.some((route) => route.method === verb && route.regExp.test(path)) ? "read" : "write";
}
/** serves the rest of the request with this access mode */
function runWithAccess(mode, callback) {
    return requestAccess.run(mode, callback);
}
/**
 * Access mode of the request being served. Outside any classified request (the context of the
 * request can be lost in a stream callback, such as an upload), it is a write: refused by default.
 */
function currentAccessMode() {
    return requestAccess.getStore() || "write";
}
//# sourceMappingURL=writeAccess.js.map