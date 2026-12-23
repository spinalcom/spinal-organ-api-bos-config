import { SpinalNode } from "spinal-env-viewer-graph-service";
import { serviceDocumentation } from "spinal-env-viewer-plugin-documentation-service";
import { getNodeControlEndpointsInfo } from "spinal-organ-api-server/build/utilities/getControlEndpointsInfo";
import { HTTP_CODES } from "../constant";
import { IBuildingIndicators, IBuildingSummary } from "../interfaces";
import SpinalAPIMiddleware from "../middlewares/SpinalAPIMiddleware";
import { OtherError } from "../security/AuthError";
import { allowedBrowserOrigins } from "../security/session";

// value given to the building attributes until someone fills them in (setBuildingInformationAttributes)
const NOT_CONFIGURED = "To configure";

export class BuildingSummaryService {
	private static instance: BuildingSummaryService;

	private constructor() {}

	public static getInstance(): BuildingSummaryService {
		if (!this.instance) this.instance = new BuildingSummaryService();
		return this.instance;
	}

	/** Reads the first building of the digital twin, the one of /building/read and /floor/list. */
	public async getSummary(): Promise<IBuildingSummary> {
		const building = await this._getBuilding();
		if (!building) throw new OtherError(HTTP_CODES.NOT_FOUND, "No building found in the digital twin");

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
			portalUrls: allowedBrowserOrigins(),
		};
	}

	private async _getBuilding(): Promise<SpinalNode | undefined> {
		const graph = await SpinalAPIMiddleware.getInstance().getGraph();
		const contexts = await graph.getChildren("hasContext");
		const geographicContext = contexts.find((context) => context.getType().get() === "geographicContext");
		const buildings = (await geographicContext?.getChildren("hasGeographicBuilding")) || [];
		return buildings[0];
	}

	/** the attributes of a category, by label; none when they cannot be read: the rest of the summary is still useful */
	private async _getAttributes(building: SpinalNode, category: string): Promise<{ [label: string]: string }> {
		try {
			const attributes = await serviceDocumentation.getAttributesByCategory(building as any, category);
			const values = attributes.map((attribute) => [attribute.label.get(), String(attribute.value.get() ?? "").trim()]);
			return Object.fromEntries(values.filter(([, value]) => value !== NOT_CONFIGURED));
		} catch (error: any) {
			console.warn(`Could not read the "${category}" attributes of the building:`, error?.message);
			return {};
		}
	}

	private _formatAddress(address = "", city = ""): string {
		if (address.toLowerCase().includes(city.toLowerCase())) return address;
		return [address, city].filter(Boolean).join(", ");
	}

	private async _getIndicators(building: SpinalNode): Promise<IBuildingIndicators[]> {
		try {
			const profiles = await getNodeControlEndpointsInfo(building as any);
			return profiles.map(({ profileName, endpoints }) => ({
				profileName,
				endpoints: endpoints.map(({ name, currentValue, unit }) => ({ name, currentValue, unit })),
			}));
		} catch (error: any) {
			console.warn("Could not read the indicators of the building:", error?.message);
			return [];
		}
	}
}
