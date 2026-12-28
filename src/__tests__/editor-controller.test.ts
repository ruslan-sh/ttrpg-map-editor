import test from "node:test";
import assert from "node:assert/strict";

import { EditorController } from "../editor-controller";
import { HexCell } from "../hex-geometry";
import { HexMapState } from "../map-state";

const paint = { color: "#ffffff", size: 1 };
const erase = { color: null, size: 1 };

function createController(state: HexMapState) {
    const rendered: Array<{ cell: HexCell; color: string | null }> = [];
    const controller = new EditorController(state, (cell, color) => rendered.push({ cell, color }), () => {});
    return { controller, rendered };
}

test("selected color applies only to later painting", () => {
    const state = new HexMapState();
    const { controller } = createController(state);

    controller.pointerDown({ row: 1, column: 1 }, 0, paint);
    controller.pointerUp();
    controller.pointerDown({ row: 1, column: 2 }, 0, { color: "#123456", size: 1 });

    assert.equal(state.getColor({ row: 1, column: 1 }), "#ffffff");
    assert.equal(state.getColor({ row: 1, column: 2 }), "#123456");
});

for (const type of ["pointy", "flat", "square"] as const) {
    test(`${type} brush expands in rings and clips at edges`, () => {
        const state = new HexMapState();
        state.setGrid({ rows: 10, columns: 10, type });
        const { controller, rendered } = createController(state);
        const center = { row: 5, column: 5 };
        controller.pointerDown(center, 0, { ...paint, size: 3 });
        controller.pointerUp();
        assert.equal(state.size, type === "square" ? 25 : 19);
        controller.pointerDown(center, 2, { ...erase, size: 3 });
        controller.pointerUp();
        assert.equal(state.size, 0);
        assert.equal(state.getColor(center), undefined);

        controller.pointerDown({ row: 0, column: 0 }, 0, { ...paint, size: 3 });
        controller.pointerMove({ row: 0, column: 9 }, 1);
        controller.pointerUp();
        for (let column = 0; column < 10; column++) {
            assert.equal(state.getColor({ row: 1, column }), "#ffffff");
        }
        assert.ok(rendered.every(({ cell }) => cell.row >= 0 && cell.row < 10 &&
            cell.column >= 0 && cell.column < 10));
    });
}

test("primary-button dragging paints each newly entered cell once", () => {
    const state = new HexMapState();
    const { controller, rendered } = createController(state);

    controller.pointerDown({ row: 5, column: 5 }, 0, paint);
    controller.pointerMove({ row: 5, column: 5 }, 1);
    controller.pointerMove({ row: 5, column: 6 }, 1);
    controller.pointerMove({ row: 5, column: 6 }, 1);
    controller.pointerUp();

    assert.equal(state.size, 2);
    assert.deepEqual(rendered, [
        { cell: { row: 5, column: 5 }, color: "#ffffff" },
        { cell: { row: 5, column: 6 }, color: "#ffffff" },
    ]);
});

test("middle button and invalid coordinates do not paint", () => {
    const state = new HexMapState();
    const { controller, rendered } = createController(state);

    controller.pointerDown({ row: 1, column: 1 }, 1, paint);
    controller.pointerDown(null, 0, paint);
    controller.pointerMove(null, 1);

    assert.equal(state.size, 0);
    assert.deepEqual(rendered, []);
});

test("right drag erases across skipped cells and stops when the right button is released", () => {
    const state = new HexMapState();
    const { controller } = createController(state);
    const cell = { row: 5, column: 5 };
    controller.pointerDown(cell, 0, paint);
    controller.pointerMove({ row: 5, column: 9 }, 1);
    controller.pointerUp();

    controller.pointerDown(cell, 2, erase);
    controller.pointerMove({ row: 5, column: 8 }, 2);
    controller.pointerMove({ row: 5, column: 9 }, 1);
    assert.deepEqual(state.getPaintedCells(), [{ row: 5, column: 9 }]);

    controller.pointerDown(cell, 0, paint);
    assert.equal(state.getColor(cell), "#ffffff");
});

test("fast dragging paints and erases the cells between pointer samples", () => {
    const state = new HexMapState();
    const { controller } = createController(state);
    controller.pointerDown({ row: 5, column: 5 }, 0, paint);
    controller.pointerMove({ row: 5, column: 9 }, 1);
    for (let column = 5; column <= 9; column += 1) {
        assert.equal(state.getColor({ row: 5, column }), "#ffffff");
    }
    assert.equal(state.size, 5);
    controller.pointerUp();
    controller.pointerDown({ row: 5, column: 9 }, 0, erase);
    controller.pointerMove({ row: 5, column: 5 }, 1);
    assert.equal(state.size, 0);
});

test("drag interpolation crosses odd and even rows", () => {
    const state = new HexMapState();
    const { controller } = createController(state);
    controller.pointerDown({ row: 2, column: 2 }, 0, paint);
    controller.pointerMove({ row: 6, column: 4 }, 1);
    assert.deepEqual(state.getPaintedCells(), [
        { row: 2, column: 2 }, { row: 3, column: 2 },
        { row: 4, column: 3 }, { row: 5, column: 3 },
        { row: 6, column: 4 },
    ]);
});

test("leaving the grid breaks the interpolation path", () => {
    const state = new HexMapState();
    const { controller } = createController(state);
    controller.pointerDown({ row: 5, column: 5 }, 0, paint);
    controller.pointerMove(null, 1);
    controller.pointerMove({ row: 5, column: 9 }, 1);
    assert.equal(state.size, 2);
});

test("boundary dragging never paints outside the offset grid", () => {
    const state = new HexMapState();
    const { controller } = createController(state);
    controller.pointerDown({ row: 1, column: 29 }, 0, paint);
    controller.pointerMove({ row: 3, column: 29 }, 1);
    assert.equal(state.getColor({ row: 2, column: 30 }), undefined);
    assert.ok(state.getPaintedCells().every((cell) =>
        cell.row >= 0 && cell.row < 30 && cell.column >= 0 && cell.column < 30,
    ));
});

test("dragging stops when the primary button is no longer pressed", () => {
    const state = new HexMapState();
    const { controller } = createController(state);

    controller.pointerDown({ row: 1, column: 1 }, 0, paint);
    controller.pointerMove({ row: 1, column: 2 }, 0);
    controller.pointerMove({ row: 1, column: 3 }, 1);

    assert.equal(state.size, 1);
});

test("Eraser drag removes painted cells and clears the cell color", () => {
    const state = new HexMapState();
    const { controller, rendered } = createController(state);
    const firstCell = { row: 3, column: 4 };
    const secondCell = { row: 3, column: 5 };
    controller.pointerDown(firstCell, 0, paint);
    controller.pointerUp();
    controller.pointerDown(secondCell, 0, paint);
    controller.pointerUp();

    controller.pointerDown(firstCell, 0, erase);
    controller.pointerMove(secondCell, 1);

    assert.equal(state.size, 0);
    assert.deepEqual(rendered.slice(-2), [
        { cell: firstCell, color: null },
        { cell: secondCell, color: null },
    ]);
});
