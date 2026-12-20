"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseDuration = parseDuration;
function parseDuration(value, fallback) {
    if (value === undefined || value.trim() === '')
        return fallback;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
        console.warn(`[config] invalid duration "${value}", falling back to ${fallback}`);
        return fallback;
    }
    return parsed;
}
//# sourceMappingURL=parseTime.js.map