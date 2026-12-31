import test from "node:test";
import assert from "node:assert/strict";

import {
    CanvasContext,
    centerViewport,
    renderMapCell,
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

    save(): void {}
    restore(): void {}
    clip(): void {}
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

test("repainting translucent cells resets the old fill and respects grid visibility", () => {
    const state = new HexMapState();
    const cell = { row: 9, column: 12 };
    state.paint(cell, "#aabbcc80");
    for (const showGrid of [true, false]) {
        const context = new RecordingContext();
        renderMapCell(context, state, cell, showGrid, "#123456");
        assert.deepEqual(context.fillStyles, ["#123456", "#aabbcc80"]);
        assert.equal(context.strokeCount, showGrid ? 1 : 0);
    }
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
