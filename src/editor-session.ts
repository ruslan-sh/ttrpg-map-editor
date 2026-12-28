import { getCanvasSize, GridSettings, HexCell } from "./hex-geometry";
import { HexMapState, PaintedEntry } from "./map-state";
import { paintColor, paintOpacity } from "./paint";

export interface ImagePlacement {
    left: number;
    top: number;
    width: number;
    height: number;
    size: number;
    opacity: number;
    background: boolean;
}

export interface MapImage {
    file: File;
    placement: ImagePlacement;
}

interface MapSettings {
    background: string;
    showGrid: boolean;
    image?: MapImage;
}

interface MapSnapshot extends MapSettings {
    grid: GridSettings;
    cells: PaintedEntry[];
}

export type MapDraft = Omit<MapSnapshot, "image"> & { image?: ImagePlacement };

interface HistoryEntry {
    map: MapSnapshot;
    selection: HexCell[];
}

type Edit = "stroke" | "selection" | "image";

function sameCells(a: PaintedEntry[], b: PaintedEntry[]): boolean {
    return a === b || (a.length === b.length && a.every(({ cell, color }, index) =>
        color === b[index].color && cell.row === b[index].cell.row && cell.column === b[index].cell.column,
    ));
}

function sameImage(a?: MapImage, b?: MapImage): boolean {
    if (a === b) {
        return true;
    }
    if (!a || !b || a.file !== b.file) {
        return false;
    }
    const left = a.placement;
    const right = b.placement;
    return left.left === right.left && left.top === right.top &&
        left.width === right.width && left.height === right.height &&
        left.size === right.size && left.opacity === right.opacity && left.background === right.background;
}

function sameMap(a: MapSnapshot, b: MapSnapshot): boolean {
    return a.grid.rows === b.grid.rows && a.grid.columns === b.grid.columns &&
        a.grid.type === b.grid.type && a.background === b.background && a.showGrid === b.showGrid &&
        sameImage(a.image, b.image) && sameCells(a.cells, b.cells);
}

function clampPlacement(placement: ImagePlacement, width: number, height: number): ImagePlacement {
    return {
        ...placement,
        left: Math.max(1 - placement.width, Math.min(width - 1, placement.left)),
        top: Math.max(1 - placement.height, Math.min(height - 1, placement.top)),
    };
}

export type MapView = Pick<HexMapState,
    "grid" | "size" | "getColor" | "connectedCells" | "matchingCells" | "shapesInside" | "getPaintedEntries">;

export class EditorSession {
    private readonly state = new HexMapState();
    private readonly undoStack: HistoryEntry[] = [];
    private readonly redoStack: HistoryEntry[] = [];
    private committed: MapSnapshot;
    private edit?: { kind: Edit; selection: HexCell[] };
    private settings: MapSettings;
    selection: HexCell[] = [];

    constructor(
        initial: MapSettings & Partial<Pick<MapSnapshot, "grid" | "cells">>,
        private readonly onCommit?: (previousFile?: File) => void,
    ) {
        this.state.restore(initial.cells ?? [], initial.grid ?? this.state.grid);
        this.settings = {
            background: initial.background,
            showGrid: initial.showGrid,
            image: initial.image,
        };
        this.fitImage();
        this.committed = this.capture();
    }

    get grid() { return this.state.grid; }

    get map(): MapView {
        return this.state;
    }

    get image() { return this.settings.image; }
    get background() { return this.settings.background; }
    get showGrid() { return this.settings.showGrid; }
    get canUndo() { return this.undoStack.length > 0; }
    get canRedo() { return this.redoStack.length > 0; }

    get draft(): MapDraft {
        const { image, ...map } = this.committed;
        return { ...map, image: image?.placement };
    }

    private capture(cells = this.state.snapshot()): MapSnapshot {
        return {
            grid: this.state.grid,
            cells,
            ...this.settings,
        };
    }

    private begin(edit: Edit): void {
        if (this.edit?.kind === edit) {
            return;
        }
        this.finish();
        this.edit = { kind: edit, selection: this.selection };
    }

    paint(cell: HexCell, color: string): boolean {
        this.begin("stroke");
        return this.state.paint(cell, color);
    }

    erase(cell: HexCell): boolean {
        this.begin("stroke");
        return this.state.erase(cell);
    }

