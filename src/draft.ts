import { readLabel, sameLabel } from "./map-label";
import { DEFAULT_OUTLINE_THICKNESS, MAX_OUTLINE_THICKNESS, Outline } from "./paint";
import { MAX_BRUSH_SIZE } from "./brush";
import { DEFAULT_GRID, gridDimension, MAX_GRID_SIZE } from "./hex-geometry";
import type { ImagePlacement, MapData, MapDraft } from "./editor-session";

export const DRAFT_KEY = "ttrpg-map-editor:draft:v1";
const IMAGE_KEY = "ttrpg-map-editor:image:v1";
const MAP_FILE_VERSION = 1;

export interface Draft extends MapDraft {
    brush: string;
    brushOutline?: string;
    outlineEnabled?: boolean;
    outlineOpacity?: number;
    outlineThickness?: number;
    brushSize?: number;
    eraserSize?: number;
    opacity: number;
}

function validColor(value: unknown): value is string {
    return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

function validPaint(value: unknown): value is string {
    return typeof value === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value);
}

function validThickness(value: number | undefined): boolean {
    return value !== undefined && Number.isInteger(value) && value >= 1 && value <= MAX_OUTLINE_THICKNESS;
}

function readOutline(value: unknown): Outline | undefined {
    if (validColor(value)) {
        return { color: value, thickness: DEFAULT_OUTLINE_THICKNESS };
    }
    const outline = value as Outline | undefined;
    return outline && validPaint(outline.color) && validThickness(outline.thickness)
        ? outline
        : undefined;
}

function validPlacement(value: ImagePlacement): boolean {
    return typeof value.background === "boolean" &&
        [value.left, value.top, value.width, value.height, value.opacity, value.size].every(Number.isFinite) &&
        value.width > 0 && value.height > 0 && value.size >= 10 && value.size <= 400 &&
        value.opacity >= 0 && value.opacity <= 100;
}

function readMapData(value: unknown, recoverDraft: boolean): MapData | null {
    const map = value as MapData | null;
    if (!map?.grid || !Array.isArray(map.cells) ||
        !["pointy", "flat", "square"].includes(map.grid.type) ||
        !validColor(map.background) || typeof map.showGrid !== "boolean") {
        return null;
    }
    const { type, rows, columns } = map.grid;
    const grid = {
        type,
        rows: gridDimension(rows, DEFAULT_GRID.rows),
        columns: gridDimension(columns, DEFAULT_GRID.columns),
    };
    if (!recoverDraft && (rows !== grid.rows || columns !== grid.columns || !Array.isArray(map.labels))) {
        return null;
    }
    const cells = [];
    for (const entry of map.cells) {
        const cell = entry?.cell;
        if (!cell || !Number.isInteger(cell.row) || !Number.isInteger(cell.column) ||
            cell.row < 0 || cell.row >= MAX_GRID_SIZE || cell.column < 0 || cell.column >= MAX_GRID_SIZE ||
            !validPaint(entry.color)) {
            if (!recoverDraft) return null;
            continue;
        }
        const outline = readOutline(entry.outline);
        if (!recoverDraft && entry.outline !== undefined && !outline) {
            return null;
        }
        cells.push({ cell: { row: cell.row, column: cell.column }, color: entry.color, outline });
    }
    const labels = [];
    for (const item of Array.isArray(map.labels) ? map.labels : []) {
        const label = readLabel(item);
        if (!recoverDraft && (!label || !sameLabel(item, label))) {
            return null;
        }
        if (label) labels.push(label);
    }
    return { grid, cells, labels, background: map.background, showGrid: map.showGrid };
}

export function createMapFile(map: MapData): Blob {
    const json = JSON.stringify({ version: MAP_FILE_VERSION, ...map });
    return new Blob([json], { type: "application/json" });
}

export function readMapFile(text: string): MapData | null {
    try {
        const value = JSON.parse(text);
        return value?.version === MAP_FILE_VERSION ? readMapData(value, false) : null;
    } catch {
        return null;
    }
}

export function readDraft(storage: Storage): Draft | null {
    try {
        const draft = JSON.parse(storage.getItem(DRAFT_KEY) ?? "null") as (Draft & { outlineTransparency?: number }) | null;
        const map = readMapData(draft, true);
        if (!map || !draft || !validColor(draft.brush) || !Number.isInteger(draft.opacity) ||
            draft.opacity < 0 || draft.opacity > 100) {
            return null;
        }
        if (!validColor(draft.brushOutline)) {
            delete draft.brushOutline;
        }
        draft.outlineEnabled = draft.outlineEnabled === true;
        if (!validThickness(draft.outlineThickness)) {
            draft.outlineThickness = DEFAULT_OUTLINE_THICKNESS;
        }
        const opacity = draft.outlineOpacity ?? 100 - (draft.outlineTransparency ?? 0);
        draft.outlineOpacity = Number.isInteger(opacity) && opacity >= 0 && opacity <= 100 ? opacity : 100;
        delete draft.outlineTransparency;
        for (const key of ["brushSize", "eraserSize"] as const) {
            const size = draft[key];
            draft[key] = typeof size === "number" && size >= 1 && size <= MAX_BRUSH_SIZE
                ? Math.round(size)
                : 1;
        }
        if (draft.image && !validPlacement(draft.image)) {
            delete draft.image;
        }
        return { ...draft, ...map };
    } catch {
        return null;
    }
}

export function readImage(storage: Storage): File | null {
    try {
        const data = storage.getItem(IMAGE_KEY);
        const match = data?.match(/^data:(image\/(?:png|jpeg|webp));base64,([a-z0-9+/=]+)$/i);
        if (!match) {
            return null;
        }
        const bytes = Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0));
        return new File([bytes], "image", { type: match[1] });
    } catch {
        return null;
    }
}

export function saveImage(storage: Storage, file: File | null, signal: AbortSignal): Promise<void> {
    storage.removeItem(IMAGE_KEY);
    if (!file) {
        return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(reader.error);
        reader.onabort = () => resolve();
        signal.addEventListener("abort", () => reader.abort(), { once: true });
        reader.onload = () => {
            if (signal.aborted) {
                resolve();
                return;
            }
            try {
                storage.setItem(IMAGE_KEY, String(reader.result));
                resolve();
            } catch (error) {
                reject(error);
            }
        };
        reader.readAsDataURL(file);
    });
}
