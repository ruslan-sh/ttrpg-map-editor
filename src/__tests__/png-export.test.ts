import test from "node:test";
import assert from "node:assert/strict";

import { CanvasContext } from "../canvas-renderer";
import { ExportCanvas, exportMapPng } from "../png-export";
import { getCanvasSize, getCellVertices } from "../hex-geometry";
import { HexMapState } from "../map-state";

class ExportContext implements CanvasContext {
    fillStyle: string | CanvasGradient | CanvasPattern = "";
    strokeStyle: string | CanvasGradient | CanvasPattern = "";
    lineWidth = 0;
    globalCompositeOperation: GlobalCompositeOperation = "source-over";
    globalAlpha = 1;
    font = "";
    textAlign: CanvasTextAlign = "center";
    textBaseline: CanvasTextBaseline = "middle";
    measureText(text: string) { return { width: text.length * 10 }; }
    fillText(text: string, x: number, y: number): void {
        this.layers.push(`text:${text},${x},${y},${this.fillStyle}`);
    }
    layers: string[] = [];
    fillCount = 0;
    strokeCount = 0;
    strokeColors: string[] = [];
    backgrounds: Array<{ color: string; width: number; height: number }> = [];
    starts: Array<{ x: number; y: number }> = [];
    colors: string[] = [];

    save(): void {}
    restore(): void {}
    clip(): void {}
    beginPath(): void {}
    moveTo(x: number, y: number): void {
        this.starts.push({ x, y });
    }
    lineTo(_x: number, _y: number): void {}
    closePath(): void {}
    fill(): void {
        this.layers.push(`paint:${this.globalAlpha}`);
        this.fillCount += 1;
        this.colors.push(String(this.fillStyle));
    }
    stroke(): void {
        this.strokeCount += 1;
        this.strokeColors.push(String(this.strokeStyle));
    }
    drawImage(_image: HTMLImageElement, x: number, y: number, width: number, height: number): void {
        this.layers.push(`image:${x},${y},${width},${height},${this.globalAlpha}`);
    }
    fillRect(_x: number, _y: number, width: number, height: number): void {
        this.layers.push("background");
        this.backgrounds.push({ color: String(this.fillStyle), width, height });
    }
}

class FakeExportCanvas implements ExportCanvas {
    readonly context = new ExportContext();

    constructor(
        public width: number,
        public height: number,
        private readonly blob: Blob | null = new Blob(["png"]),
    ) {}

    getContext(): ExportContext {
        return this.context;
    }

    toBlob(callback: (blob: Blob | null) => void): void {
        callback(this.blob);
    }
}

test("PNG export includes the painted area outline even when grid lines are off", async () => {
    const state = new HexMapState();
    state.paint({ row: 1, column: 1 }, "#ffffff", { color: "#ee4400", thickness: 2 });
    const canvas = new FakeExportCanvas(0, 0);
    await exportMapPng(state, {
        createCanvas: () => canvas,
        download: () => undefined,
    }, null);
    assert.deepEqual(canvas.context.strokeColors, ["#ee4400"]);
});

for (const type of ["pointy", "flat", "square"] as const) {
    test(`${type} export preserves the full canvas and original cell position after resizing`, async () => {
        const state = new HexMapState();
        const cell = { row: 1, column: 2 };
        state.paint(cell, "#11223380");
        state.paint({ row: 20, column: 20 }, "#ffffff");
        state.setGrid({ rows: 10, columns: 12, type });
        const size = getCanvasSize(state.grid);
        const canvas = new FakeExportCanvas(0, 0);
        await exportMapPng(state, {
            createCanvas: (width, height) => {
                canvas.width = width;
                canvas.height = height;
                return canvas;
            },
            download: () => undefined,
        }, null);

        assert.deepEqual({ width: canvas.width, height: canvas.height }, size);
        assert.deepEqual(canvas.context.starts, [getCellVertices(cell, type)[0]]);
        assert.deepEqual(canvas.context.colors, ["#11223380"]);
        assert.deepEqual(canvas.context.backgrounds, []);
    });
}

test("PNG export uses a black background, painted fills, and no grid strokes", async () => {
    const state = new HexMapState();
    state.paint({ row: 10, column: 10 }, "#ff0000");
    const size = getCanvasSize(state.grid);
    const canvases: FakeExportCanvas[] = [];
    const downloads: Array<{ blob: Blob; filename: string }> = [];

    const exported = await exportMapPng(state, {
        createCanvas: (width: number, height: number) => {
            const canvas = new FakeExportCanvas(width, height);
            canvases.push(canvas);
            return canvas;
        },
        download: (blob: Blob, filename: string) => downloads.push({ blob, filename }),
    });

    assert.equal(exported, true);
    const canvas = canvases[0];
    assert.deepEqual(
        { width: canvas.width, height: canvas.height },
        { width: size.width, height: size.height },
    );
    assert.deepEqual(canvas.context.backgrounds, [
        { color: "#000000", width: size.width, height: size.height },
    ]);
    assert.equal(canvas.context.fillCount, 1);
    assert.equal(canvas.context.strokeCount, 0);
    assert.equal(downloads.length, 1);
    assert.equal(downloads[0].filename, "map.png");
});

