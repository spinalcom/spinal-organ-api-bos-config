export function parseDuration(value: string | undefined, fallback: number): number {
    if (value === undefined || value.trim() === '') return fallback;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) {
        console.warn(
            `[config] invalid duration "${value}", falling back to ${fallback}`
        );
        return fallback;
    }
    return parsed;
}