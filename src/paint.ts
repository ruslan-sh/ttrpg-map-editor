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
