export interface HexCell {
    row: number;
    column: number;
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

export const GRID_ROWS = 30;
export const GRID_COLUMNS = 30;
export const MAX_GRID_SIZE = 100;
export const DEFAULT_GRID: GridSettings = { rows: GRID_ROWS, columns: GRID_COLUMNS, type: "pointy" };

export function gridDimension(value: number, previous: number): number {
    return Number.isFinite(value) ? Math.min(MAX_GRID_SIZE, Math.max(1, Math.round(value))) : previous;
}

function transpose(cell: HexCell): HexCell {
    return { row: cell.column, column: cell.row };
}

function transposeGrid(grid: GridSettings): GridSettings {
    return { rows: grid.columns, columns: grid.rows, type: "pointy" };
}
export const HEX_RADIUS = 20;

export function adjacentCells(cell: HexCell, grid: GridSettings): HexCell[] {
    if (grid.type === "flat") {
        return adjacentCells(transpose(cell), transposeGrid(grid)).map(transpose);
    }
    const { row, column } = cell;
    const neighbors = [{ row, column: column - 1 }, { row, column: column + 1 }];
    for (const nextRow of [row - 1, row + 1]) {
        neighbors.push({ row: nextRow, column });
        if (grid.type === "square") {
            neighbors.push({ row: nextRow, column: column - 1 }, { row: nextRow, column: column + 1 });
        } else {
            neighbors.push({ row: nextRow, column: column + (row % 2 ? 1 : -1) });
        }
    }
    return neighbors.filter((neighbor) => isValidCell(neighbor, grid));
}

export function getBrushCells(center: HexCell, size: number, grid: GridSettings): HexCell[] {
    const cells = [center];
    const visited = new Set([center.row * grid.columns + center.column]);
    let first = 0;
    for (let ring = 1; ring < size; ring++) {
        const end = cells.length;
        for (let index = first; index < end; index++) {
            for (const neighbor of adjacentCells(cells[index], grid)) {
                const key = neighbor.row * grid.columns + neighbor.column;
                if (!visited.has(key)) {
                    visited.add(key);
                    cells.push(neighbor);
                }
            }
        }
        first = end;
    }
    return cells;
}

export function getGridLine(start: HexCell, end: HexCell, grid: GridSettings): HexCell[] {
    if (grid.type === "flat") {
        return getGridLine(transpose(start), transpose(end), transposeGrid(grid)).map(transpose);
    }
    if (grid.type === "square") {
        const dx = end.column - start.column;
        const dy = end.row - start.row;
        const steps = Math.max(Math.abs(dx), Math.abs(dy));
        if (steps === 0) {
            return [start];
        }
        return Array.from({ length: steps + 1 }, (_, index) => ({
            row: Math.round(start.row + dy * index / steps),
            column: Math.round(start.column + dx * index / steps),
        }));
    }
    const startX = start.column - (start.row - (start.row & 1)) / 2;
    const endX = end.column - (end.row - (end.row & 1)) / 2;
    const startZ = start.row;
    const endZ = end.row;
    const steps = Math.max(
        Math.abs(endX - startX), Math.abs(endZ - startZ),
        Math.abs(endX + endZ - startX - startZ),
    );
    if (steps === 0) {
        return [start];
    }
    return Array.from({ length: steps + 1 }, (_unused, index) => {
        const fraction = index / steps;
        const x = startX + (endX - startX) * fraction;
        const z = startZ + (endZ - startZ) * fraction;
        const y = -x - z;
        let roundedX = Math.round(x);
        const roundedY = Math.round(y);
        let roundedZ = Math.round(z);
        const xError = Math.abs(roundedX - x);
        const yError = Math.abs(roundedY - y);
        const zError = Math.abs(roundedZ - z);
        if (xError > yError && xError > zError) {
            roundedX = -roundedY - roundedZ;
        } else if (zError >= yError) {
            roundedZ = -roundedX - roundedY;
        }
        return {
            row: roundedZ,
            column: roundedX + (roundedZ - (roundedZ & 1)) / 2,
        };
    }).filter((cell) => isValidCell(cell, grid));
}

const HEX_WIDTH = Math.sqrt(3) * HEX_RADIUS;
const ROW_HEIGHT = HEX_RADIUS * 1.5;
const CANVAS_PADDING = HEX_RADIUS;

export function getHexCenter(cell: HexCell): Point {
    return {
        x:
            CANVAS_PADDING +
            HEX_WIDTH / 2 +
            cell.column * HEX_WIDTH +
            (cell.row % 2 === 1 ? HEX_WIDTH / 2 : 0),
        y: CANVAS_PADDING + HEX_RADIUS + cell.row * ROW_HEIGHT,
    };
}

export function getHexVertices(cell: HexCell): Point[] {
    const center = getHexCenter(cell);

    return Array.from({ length: 6 }, (_unused, index) => {
        const angle = (Math.PI / 180) * (60 * index - 90);
        return {
            x: center.x + HEX_RADIUS * Math.cos(angle),
            y: center.y + HEX_RADIUS * Math.sin(angle),
        };
    });
}

export function getCellVertices(cell: HexCell, type: GridType): Point[] {
    if (type === "flat") {
        return getHexVertices(transpose(cell)).map(({ x, y }) => ({ x: y, y: x }));
    }
    if (type === "square") {
        const x = CANVAS_PADDING + cell.column * SQUARE_SIZE;
        const y = CANVAS_PADDING + cell.row * SQUARE_SIZE;
        return [
            { x, y }, { x: x + SQUARE_SIZE, y },
            { x: x + SQUARE_SIZE, y: y + SQUARE_SIZE }, { x, y: y + SQUARE_SIZE },
        ];
    }
    return getHexVertices(cell);
}

const SQUARE_SIZE = HEX_RADIUS * 2;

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
    const vertices = getHexVertices(cell);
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
