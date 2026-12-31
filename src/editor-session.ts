import { MapLabel, sameLabel } from "./map-label";
import { getCanvasSize, getCellCenter, GridSettings, HexCell, isValidCell, translateCell } from "./hex-geometry";
import { cellKey, HexMapState, PaintedEntry } from "./map-state";
import { Outline, paintColor, paintOpacity, sameOutline } from "./paint";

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
    labels: readonly MapLabel[];
}

export type MapData = Omit<MapSnapshot, "image">;
export type MapDraft = MapData & { image?: ImagePlacement };

interface Selection {
    cells: HexCell[];
    labels: MapLabel[];
}

interface HistoryEntry {
    map: MapSnapshot;
    selection: Selection;
}

type Edit = "stroke" | "selection" | "image" | "text" | "move";

function sameCells(a: PaintedEntry[], b: PaintedEntry[]): boolean {
    return a === b || (a.length === b.length && a.every(({ cell, color, outline }, index) =>
        color === b[index].color && sameOutline(outline, b[index].outline) &&
        cell.row === b[index].cell.row && cell.column === b[index].cell.column,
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

function sameLabels(a: readonly MapLabel[], b: readonly MapLabel[]): boolean {
    return a === b || (a.length === b.length && a.every((label, i) => sameLabel(label, b[i])));
}

function sameMap(a: MapSnapshot, b: MapSnapshot): boolean {
    return a.grid.rows === b.grid.rows && a.grid.columns === b.grid.columns &&
        a.grid.type === b.grid.type && a.background === b.background && a.showGrid === b.showGrid &&
        sameLabels(a.labels, b.labels) &&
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
    "grid" | "visibleLabels" | "size" | "getColor" | "getPaint" | "connectedCells" | "matchingCells" | "shapesInside" | "getPaintedCells">;

export class EditorSession {
    private readonly state = new HexMapState();
    private readonly undoStack: HistoryEntry[] = [];
    private readonly redoStack: HistoryEntry[] = [];
    private committed: MapSnapshot;
    private edit?: { kind: Edit; selection: Selection };
    private settings: MapSettings;
    private currentSelection: Selection = { cells: [], labels: [] };

    get selection() { return this.currentSelection.cells; }
    get selectedLabels() { return this.currentSelection.labels; }
    get selectedLabel(): MapLabel | undefined {
        return !this.selection.length && this.selectedLabels.length === 1 ? this.selectedLabels[0] : undefined;
    }

    setSelection(cells: HexCell[], labels: MapLabel[] = []): void {
        this.currentSelection = { cells, labels };
    }

    constructor(
        initial: MapSettings & Partial<Pick<MapSnapshot, "grid" | "cells" | "labels">>,
        private readonly onCommit?: (previousFile?: File) => void,
    ) {
        this.state.labels = initial.labels ?? [];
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
    private get hasTextChanges() {
        return this.edit?.kind === "text" && !sameLabels(this.state.labels, this.committed.labels);
    }
    get canUndo() { return this.undoStack.length > 0 || this.hasTextChanges; }
    get canRedo() { return this.redoStack.length > 0 && !this.hasTextChanges; }

    get data(): MapData {
        const { grid, cells, labels, background, showGrid } = this.committed;
        return { grid, cells, labels, background, showGrid };
    }

    get draft(): MapDraft {
        return { ...this.data, image: this.committed.image?.placement };
    }

    private capture(cells = this.state.snapshot()): MapSnapshot {
        return {
            grid: this.state.grid,
            labels: this.state.labels,
            cells,
            ...this.settings,
        };
    }

    private begin(edit: Edit): Selection {
        if (this.edit?.kind === edit) {
            return this.edit.selection;
        }
        this.finish();
        this.edit = { kind: edit, selection: this.currentSelection };
        return this.edit.selection;
    }

    paint(cell: HexCell, color: string, outline?: Outline): boolean {
        this.begin("stroke");
        return this.state.paint(cell, color, outline);
    }

    erase(cell: HexCell): boolean {
        this.begin("stroke");
        return this.state.erase(cell);
    }

    changeLabel(previous: MapLabel | undefined, next: MapLabel | undefined): void {
        const labels = this.state.labels;
        const index = previous ? labels.indexOf(previous) : labels.length;
        if (index < 0 || (!previous && !next)) {
            return;
        }
        this.begin("text");
        const updated = labels.slice();
        if (next) {
            updated[index] = next;
        } else {
            updated.splice(index, 1);
        }
        this.state.labels = updated;
        this.setSelection([], next ? [next] : []);
    }

    moveSelection(anchor: HexCell, target: HexCell | null): void {
        const original = this.begin("move");
        const { cells, labels, grid } = this.committed;
        const destinations = new Map(original.cells.map(cell => [
            cellKey(cell), target ? translateCell(cell, anchor, target, grid.type) : cell,
        ]));
        const occupied = new Set(cells.map(entry => cellKey(entry.cell)));
        const blocked = !target || [...destinations.values()].some(cell =>
            !isValidCell(cell, grid) || (occupied.has(cellKey(cell)) && !destinations.has(cellKey(cell)))
        );
        const start = getCellCenter(anchor, grid.type);
        const end = target ? getCellCenter(target, grid.type) : start;
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const { width, height } = getCanvasSize(grid);
        const movedLabels = original.labels.map(label => ({ ...label, x: label.x + dx, y: label.y + dy }));
        if (blocked || movedLabels.some(label => label.x < 0 || label.x >= width || label.y < 0 || label.y >= height)) {
            this.state.restore(cells, grid);
            this.state.labels = labels;
            this.currentSelection = original;
            return;
        }
        // Always translate the original snapshot, including when cells overlap their source.
        this.state.restore(cells.map(entry => ({
            ...entry, cell: destinations.get(cellKey(entry.cell)) ?? entry.cell,
        })), grid);
        const replacements = new Map(original.labels.map((label, i) => [label, movedLabels[i]]));
        this.state.labels = labels.map(label => replacements.get(label) ?? label);
        this.setSelection([...destinations.values()], movedLabels);
    }

    deleteSelection(): void {
        this.finish();
        this.begin("selection");
        for (const cell of this.selection) {
            this.state.erase(cell);
        }
        if (this.selectedLabels.length) {
            const removed = new Set(this.selectedLabels);
            this.state.labels = this.state.labels.filter(label => !removed.has(label));
        }
        this.setSelection([]);
        this.finish();
    }

    changeSelection(change: { color: string } | { opacity: number }): void {
        this.begin("selection");
        for (const cell of this.selection) {
            const paint = this.state.getPaint(cell);
            if (!paint) {
                continue;
            }
            const color = "color" in change ? change.color : paint.color.slice(0, 7);
            const opacity = "opacity" in change ? change.opacity : paintOpacity(paint.color);
            this.state.paint(cell, paintColor(color, opacity), paint.outline);
        }
    }

    private fitImage(): void {
        if (this.settings.image) {
            const { width, height } = getCanvasSize(this.state.grid);
            const placement = clampPlacement(this.settings.image.placement, width, height);
            this.settings.image = { ...this.settings.image, placement };
        }
    }

    replaceMap(map: MapData): void {
        this.finish();
        const selection = this.currentSelection;
        this.state.restore(map.cells, map.grid);
        this.state.labels = map.labels;
        this.settings = { background: map.background, showGrid: map.showGrid };
        this.setSelection([]);
        this.commit(selection, this.state.snapshot());
    }

    resize(grid: GridSettings): void {
        this.finish();
        const selection = this.currentSelection;
        this.state.setGrid(grid);
        this.fitImage();
        const visible = new Set(this.state.visibleLabels);
        this.setSelection(this.selection.filter(cell => this.state.getColor(cell)),
            this.selectedLabels.filter(label => visible.has(label)));
        this.commit(selection);
    }

    setAppearance(background: string, showGrid: boolean): void {
        this.finish();
        this.settings.background = background;
        this.settings.showGrid = showGrid;
        this.commit(this.currentSelection);
    }

    replaceImage(image?: MapImage): void {
        this.finish();
        this.settings.image = image;
        this.commit(this.currentSelection);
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
        const cells = edit.kind === "image" || edit.kind === "text" ? this.committed.cells : this.state.snapshot();
        this.commit(edit.selection, cells, edit.kind === "selection");
    }

    private commit(selection: Selection, cells = this.committed.cells, mergeSelection = false): void {
        const before = this.committed;
        const next = this.capture(cells);
        // A reverted edit can replace a label with an equal object. Keep the
        // snapshot and the selection on the same references for the next drag.
        this.committed = next;
        if (sameMap(before, next)) {
            return;
        }
        if (mergeSelection) {
            this.setSelection(this.state.connectedCells(...this.selection), this.selectedLabels);
        }
        this.undoStack.push({ map: before, selection });
        if (this.undoStack.length > 50) {
            this.undoStack.shift();
        }
        this.redoStack.length = 0;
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
        to.push({ map: before, selection: this.currentSelection });
        this.committed = previous.map;
        this.state.labels = previous.map.labels;
        if (before.cells !== previous.map.cells) {
            this.state.restore(previous.map.cells, previous.map.grid);
        } else if (before.grid !== previous.map.grid) {
            this.state.setGrid(previous.map.grid);
        }
        const { background, showGrid, image } = previous.map;
        this.settings = { background, showGrid, image };
        this.currentSelection = previous.selection;
        this.onCommit?.(before.image?.file);
    }
}
