import {
    GridSettings,
    GridType,
    HexCell,
    Point,
    edgeNeighbors,
    getCellsPixelBounds,
    getCellVertices,
} from "./hex-geometry";
import { brushRadius, getBrushCells } from "./brush";
import { Outline, sameOutline } from "./paint";
import { cellKey } from "./map-state";
import type { MapView } from "./editor-session";
import { EDITOR_GRID_COLOR } from "./visual-policy";

export interface CanvasContext {
    fillStyle: string | CanvasGradient | CanvasPattern;
    strokeStyle: string | CanvasGradient | CanvasPattern;
    lineWidth: number;
    globalCompositeOperation: GlobalCompositeOperation;
    save: () => void;
    restore: () => void;
    clip: () => void;
    beginPath: () => void;
    moveTo: (x: number, y: number) => void;
    lineTo: (x: number, y: number) => void;
    closePath: () => void;
    fill: () => void;
    stroke: () => void;
}

export interface ScrollViewport {
    scrollWidth: number;
    scrollHeight: number;
    clientWidth: number;
    clientHeight: number;
    scrollLeft: number;
    scrollTop: number;
}

function traceCell(context: CanvasContext, cell: HexCell, type: GridType): void {
    const vertices = getCellVertices(cell, type);
    context.beginPath();
    context.moveTo(vertices[0].x, vertices[0].y);
    vertices.slice(1).forEach((point) => context.lineTo(point.x, point.y));
    context.closePath();
}

function fillCell(context: CanvasContext, color: string | null): void {
    if (color === null) {
        context.globalCompositeOperation = "destination-out";
    }
    context.fillStyle = color ?? "#000000";
    context.fill();
    if (color === null) {
        context.globalCompositeOperation = "source-over";
    }
}

function outlineBoundary(
    context: CanvasContext,
    cell: HexCell,
    type: GridType,
    outline: Outline,
    inside: (neighbor: HexCell) => boolean,
): void {
    const exposed = edgeNeighbors(cell, type).map(neighbor => !inside(neighbor));
    if (!exposed.some(Boolean)) {
        return;
    }
    const vertices = getCellVertices(cell, type);
    // Keep the stroke inside the painted area so adjacent fills cannot cover it.
    context.save();
    traceCell(context, cell, type);
    context.clip();
    context.beginPath();
    for (let index = 0; index < vertices.length; index++) {
        if (exposed[index]) {
            const start = vertices[index];
            const end = vertices[(index + 1) % vertices.length];
            context.moveTo(start.x, start.y);
            context.lineTo(end.x, end.y);
        }
    }
    context.strokeStyle = outline.color;
    context.lineWidth = outline.thickness * 2;
    context.stroke();
    context.restore();
}

export function renderMapCell(
    context: CanvasContext,
    state: MapView,
    cell: HexCell,
    showGrid: boolean,
    background?: string | null,
): void {
    const paint = state.getPaint(cell);
    traceCell(context, cell, state.grid.type);
    // Reset translucent cells during editing. Export already has its background layer.
    if (background !== undefined && paint?.color.length === 9) {
        fillCell(context, background);
    }
    fillCell(context, paint?.color ?? background ?? null);
    if (showGrid) {
        strokeGridCell(context);
    }
    if (paint?.outline) {
        outlineBoundary(context, cell, state.grid.type, paint.outline, neighbor => {
            const adjacent = state.getPaint(neighbor);
            return adjacent?.color === paint.color && sameOutline(adjacent.outline, paint.outline);
        });
    }
}

export function renderChangedCells(
    context: CanvasContext,
    state: MapView,
    changed: HexCell[],
    showGrid: boolean,
    background: string | null,
): void {
    const dirty = new Map(changed.map(cell => [cellKey(cell), cell]));
    for (const cell of changed) {
        for (const neighbor of edgeNeighbors(cell, state.grid.type)) {
            if (state.getPaint(neighbor)?.outline) {
                dirty.set(cellKey(neighbor), neighbor);
            }
        }
    }
    for (const cell of dirty.values()) {
        renderMapCell(context, state, cell, showGrid, background);
    }
}

function strokeGridCell(context: CanvasContext): void {
    context.strokeStyle = EDITOR_GRID_COLOR;
    context.lineWidth = 1;
    context.stroke();
}

export function renderGridLines(context: CanvasContext, grid: GridSettings): void {
    for (let row = 0; row < grid.rows; row++) {
        for (let column = 0; column < grid.columns; column++) {
            traceCell(context, { row, column }, grid.type);
            strokeGridCell(context);
        }
    }
}

export function renderGrid(
    context: CanvasContext,
    state: MapView,
    background: string | null,
    showGrid: boolean,
    selected: HexCell[] = [],
): void {
    for (let row = 0; row < state.grid.rows; row += 1) {
        for (let column = 0; column < state.grid.columns; column += 1) {
            const cell = { row, column };
            renderMapCell(context, state, cell, showGrid, background);
        }
    }
    for (const cell of selected) {
        traceCell(context, cell, state.grid.type);
        context.lineWidth = 4;
        context.strokeStyle = "#ffffff";
        context.stroke();
        context.lineWidth = 2;
        context.strokeStyle = "#245ad1";
        context.stroke();
    }
}

export function renderBrushPreview(
    canvas: HTMLCanvasElement,
    grid: GridSettings,
    center: Point,
    size: number,
    color: string | null,
    outline?: Outline,
): void {
    const context = canvas.getContext("2d");
    if (!context) {
        return;
    }
    const cells = getBrushCells(center, size, grid);
    const radius = brushRadius(size, grid.type);
    const bounds = getCellsPixelBounds(cells, grid.type);
    const left = Math.floor(Math.min(bounds?.minX ?? Infinity, center.x - radius)) - 2;
    const top = Math.floor(Math.min(bounds?.minY ?? Infinity, center.y - radius)) - 2;
    canvas.width = Math.ceil(Math.max(bounds?.maxX ?? -Infinity, center.x + radius)) - left + 2;
    canvas.height = Math.ceil(Math.max(bounds?.maxY ?? -Infinity, center.y + radius)) - top + 2;
    canvas.style.left = `${left}px`;
    canvas.style.top = `${top}px`;
    context.translate(-left, -top);
    for (const cell of cells) {
        traceCell(context, cell, grid.type);
        context.globalAlpha = 0.55;
        context.fillStyle = color ?? "#ef4444";
        context.fill();
        context.globalAlpha = 1;
        if (outline) {
            continue;
        }
        context.strokeStyle = "#ffffff";
        context.lineWidth = 2;
        context.stroke();
        context.strokeStyle = color === null ? "#c81e32" : "#273244";
        context.lineWidth = 1;
        context.stroke();
    }
    if (outline) {
        const keys = new Set(cells.map(cellKey));
        for (const cell of cells) {
            outlineBoundary(context, cell, grid.type, outline, neighbor => keys.has(cellKey(neighbor)));
        }
    }
    context.beginPath();
    context.arc(center.x, center.y, radius, 0, Math.PI * 2);
    context.strokeStyle = "#000000";
    context.lineWidth = 3;
    context.stroke();
    context.strokeStyle = "#ffffff";
    context.lineWidth = 1.5;
    context.stroke();
    canvas.hidden = false;
}

export function centerViewport(viewport: ScrollViewport): void {
    viewport.scrollLeft = Math.max(
        0,
        (viewport.scrollWidth - viewport.clientWidth) / 2,
    );
    viewport.scrollTop = Math.max(
        0,
        (viewport.scrollHeight - viewport.clientHeight) / 2,
    );
}
