import { IBuildingSummary } from "../interfaces";
export declare class BuildingSummaryService {
    private static instance;
    private constructor();
    static getInstance(): BuildingSummaryService;
    /** Reads the first building of the digital twin, the one of /building/read and /floor/list. */
    getSummary(): Promise<IBuildingSummary>;
    private _getBuilding;
    /** the attributes of a category, by label; none when they cannot be read: the rest of the summary is still useful */
    private _getAttributes;
    private _formatAddress;
    private _getIndicators;
}
