import { getCellsPixelBounds } from "../hex-geometry";
import test from "node:test";
import assert from "node:assert/strict";

import { HexMapState } from "../map-state";

test("painting the same color reports no state change", () => {
    const state = new HexMapState();
    state.paint({ row: 4, column: 7 }, "#ff0000");

    assert.equal(state.paint({ row: 4, column: 7 }, "#ff0000"), false);
    assert.equal(state.size, 1);
});

test("painting a new color replaces only the selected coordinate", () => {
    const state = new HexMapState();
    state.paint({ row: 4, column: 7 }, "#ff0000");
    state.paint({ row: 8, column: 3 }, "#00ff00");

    assert.equal(state.paint({ row: 4, column: 7 }, "#0000ff"), true);
    assert.equal(state.getColor({ row: 4, column: 7 }), "#0000ff");
    assert.equal(state.getColor({ row: 8, column: 3 }), "#00ff00");
});

test("black paint remains an explicit painted cell", () => {
    const state = new HexMapState();
    state.paint({ row: 15, column: 15 }, "#000000");

    assert.equal(state.size, 1);
    assert.equal(state.getColor({ row: 15, column: 15 }), "#000000");
    assert.deepEqual(state.getPaintedEntries(), [{ cell: { row: 15, column: 15 }, color: "#000000" }]);
});

test("erasing removes paint and distinguishes an absent coordinate", () => {
    const state = new HexMapState();
    state.paint({ row: 4, column: 7 }, "#ff0000");

    assert.equal(state.erase({ row: 4, column: 7 }), true);
    assert.equal(state.erase({ row: 4, column: 7 }), false);
    assert.equal(state.getColor({ row: 4, column: 7 }), undefined);
    assert.equal(state.size, 0);
});

test("painted entries retain coordinates and colors", () => {
    const state = new HexMapState();
    state.paint({ row: 8, column: 3 }, "#00ff00");
    state.paint({ row: 2, column: 9 }, "#000000");

    assert.deepEqual(state.getPaintedEntries(), [
        { cell: { row: 8, column: 3 }, color: "#00ff00" },
        { cell: { row: 2, column: 9 }, color: "#000000" },
    ]);
});

test("connected shapes follow hex offsets and square corners, but never cross a gap", () => {
    const state = new HexMapState();
    const start = { row: 2, column: 2 };
    const diagonal = { row: 3, column: 3 };
    const touching = { row: 3, column: 1 };
    state.paint(start, "#11223380");
    state.paint(diagonal, "#11223380");
    state.paint(touching, "#11223380");
    state.paint({ row: 2, column: 3 }, "#112233");
    state.paint({ row: 2, column: 7 }, "#11223380");
    assert.deepEqual(state.connectedCells(start), [start, touching]);
    state.setGrid({ columns: 30, rows: 30, type: "flat" });
    assert.deepEqual(state.connectedCells(start), [start]);
    state.setGrid({ columns: 30, rows: 30, type: "square" });
    assert.equal(state.connectedCells(start).length, 3);
});

test("marquee requires every polygon vertex of the shape to be inside the rectangle", () => {
    const state = new HexMapState();
    const cells = [{ row: 4, column: 2 }, { row: 4, column: 3 }];
    for (const cell of cells) {
        state.paint(cell, "#123456");
    }
    for (const type of ["pointy", "flat", "square"] as const) {
        state.setGrid({ rows: 30, columns: 30, type });
        const bounds = getCellsPixelBounds(cells, type)!;
        assert.deepEqual(state.shapesInside(bounds), cells);
        assert.deepEqual(state.shapesInside({ ...bounds, maxX: bounds.maxX - 0.01 }), []);
        assert.deepEqual(state.shapesInside({ ...bounds, minY: bounds.minY + 0.01 }), []);
    }
});
