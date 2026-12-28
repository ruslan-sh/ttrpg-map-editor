import test from "node:test";
import assert from "node:assert/strict";

import {
    GRID_COLUMNS,
    GRID_ROWS,
    HEX_RADIUS,
    getCanvasSize,
    getCellVertices,
    getGridLine,
    gridDimension,
    getCellsPixelBounds,
    getHexCenter,
    getHexVertices,
    pixelToCell,
} from "../hex-geometry";

const closeTo = (actual: number, expected: number): void => {
    assert.ok(Math.abs(actual - expected) < 0.0001, `${actual} was not close to ${expected}`);
};

test("odd rows are offset by half a hex width", () => {
    const evenCenter = getHexCenter({ row: 0, column: 0 });
    const oddCenter = getHexCenter({ row: 1, column: 0 });

    closeTo(oddCenter.x - evenCenter.x, Math.sqrt(3) * HEX_RADIUS / 2);
    closeTo(oddCenter.y - evenCenter.y, HEX_RADIUS * 1.5);
});

test("pointy-top vertices start at the top and remain inside the hex bounds", () => {
    const center = getHexCenter({ row: 0, column: 0 });
    const vertices = getHexVertices({ row: 0, column: 0 });

    assert.equal(vertices.length, 6);
    closeTo(vertices[0].x, center.x);
    closeTo(vertices[0].y, center.y - HEX_RADIUS);
    closeTo(vertices[1].x, center.x + Math.sqrt(3) * HEX_RADIUS / 2);
    closeTo(vertices[1].y, center.y - HEX_RADIUS / 2);
});

test("pixel hit detection identifies centers on even and odd rows", () => {
    const evenCell = { row: 20, column: 20 };
    const oddCell = { row: 21, column: 20 };

    assert.deepEqual(pixelToCell(getHexCenter(evenCell).x, getHexCenter(evenCell).y), evenCell);
    assert.deepEqual(pixelToCell(getHexCenter(oddCell).x, getHexCenter(oddCell).y), oddCell);
});

test("pixel hit detection distinguishes cells on either side of a shared edge", () => {
    const leftCell = { row: 20, column: 20 };
    const rightCell = { row: 20, column: 21 };
    const leftCenter = getHexCenter(leftCell);
    const rightCenter = getHexCenter(rightCell);
    const edgeX = (leftCenter.x + rightCenter.x) / 2;

    assert.deepEqual(pixelToCell(edgeX - 0.001, leftCenter.y), leftCell);
    assert.deepEqual(pixelToCell(edgeX + 0.001, leftCenter.y), rightCell);
});

test("pixel hit detection accepts points just inside every hex corner", () => {
    const cell = { row: 20, column: 20 };
    const center = getHexCenter(cell);

    getHexVertices(cell).forEach((vertex) => {
        const x = vertex.x + (center.x - vertex.x) * 0.001;
        const y = vertex.y + (center.y - vertex.y) * 0.001;
        assert.deepEqual(pixelToCell(x, y), cell);
    });
});

test("pixel hit detection identifies cells at every map corner", () => {
    const cornerCells = [
        { row: 0, column: 0 },
        { row: 0, column: GRID_COLUMNS - 1 },
        { row: GRID_ROWS - 1, column: 0 },
        { row: GRID_ROWS - 1, column: GRID_COLUMNS - 1 },
    ];

    cornerCells.forEach((cell) => {
        const center = getHexCenter(cell);
        assert.deepEqual(pixelToCell(center.x, center.y), cell);
    });
});

test("pixel hit detection rejects points beyond every grid edge", () => {
    const size = getCanvasSize();

    assert.equal(pixelToCell(-1, size.height / 2), null);
    assert.equal(pixelToCell(size.width + 1, size.height / 2), null);
    assert.equal(pixelToCell(size.width / 2, -1), null);
    assert.equal(pixelToCell(size.width / 2, size.height + 1), null);
});

test("painted bounds contain the complete polygons of distant cells", () => {
    const first = getHexCenter({ row: 2, column: 3 });
    const second = getHexCenter({ row: 8, column: 10 });
    const bounds = getCellsPixelBounds([
        { row: 2, column: 3 },
        { row: 8, column: 10 },
    ]);

    assert.ok(bounds);

    closeTo(bounds.minX, first.x - Math.sqrt(3) * HEX_RADIUS / 2);
    closeTo(bounds.minY, first.y - HEX_RADIUS);
    closeTo(bounds.maxX, second.x + Math.sqrt(3) * HEX_RADIUS / 2);
    closeTo(bounds.maxY, second.y + HEX_RADIUS);
});

test("painted bounds are absent when no cells are supplied", () => {
    assert.equal(getCellsPixelBounds([]), null);
});

test("grid dimensions are whole cells capped at 100 and recover from empty inputs", () => {
    assert.equal(gridDimension(101, 30), 100);
    assert.equal(gridDimension(0, 30), 1);
    assert.equal(gridDimension(15.6, 30), 16);
    assert.equal(gridDimension(NaN, 30), 30);
});

for (const type of ["pointy", "flat", "square"] as const) {
    test(`${type} geometry supports rectangular grids, cell hits and continuous strokes`, () => {
        const grid = { columns: 13, rows: 7, type };
        const size = getCanvasSize(grid);
        const last = { column: 12, row: 6 };
        const vertices = getCellVertices(last, type);
        const x = vertices.reduce((sum, point) => sum + point.x, 0) / vertices.length;
        const y = vertices.reduce((sum, point) => sum + point.y, 0) / vertices.length;
        assert.deepEqual(pixelToCell(x, y, grid), last);
        assert.ok(vertices.every((point) => point.x < size.width && point.y < size.height));
        assert.equal(pixelToCell(size.width, y, grid), null);
        const line = getGridLine({ row: 0, column: 0 }, last, grid);
        assert.deepEqual(line[0], { row: 0, column: 0 });
        assert.deepEqual(line[line.length - 1], last);
        assert.ok(line.every((cell, index) => index === 0 ||
            (Math.abs(cell.row - line[index - 1].row) <= 1 &&
             Math.abs(cell.column - line[index - 1].column) <= 1)));
    });
}
