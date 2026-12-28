import test from "node:test";
import assert from "node:assert/strict";

import {
    CanvasContext,
    centerViewport,
    renderCell,
    renderGrid,
} from "../canvas-renderer";

import { HexMapState } from "../map-state";

class RecordingContext implements CanvasContext {
    fillStyle = "";
    strokeStyle = "";
    lineWidth = 0;
    globalCompositeOperation: GlobalCompositeOperation = "source-over";
    strokeCount = 0;
    fillStyles: string[] = [];

    beginPath(): void {}
    moveTo(_x: number, _y: number): void {}
    lineTo(_x: number, _y: number): void {}
    closePath(): void {}

    fill(): void {
        this.fillStyles.push(String(this.fillStyle));
    }

    stroke(): void {
        this.strokeCount += 1;
    }
}

test("initial grid rendering fills every unpainted cell black with grid strokes", () => {
    const context = new RecordingContext();

    const state = new HexMapState();
    state.setGrid({ rows: 2, columns: 3, type: "pointy" });
    renderGrid(context, state, "#000000", true);

    assert.equal(context.fillStyles.length, 6);
    assert.equal(context.strokeCount, 6);
    assert.equal(context.fillStyles.every((color) => color === "#000000"), true);
});

test("changed-cell rendering uses its current color and redraws its grid stroke", () => {
    const context = new RecordingContext();

    renderCell(context, { row: 9, column: 12 }, "#aabbcc", true);

    assert.deepEqual(context.fillStyles, ["#aabbcc"]);
    assert.equal(context.strokeCount, 1);
});

test("cell rendering can omit grid strokes", () => {
    const context = new RecordingContext();

    renderCell(context, { row: 9, column: 12 }, "#aabbcc", false);

    assert.deepEqual(context.fillStyles, ["#aabbcc"]);
    assert.equal(context.strokeCount, 0);
});

test("centering does not produce negative scroll positions", () => {
    const viewport = {
        scrollWidth: 400,
        scrollHeight: 300,
        clientWidth: 800,
        clientHeight: 600,
        scrollLeft: 20,
        scrollTop: 20,
    };

    centerViewport(viewport);

    assert.equal(viewport.scrollLeft, 0);
    assert.equal(viewport.scrollTop, 0);
});
