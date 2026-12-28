import { PaletteFamily, paletteColor, shadesForFamily } from "./material-palette";

export interface Swatch {
    color: string;
    family?: PaletteFamily;
    shade?: string;
}

export function materialSwatch(family: PaletteFamily, shade: string): Swatch {
    const available = shadesForFamily(family);
    const actualShade = available.includes(shade) ? shade : shade.replace(/^A/, "");
    return { family, shade: actualShade, color: paletteColor(family, actualShade) };
}

export function parseHex(value: string): string | null {
    const hex = value.trim().replace(/^#/, "").toLowerCase();
    if (/^[0-9a-f]{3}$/.test(hex)) {
        return "#" + [...hex].map((digit) => digit + digit).join("");
    }
    return /^[0-9a-f]{6}$/.test(hex) ? "#" + hex : null;
}

export class ColorSelection {
    current: Swatch;
    recent: Swatch[] = [];

    constructor(initialColor = "#ffffff") {
        this.current = { color: initialColor };
    }

    select(next: Swatch): void {
        if (next.color !== this.current.color) {
            this.recent = [this.current, ...this.recent]
                .filter(({ color }) => color !== next.color)
                .slice(0, 3);
        }
        this.current = next;
    }
}
