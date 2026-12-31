import { PixelBounds, Point } from "./hex-geometry";

import { paintColor } from "./paint";

export const labelFonts = {
    normal: { family: "Inter", weight: 600 },
    hand: { family: "Neucha", weight: 400 },
    mono: { family: "JetBrains Mono", weight: 500 },
    header: { family: "Oswald", weight: 600 },
    fantasy: { family: "Cormorant Garamond", weight: 700 },
};

export type LabelFont = keyof typeof labelFonts;
export type LabelAlignment = "left" | "center" | "right";

export function labelFont(font: LabelFont, size: number): string {
    const { family, weight } = labelFonts[font];
    return `${weight} ${size}px "${family}", system-ui, sans-serif`;
}

export interface MapLabel extends Point {
    text: string;
    size: number;
    color: string;
    font: LabelFont;
    align: LabelAlignment;
    opacity: number;
}

export function sameLabel(a: MapLabel, b: MapLabel): boolean {
    return a.x === b.x && a.y === b.y && a.text === b.text &&
        a.size === b.size && a.color === b.color && a.font === b.font &&
        a.align === b.align && a.opacity === b.opacity;
}

export function readLabel(value: unknown): MapLabel | undefined {
    const label = value as MapLabel | undefined;
    if (!label || !Number.isFinite(label.x) || !Number.isFinite(label.y) ||
        typeof label.text !== "string" || !label.text.trim() ||
        !Number.isInteger(label.size) || label.size < 8 || label.size > 100 ||
        typeof label.color !== "string" || !/^#[0-9a-f]{6}$/i.test(label.color)) {
        return undefined;
    }
    return {
        x: label.x, y: label.y, text: label.text, color: label.color, size: label.size,
        font: Object.prototype.hasOwnProperty.call(labelFonts, label.font) ? label.font : "normal",
        align: label.align === "left" || label.align === "right" ? label.align : "center",
        opacity: Number.isInteger(label.opacity) && label.opacity >= 0 && label.opacity <= 100 ? label.opacity : 100,
    };
}

export interface TextContext {
    font: string;
    fillStyle: string | CanvasGradient | CanvasPattern;
    textAlign: CanvasTextAlign;
    textBaseline: CanvasTextBaseline;
    measureText(text: string): { width: number };
    fillText(text: string, x: number, y: number): void;
}

function layout(context: TextContext, label: MapLabel) {
    context.font = labelFont(label.font, label.size);
    const lines = label.text.split("\n");
    const lineHeight = label.size * 1.2;
    const width = lines.reduce((max, line) => Math.max(max, context.measureText(line).width), label.size);
    const height = lineHeight * lines.length;
    return { lines, lineHeight, width, height };
}

export function labelBounds(context: TextContext, label: MapLabel): PixelBounds {
    const { width, height } = layout(context, label);
    return {
        minX: label.x - width / 2,
        minY: label.y - height / 2,
        maxX: label.x + width / 2,
        maxY: label.y + height / 2,
    };
}

export function drawLabels(context: TextContext, labels: readonly MapLabel[]): void {
    context.textBaseline = "middle";
    for (const label of labels) {
        const { lines, lineHeight, width } = layout(context, label);
        context.fillStyle = paintColor(label.color, label.opacity);
        context.textAlign = label.align;
        const x = label.x + (label.align === "left" ? -width / 2 : label.align === "right" ? width / 2 : 0);
        lines.forEach((line, index) => {
            context.fillText(line, x, label.y + (index - (lines.length - 1) / 2) * lineHeight);
        });
    }
}
