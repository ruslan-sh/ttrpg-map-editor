export interface HexCell {
    readonly row: number;
    readonly column: number;
}

export interface Point {
    x: number;
    y: number;
}

export interface PixelBounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

export type GridType = "pointy" | "flat" | "square";

export interface GridSettings {
    rows: number;
    columns: number;
    type: GridType;
}

export const MAX_GRID_SIZE = 100;
export const DEFAULT_GRID: GridSettings = { rows: 30, columns: 30, type: "pointy" };

export function gridDimension(value: number, previous: number): number {
    return Number.isFinite(value) ? Math.min(MAX_GRID_SIZE, Math.max(1, Math.round(value))) : previous;
}

function transpose(cell: HexCell): HexCell {
    return { row: cell.column, column: cell.row };
}

function transposeGrid(grid: GridSettings): GridSettings {
    return { rows: grid.columns, columns: grid.rows, type: "pointy" };
}

// Each neighbor is across the edge starting at the corresponding vertex.
export function edgeNeighbors(cell: HexCell, type: GridType): HexCell[] {
    if (type === "flat") {
        return edgeNeighbors(transpose(cell), "pointy").map(transpose);
    }
    const { row, column } = cell;
    if (type === "square") {
        return [
            { row: row - 1, column }, { row, column: column + 1 },
            { row: row + 1, column }, { row, column: column - 1 },
        ];
    }
    const right = column + (row & 1);
    return [
        { row: row - 1, column: right }, { row, column: column + 1 },
        { row: row + 1, column: right }, { row: row + 1, column: right - 1 },
        { row, column: column - 1 }, { row: row - 1, column: right - 1 },
    ];
}

export function adjacentCells(cell: HexCell, grid: GridSettings): HexCell[] {
    const neighbors = edgeNeighbors(cell, grid.type);
    if (grid.type === "square") {
        for (const row of [cell.row - 1, cell.row + 1]) {
            neighbors.push({ row, column: cell.column - 1 }, { row, column: cell.column + 1 });
        }
    }
    return neighbors.filter((neighbor) => isValidCell(neighbor, grid));
}

// Translate in axial coordinates so crossing a staggered row or column
// moves every cell by the same pixel distance.
export function translateCell(cell: HexCell, from: HexCell, to: HexCell, type: GridType): HexCell {
    if (type === "flat") {
        return transpose(translateCell(transpose(cell), transpose(from), transpose(to), "pointy"));
    }
    const row = cell.row + to.row - from.row;
    const column = cell.column + to.column - from.column;
    if (type === "square") {
        return { row, column };
    }
    const offset = Math.floor(row / 2) - Math.floor(cell.row / 2)
        - Math.floor(to.row / 2) + Math.floor(from.row / 2);
    return { row, column: column + offset };
}

export const HEX_RADIUS = 20;
export const HEX_WIDTH = Math.sqrt(3) * HEX_RADIUS;
export const ROW_HEIGHT = HEX_RADIUS * 1.5;
export const SQUARE_SIZE = HEX_RADIUS * 2;
const CANVAS_PADDING = HEX_RADIUS;

export function getCellCenter(cell: HexCell, type: GridType = "pointy"): Point {
    if (type === "flat") {
        const { x, y } = getCellCenter(transpose(cell));
        return { x: y, y: x };
    }
    if (type === "square") {
        return {
            x: CANVAS_PADDING + (cell.column + 0.5) * SQUARE_SIZE,
            y: CANVAS_PADDING + (cell.row + 0.5) * SQUARE_SIZE,
        };
    }
    return {
        x: CANVAS_PADDING + HEX_WIDTH / 2 + cell.column * HEX_WIDTH + (cell.row & 1) * HEX_WIDTH / 2,
        y: CANVAS_PADDING + HEX_RADIUS + cell.row * ROW_HEIGHT,
    };
}

const hexOffsets = Array.from({ length: 6 }, (_, index) => {
    const angle = (Math.PI / 180) * (60 * index - 90);
    return { x: HEX_RADIUS * Math.cos(angle), y: HEX_RADIUS * Math.sin(angle) };
});

