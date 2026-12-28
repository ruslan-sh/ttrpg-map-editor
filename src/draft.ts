import { DEFAULT_GRID, gridDimension, MAX_GRID_SIZE } from "./hex-geometry";
import type { ImagePlacement, MapDraft } from "./editor-session";

export const DRAFT_KEY = "ttrpg-map-editor:draft:v1";
const IMAGE_KEY = "ttrpg-map-editor:image:v1";

export interface Draft extends MapDraft {
    brush: string;
    brushSize?: number;
    eraserSize?: number;
    opacity: number;
}

function validColor(value: unknown): value is string {
    return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

function validPlacement(value: ImagePlacement): boolean {
    return typeof value.background === "boolean" &&
        [value.left, value.top, value.width, value.height, value.opacity, value.size].every(Number.isFinite) &&
        value.width > 0 && value.height > 0 && value.size >= 10 && value.size <= 400 &&
        value.opacity >= 0 && value.opacity <= 100;
}

export function readDraft(storage: Storage): Draft | null {
    try {
        const draft = JSON.parse(storage.getItem(DRAFT_KEY) ?? "null") as Draft | null;
        if (!draft || !draft.grid || !Array.isArray(draft.cells) ||
            !["pointy", "flat", "square"].includes(draft.grid.type) ||
            !validColor(draft.background) || !validColor(draft.brush) ||
            typeof draft.showGrid !== "boolean" || !Number.isInteger(draft.opacity) ||
            draft.opacity < 0 || draft.opacity > 100) {
            return null;
        }
        for (const key of ["brushSize", "eraserSize"] as const) {
            const size = draft[key];
            if (!size || !Number.isInteger(size) || size > 10 || size < 1) {
                draft[key] = 1;
            }
        }
        draft.grid.columns = gridDimension(draft.grid.columns, DEFAULT_GRID.columns);
        draft.grid.rows = gridDimension(draft.grid.rows, DEFAULT_GRID.rows);
        draft.cells = draft.cells.filter((entry) => {
            const cell = entry?.cell;
            return cell && Number.isInteger(cell.row) && Number.isInteger(cell.column) &&
                cell.row >= 0 && cell.row < MAX_GRID_SIZE && cell.column >= 0 && cell.column < MAX_GRID_SIZE &&
                typeof entry.color === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(entry.color);
        });
        if (draft.image && !validPlacement(draft.image)) {
            delete draft.image;
        }
        return draft;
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
