"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.keepRunningAfterRejections = keepRunningAfterRejections;
/**
 * Since node 15 a promise rejected without a handler exits the process: one route that fails after
 * its answer would stop the API for everybody. Same rule as the standalone spinal-organ-api-server.
 */
function keepRunningAfterRejections() {
    process.on("unhandledRejection", (reason) => {
        console.error("[api-bos] unhandled promise rejection, the API keeps running:", reason);
    });
}
//# sourceMappingURL=keepRunning.js.map