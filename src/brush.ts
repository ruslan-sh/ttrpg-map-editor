import { GridSettings, GridType, HEX_RADIUS, HEX_WIDTH, ROW_HEIGHT, SQUARE_SIZE, HexCell, Point, getCellCenter, getCellVertices } from "./hex-geometry";

export const MAX_BRUSH_SIZE = 20;

export function brushRadius(size: number, type: GridType): number {
    return size * (type === "square" ? SQUARE_SIZE : HEX_WIDTH) / 2;
}

// Split an edge at its circle intersections. Inside pieces contribute triangle
// area and outside pieces contribute sector area, signed around the circle center.
function edgeArea(a: Point, b: Point, radius: number): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    const projection = -(a.x * dx + a.y * dy) / lengthSquared;
    const cross = a.x * dy - a.y * dx;
    const span = Math.sqrt(Math.max(0, radius * radius * lengthSquared - cross * cross)) / lengthSquared;
    const start = Math.max(0, Math.min(1, projection - span));
    const end = Math.max(0, Math.min(1, projection + span));
    const sector = (from: number, to: number) => {
        const x = a.x + from * dx;
        const y = a.y + from * dy;
        return radius * radius * Math.atan2(cross * (to - from), x * (a.x + to * dx) + y * (a.y + to * dy));
    };
    return (sector(0, start) + cross * (end - start) + sector(end, 1)) / 2;
}

function coversMajority(cell: HexCell, center: Point, cursor: Point, radius: number, type: GridType): boolean {
    const distance = Math.hypot(center.x - cursor.x, center.y - cursor.y);
    // A line through the cell center bisects its area. A circle outside that
    // center cannot cover a majority, and a circle enclosing every corner covers all.
    if (distance >= radius) {
        return false;
    }
    const cornerDistance = type === "square" ? HEX_RADIUS * Math.SQRT2 : HEX_RADIUS;
    if (distance + cornerDistance <= radius) {
        return true;
    }
    const vertices = getCellVertices(cell, type).map(({ x, y }) => ({ x: x - cursor.x, y: y - cursor.y }));
    let area = 0;
    for (let index = 0; index < vertices.length; index++) {
        area += edgeArea(vertices[index], vertices[(index + 1) % vertices.length], radius);
    }
    const cellArea = type === "square" ? SQUARE_SIZE ** 2 : HEX_WIDTH * ROW_HEIGHT;
    return Math.abs(area) > cellArea / 2 + 1e-9;
}

export function getBrushCells(cursor: Point, size: number, grid: GridSettings, previous = cursor): HexCell[] {
    const radius = brushRadius(size, grid.type);
    const dx = cursor.x - previous.x;
    const dy = cursor.y - previous.y;
    const lengthSquared = dx * dx + dy * dy;
    const spacing = grid.type === "square" ? SQUARE_SIZE : HEX_WIDTH;
    const rowStep = grid.type === "pointy" ? ROW_HEIGHT : spacing;
    const columnStep = grid.type === "flat" ? ROW_HEIGHT : spacing;
    const origin = getCellCenter({ row: 0, column: 0 }, grid.type);
    const firstRow = Math.max(0, Math.floor((Math.min(cursor.y, previous.y) - radius - origin.y) / rowStep));
    const lastRow = Math.min(grid.rows - 1, Math.ceil((Math.max(cursor.y, previous.y) + radius - origin.y) / rowStep));
    const firstColumn = Math.max(0, Math.floor((Math.min(cursor.x, previous.x) - radius - origin.x) / columnStep));
    const lastColumn = Math.min(grid.columns - 1, Math.ceil((Math.max(cursor.x, previous.x) + radius - origin.x) / columnStep));
    const cells: HexCell[] = [];
    for (let row = firstRow; row <= lastRow; row++) {
        for (let column = firstColumn; column <= lastColumn; column++) {
            const cell = { row, column };
            const center = getCellCenter(cell, grid.type);
            const projection = lengthSquared
                ? ((center.x - previous.x) * dx + (center.y - previous.y) * dy) / lengthSquared
                : 1;
            const t = Math.max(0, Math.min(1, projection));
            const point = { x: previous.x + t * dx, y: previous.y + t * dy };
            if (coversMajority(cell, center, point, radius, grid.type) ||
                (t < 1 && coversMajority(cell, center, cursor, radius, grid.type))) {
                cells.push(cell);
            }
        }
    }
    return cells;
}
