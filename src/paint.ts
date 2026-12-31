export interface Outline {
    readonly color: string;
    readonly thickness: number;
}

export const DEFAULT_OUTLINE_THICKNESS = 2;
export const MAX_OUTLINE_THICKNESS = 10;

export function sameOutline(a?: Outline, b?: Outline): boolean {
    return a?.color === b?.color && a?.thickness === b?.thickness;
}

export function paintColor(color: string, opacity: number): string {
    if (opacity === 100) {
        return color;
    }
    const alpha = Math.round(opacity * 255 / 100).toString(16).padStart(2, "0");
    return color + alpha;
}

export function paintOpacity(color: string): number {
    return color.length === 9 ? Math.round(parseInt(color.slice(7), 16) * 100 / 255) : 100;
}
