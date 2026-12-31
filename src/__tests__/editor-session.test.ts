import assert from "node:assert/strict";
import test from "node:test";
import { EditorSession } from "../editor-session";

test("a preview stays out of the draft until it finishes and a no-op preserves redo", () => {
    const session = new EditorSession({ background: "#000000", showGrid: true });
    const cell = { row: 1, column: 1 };
    session.paint(cell, "#ffffff");
    session.finish();
    session.setSelection([cell]);
    session.changeSelection({ opacity: 50 });
    assert.equal(session.map.getColor(cell), "#ffffff80");
    assert.equal(session.draft.cells[0].color, "#ffffff");
    session.finish();
    session.step("undo");
    session.changeSelection({ opacity: 50 });
    session.changeSelection({ opacity: 100 });
    session.finish();
    assert.equal(session.canRedo, true);
    session.step("redo");
    assert.equal(session.draft.cells[0].color, "#ffffff80");
});

test("a resize keeps hidden paint and restores the image position and selection on undo", () => {
    const cell = { row: 15, column: 15 };
    const image = {
        file: new File(["image"], "map.png"),
        placement: { left: 500, top: 500, width: 100, height: 100, size: 100, opacity: 50, background: true },
    };
    const session = new EditorSession({
        background: "#000000", showGrid: true, image, cells: [{ cell, color: "#ffffff" }],
    });
    session.setSelection([cell]);
    session.resize({ rows: 2, columns: 2, type: "square" });
    assert.deepEqual(session.selection, []);
    assert.equal(session.map.size, 0);
    assert.equal(session.draft.cells.length, 1);
    assert.equal(session.draft.image?.left, 119);
    session.step("undo");
    assert.deepEqual(session.selection, [cell]);
    assert.equal(session.map.size, 1);
    assert.deepEqual(session.image, image);
    session.step("redo");
    assert.equal(session.map.size, 0);
    assert.equal(session.draft.image?.left, 119);
});
