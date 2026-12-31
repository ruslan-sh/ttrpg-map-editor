import test from "node:test";
import assert from "node:assert/strict";

import {
    DEFAULT_GRID,
    edgeNeighbors,
    getCanvasSize,
    getCellVertices,
    gridDimension,
    getCellsPixelBounds,
    getCellCenter,
    pixelToCell,
} from "../hex-geometry";

const closeTo = (actual: number, expected: number): void => {
    assert.ok(Math.abs(actual - expected) < 0.0001, `${actual} was not close to ${expected}`);
};

test("pixel hit detection identifies centers on even and odd rows", () => {
    const evenCell = { row: 20, column: 20 };
    const oddCell = { row: 21, column: 20 };

    assert.deepEqual(pixelToCell(getCellCenter(evenCell).x, getCellCenter(evenCell).y), evenCell);
    assert.deepEqual(pixelToCell(getCellCenter(oddCell).x, getCellCenter(oddCell).y), oddCell);
});

test("pixel hit detection distinguishes cells on either side of a shared edge", () => {
    const leftCell = { row: 20, column: 20 };
    const rightCell = { row: 20, column: 21 };
    const leftCenter = getCellCenter(leftCell);
    const rightCenter = getCellCenter(rightCell);
    const edgeX = (leftCenter.x + rightCenter.x) / 2;

    assert.deepEqual(pixelToCell(edgeX - 0.001, leftCenter.y), leftCell);
    assert.deepEqual(pixelToCell(edgeX + 0.001, leftCenter.y), rightCell);
});

test("pixel hit detection accepts points just inside every hex corner", () => {
    const cell = { row: 20, column: 20 };
    const center = getCellCenter(cell);

    getCellVertices(cell).forEach((vertex) => {
        const x = vertex.x + (center.x - vertex.x) * 0.001;
        const y = vertex.y + (center.y - vertex.y) * 0.001;
        assert.deepEqual(pixelToCell(x, y), cell);
    });
});

test("pixel hit detection identifies cells at every map corner", () => {
    const cornerCells = [
        { row: 0, column: 0 },
        { row: 0, column: DEFAULT_GRID.columns - 1 },
        { row: DEFAULT_GRID.rows - 1, column: 0 },
        { row: DEFAULT_GRID.rows - 1, column: DEFAULT_GRID.columns - 1 },
    ];

    cornerCells.forEach((cell) => {
        const center = getCellCenter(cell);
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
    const first = getCellVertices({ row: 2, column: 3 });
    const second = getCellVertices({ row: 8, column: 10 });
    const bounds = getCellsPixelBounds([
        { row: 2, column: 3 },
        { row: 8, column: 10 },
    ]);

    assert.ok(bounds);

    closeTo(bounds.minX, Math.min(...first.map(vertex => vertex.x)));
    closeTo(bounds.minY, Math.min(...first.map(vertex => vertex.y)));
    closeTo(bounds.maxX, Math.max(...second.map(vertex => vertex.x)));
    closeTo(bounds.maxY, Math.max(...second.map(vertex => vertex.y)));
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
    test(`${type} outlines use the neighbor across each edge on both grid offsets`, () => {
        for (const cell of [{ row: 2, column: 2 }, { row: 3, column: 3 }]) {
            const vertices = getCellVertices(cell, type);
            const neighbors = edgeNeighbors(cell, type);
            assert.equal(neighbors.length, vertices.length);
            vertices.forEach((start, index) => {
                const end = vertices[(index + 1) % vertices.length];
                const adjacent = getCellVertices(neighbors[index], type);
                for (const point of [start, end]) {
                    assert.ok(adjacent.some(vertex => Math.hypot(vertex.x - point.x, vertex.y - point.y) < 0.0001));
                }
            });
        }
    });

    test(`${type} geometry supports rectangular grids and cell hits`, () => {
        const grid = { columns: 13, rows: 7, type };
        const size = getCanvasSize(grid);
        const last = { column: 12, row: 6 };
        const vertices = getCellVertices(last, type);
        const { x, y } = getCellCenter(last, type);
        assert.deepEqual(pixelToCell(x, y, grid), last);
        assert.ok(vertices.every((point) => point.x < size.width && point.y < size.height));
        assert.equal(pixelToCell(size.width, y, grid), null);
    });
}
