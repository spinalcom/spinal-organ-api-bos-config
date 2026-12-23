"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.BuildingSummaryService = void 0;
const spinal_env_viewer_plugin_documentation_service_1 = require("spinal-env-viewer-plugin-documentation-service");
const getControlEndpointsInfo_1 = require("spinal-organ-api-server/build/utilities/getControlEndpointsInfo");
const constant_1 = require("../constant");
const SpinalAPIMiddleware_1 = __importDefault(require("../middlewares/SpinalAPIMiddleware"));
const AuthError_1 = require("../security/AuthError");
const session_1 = require("../security/session");
// value given to the building attributes until someone fills them in (setBuildingInformationAttributes)
const NOT_CONFIGURED = "To configure";
class BuildingSummaryService {
    static instance;
    constructor() { }
    static getInstance() {
        if (!this.instance)
            this.instance = new BuildingSummaryService();
        return this.instance;
    }
    /** Reads the first building of the digital twin, the one of /building/read and /floor/list. */
    async getSummary() {
        const building = await this._getBuilding();
        if (!building)
            throw new AuthError_1.OtherError(constant_1.HTTP_CODES.NOT_FOUND, "No building found in the digital twin");
        const [floors, spatial, information, indicators] = await Promise.all([
            building.getChildren("hasGeographicFloor"),
            this._getAttributes(building, "Spatial"),
            this._getAttributes(building, "Spinal Building Information"),
            this._getIndicators(building),
        ]);
        return {
            name: building.getName().get(),
            address: this._formatAddress(information.Adresse, information.Ville),
            area: Number(spatial.area) || 0,
            floors: floors.length,
            indicators,
            portalUrls: (0, session_1.allowedBrowserOrigins)(),
        };
    }
    async _getBuilding() {
        const graph = await SpinalAPIMiddleware_1.default.getInstance().getGraph();
        const contexts = await graph.getChildren("hasContext");
        const geographicContext = contexts.find((context) => context.getType().get() === "geographicContext");
        const buildings = (await geographicContext?.getChildren("hasGeographicBuilding")) || [];
        return buildings[0];
    }
    /** the attributes of a category, by label; none when they cannot be read: the rest of the summary is still useful */
    async _getAttributes(building, category) {
        try {
            const attributes = await spinal_env_viewer_plugin_documentation_service_1.serviceDocumentation.getAttributesByCategory(building, category);
            const values = attributes.map((attribute) => [attribute.label.get(), String(attribute.value.get() ?? "").trim()]);
            return Object.fromEntries(values.filter(([, value]) => value !== NOT_CONFIGURED));
        }
        catch (error) {
            console.warn(`Could not read the "${category}" attributes of the building:`, error?.message);
            return {};
        }
    }
    _formatAddress(address = "", city = "") {
        if (address.toLowerCase().includes(city.toLowerCase()))
            return address;
        return [address, city].filter(Boolean).join(", ");
    }
    async _getIndicators(building) {
        try {
            const profiles = await (0, getControlEndpointsInfo_1.getNodeControlEndpointsInfo)(building);
            return profiles.map(({ profileName, endpoints }) => ({
                profileName,
                endpoints: endpoints.map(({ name, currentValue, unit }) => ({ name, currentValue, unit })),
            }));
        }
        catch (error) {
            console.warn("Could not read the indicators of the building:", error?.message);
            return [];
        }
    }
}
exports.BuildingSummaryService = BuildingSummaryService;
//# sourceMappingURL=buildingSummary.service.js.map