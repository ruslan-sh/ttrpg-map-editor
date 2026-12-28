import {
    GridSettings,
    GridType,
    HexCell,
    getBrushCells,
    getCellsPixelBounds,
    getCellVertices,
} from "./hex-geometry";
import type { MapView } from "./editor-session";
import { EDITOR_GRID_COLOR } from "./visual-policy";

export interface CanvasContext {
    fillStyle: string | CanvasGradient | CanvasPattern;
    strokeStyle: string | CanvasGradient | CanvasPattern;
    lineWidth: number;
    globalCompositeOperation: GlobalCompositeOperation;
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

export function renderCell(
    context: CanvasContext,
    cell: HexCell,
    color: string | null,
    showGrid: boolean,
    type: GridType = "pointy",
    background?: string | null,
): void {
    traceCell(context, cell, type);
    // Replace the previous fill so repeated translucent strokes never accumulate.
    if (background !== undefined && color?.length === 9) {
        fillCell(context, background);
    }
    fillCell(context, color);

    if (showGrid) {
        strokeGridCell(context);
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
            renderCell(context, cell, state.getColor(cell) ?? background, showGrid, state.grid.type, background);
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
    center: HexCell,
    size: number,
    color: string | null,
): void {
    const context = canvas.getContext("2d");
    if (!context) {
        return;
    }
    const cells = getBrushCells(center, size, grid);
    const bounds = getCellsPixelBounds(cells, grid.type)!;
    const left = Math.floor(bounds.minX) - 2;
    const top = Math.floor(bounds.minY) - 2;
    canvas.width = Math.ceil(bounds.maxX) - left + 2;
    canvas.height = Math.ceil(bounds.maxY) - top + 2;
    canvas.style.left = `${left}px`;
    canvas.style.top = `${top}px`;
    context.translate(-left, -top);
    for (const cell of cells) {
        traceCell(context, cell, grid.type);
        context.globalAlpha = 0.55;
        context.fillStyle = color ?? "#ef4444";
        context.fill();
        context.globalAlpha = 1;
        context.strokeStyle = "#ffffff";
        context.lineWidth = 2;
        context.stroke();
        context.strokeStyle = color === null ? "#c81e32" : "#273244";
        context.lineWidth = 1;
        context.stroke();
    }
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
