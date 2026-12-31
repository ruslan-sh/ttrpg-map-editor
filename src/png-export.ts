import { drawLabels, labelFont, TextContext } from "./map-label";
import { CanvasContext, renderMapCell, renderGridLines } from "./canvas-renderer";
import { getCanvasSize } from "./hex-geometry";
import type { ExportImage } from "./image-overlay";
import type { MapView } from "./editor-session";
import { EXPORT_BACKGROUND_COLOR } from "./visual-policy";

interface ExportContext extends CanvasContext, TextContext {
    globalAlpha: number;
    drawImage: (image: HTMLImageElement, x: number, y: number, width: number, height: number) => void;
    fillRect: (x: number, y: number, width: number, height: number) => void;
}

export interface ExportCanvas {
    width: number;
    height: number;
    getContext: (contextId: "2d") => ExportContext | null;
    toBlob: (
        callback: (blob: Blob | null) => void,
        type?: string,
    ) => void;
}

export interface ExportDependencies {
    createCanvas: (width: number, height: number) => ExportCanvas;
    download: (blob: Blob, filename: string) => void;
    save?: (blob: Blob, filename: string) => Promise<boolean>;
}

function createPngBlob(canvas: ExportCanvas): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (!blob) {
                reject(new Error("Could not create the PNG image."));
                return;
            }
            resolve(blob);
        }, "image/png");
    });
}

function drawImage(context: ExportContext, image: ExportImage): void {
    const { left, top, width, height, opacity } = image.placement;
    context.globalAlpha = opacity / 100;
    context.drawImage(image.source, left, top, width, height);
    context.globalAlpha = 1;
}

export async function exportMapPng(
    state: MapView,
    dependencies: ExportDependencies,
    background: string | null = EXPORT_BACKGROUND_COLOR,
    image?: ExportImage,
    showGrid = false,
): Promise<boolean> {
    const { width, height } = getCanvasSize(state.grid);
    const canvas = dependencies.createCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("Could not create the PNG image.");
    }

    if (background !== null) {
        context.fillStyle = background;
        context.fillRect(0, 0, width, height);
    }
    if (image?.placement.background) {
        drawImage(context, image);
    }
    for (const cell of state.getPaintedCells()) {
        renderMapCell(context, state, cell, false);
    }

    if (showGrid) {
        renderGridLines(context, state.grid);
    }
    if (image && !image.placement.background) {
        drawImage(context, image);
    }

    const labels = state.visibleLabels;
    if (typeof document !== "undefined" && document.fonts) {
        await Promise.all(labels.map(label => document.fonts.load(labelFont(label.font, label.size), label.text)));
    }
    drawLabels(context, labels);
    const blob = await createPngBlob(canvas);
    if (dependencies.save) {
        return dependencies.save(blob, "map.png");
    }
    dependencies.download(blob, "map.png");
    return true;
}