export function getCellVertices(cell: HexCell, type: GridType = "pointy"): Point[] {
    if (type === "square") {
        const x = CANVAS_PADDING + cell.column * SQUARE_SIZE;
        const y = CANVAS_PADDING + cell.row * SQUARE_SIZE;
        return [
            { x, y }, { x: x + SQUARE_SIZE, y },
            { x: x + SQUARE_SIZE, y: y + SQUARE_SIZE }, { x, y: y + SQUARE_SIZE },
        ];
    }
    const center = getCellCenter(cell, type);
    return hexOffsets.map(({ x, y }) => type === "flat"
        ? { x: center.x + y, y: center.y + x }
        : { x: center.x + x, y: center.y + y });
}

export function getCanvasSize(grid: GridSettings = DEFAULT_GRID): { width: number; height: number } {
    if (grid.type === "flat") {
        const size = getCanvasSize(transposeGrid(grid));
        return { width: size.height, height: size.width };
    }
    if (grid.type === "square") {
        return {
            width: CANVAS_PADDING * 2 + grid.columns * SQUARE_SIZE,
            height: CANVAS_PADDING * 2 + grid.rows * SQUARE_SIZE,
        };
    }
    const lastOddRowOffset = grid.rows > 1 ? HEX_WIDTH / 2 : 0;

    return {
        width: Math.ceil(
            CANVAS_PADDING * 2 + grid.columns * HEX_WIDTH + lastOddRowOffset,
        ),
        height: Math.ceil(
            CANVAS_PADDING * 2 + HEX_RADIUS * 2 + (grid.rows - 1) * ROW_HEIGHT,
        ),
    };
}

export function isValidCell(cell: HexCell, grid: GridSettings): boolean {
    return (
        cell.row >= 0 &&
        cell.row < grid.rows &&
        cell.column >= 0 &&
        cell.column < grid.columns
    );
}

function containsPoint(cell: HexCell, x: number, y: number): boolean {
    const vertices = getCellVertices(cell);
    let inside = false;

    for (let current = 0, previous = vertices.length - 1; current < vertices.length; previous = current++) {
        const currentVertex = vertices[current];
        const previousVertex = vertices[previous];
        const crosses =
            currentVertex.y > y !== previousVertex.y > y &&
            x <
                ((previousVertex.x - currentVertex.x) * (y - currentVertex.y)) /
                    (previousVertex.y - currentVertex.y) +
                    currentVertex.x;
        if (crosses) {
            inside = !inside;
        }
    }

    return inside;
}

export function pixelToCell(x: number, y: number, grid: GridSettings = DEFAULT_GRID): HexCell | null {
    if (grid.type === "flat") {
        const cell = pixelToCell(y, x, transposeGrid(grid));
        return cell ? transpose(cell) : null;
    }
    if (grid.type === "square") {
        const cell = {
            row: Math.floor((y - CANVAS_PADDING) / SQUARE_SIZE),
            column: Math.floor((x - CANVAS_PADDING) / SQUARE_SIZE),
        };
        return isValidCell(cell, grid) ? cell : null;
    }
    const estimatedRow = Math.round((y - CANVAS_PADDING - HEX_RADIUS) / ROW_HEIGHT);

    for (let row = estimatedRow - 1; row <= estimatedRow + 1; row += 1) {
        const rowOffset = row % 2 === 1 ? HEX_WIDTH / 2 : 0;
        const estimatedColumn = Math.round(
            (x - CANVAS_PADDING - HEX_WIDTH / 2 - rowOffset) / HEX_WIDTH,
        );

        for (
            let column = estimatedColumn - 1;
            column <= estimatedColumn + 1;
            column += 1
        ) {
            const cell = { row, column };
            if (isValidCell(cell, grid) && containsPoint(cell, x, y)) {
                return cell;
            }
        }
    }

    return null;
}

export function getCellsPixelBounds(cells: HexCell[], type: GridType = "pointy"): PixelBounds | null {
    if (cells.length === 0) {
        return null;
    }

    const vertices = cells.flatMap((cell) => getCellVertices(cell, type));
    return {
        minX: Math.min(...vertices.map((point) => point.x)),
        minY: Math.min(...vertices.map((point) => point.y)),
        maxX: Math.max(...vertices.map((point) => point.x)),
        maxY: Math.max(...vertices.map((point) => point.y)),
    };
}