test("PNG export can use a selected color or keep its background transparent", async () => {
    const state = new HexMapState();
    state.paint({ row: 10, column: 10 }, "#ff0000");
    const canvases: FakeExportCanvas[] = [];
    const dependencies = {
        createCanvas: (width: number, height: number) => {
            const canvas = new FakeExportCanvas(width, height);
            canvases.push(canvas);
            return canvas;
        },
        download: () => undefined,
    };

    await exportMapPng(state, dependencies, "#123456");
    await exportMapPng(state, dependencies, null);

    assert.equal(canvases[0].context.backgrounds[0].color, "#123456");
    assert.deepEqual(canvases[1].context.backgrounds, []);
    assert.equal(canvases[1].context.fillCount, 1);
    assert.equal(canvases[1].context.strokeCount, 0);
});

test("background images retain their placement and opacity beneath paint, including on an empty map", async () => {
    const state = new HexMapState();
    const image = {
        source: {} as HTMLImageElement,
        placement: { left: -15, top: 22, width: 300, height: 200, size: 150, opacity: 65, background: true },
    };
    const canvases: FakeExportCanvas[] = [];
    const dependencies = {
        createCanvas: (width: number, height: number) => {
            const canvas = new FakeExportCanvas(width, height);
            canvases.push(canvas);
            return canvas;
        },
        download: () => undefined,
    };
    assert.equal(await exportMapPng(state, dependencies, null, image), true);
    assert.deepEqual(canvases[0].context.layers, ["image:-15,22,300,200,0.65"]);
    state.paint({ row: 3, column: 8 }, "#ff000080");
    await exportMapPng(state, dependencies, "#abcdef", image);
    assert.deepEqual(canvases[1].context.layers, ["background", "image:-15,22,300,200,0.65", "paint:1"]);
    assert.deepEqual(canvases[1].context.colors, ["#ff000080"]);
});

test("export grid covers all cells on a transparent canvas and stays behind a foreground image", async () => {
    const state = new HexMapState();
    state.setGrid({ rows: 3, columns: 4, type: "square" });
    state.paint({ row: 1, column: 1 }, "#ffffff");
    const canvas = new FakeExportCanvas(0, 0);
    const image = {
        source: {} as HTMLImageElement,
        placement: { left: 0, top: 0, width: 100, height: 100, size: 100, opacity: 50, background: false },
    };
    await exportMapPng(state, {
        createCanvas: () => canvas,
        download: () => undefined,
    }, null, image, true);
    assert.deepEqual(canvas.context.backgrounds, []);
    assert.equal(canvas.context.strokeCount, 12);
    assert.deepEqual(canvas.context.layers, ["paint:1", "image:0,0,100,100,0.5"]);
});

test("PNG export draws visible multiline labels above the foreground image", async () => {
    const state = new HexMapState();
    state.labels = [
        { x: 100, y: 100, text: "North\nGate", size: 20, color: "#ffff00", font: "fantasy", align: "center", opacity: 100 },
        { x: 5000, y: 100, text: "Hidden", size: 20, color: "#ffffff", font: "normal", align: "center", opacity: 100 },
    ];
    const canvas = new FakeExportCanvas(0, 0);
    await exportMapPng(state, {
        createCanvas: () => canvas,
        download: () => undefined,
    }, null, {
        source: {} as HTMLImageElement,
        placement: { left: 0, top: 0, width: 100, height: 100, size: 100, opacity: 50, background: false },
    });
    assert.deepEqual(canvas.context.layers, [
        "image:0,0,100,100,0.5", "text:North,100,88,#ffff00", "text:Gate,100,112,#ffff00",
    ]);
});

test("PNG generation failure rejects without downloading", async () => {
    const state = new HexMapState();
    state.paint({ row: 10, column: 10 }, "#ff0000");
    let downloadCount = 0;

    await assert.rejects(
        exportMapPng(state, {
            createCanvas: (width: number, height: number) =>
                new FakeExportCanvas(width, height, null),
            download: () => {
                downloadCount += 1;
            },
        }),
        /PNG image/,
    );
    assert.equal(downloadCount, 0);
    assert.equal(state.getColor({ row: 10, column: 10 }), "#ff0000");
});