    changeSelection(change: { color: string } | { opacity: number }): void {
        this.begin("selection");
        for (const cell of this.selection) {
            const paint = this.state.getColor(cell);
            if (!paint) {
                continue;
            }
            const color = "color" in change ? change.color : paint.slice(0, 7);
            const opacity = "opacity" in change ? change.opacity : paintOpacity(paint);
            this.state.paint(cell, paintColor(color, opacity));
        }
    }

    private fitImage(): void {
        if (this.settings.image) {
            const { width, height } = getCanvasSize(this.state.grid);
            const placement = clampPlacement(this.settings.image.placement, width, height);
            this.settings.image = { ...this.settings.image, placement };
        }
    }

    resize(grid: GridSettings): void {
        this.finish();
        const selection = this.selection;
        this.state.setGrid(grid);
        this.fitImage();
        this.selection = this.selection.filter((cell) => this.state.getColor(cell));
        this.commit(selection);
    }

    setAppearance(background: string, showGrid: boolean): void {
        this.finish();
        this.settings.background = background;
        this.settings.showGrid = showGrid;
        this.commit(this.selection);
    }

    replaceImage(image?: MapImage): void {
        this.finish();
        this.settings.image = image;
        this.commit(this.selection);
    }

    private updatePlacement(placement: ImagePlacement): void {
        if (!this.image) {
            return;
        }
        this.begin("image");
        this.settings.image = { file: this.image.file, placement };
    }

    moveImage(dx: number, dy: number): void {
        const image = this.image;
        if (!image) {
            return;
        }
        const { width, height } = getCanvasSize(this.grid);
        const { left, top } = image.placement;
        this.updatePlacement(clampPlacement({ ...image.placement, left: left + dx, top: top + dy }, width, height));
    }

    resizeImage(percent: number): void {
        const placement = this.image?.placement;
        if (!placement) {
            return;
        }
        const size = Math.max(10, Math.min(400, percent));
        const width = placement.width * size / placement.size;
        const height = placement.height * size / placement.size;
        this.updatePlacement({
            ...placement, size, width, height,
            left: placement.left + (placement.width - width) / 2,
            top: placement.top + (placement.height - height) / 2,
        });
    }

    setImageOpacity(percent: number): void {
        const placement = this.image?.placement;
        if (placement) {
            this.updatePlacement({ ...placement, opacity: Math.max(0, Math.min(100, percent)) });
        }
    }

    setImageBackground(background: boolean): void {
        const placement = this.image?.placement;
        if (placement && placement.background !== background) {
            this.updatePlacement({ ...placement, background, opacity: background ? 100 : 50 });
            this.finish();
        }
    }

    finish(): void {
        const edit = this.edit;
        if (!edit) {
            return;
        }
        this.edit = undefined;
        const cells = edit.kind === "image" ? this.committed.cells : this.state.snapshot();
        this.commit(edit.selection, cells, edit.kind === "selection");
    }

    private commit(selection: HexCell[], cells = this.committed.cells, mergeSelection = false): void {
        const before = this.committed;
        const next = this.capture(cells);
        if (sameMap(before, next)) {
            return;
        }
        if (mergeSelection) {
            this.selection = this.state.connectedCells(...this.selection);
        }
        this.undoStack.push({ map: before, selection });
        if (this.undoStack.length > 50) {
            this.undoStack.shift();
        }
        this.redoStack.length = 0;
        this.committed = next;
        this.onCommit?.(before.image?.file);
    }

    step(direction: "undo" | "redo"): void {
        this.finish();
        const from = direction === "undo" ? this.undoStack : this.redoStack;
        const to = direction === "undo" ? this.redoStack : this.undoStack;
        const previous = from.pop();
        if (!previous) {
            return;
        }
        const before = this.committed;
        to.push({ map: before, selection: this.selection });
        this.committed = previous.map;
        if (before.cells !== previous.map.cells) {
            this.state.restore(previous.map.cells, previous.map.grid);
        } else if (before.grid !== previous.map.grid) {
            this.state.setGrid(previous.map.grid);
        }
        const { background, showGrid, image } = previous.map;
        this.settings = { background, showGrid, image };
        this.selection = previous.selection;
        this.onCommit?.(before.image?.file);
    }
}
