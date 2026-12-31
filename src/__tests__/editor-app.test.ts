import test from "node:test";
import assert from "node:assert/strict";

import { CanvasContext } from "../canvas-renderer";
import { AppElements, initializeEditor } from "../editor-app";
import { getCanvasSize, getCellCenter, getCellVertices } from "../hex-geometry";
import { DRAFT_KEY, readDraft, readImage } from "../draft";
import { exportMapPng } from "../png-export";

class FakeContext implements CanvasContext {
    font = "";
    textAlign: CanvasTextAlign = "center";
    textBaseline: CanvasTextBaseline = "middle";
    measureText(text: string) { return { width: text.length * 10 }; }
    fillText(): void {}
    fillStyle: string | CanvasGradient | CanvasPattern = "";
    strokeStyle: string | CanvasGradient | CanvasPattern = "";
    lineWidth = 0;
    globalCompositeOperation: GlobalCompositeOperation = "source-over";
    clearRect(): void {}
    fillStyles: string[] = [];
    strokeCount = 0;
    edges: string[] = [];
    private segments = 0;

    save(): void {}
    restore(): void {}
    clip(): void {}
    beginPath(): void { this.segments = 0; }
    moveTo(_x: number, _y: number): void {}
    lineTo(_x: number, _y: number): void { this.segments++; }
    closePath(): void {}
    fill(): void {
        this.fillStyles.push(this.globalCompositeOperation === "destination-out" ? "transparent" : String(this.fillStyle));
    }
    stroke(): void {
        this.strokeCount += 1;
        this.edges.push(...Array(this.segments).fill(String(this.strokeStyle)));
    }
}

class FakeButton {
    disabled = false;
    onclick: (() => void | Promise<void>) | null = null;
    private readonly attributes = new Map<string, string>();

    setAttribute(name: string, value: string): void {
        this.attributes.set(name, value);
    }

    getAttribute(name: string): string | null {
        return this.attributes.get(name) ?? null;
    }
}

class FakeRangeInput {
    disabled = false;
    min = "0";
    max = "100";
    value = "100";
    get valueAsNumber(): number { return this.value === "" ? NaN : Number(this.value); }
    oninput: (() => void) | null = null;
}

class FakeDialog {
    oncancel: ((event: Event) => void) | null = null;
    open = false;
    showCount = 0;
    closeCount = 0;

    showModal(): void {
        this.open = true;
        this.showCount += 1;
    }

    close(): void {
        this.open = false;
        this.closeCount += 1;
    }
}

function createElements(storage?: Storage): {
    elements: AppElements;
    context: FakeContext;
    previewContext: FakeContext & { circle?: { x: number; y: number; radius: number } };
    canvas: {
        width: number;
        height: number;
        onpointerdown: ((event: PointerEvent) => void) | null;
        onpointermove: ((event: PointerEvent) => void) | null;
        onpointerup: ((event: PointerEvent) => void) | null;
    };
    brush: { color: string; sampling: boolean };
    canvasColor: { color: string; sampling: boolean };
    paintButton: FakeButton;
    eraserButton: FakeButton;
    panButton: FakeButton;
    view: EventTarget;
    canvasSettingsButton: FakeButton;
    image: { hidden: boolean; style: CSSStyleDeclaration };
    imageInput: { value: string; files: File[] | null; onchange: (() => Promise<void>) | null };
    imageSizeInput: FakeRangeInput;
    imageOpacityInput: FakeRangeInput;
    exportButton: FakeButton;
    exportDialog: FakeDialog;
    exportColor: { color: string };
    exportMode: { value: string };
    exportCancelButton: FakeButton;
    exportConfirmButton: FakeButton;
    exportError: { textContent: string | null };
    viewport: {
        scrollWidth: number;
        scrollHeight: number;
        clientWidth: number;
        clientHeight: number;
        scrollLeft: number;
        scrollTop: number;
    };
    status: { textContent: string | null };
} {
    const context = new FakeContext();
    const previewContext = Object.assign(new FakeContext(), {
        translate: () => {},
        circle: undefined as { x: number; y: number; radius: number } | undefined,
        arc(x: number, y: number, radius: number) {
            this.circle = { x, y, radius };
        },
    });
    const view = Object.assign(new EventTarget(), { localStorage: storage });
    const canvas = {
        ownerDocument: { defaultView: view },
        style: {},
        setAttribute: () => {},
        focus: () => {},
        setPointerCapture: () => {},
        hasPointerCapture: () => false,
        releasePointerCapture: () => {},
        width: 0,
        height: 0,
        onpointerdown: null as ((event: PointerEvent) => void) | null,
        onpointermove: null as ((event: PointerEvent) => void) | null,
        onpointerup: null as ((event: PointerEvent) => void) | null,
        onpointerleave: null as (() => void) | null,
        getContext: () => context,
        getBoundingClientRect: () => ({
            left: 0,
            top: 0,
            width: canvas.width,
            height: canvas.height,
        }),
    };
    const brush = {
        color: "#ffffff",
        sampling: false,
        setColor(color: string) { this.color = color; },
        sample(color: string | undefined) {
            if (color) {
                this.color = color;
                this.sampling = false;
            }
        },
        close() { this.sampling = false; },
    };
    const paintButton = new FakeButton();
    const eraserButton = new FakeButton();
    const panButton = new FakeButton();
    const canvasSettingsButton = new FakeButton();
    const canvasColor = { ...brush, color: "#000000" };
    const dimensions = () => ({
        value: "30",
        get valueAsNumber() { return Number(this.value); },
    });
    const showGridInput = { checked: true, onchange: null as (() => void) | null };
    const image = {
        hidden: true,
        style: {} as CSSStyleDeclaration,
        onpointerdown: null,
        onpointermove: null,
        onpointerup: null,
        onpointercancel: null,
        setPointerCapture: () => {},
        removeAttribute: () => {},
    };
    const imageInput = {
        value: "", files: null as File[] | null, onchange: null as (() => Promise<void>) | null,
    };
    const removeImageButton = new FakeButton();
    const imageSizeInput = new FakeRangeInput();
    const imageOpacityInput = new FakeRangeInput();
    imageOpacityInput.value = "50";
    const workspace = { querySelector: () => image };
    const exportButton = new FakeButton();
    const exportDialog = new FakeDialog();
    const exportColor = { ...brush, color: "#000000" };
    const exportMode = { value: "current" };
    const exportCancelButton = new FakeButton();
    const exportConfirmButton = new FakeButton();
    const exportError = { textContent: null as string | null };
    const viewport = {
        style: {},
        scrollWidth: 3600,
        scrollHeight: 3040,
        clientWidth: 900,
        clientHeight: 600,
        scrollLeft: 0,
        scrollTop: 0,
    };
    const status = { textContent: null as string | null };
    const textButtons = [{ font: "mono" }, { align: "right" }]
        .map(dataset => Object.assign(new FakeButton(), { dataset, style: {} }));

    return {
        elements: {
            canvas: canvas as unknown as HTMLCanvasElement,
            brush,
            text: {
                button: new FakeButton() as unknown as HTMLButtonElement,
                settings: { hidden: true } as HTMLElement,
                controls: { hidden: false, querySelectorAll: () => textButtons } as unknown as HTMLElement,
                layer: {
                    getContext: () => ({
                        clearRect() {}, strokeRect() {}, fillText() {}, save() {}, restore() {}, setLineDash() {},
                        measureText: (value: string) => ({ width: value.length * 10 }),
                    }),
                } as unknown as HTMLCanvasElement,
                input: { hidden: true, value: "", focus() {} } as HTMLTextAreaElement,
                color: {
                    ...brush,
                    sample(color: string | undefined) {
                        if (color) {
                            this.setColor(color);
                            this.onChange?.();
                            this.close();
                        }
                    },
                },
                size: { min: "8", max: "100", value: "24" } as HTMLInputElement,
                sizeValue: new FakeRangeInput() as unknown as HTMLInputElement,
                opacity: new FakeRangeInput() as unknown as HTMLInputElement,
                opacityValue: new FakeRangeInput() as unknown as HTMLInputElement,
                remove: new FakeButton() as unknown as HTMLButtonElement,
            },
            outlineInput: { checked: false } as HTMLInputElement,
            outlinePanel: { hidden: true } as HTMLElement,
            outlineColor: { ...brush, color: "#000000" },
            outlineOpacityInput: { min: "0", max: "100", value: "100" } as HTMLInputElement,
            outlineOpacityValue: new FakeRangeInput() as unknown as HTMLInputElement,
            outlineThicknessInput: { min: "1", max: "10", value: "2" } as HTMLInputElement,
            outlineThicknessValue: new FakeRangeInput() as unknown as HTMLInputElement,
            preview: { hidden: true, style: {}, getContext: () => previewContext } as unknown as HTMLCanvasElement,
            eraserSizeInput: { min: "1", max: "20", value: "1" } as HTMLInputElement,
            eraserSizeValue: new FakeRangeInput() as unknown as HTMLInputElement,
            brushSizeInput: { min: "1", max: "20", value: "1" } as HTMLInputElement,
            brushSizeValue: new FakeRangeInput() as unknown as HTMLInputElement,
            brushOpacityInput: { min: "0", max: "100", value: "100" } as HTMLInputElement,
            brushOpacityValue: new FakeRangeInput() as unknown as HTMLInputElement,
            selectButton: new FakeButton() as unknown as HTMLButtonElement,
            marquee: { hidden: true, style: {} } as HTMLElement,
            selectionSettings: { hidden: true } as HTMLElement,
            selectionInfo: { textContent: "" } as HTMLElement,
            selectionProperties: { hidden: true } as HTMLElement,
            selectionColor: { ...brush },
            selectionOpacityInput: new FakeRangeInput() as unknown as HTMLInputElement,
            selectionOpacityValue: new FakeRangeInput() as unknown as HTMLInputElement,
            paintButton: paintButton as unknown as HTMLButtonElement,
            eraserButton: eraserButton as unknown as HTMLButtonElement,
            undoButton: new FakeButton() as unknown as HTMLButtonElement,
            redoButton: new FakeButton() as unknown as HTMLButtonElement,
            panButton: panButton as unknown as HTMLButtonElement,
            panSettings: { hidden: true } as HTMLElement,
            brushSettings: { hidden: false } as HTMLElement,
            eraserSettings: { hidden: true } as HTMLElement,
            canvasPanel: { hidden: true } as HTMLElement,
            imageControls: { hidden: true } as HTMLElement,
            chooseImageButton: new FakeButton() as unknown as HTMLButtonElement,
            menu: { hidePopover: () => {} } as HTMLElement,
            saveMapButton: new FakeButton() as unknown as HTMLButtonElement,
            loadMapButton: new FakeButton() as unknown as HTMLButtonElement,
            mapInput: { value: "", files: null, click() {} } as unknown as HTMLInputElement,
            download: () => {},
            canvasSettingsButton: canvasSettingsButton as unknown as HTMLButtonElement,
            canvasColor,
            columnsInput: dimensions() as HTMLInputElement,
            rowsInput: dimensions() as HTMLInputElement,
            gridTypeInput: { value: "pointy", selectedOptions: [{ textContent: "Pointy hex" }] } as unknown as HTMLSelectElement,
            imageLayerInput: { value: "foreground" } as HTMLSelectElement,
            showGridInput: showGridInput as unknown as HTMLInputElement,
            imageInput: imageInput as unknown as HTMLInputElement,
            removeImageButton: removeImageButton as unknown as HTMLButtonElement,
            imageSizeInput: imageSizeInput as unknown as HTMLInputElement,
            imageSizeValue: { textContent: "100%" } as HTMLElement,
            imageOpacityInput: imageOpacityInput as unknown as HTMLInputElement,
            imageOpacityValue: new FakeRangeInput() as unknown as HTMLInputElement,
            workspace: workspace as unknown as HTMLElement,
            exportButton: exportButton as unknown as HTMLButtonElement,
            exportDialog: exportDialog as unknown as HTMLDialogElement,
            exportColor,
            exportMode: exportMode as RadioNodeList,
            exportGrid: { checked: false } as HTMLInputElement,
            exportCancelButton: exportCancelButton as unknown as HTMLButtonElement,
            exportConfirmButton: exportConfirmButton as unknown as HTMLButtonElement,
            exportError: exportError as unknown as HTMLElement,
            viewport: viewport as unknown as HTMLElement,
            status: status as unknown as HTMLElement,
        },
        context,
        previewContext,
        canvas,
        brush,
        canvasColor,
        paintButton,
        eraserButton,
        panButton,
        view,
        canvasSettingsButton,
        image,
        imageInput,
        imageSizeInput,
        imageOpacityInput,
        exportButton,
        exportDialog,
        exportColor,
        exportMode,
        exportCancelButton,
        exportConfirmButton,
        exportError,
        viewport,
        status,
    };
}

function pointerAt(x: number, y: number, button = 0, buttons = 1): PointerEvent {
    return { clientX: x, clientY: y, button, buttons, pointerId: 1, preventDefault() {} } as PointerEvent;
}

function space(view: EventTarget, type: "keydown" | "keyup", repeat = false): void {
    view.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code: "Space", repeat }));
}

function shortcut(view: EventTarget, code: string, shiftKey = false): void {
    view.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), {
        code, ctrlKey: true, shiftKey,
    }));
}

test("S, B, T and E switch tools without interfering with modified shortcuts or an open dialog", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { view, elements } = fixture;
    const press = (code: string, modifiers = {}) => view.dispatchEvent(
        Object.assign(new Event("keydown", { cancelable: true }), { code, ...modifiers }),
    );
    press("KeyS");
    assert.equal(elements.selectionSettings.hidden, false);
    press("KeyB");
    assert.equal(elements.brushSettings.hidden, false);
    press("KeyT");
    assert.equal(elements.text.settings.hidden, false);
    press("KeyE");
    assert.equal(elements.eraserSettings.hidden, false);
    assert.equal(press("KeyS", { ctrlKey: true }), true);
    assert.equal(press("KeyB", { altKey: true }), true);
    fixture.exportDialog.showModal();
    press("KeyS");
    assert.equal(elements.eraserSettings.hidden, false);
});

test("Text outlines the topmost label under the pointer without selecting it", () => {
    const storage = draftStorage();
    const label = { x: 100, y: 120, text: "Gate", size: 24, color: "#ffffff" };
    storage.setItem(DRAFT_KEY, JSON.stringify({
        grid: { rows: 30, columns: 30, type: "pointy" },
        cells: [], background: "#000000", brush: "#ffffff", showGrid: true, opacity: 100,
        labels: [label, { ...label, text: "North Gate" }],
    }));
    const { elements, canvas } = createElements(storage);
    const outlines: number[] = [];
    const context = {
        clearRect() { outlines.length = 0; },
        strokeRect(_x: number, _y: number, width: number) { outlines.push(width); },
        fillText() {}, save() {}, restore() {}, setLineDash() {},
        measureText: (value: string) => ({ width: value.length * 10 }),
    };
    elements.text.layer = { getContext: () => context } as unknown as HTMLCanvasElement;
    initializeEditor(elements, async () => true);
    elements.text.button.onclick?.(new Event("click") as PointerEvent);
    canvas.onpointermove?.(pointerAt(100, 120, -1, 0));
    assert.deepEqual(outlines, [106, 106]);
    assert.equal(elements.text.input.hidden, true);
    assert.equal(elements.undoButton.disabled, true);
    elements.canvas.onpointerleave?.(pointerAt(-1, 120, -1, 0));
    assert.deepEqual(outlines, []);
    canvas.onpointermove?.(pointerAt(100, 120, -1, 0));
    canvas.onpointerdown?.(pointerAt(100, 120));
    canvas.onpointerup?.(pointerAt(100, 120, 0, 0));
    assert.equal(elements.text.input.value, "North Gate");
    canvas.onpointermove?.(pointerAt(300, 300, -1, 0));
    assert.deepEqual(outlines, [106, 106]);
    elements.paintButton.onclick?.(new Event("click") as PointerEvent);
    assert.deepEqual(outlines, []);
});

test("the text eyedropper picks a painted color without placing a label", () => {
    const storage = draftStorage();
    const { elements, canvas, brush } = createElements(storage);
    initializeEditor(elements, async () => true);
    brush.color = "#226688";
    const { x, y } = getCellCenter({ row: 5, column: 5 });
    canvas.onpointerdown?.(pointerAt(x, y));
    canvas.onpointerup?.(pointerAt(x, y));
    const { text } = elements;
    text.button.onclick?.(new Event("click") as PointerEvent);
    Object.assign(text.color, { sampling: true });
    canvas.onpointerdown?.(pointerAt(x, y));
    canvas.onpointerup?.(pointerAt(x, y));
    assert.equal(text.color.color, "#226688");
    assert.equal(text.input.hidden, true);
    canvas.onpointerdown?.(pointerAt(x + 100, y));
    canvas.onpointerup?.(pointerAt(x + 100, y));
    text.input.value = "Gate";
    text.input.oninput?.(new Event("input") as InputEvent);
    text.input.onblur?.(new Event("blur") as FocusEvent);
    assert.equal(readDraft(storage)?.labels?.[0].color, "#226688");
});

test("Text exposes formatting before placement and applies it to the next label", () => {
    const storage = draftStorage();
    const { elements, canvas } = createElements(storage);
    initializeEditor(elements, async () => true);
    const { text } = elements;
    text.button.onclick?.(new Event("click") as PointerEvent);
    assert.equal(text.settings.hidden, false);
    assert.equal(text.controls.hidden, false);
    assert.equal(text.input.hidden, true);
    text.sizeValue.value = "32";
    text.sizeValue.onchange?.(new Event("change"));
    text.color.setColor("#ff5500");
    text.color.onChange?.();
    text.controls.querySelectorAll<HTMLButtonElement>("button")[0].onclick?.(new Event("click") as PointerEvent);
    assert.equal(elements.undoButton.disabled, true);
    canvas.onpointerdown?.(pointerAt(100, 120));
    canvas.onpointerup?.(pointerAt(100, 120));
    assert.equal(text.input.hidden, false);
    text.input.value = "Gate";
    text.input.oninput?.(new Event("input") as InputEvent);
    text.input.onblur?.(new Event("blur") as FocusEvent);
    assert.deepEqual(readDraft(storage)?.labels?.[0], {
        x: 100, y: 120, text: "Gate", size: 32, color: "#ff5500", font: "mono", align: "center", opacity: 100,
    });
    text.remove.onclick?.(new Event("click") as PointerEvent);
    assert.equal(text.controls.hidden, false);
    assert.equal(text.input.hidden, true);
});

test("text labels can be placed, styled, moved, restored and deleted independently of paint", () => {
    const storage = draftStorage();
    const fixture = createElements(storage);
    const { elements, canvas, view } = fixture;
    initializeEditor(elements, async () => true);
    const { text } = elements;
    text.button.onclick?.(new Event("click") as PointerEvent);
    canvas.onpointerdown?.(pointerAt(100, 120));
    canvas.onpointerup?.(pointerAt(100, 120));
    assert.equal(text.controls.hidden, false);
    assert.equal(elements.exportButton.disabled, true);
    text.input.value = "North\nGate";
    text.input.oninput?.(new Event("input") as InputEvent);
    text.input.onblur?.(new Event("blur") as FocusEvent);
    assert.equal(elements.exportButton.disabled, false);
    const buttons = text.controls.querySelectorAll<HTMLButtonElement>("button");
    text.size.value = "36";
    text.size.oninput?.(new Event("input") as InputEvent);
    text.size.onchange?.(new Event("change"));
    assert.equal(text.sizeValue.value, "36");
    for (const button of Array.from(buttons)) {
        button.onclick?.(new Event("click") as PointerEvent);
    }
    text.opacityValue.value = "70";
    text.opacityValue.onchange?.(new Event("change"));
    text.color.setColor("#ff5500");
    text.color.onChange?.();
    canvas.onpointerdown?.(pointerAt(100, 120));
    canvas.onpointermove?.(pointerAt(120, 140, -1, 1));
    canvas.onpointerup?.(pointerAt(130, 150, 0, 0));
    assert.deepEqual(readDraft(storage)?.labels, [
        { x: 130, y: 150, text: "North\nGate", size: 36, color: "#ff5500", font: "mono", align: "right", opacity: 70 },
    ]);
    shortcut(view, "KeyZ");
    assert.equal(readDraft(storage)?.labels?.[0].x, 100);
    shortcut(view, "KeyY");
    const reloaded = createElements(storage);
    initializeEditor(reloaded.elements, async () => true);
    reloaded.elements.text.button.onclick?.(new Event("click") as PointerEvent);
    reloaded.canvas.onpointerdown?.(pointerAt(130, 150));
    reloaded.canvas.onpointerup?.(pointerAt(130, 150));
    assert.equal(reloaded.elements.text.input.value, "North\nGate");
    assert.equal(reloaded.elements.text.size.value, "36");
    reloaded.elements.text.remove.onclick?.(new Event("click") as PointerEvent);
    assert.deepEqual(readDraft(storage)?.labels, []);
    assert.equal(reloaded.elements.exportButton.disabled, true);
});

test("copy and paste duplicate a formatted label without changing the source or intercepting field edits", () => {
    const storage = draftStorage();
    const label = { x: 100, y: 120, text: "Gate", size: 28, color: "#ffaa00", opacity: 75, font: "hand", align: "right" };
    storage.setItem(DRAFT_KEY, JSON.stringify({
        grid: { rows: 30, columns: 30, type: "pointy" },
        cells: [], background: "#000000", brush: "#ffffff", showGrid: true, opacity: 100, labels: [label],
    }));
    const { elements, canvas, view } = createElements(storage);
    initializeEditor(elements, async () => true);
    elements.text.button.onclick?.(new Event("click") as PointerEvent);
    canvas.onpointerdown?.(pointerAt(100, 120));
    canvas.onpointerup?.(pointerAt(100, 120));
    const data = new Map<string, string>();
    const clipboard = (type: string, field = false) => {
        const event = Object.assign(new Event(type, { cancelable: true }), {
            clipboardData: {
                getData: (format: string) => data.get(format) ?? "",
                setData: (format: string, value: string) => data.set(format, value),
            },
        });
        if (field) {
            Object.defineProperty(event, "target", { value: { closest: () => elements.text.input } });
        }
        view.dispatchEvent(event);
        return event.defaultPrevented;
    };
    assert.equal(clipboard("copy"), true);
    assert.equal(data.get("text/plain"), label.text);
    assert.equal(clipboard("paste", true), false);
    canvas.onpointermove?.(pointerAt(320, 240, -1, 0));
    assert.equal(clipboard("paste"), true);
    // The canvas moves under a stationary pointer when the viewport scrolls.
    elements.canvas.getBoundingClientRect = () => ({
        left: -50, top: -80, width: canvas.width, height: canvas.height,
    } as DOMRect);
    assert.equal(clipboard("paste"), true);
    const labels = readDraft(storage)?.labels;
    assert.equal(labels?.length, 3);
    assert.deepEqual(labels?.[0], label);
    assert.deepEqual(labels?.[1], { ...label, x: 320, y: 240 });
    assert.deepEqual(labels?.[2], { ...label, x: 370, y: 320 });
    shortcut(view, "KeyZ");
    assert.equal(readDraft(storage)?.labels?.length, 2);
    data.set("application/x-ttrpg-map-label", "{");
    assert.equal(clipboard("paste"), false);
    assert.equal(readDraft(storage)?.labels?.length, 2);
});

test("Delete and Backspace remove only the selected object and leave field editing alone", () => {
    const storage = draftStorage();
    const { elements, canvas, view } = createElements(storage);
    initializeEditor(elements, async () => true);
    const press = (key: string, inField = false) => {
        const event = Object.assign(new Event("keydown", { cancelable: true }), { key });
        if (inField) {
            Object.defineProperty(event, "target", { value: { closest: () => elements.text.input } });
        }
        view.dispatchEvent(event);
        return event.defaultPrevented;
    };
    const click = (column: number) => {
        const { x, y } = getCellCenter({ row: 5, column });
        canvas.onpointerdown?.(pointerAt(x, y));
        canvas.onpointerup?.(pointerAt(x, y));
    };
    click(1);
    click(2);
    click(5);
    elements.selectButton.onclick?.(new Event("click") as PointerEvent);
    click(1);
    assert.equal(press("Delete"), true);
    assert.deepEqual(readDraft(storage)?.cells.map(entry => entry.cell.column), [5]);
    assert.equal(elements.selectionProperties.hidden, true);
    shortcut(view, "KeyZ");
    assert.equal(elements.selectionInfo.textContent, "2 cells selected");
    assert.equal(readDraft(storage)?.cells.length, 3);
    elements.text.button.onclick?.(new Event("click") as PointerEvent);
    click(7);
    elements.text.input.value = "Gate";
    elements.text.input.oninput?.(new Event("input") as InputEvent);
    assert.equal(press("Backspace", true), false);
    elements.text.input.onblur?.(new Event("blur") as FocusEvent);
    assert.equal(press("Backspace"), true);
    assert.deepEqual(readDraft(storage)?.labels, []);
    assert.equal(readDraft(storage)?.cells.length, 3);
    shortcut(view, "KeyZ");
    assert.equal(readDraft(storage)?.labels?.[0].text, "Gate");
});

test("undo and redo group strokes, skip no-ops and clear redo after a new edit", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { canvas, view, elements } = fixture;
    const start = getCellCenter({ row: 4, column: 1 });
    const end = getCellCenter({ row: 4, column: 5 });
    const stroke = (button: number) => {
        canvas.onpointerdown?.(pointerAt(start.x, start.y, button));
        canvas.onpointermove?.(pointerAt(end.x, end.y, -1, button === 2 ? 2 : 1));
        canvas.onpointerup?.(pointerAt(end.x, end.y));
    };
    assert.equal(elements.undoButton.disabled, true);
    assert.equal(elements.redoButton.disabled, true);
    stroke(0);
    stroke(0);
    assert.equal(elements.undoButton.disabled, false);
    shortcut(view, "KeyZ");
    assert.equal(elements.exportButton.disabled, true);
    assert.equal(elements.undoButton.disabled, true);
    assert.equal(elements.redoButton.disabled, false);
    shortcut(view, "KeyZ", true);
    assert.equal(elements.exportButton.disabled, false);
    stroke(2);
    assert.equal(elements.exportButton.disabled, true);
    elements.undoButton.onclick?.(new Event("click") as PointerEvent);
    assert.equal(elements.exportButton.disabled, false);
    elements.redoButton.onclick?.(new Event("click") as PointerEvent);
    assert.equal(elements.exportButton.disabled, true);
    shortcut(view, "KeyZ");
    shortcut(view, "KeyY");
    assert.equal(elements.exportButton.disabled, true);
    shortcut(view, "KeyZ");
    fixture.brush.color = "#123456";
    stroke(0);
    assert.equal(elements.redoButton.disabled, true);
    shortcut(view, "KeyZ");
    assert.equal(elements.exportButton.disabled, false);
    shortcut(view, "KeyZ");
    assert.equal(elements.exportButton.disabled, true);
});

test("undo and redo restore the selection before and after a color merge", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { canvas, view, elements } = fixture;
    const click = (column: number) => {
        const center = getCellCenter({ row: 5, column });
        canvas.onpointerdown?.(pointerAt(center.x, center.y));
        canvas.onpointerup?.(pointerAt(center.x, center.y));
    };
    click(1);
    fixture.brush.color = "#112233";
    click(2);
    elements.selectButton.onclick?.(new Event("click") as PointerEvent);
    click(1);
    elements.selectionColor.setColor("#112233");
    elements.selectionColor.onChange?.();
    assert.equal(elements.selectionInfo.textContent, "2 cells selected");
    shortcut(view, "KeyZ");
    assert.equal(elements.selectionInfo.textContent, "1 cell selected");
    assert.equal(elements.selectionColor.color, "#ffffff");
    shortcut(view, "KeyY");
    assert.equal(elements.selectionInfo.textContent, "2 cells selected");
    assert.equal(elements.selectionColor.color, "#112233");
});

test("undo restores grid settings and persists the restored draft", () => {
    const storage = draftStorage();
    const fixture = createElements(storage);
    initializeEditor(fixture.elements, async () => true);
    const { elements, view } = fixture;
    const originalColumns = elements.columnsInput.value;
    elements.columnsInput.value = "12";
    elements.columnsInput.onchange?.(new Event("change"));
    fixture.canvasColor.color = "#123456";
    elements.canvasColor.onChange?.();
    shortcut(view, "KeyZ");
    assert.equal(fixture.canvasColor.color, "#000000");
    shortcut(view, "KeyZ");
    assert.equal(elements.columnsInput.value, originalColumns);
    const next = createElements(storage);
    initializeEditor(next.elements, async () => true);
    assert.equal(next.elements.columnsInput.value, originalColumns);
    assert.equal(next.canvasColor.color, "#000000");
    assert.equal(next.elements.undoButton.disabled, true);
});

test("Pan moves the viewport with the left button and leaves the map untouched", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { viewport, canvas, panButton } = fixture;
    const { scrollLeft, scrollTop } = viewport;
    panButton.onclick?.();
    assert.equal(panButton.getAttribute("aria-pressed"), "true");
    assert.equal(fixture.elements.panSettings.hidden, false);
    canvas.onpointerdown?.(pointerAt(500, 500));
    canvas.onpointermove?.(pointerAt(550, 480));
    canvas.onpointerup?.(pointerAt(550, 480));
    canvas.onpointermove?.(pointerAt(600, 450));
    assert.equal(viewport.scrollLeft, scrollLeft - 50);
    assert.equal(viewport.scrollTop, scrollTop + 20);
    assert.equal(fixture.exportButton.disabled, true);
    space(fixture.view, "keydown");
    space(fixture.view, "keyup");
    assert.equal(panButton.getAttribute("aria-pressed"), "true");
});

test("The wheel changes only the active tool size and preserves scrolling for Pan", () => {
    const storage = draftStorage();
    const { elements, eraserButton, panButton } = createElements(storage);
    initializeEditor(elements, async () => true);
    const wheel = (deltaY: number) => {
        const event = Object.assign(new Event("wheel", { cancelable: true }), { deltaY });
        elements.viewport.onwheel?.(event as WheelEvent);
        return event.defaultPrevented;
    };

    assert.equal(wheel(100), true);
    assert.equal(elements.brushSizeInput.value, "1");
    wheel(-100);
    assert.equal(elements.brushSizeValue.value, "2");
    eraserButton.onclick?.();
    wheel(-100);
    wheel(-100);
    wheel(100);
    assert.equal(elements.eraserSizeValue.value, "2");
    assert.equal(readDraft(storage)?.brushSize, 2);
    assert.equal(readDraft(storage)?.eraserSize, 2);
    panButton.onclick?.();
    assert.equal(wheel(-100), false);
});

test("the wheel changes the next text size and resizes a selected label with undo", () => {
    const storage = draftStorage();
    const { elements, canvas, view } = createElements(storage);
    initializeEditor(elements, async () => true);
    const { text } = elements;
    text.button.onclick?.(new Event("click") as PointerEvent);
    const wheel = (deltaY: number, ctrlKey = false) => {
        const event = Object.assign(new Event("wheel", { cancelable: true }), { deltaY, ctrlKey });
        elements.viewport.onwheel?.(event as WheelEvent);
        return event.defaultPrevented;
    };
    assert.equal(wheel(-100), true);
    canvas.onpointerdown?.(pointerAt(100, 120));
    canvas.onpointerup?.(pointerAt(100, 120));
    text.input.value = "Gate";
    text.input.oninput?.(new Event("input") as InputEvent);
    text.input.onblur?.(new Event("blur") as FocusEvent);
    assert.equal(readDraft(storage)?.labels?.[0].size, 25);
    assert.equal(wheel(100, true), false);
    wheel(100);
    assert.equal(text.size.value, "24");
    assert.equal(text.sizeValue.value, "24");
    assert.equal(readDraft(storage)?.labels?.[0].size, 24);
    shortcut(view, "KeyZ");
    assert.equal(readDraft(storage)?.labels?.[0].size, 25);
});

test("Middle-button drag pans while Paint stays active", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { canvas, viewport, paintButton } = fixture;
    const { scrollLeft, scrollTop } = viewport;
    const cursor = fixture.elements.canvas.style.cursor;
    canvas.onpointerdown?.(pointerAt(500, 500, 1, 4));
    canvas.onpointermove?.(pointerAt(450, 520, -1, 4));
    canvas.onpointerup?.(pointerAt(450, 520, 1, 0));
    canvas.onpointermove?.(pointerAt(400, 540, -1, 0));
    assert.equal(viewport.scrollLeft, scrollLeft + 50);
    assert.equal(viewport.scrollTop, scrollTop - 20);
    assert.equal(paintButton.getAttribute("aria-pressed"), "true");
    assert.equal(fixture.elements.canvas.style.cursor, cursor);
    assert.equal(fixture.exportButton.disabled, true);
});

test("Space temporarily selects Pan and restores the previous tool on release or blur", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { canvas, view, viewport, panButton, paintButton, canvasSettingsButton } = fixture;
    const { scrollLeft } = viewport;
    space(view, "keydown");
    space(view, "keydown", true);
    assert.equal(panButton.getAttribute("aria-pressed"), "true");
    canvas.onpointerdown?.(pointerAt(500, 500));
    canvas.onpointermove?.(pointerAt(460, 500));
    space(view, "keyup");
    canvas.onpointermove?.(pointerAt(420, 500));
    assert.equal(viewport.scrollLeft, scrollLeft + 40);
    assert.equal(paintButton.getAttribute("aria-pressed"), "true");
    assert.equal(fixture.exportButton.disabled, true);
    canvasSettingsButton.onclick?.();
    space(view, "keydown");
    view.dispatchEvent(new Event("blur"));
    assert.equal(canvasSettingsButton.getAttribute("aria-pressed"), "true");
});

test("editor initializes centered with Paint active and export disabled", () => {
    const fixture = createElements();

    initializeEditor(fixture.elements, async () => true);

    assert.equal(fixture.paintButton.getAttribute("aria-pressed"), "true");
    assert.equal(fixture.eraserButton.getAttribute("aria-pressed"), "false");
    assert.equal(fixture.elements.imageControls.hidden, true);
    assert.equal(fixture.exportButton.disabled, true);
    assert.equal(
        fixture.viewport.scrollLeft,
        (fixture.viewport.scrollWidth - fixture.viewport.clientWidth) / 2,
    );
    assert.equal(
        fixture.viewport.scrollTop,
        (fixture.viewport.scrollHeight - fixture.viewport.clientHeight) / 2,
    );
});

test("a held stroke resumes on re-entry without bridging the gap and undoes as one edit", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { canvas } = fixture.elements;
    const start = getCellCenter({ row: 5, column: 1 });
    const end = getCellCenter({ row: 5, column: 10 });
    fixture.context.fillStyles.length = 0;
    fixture.canvas.onpointerdown?.(pointerAt(start.x, start.y));
    canvas.onpointerleave?.(pointerAt(-1, start.y, -1, 1));
    assert.equal(fixture.elements.preview.hidden, true);
    canvas.onpointerenter?.(pointerAt(end.x, end.y, -1, 1));
    fixture.canvas.onpointerup?.(pointerAt(end.x, end.y, 0, 0));
    assert.deepEqual(fixture.context.fillStyles, ["#ffffff", "#ffffff"]);
    shortcut(fixture.view, "KeyZ");
    assert.equal(fixture.exportButton.disabled, true);
});

test("a stroke uses the final pointer position even when there is no move event", () => {
    const storage = draftStorage();
    const { elements, canvas, view } = createElements(storage);
    initializeEditor(elements, async () => true);
    const start = getCellCenter({ row: 2, column: 2 });
    const end = getCellCenter({ row: 2, column: 4 });
    canvas.onpointerdown?.(pointerAt(start.x, start.y));
    canvas.onpointerup?.(pointerAt(end.x, end.y, 0, 0));
    assert.deepEqual(readDraft(storage)?.cells.map(entry => entry.cell.column), [2, 3, 4]);
    shortcut(view, "KeyZ");
    assert.deepEqual(readDraft(storage)?.cells, []);
});

test("a move reporting a released button finishes the stroke even without pointerup", () => {
    const storage = draftStorage();
    const fixture = createElements(storage);
    initializeEditor(fixture.elements, async () => true);
    const { x, y } = getCellCenter({ row: 2, column: 2 });
    fixture.canvas.onpointerdown?.(pointerAt(x, y));
    fixture.canvas.onpointermove?.(pointerAt(x, y, -1, 0));
    assert.equal(fixture.elements.undoButton.disabled, false);
    assert.equal(readDraft(storage)?.cells.length, 1);
    shortcut(fixture.view, "KeyZ");
    assert.equal(fixture.exportButton.disabled, true);
});

test("captured right drag resumes after leaving and stops when released outside", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { canvas } = fixture.elements;
    const start = getCellCenter({ row: 5, column: 1 });
    const end = getCellCenter({ row: 5, column: 10 });
    for (const point of [start, end]) {
        fixture.canvas.onpointerdown?.(pointerAt(point.x, point.y));
        fixture.canvas.onpointerup?.(pointerAt(point.x, point.y, 0, 0));
    }
    fixture.canvas.onpointerdown?.(pointerAt(start.x, start.y, 2, 2));
    fixture.canvas.onpointermove?.(pointerAt(-1, start.y, -1, 2));
    fixture.canvas.onpointermove?.(pointerAt(end.x, end.y, -1, 2));
    assert.equal(fixture.exportButton.disabled, true);
    fixture.canvas.onpointerup?.(pointerAt(-1, end.y, 2, 0));
    canvas.onpointerenter?.(pointerAt(start.x, start.y, -1, 0));
    fixture.canvas.onpointermove?.(pointerAt(end.x, end.y, -1, 0));
    assert.equal(fixture.exportButton.disabled, true);
    shortcut(fixture.view, "KeyZ");
    assert.equal(fixture.exportButton.disabled, false);
});

test("a malformed outline does not prevent recovery of the painted cell", () => {
    const storage = draftStorage();
    storage.setItem(DRAFT_KEY, JSON.stringify({
        grid: { rows: 10, columns: 10, type: "square" },
        cells: [{
            cell: { row: 1, column: 1 }, color: "#abcdef",
            outline: { color: ["#ff0000"], thickness: 2 },
        }],
        background: "#000000", brush: "#ffffff", showGrid: true, opacity: 100,
    }));
    const { elements, context } = createElements(storage);
    initializeEditor(elements, async () => true);
    assert.ok(context.fillStyles.includes("#abcdef"));
    assert.equal(context.edges.includes("#ff0000"), false);
});

test("saved outline transparency loads as the equivalent opacity", () => {
    const storage = draftStorage();
    storage.setItem(DRAFT_KEY, JSON.stringify({
        grid: { rows: 30, columns: 30, type: "pointy" },
        cells: [], background: "#000000", brush: "#ffffff", showGrid: true, opacity: 100,
        outlineTransparency: 25,
    }));
    const reloaded = createElements(storage);
    initializeEditor(reloaded.elements, async () => true);
    assert.equal(reloaded.elements.outlineOpacityValue.value, "75");
});

test("a transparent fill can carry an independently colored, translucent outline", () => {
    const storage = draftStorage();
    const { elements, canvas, context } = createElements(storage);
    initializeEditor(elements, async () => true);
    elements.outlineInput.checked = true;
    elements.outlineInput.onchange?.(new Event("change"));
    elements.outlineColor.setColor("#ff0000");
    elements.brushOpacityValue.value = "0";
    elements.brushOpacityValue.onchange?.(new Event("change"));
    elements.outlineOpacityValue.value = "50";
    elements.outlineOpacityValue.onchange?.(new Event("change"));
    elements.outlineThicknessValue.value = "5";
    elements.outlineThicknessValue.onchange?.(new Event("change"));
    const { x, y } = getCellCenter({ row: 5, column: 5 });
    canvas.onpointerdown?.(pointerAt(x, y));
    canvas.onpointerup?.(pointerAt(x, y));
    assert.equal(readDraft(storage)?.cells[0].color, "#ffffff00");
    assert.deepEqual(readDraft(storage)?.cells[0].outline, { color: "#ff000080", thickness: 5 });
    assert.equal(context.strokeStyle, "#ff000080");
    assert.equal(context.lineWidth, 10);
    const reloaded = createElements(storage);
    initializeEditor(reloaded.elements, async () => true);
    assert.equal(reloaded.elements.brushOpacityValue.value, "0");
    assert.equal(reloaded.elements.outlineOpacityValue.value, "50");
    assert.equal(reloaded.elements.outlineThicknessValue.value, "5");
});

test("the brush outlines the area, restores exposed edges on erase and saves the color", () => {
    const storage = draftStorage();
    const fixture = createElements(storage);
    const { elements, canvas, context, previewContext } = fixture;
    initializeEditor(elements, async () => true);
    const outline = "#ff5500";
    elements.outlineInput.checked = true;
    elements.outlineInput.onchange?.(new Event("change"));
    assert.equal(elements.outlinePanel.hidden, false);
    elements.outlineColor.setColor(outline);
    elements.outlineColor.onChange?.();
    const first = getCellCenter({ row: 5, column: 5 });
    const second = getCellCenter({ row: 5, column: 6 });
    const click = (point: { x: number; y: number }) => {
        canvas.onpointerdown?.(pointerAt(point.x, point.y));
        canvas.onpointerup?.(pointerAt(point.x, point.y));
    };
    click(first);
    assert.equal(previewContext.edges.filter(color => color === outline).length, 6);
    context.edges.length = 0;
    click(second);
    assert.equal(context.edges.filter(color => color === outline).length, 10);
    fixture.eraserButton.onclick?.();
    context.edges.length = 0;
    click(second);
    assert.equal(context.edges.filter(color => color === outline).length, 6);
    shortcut(fixture.view, "KeyZ");
    assert.deepEqual(readDraft(storage)?.cells.map(cell => cell.outline?.color), [outline, outline]);
    const reloaded = createElements(storage);
    initializeEditor(reloaded.elements, async () => true);
    assert.equal(reloaded.elements.outlineInput.checked, true);
    assert.equal(reloaded.elements.outlineColor.color, outline);
    assert.equal(reloaded.context.edges.filter(color => color === outline).length, 10);
});

test("the circle tracks the pointer and highlights only cells with majority coverage", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { canvas, previewContext, elements } = fixture;
    const { x, y } = getCellCenter({ row: 5, column: 5 });
    const radius = Math.sqrt(3) * 10;
    const hover = (offset: number) => {
        previewContext.fillStyles.length = 0;
        canvas.onpointermove?.(pointerAt(x + offset, y, -1, 0));
        assert.deepEqual(previewContext.circle, { x: x + offset, y, radius });
    };
    hover(0);
    assert.equal(previewContext.fillStyles.length, 1);
    hover(radius - 1);
    assert.equal(previewContext.fillStyles.length, 0);
    canvas.onpointerdown?.(pointerAt(x + radius - 1, y));
    canvas.onpointerup?.(pointerAt(x + radius - 1, y));
    assert.equal(elements.exportButton.disabled, true);
    elements.brushSizeInput.value = "2";
    elements.brushSizeInput.oninput?.(new Event("input") as InputEvent);
    assert.equal(previewContext.circle?.radius, radius * 2);
    assert.equal(previewContext.fillStyles.length, 4);
    fixture.context.fillStyles.length = 0;
    canvas.onpointerdown?.(pointerAt(x + radius - 1, y));
    assert.deepEqual(fixture.context.fillStyles, previewContext.fillStyles);
});

test("hover previews the active tool footprint without painting or creating history", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { elements, canvas } = fixture;
    const center = getCellCenter({ row: 5, column: 5 });
    const hover = pointerAt(center.x, center.y, -1, 0);
    elements.brushSizeInput.value = "3";
    elements.eraserSizeInput.value = "2";
    fixture.context.fillStyles.length = 0;
    canvas.onpointermove?.(hover);
    assert.equal(elements.preview.hidden, false);
    const brushWidth = elements.preview.width;
    assert.equal(fixture.context.fillStyles.length, 0);
    assert.equal(elements.undoButton.disabled, true);
    assert.equal(elements.exportButton.disabled, true);
    fixture.eraserButton.onclick?.();
    assert.ok(elements.preview.width < brushWidth);
    canvas.onpointerdown?.(pointerAt(center.x, center.y, 2, 2));
    assert.equal(elements.preview.width, brushWidth);
    canvas.onpointerup?.(hover);
    assert.ok(elements.preview.width < brushWidth);
    elements.selectButton.onclick?.(new Event("click") as PointerEvent);
    assert.equal(elements.preview.hidden, true);
    fixture.paintButton.onclick?.();
    assert.equal(elements.preview.hidden, false);
    elements.canvas.onpointerleave?.(hover);
    assert.equal(elements.preview.hidden, true);
});

test("brush size accepts typed values, tracks the slider and undoes an expanded stroke as one edit", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { brushSizeInput, brushSizeValue } = fixture.elements;
    brushSizeValue.value = "21";
    brushSizeValue.onchange?.(new Event("change"));
    assert.equal(brushSizeInput.value, "20");
    brushSizeInput.value = "3";
    brushSizeInput.oninput?.(new Event("input") as InputEvent);
    assert.equal(brushSizeValue.value, "3");
    const center = getCellCenter({ row: 5, column: 5 });
    fixture.context.fillStyles.length = 0;
    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y));
    fixture.canvas.onpointerup?.(pointerAt(center.x, center.y));
    assert.equal(fixture.context.fillStyles.length, 7);
    shortcut(fixture.view, "KeyZ");
    assert.equal(fixture.exportButton.disabled, true);
    assert.equal(brushSizeValue.value, "3");
});

test("left erase uses the eraser size and right erase uses the brush size", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { elements, canvas } = fixture;
    const { x, y } = getCellCenter({ row: 5, column: 5 });
    const stroke = (button: number) => {
        canvas.onpointerdown?.(pointerAt(x, y, button, button === 2 ? 2 : 1));
        canvas.onpointerup?.(pointerAt(x, y));
    };
    elements.brushSizeInput.value = "3";
    elements.eraserSizeInput.value = "2";
    stroke(0);
    fixture.eraserButton.onclick?.();
    stroke(0);
    assert.equal(elements.exportButton.disabled, false);
    stroke(2);
    assert.equal(elements.exportButton.disabled, true);
    shortcut(fixture.view, "KeyZ");
    assert.equal(elements.exportButton.disabled, false);
});

test("typed opacity updates the slider, clamps values and rejects empty entries", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { brushOpacityInput, brushOpacityValue } = fixture.elements;
    brushOpacityValue.value = "43";
    brushOpacityValue.onchange?.(new Event("change"));
    assert.equal(brushOpacityInput.value, "43");
    brushOpacityValue.value = "150";
    brushOpacityValue.onchange?.(new Event("change"));
    assert.equal(brushOpacityValue.value, "100");
    brushOpacityValue.value = "";
    brushOpacityValue.onchange?.(new Event("change"));
    assert.equal(brushOpacityValue.value, "100");
    brushOpacityInput.value = "35";
    brushOpacityInput.oninput?.(new Event("input") as InputEvent);
    assert.equal(brushOpacityValue.value, "35");
});

test("selection edits a connected shape and merges only touching cells of the exact same paint", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { elements, canvas } = fixture;
    const click = (column: number) => {
        const center = getCellCenter({ row: 5, column });
        canvas.onpointerdown?.(pointerAt(center.x, center.y));
        canvas.onpointerup?.(pointerAt(center.x, center.y));
    };
    fixture.brush.color = "#ff0000";
    elements.brushOpacityInput.value = "50";
    click(1);
    click(2);
    fixture.brush.color = "#0000ff";
    click(3);
    click(6);
    elements.brushOpacityInput.value = "100";
    click(4);
    elements.selectButton.onclick?.(new Event("click") as PointerEvent);
    click(1);
    assert.equal(elements.selectionInfo.textContent, "2 cells selected");
    assert.equal(elements.selectionOpacityValue.value, "50");
    elements.selectionColor.setColor("#0000ff");
    elements.selectionColor.onChange?.();
    assert.equal(elements.selectionInfo.textContent, "3 cells selected");
    elements.selectionOpacityInput.value = "100";
    elements.selectionOpacityInput.oninput?.(new Event("input") as InputEvent);
    assert.equal(elements.selectionInfo.textContent, "3 cells selected");
    elements.selectionOpacityInput.value = "75";
    elements.selectionOpacityInput.oninput?.(new Event("input") as InputEvent);
    elements.selectionOpacityInput.onchange?.(new Event("change"));
    assert.equal(elements.selectionInfo.textContent, "3 cells selected");
    elements.selectionOpacityValue.value = "100";
    elements.selectionOpacityValue.onchange?.(new Event("change"));
    assert.equal(elements.selectionInfo.textContent, "4 cells selected");
    click(6);
    assert.equal(elements.selectionInfo.textContent, "1 cell selected");
    assert.equal(elements.selectionOpacityValue.value, "50");
    click(7);
    assert.equal(elements.selectionProperties.hidden, true);
    assert.equal(fixture.brush.color, "#0000ff");
});

test("Shift-click toggles connected shapes and double-click selects all exact matches", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { canvas, elements } = fixture;
    const click = (column: number, shiftKey = false) => {
        const center = getCellCenter({ row: 5, column });
        const event = Object.assign(pointerAt(center.x, center.y), { shiftKey });
        canvas.onpointerdown?.(event);
        canvas.onpointerup?.(event);
        return event;
    };
    fixture.brush.color = "#ff0000";
    click(1);
    click(2);
    click(6);
    elements.brushOpacityInput.value = "50";
    click(10);
    fixture.brush.color = "#0000ff";
    click(8);
    elements.selectButton.onclick?.(new Event("click") as PointerEvent);
    click(1);
    click(8, true);
    assert.equal(elements.selectionInfo.textContent, "3 cells selected");
    assert.equal(elements.selectionOpacityValue.value, "");
    click(2, true);
    assert.equal(elements.selectionInfo.textContent, "1 cell selected");
    assert.equal(elements.selectionColor.color, "#0000ff");
    click(5, true);
    assert.equal(elements.selectionInfo.textContent, "1 cell selected");
    click(8, true);
    assert.equal(elements.selectionProperties.hidden, true);

    const event = click(1);
    elements.canvas.ondblclick?.(event);
    assert.equal(elements.selectionInfo.textContent, "3 cells selected");
    click(6, true);
    assert.equal(elements.selectionInfo.textContent, "2 cells selected");
    click(8);
    assert.equal(elements.selectionInfo.textContent, "1 cell selected");
});

test("a mixed drag moves a label after a no-op text edit and temporary pan", () => {
    const storage = draftStorage();
    const cell = { row: 2, column: 2 };
    const start = getCellCenter(cell);
    const target = getCellCenter({ row: 2, column: 3 });
    const label = { x: start.x, y: start.y + 70, text: "Gate", size: 24, color: "#ffffff" };
    storage.setItem(DRAFT_KEY, JSON.stringify({
        grid: { rows: 10, columns: 10, type: "pointy" },
        cells: [{ cell, color: "#ffffff" }], labels: [label],
        background: "#000000", brush: "#ffffff", showGrid: true, opacity: 100,
    }));
    const { elements, canvas, view } = createElements(storage);
    initializeEditor(elements, async () => true);
    elements.selectButton.onclick?.(new Event("click") as PointerEvent);
    const click = (x: number, y: number, shiftKey = false) => {
        const event = Object.assign(pointerAt(x, y), { shiftKey });
        canvas.onpointerdown?.(event);
        canvas.onpointerup?.(event);
    };
    click(label.x, label.y);
    for (const value of ["North", "Gate"]) {
        elements.text.input.value = value;
        elements.text.input.oninput?.(new Event("input") as InputEvent);
    }
    elements.text.input.onblur?.(new Event("blur") as FocusEvent);
    assert.equal(elements.undoButton.disabled, true);
    click(start.x, start.y, true);
    space(view, "keydown");
    space(view, "keyup");
    assert.equal(elements.selectionInfo.textContent, "2 selected");
    canvas.onpointerdown?.(pointerAt(start.x, start.y));
    canvas.onpointermove?.(pointerAt(target.x, target.y));
    canvas.onpointerup?.(pointerAt(target.x, target.y, 0, 0));
    assert.equal(readDraft(storage)?.labels?.[0].x, target.x);
    shortcut(view, "KeyZ");
    assert.equal(readDraft(storage)?.labels?.[0].x, start.x);
    view.dispatchEvent(Object.assign(new Event("keydown"), { key: "Delete" }));
    assert.deepEqual(readDraft(storage)?.labels, []);
});

test("right-drag in Select erases the entire stroke and clears the selection", () => {
    const storage = draftStorage();
    const { elements, canvas, view } = createElements(storage);
    initializeEditor(elements, async () => true);
    const start = getCellCenter({ row: 2, column: 2 });
    const end = getCellCenter({ row: 2, column: 4 });
    canvas.onpointerdown?.(pointerAt(start.x, start.y));
    canvas.onpointermove?.(pointerAt(end.x, end.y));
    canvas.onpointerup?.(pointerAt(end.x, end.y, 0, 0));
    elements.selectButton.onclick?.(new Event("click") as PointerEvent);
    canvas.onpointerdown?.(pointerAt(start.x, start.y));
    canvas.onpointerup?.(pointerAt(start.x, start.y, 0, 0));
    canvas.onpointerdown?.(pointerAt(start.x, start.y, 2, 2));
    canvas.onpointermove?.(pointerAt(end.x, end.y, -1, 2));
    canvas.onpointerup?.(pointerAt(end.x, end.y, 2, 0));
    assert.deepEqual(readDraft(storage)?.cells, []);
    assert.equal(elements.selectionProperties.hidden, true);
    shortcut(view, "KeyZ");
    assert.equal(readDraft(storage)?.cells.length, 3);
});

test("Select prioritizes a label over paint, moves it and deletes a mixed selection in one edit", () => {
    const storage = draftStorage();
    const { elements, canvas, view } = createElements(storage);
    initializeEditor(elements, async () => true);
    const center = getCellCenter({ row: 5, column: 5 });
    const click = (x: number, y: number, shiftKey = false) => {
        const event = Object.assign(pointerAt(x, y), { shiftKey });
        canvas.onpointerdown?.(event);
        canvas.onpointerup?.(event);
    };
    click(center.x, center.y);
    elements.text.button.onclick?.(new Event("click") as PointerEvent);
    click(center.x, center.y);
    elements.text.input.value = "Gate";
    elements.text.input.oninput?.(new Event("input") as InputEvent);
    elements.text.input.onblur?.(new Event("blur") as FocusEvent);
    elements.selectButton.onclick?.(new Event("click") as PointerEvent);
    click(center.x, center.y);
    assert.equal(elements.text.settings.hidden, false);
    assert.equal(elements.text.input.value, "Gate");
    assert.equal(elements.selectionSettings.hidden, true);
    canvas.onpointerdown?.(pointerAt(center.x, center.y));
    canvas.onpointermove?.(pointerAt(center.x + 100, center.y, -1, 1));
    canvas.onpointerup?.(pointerAt(center.x + 100, center.y));
    assert.equal(readDraft(storage)?.labels?.[0].x, center.x + 100);
    click(center.x, center.y, true);
    assert.equal(elements.selectionInfo.textContent, "2 selected");
    view.dispatchEvent(Object.assign(new Event("keydown"), { key: "Delete" }));
    assert.equal(elements.exportButton.disabled, true);
    shortcut(view, "KeyZ");
    assert.equal(readDraft(storage)?.labels?.length, 1);
    assert.equal(readDraft(storage)?.cells.length, 1);
    assert.equal(elements.selectionInfo.textContent, "2 selected");
    click(center.x + 100, center.y, true);
    assert.equal(elements.selectionInfo.textContent, "1 cell selected");
    canvas.onpointerdown?.(pointerAt(center.x + 70, center.y - 25));
    canvas.onpointerup?.(pointerAt(center.x + 130, center.y + 25));
    assert.equal(elements.text.settings.hidden, false);
    assert.equal(elements.text.input.value, "Gate");
    view.dispatchEvent(Object.assign(new Event("keydown"), { key: "Backspace" }));
    assert.equal(readDraft(storage)?.labels?.length, 0);
    assert.equal(readDraft(storage)?.cells.length, 1);
});

for (const type of ["pointy", "flat", "square"] as const) {
    test(`Select moves a ${type} shape as one snapped, undoable edit`, () => {
        const storage = draftStorage();
        const anchor = { row: 2, column: 2 };
        const neighbor = type === "flat" ? { row: 2, column: 3 } : { row: 3, column: 2 };
        const paint = { color: "#ffffff80", outline: { color: "#ff0000", thickness: 3 } };
        const cells = [{ cell: anchor, ...paint }, { cell: neighbor, ...paint }];
        storage.setItem(DRAFT_KEY, JSON.stringify({
            grid: { rows: 10, columns: 10, type }, cells,
            background: "#000000", brush: "#ffffff", showGrid: true, opacity: 100,
        }));
        const { elements, canvas, view } = createElements(storage);
        initializeEditor(elements, async () => true);
        elements.selectButton.onclick?.(new Event("click") as PointerEvent);
        const start = getCellCenter(anchor, type);
        const target = getCellCenter({ row: 3, column: 3 }, type);
        canvas.onpointerdown?.(pointerAt(start.x, start.y));
        canvas.onpointerup?.(pointerAt(start.x, start.y));
        canvas.onpointerdown?.(pointerAt(start.x + 4, start.y));
        canvas.onpointermove?.(pointerAt(target.x + 4, target.y));
        assert.deepEqual(readDraft(storage)?.cells, cells);
        canvas.onpointerup?.(pointerAt(target.x + 6, target.y + 2, 0, 0));
        const expected = [
            { cell: { row: 3, column: 3 }, ...paint },
            { cell: type === "square" ? { row: 4, column: 3 } : { row: 4, column: 4 }, ...paint },
        ];
        assert.deepEqual(readDraft(storage)?.cells, expected);
        assert.equal(elements.selectionInfo.textContent, "2 cells selected");
        shortcut(view, "KeyZ");
        assert.deepEqual(readDraft(storage)?.cells, cells);
        shortcut(view, "KeyY");
        assert.deepEqual(readDraft(storage)?.cells, expected);
    });
}

test("a blocked or cancelled drag leaves the selection and undo history intact", () => {
    const storage = draftStorage();
    const { elements, canvas, view } = createElements(storage);
    initializeEditor(elements, async () => true);
    const at = (column: number) => {
        const { x, y } = getCellCenter({ row: 2, column });
        return pointerAt(x, y);
    };
    for (const column of [1, 2, 5]) {
        canvas.onpointerdown?.(at(column));
        canvas.onpointerup?.(at(column));
    }
    elements.selectButton.onclick?.(new Event("click") as PointerEvent);
    canvas.onpointerdown?.(at(1));
    canvas.onpointerup?.(at(1));
    const before = readDraft(storage)?.cells;
    for (const target of [4, 29]) {
        canvas.onpointerdown?.(at(1));
        canvas.onpointermove?.(at(2));
        canvas.onpointerup?.(at(target));
        assert.deepEqual(readDraft(storage)?.cells, before);
    }
    canvas.onpointerdown?.(at(1));
    canvas.onpointermove?.(at(2));
    view.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
    assert.deepEqual(readDraft(storage)?.cells, before);
    assert.equal(elements.selectionInfo.textContent, "2 cells selected");
    shortcut(view, "KeyZ");
    assert.equal(readDraft(storage)?.cells.length, 2);
});

test("marquee selects only whole shapes, supports reverse drag and adds with Shift", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { elements, canvas } = fixture;
    elements.gridTypeInput.value = "square";
    elements.gridTypeInput.onchange?.(new Event("change"));
    const draw = (column: number) => {
        const event = pointerAt(40 + column * 40, 40);
        canvas.onpointerdown?.(event);
        canvas.onpointerup?.(event);
    };
    draw(0);
    draw(1);
    draw(4);
    draw(8);
    elements.selectButton.onclick?.(new Event("click") as PointerEvent);
    canvas.onpointerdown?.(pointerAt(220, 60));
    canvas.onpointermove?.(pointerAt(60, 20));
    assert.equal(elements.marquee.hidden, false);
    assert.equal(elements.marquee.style.width, "160px");
    canvas.onpointerup?.(pointerAt(60, 20));
    assert.equal(elements.marquee.hidden, true);
    assert.equal(elements.selectionInfo.textContent, "1 cell selected");
    canvas.onpointerdown?.(Object.assign(pointerAt(20, 20), { shiftKey: true }));
    canvas.onpointermove?.(pointerAt(100, 60));
    canvas.onpointerup?.(pointerAt(100, 60));
    assert.equal(elements.selectionInfo.textContent, "3 cells selected");
    canvas.onpointerdown?.(pointerAt(25, 65));
    canvas.onpointermove?.(pointerAt(99, 20));
    canvas.onpointerup?.(pointerAt(99, 20));
    assert.equal(elements.selectionProperties.hidden, true);
});

test("editing a mixed selection preserves each shape's other property", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { canvas, elements } = fixture;
    const click = (column: number, shiftKey = false) => {
        const center = getCellCenter({ row: 5, column });
        const event = Object.assign(pointerAt(center.x, center.y), { shiftKey });
        canvas.onpointerdown?.(event);
        canvas.onpointerup?.(event);
    };
    fixture.brush.color = "#ff0000";
    click(1);
    fixture.brush.color = "#0000ff";
    elements.brushOpacityInput.value = "50";
    click(8);
    elements.selectButton.onclick?.(new Event("click") as PointerEvent);
    click(1);
    click(8, true);
    elements.selectionColor.setColor("#00ff00");
    elements.selectionColor.onChange?.();
    click(8);
    assert.equal(elements.selectionOpacityValue.value, "50");
    assert.equal(elements.selectionColor.color, "#00ff00");
    click(1);
    assert.equal(elements.selectionOpacityValue.value, "100");
    assert.equal(elements.selectionColor.color, "#00ff00");
    elements.selectionColor.setColor("#ff0000");
    elements.selectionColor.onChange?.();
    click(8, true);
    elements.selectionOpacityValue.value = "40";
    elements.selectionOpacityValue.onchange?.(new Event("change"));
    click(1);
    assert.equal(elements.selectionColor.color, "#ff0000");
    assert.equal(elements.selectionOpacityValue.value, "40");
    click(8);
    assert.equal(elements.selectionColor.color, "#00ff00");
    assert.equal(elements.selectionOpacityValue.value, "40");
});

test("saved fractional tool sizes round to whole cells on reload", () => {
    const storage = draftStorage();
    storage.setItem(DRAFT_KEY, JSON.stringify({
        grid: { rows: 30, columns: 30, type: "pointy" },
        cells: [], background: "#000000", brush: "#ffffff", showGrid: true, opacity: 100,
        brushSize: 1.5, eraserSize: 19.5,
    }));
    const reloaded = createElements(storage);
    initializeEditor(reloaded.elements, async () => true);
    assert.equal(reloaded.elements.brushSizeInput.value, "2");
    assert.equal(reloaded.elements.eraserSizeInput.value, "20");
});

test("a draft restores the grid, brush opacity and painted cells after reload", () => {
    const storage = draftStorage();
    const first = createElements(storage);
    initializeEditor(first.elements, async () => true);
    first.elements.columnsInput.value = "22";
    first.elements.columnsInput.onchange?.(new Event("change"));
    first.elements.eraserSizeValue.value = "2";
    first.elements.eraserSizeValue.onchange?.(new Event("change"));
    first.elements.brushSizeValue.value = "20";
    first.elements.brushSizeValue.onchange?.(new Event("change"));
    first.elements.brushOpacityValue.value = "40";
    first.elements.brushOpacityValue.onchange?.(new Event("change"));
    first.brush.color = "#abcdef";
    const center = getCellCenter({ row: 15, column: 15 });
    first.canvas.onpointerdown?.(pointerAt(center.x, center.y));
    first.canvas.onpointerup?.(pointerAt(center.x, center.y));

    const next = createElements(storage);
    initializeEditor(next.elements, async () => true);
    assert.equal(next.elements.columnsInput.value, "22");
    assert.equal(next.elements.brushOpacityValue.value, "40");
    assert.equal(next.elements.brushSizeInput.value, "20");
    assert.equal(next.elements.brushSizeValue.value, "20");
    assert.equal(next.elements.eraserSizeInput.value, "2");
    assert.equal(next.brush.color, "#abcdef");
    assert.ok(next.context.fillStyles.includes("#abcdef66"));
    assert.equal(next.exportButton.disabled, false);
});

test("page controls paint with a selected color and erase the same cell", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const center = getCellCenter({ row: 15, column: 15 });
    fixture.context.fillStyles.length = 0;

    fixture.brush.color = "#123456";
    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y));

    assert.deepEqual(fixture.context.fillStyles, ["#123456"]);
    assert.equal(fixture.exportButton.disabled, false);

    fixture.eraserButton.onclick?.();
    fixture.canvas.onpointerup?.(pointerAt(0, 0));
    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y));

    assert.deepEqual(fixture.context.fillStyles, ["#123456", "#000000"]);
    assert.equal(fixture.exportButton.disabled, true);
    assert.equal(fixture.eraserButton.getAttribute("aria-pressed"), "true");
    assert.equal(fixture.elements.brushSettings.hidden, true);
    assert.equal(fixture.elements.eraserSettings.hidden, false);
});

test("eyedropper samples a painted hex without painting and uses it for the next stroke", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const source = getCellCenter({ row: 15, column: 15 });
    const target = getCellCenter({ row: 15, column: 16 });
    fixture.context.fillStyles.length = 0;
    fixture.brush.color = "#aabbcc";
    fixture.canvas.onpointerdown?.(pointerAt(source.x, source.y));
    fixture.canvas.onpointerup?.(pointerAt(0, 0));

    fixture.brush.color = "#123456";
    fixture.brush.sampling = true;
    fixture.canvas.onpointerdown?.(pointerAt(target.x, target.y));
    fixture.canvas.onpointerup?.(pointerAt(0, 0));
    fixture.canvas.onpointerdown?.(pointerAt(source.x, source.y));
    fixture.canvas.onpointermove?.(pointerAt(target.x, target.y));
    fixture.canvas.onpointerup?.(pointerAt(0, 0));
    assert.deepEqual(fixture.context.fillStyles, ["#aabbcc"]);
    assert.equal(fixture.brush.color, "#aabbcc");

    fixture.canvas.onpointerdown?.(pointerAt(target.x, target.y));
    assert.deepEqual(fixture.context.fillStyles, ["#aabbcc", "#aabbcc"]);
});

test("right-click erases without changing the brush or opening the context menu", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const center = getCellCenter({ row: 15, column: 15 });
    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y));
    fixture.canvas.onpointerup?.(pointerAt(0, 0));
    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y, 2, 2));
    fixture.canvas.onpointerup?.(pointerAt(0, 0));

    const menu = new Event("contextmenu", { cancelable: true });
    fixture.elements.canvas.oncontextmenu?.(menu as PointerEvent);
    assert.equal(menu.defaultPrevented, true);
    assert.equal(fixture.exportButton.disabled, true);
    assert.equal(fixture.paintButton.getAttribute("aria-pressed"), "true");
    assert.equal(fixture.elements.brushSettings.hidden, false);
});

test("shrinking hides out-of-bounds paint from export and expanding restores it on a new grid", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const { columnsInput, rowsInput, gridTypeInput } = fixture.elements;
    const center = getCellCenter({ row: 15, column: 15 });
    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y));
    fixture.canvas.onpointerup?.(pointerAt(center.x, center.y));
    fixture.canvasSettingsButton.onclick?.();
    columnsInput.value = "10";
    columnsInput.onchange?.(new Event("change"));
    assert.equal(fixture.exportButton.disabled, true);
    columnsInput.value = "150";
    rowsInput.value = "20";
    gridTypeInput.value = "square";
    gridTypeInput.onchange?.(new Event("change"));
    assert.equal(columnsInput.value, "100");
    assert.equal(rowsInput.value, "20");
    assert.equal(fixture.exportButton.disabled, false);
    const size = getCanvasSize({ columns: 100, rows: 20, type: "square" });
    assert.equal(fixture.canvas.width, size.width);
    assert.equal(fixture.canvas.height, size.height);
    fixture.eraserButton.onclick?.();
    const [corner] = getCellVertices({ row: 15, column: 15 }, "square");
    fixture.canvas.onpointerdown?.(pointerAt(corner.x + 1, corner.y + 1));
    fixture.canvas.onpointerup?.(pointerAt(corner.x + 1, corner.y + 1));
    assert.equal(fixture.exportButton.disabled, false);
    fixture.canvas.onpointerdown?.(pointerAt(corner.x + 20, corner.y + 20));
    assert.equal(fixture.exportButton.disabled, true);
});

test("canvas settings preserve paint, hide the grid and set the color revealed by erasing", () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => true);
    const center = getCellCenter({ row: 15, column: 15 });
    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y));
    fixture.canvas.onpointerup?.(pointerAt(0, 0));

    const { canvasSettingsButton, canvasColor, showGridInput } = fixture.elements;
    canvasSettingsButton.onclick?.(new Event("click") as PointerEvent);
    assert.equal(fixture.elements.canvasPanel.hidden, false);
    fixture.paintButton.onclick?.();
    fixture.canvasColor.color = "#334455";
    canvasColor.onChange?.();
    fixture.context.fillStyles.length = 0;
    fixture.context.strokeCount = 0;
    showGridInput.checked = false;
    showGridInput.onchange?.(new Event("change"));
    assert.equal(fixture.context.strokeCount, 0);
    assert.ok(fixture.context.fillStyles.includes("#ffffff"));
    assert.ok(fixture.context.fillStyles.includes("#334455"));

    fixture.eraserButton.onclick?.();
    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y));
    assert.equal(fixture.context.fillStyles[fixture.context.fillStyles.length - 1], "#334455");
    assert.equal(fixture.exportButton.disabled, true);
});

test("export dialog keeps settings during the page session and reports errors inside the modal", async () => {
    const fixture = createElements();
    initializeEditor(fixture.elements, async () => {
        throw new Error("Could not create the PNG image.");
    });
    const center = getCellCenter({ row: 15, column: 15 });
    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y));

    fixture.exportButton.onclick?.();
    assert.equal(fixture.exportDialog.open, true);
    assert.equal(fixture.exportDialog.showCount, 1);
    fixture.elements.exportColor.onOpen?.();
    assert.equal(fixture.exportMode.value, "solid");
    fixture.exportColor.color = "#123456";
    fixture.elements.exportColor.onChange?.();
    fixture.exportMode.value = "transparent";
    fixture.elements.exportDialog.onchange?.(new Event("change"));
    fixture.exportMode.value = "solid";
    fixture.elements.exportDialog.onchange?.(new Event("change"));
    assert.equal(fixture.exportColor.color, "#123456");
    await fixture.exportConfirmButton.onclick?.();

    assert.equal(fixture.exportError.textContent, "Could not create the PNG image.");
    assert.equal(fixture.exportDialog.open, true);
    assert.equal(fixture.exportButton.disabled, false);
});

test("export dialog prevents duplicate saves and stays open when saving is cancelled", async () => {
    const fixture = createElements();
    let calls = 0;
    let finishExport: ((exported: boolean) => void) | undefined;
    initializeEditor(fixture.elements, async () => {
        calls += 1;
        return new Promise<boolean>((resolve) => {
            finishExport = resolve;
        });
    });
    const center = getCellCenter({ row: 15, column: 15 });
    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y));

    fixture.exportButton.onclick?.();
    const firstSave = fixture.exportConfirmButton.onclick?.();
    fixture.exportConfirmButton.onclick?.();
    assert.equal(calls, 1);
    assert.equal(fixture.exportConfirmButton.disabled, true);
    finishExport?.(true);
    await firstSave;
    assert.equal(fixture.exportDialog.open, false);

    initializeEditor(fixture.elements, async () => false);
    fixture.exportButton.onclick?.();
    await fixture.exportConfirmButton.onclick?.();
    assert.equal(fixture.exportDialog.open, true);
    assert.equal(fixture.exportError.textContent, "");
});

test("Escape cannot hide a pending save failure and becomes available after failure", async () => {
    const fixture = createElements();
    let failSave: ((reason: Error) => void) | undefined;
    initializeEditor(fixture.elements, () => new Promise<boolean>((_resolve, reject) => {
        failSave = reject;
    }));
    fixture.exportButton.onclick?.();
    const saving = fixture.exportConfirmButton.onclick?.();
    const pendingCancel = new Event("cancel", { cancelable: true });
    fixture.exportDialog.oncancel?.(pendingCancel);
    assert.equal(pendingCancel.defaultPrevented, true);

    failSave?.(new Error("Disk full"));
    await saving;
    assert.equal(fixture.exportDialog.open, true);
    assert.equal(fixture.exportError.textContent, "Disk full");
    const retryCancel = new Event("cancel", { cancelable: true });
    fixture.exportDialog.oncancel?.(retryCancel);
    assert.equal(retryCancel.defaultPrevented, false);
    assert.equal(fixture.exportConfirmButton.disabled, false);
});

test("export modes use canvas color, transparency or a chosen solid color independently of the grid", async () => {
    const fixture = createElements();
    const options: Array<[string | null, boolean]> = [];
    initializeEditor(fixture.elements, async (_state, background, _image, grid) => {
        options.push([background, grid]);
        return false;
    });
    fixture.canvasColor.color = "#334455";
    fixture.elements.canvasColor.onChange?.();
    fixture.exportButton.onclick?.();
    assert.equal(fixture.exportColor.color, "#334455");
    assert.equal(fixture.elements.exportGrid.checked, true);
    await fixture.exportConfirmButton.onclick?.();
    fixture.exportMode.value = "transparent";
    fixture.elements.exportGrid.checked = false;
    await fixture.exportConfirmButton.onclick?.();
    fixture.exportMode.value = "solid";
    fixture.exportColor.color = "#123456";
    fixture.elements.exportColor.onChange?.();
    await fixture.exportConfirmButton.onclick?.();

    assert.deepEqual(options, [["#334455", true], [null, false], ["#123456", false]]);
});

function mockImage(t: test.TestContext, ImageClass: new () => object): void {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, "Image");
    Object.defineProperty(globalThis, "Image", { configurable: true, value: ImageClass });
    t.after(() => {
        if (descriptor) {
            Object.defineProperty(globalThis, "Image", descriptor);
        } else {
            Reflect.deleteProperty(globalThis, "Image");
        }
    });
}

class DecodedImage {
    naturalWidth = 600;
    naturalHeight = 400;
    onload: (() => void) | null = null;
    set src(_value: string) {
        this.onload?.();
    }
}

test("Current view includes either image layer and replacement backgrounds omit it", async (t) => {
    mockImage(t, DecodedImage);
    t.mock.method(URL, "createObjectURL", () => "blob:tracing-image");
    t.mock.method(URL, "revokeObjectURL", () => {});
    const fixture = createElements();
    const exports: Array<{ width: number; height: number; fills: string[] }> = [];
    initializeEditor(fixture.elements, async (state, background, image) => exportMapPng(state, {
        createCanvas: (width, height) => {
            const context = Object.assign(new FakeContext(), {
                globalAlpha: 1,
                drawImage: () => context.fillStyles.push("image"),
                fillRect: () => context.fill(),
            });
            exports.push({ width, height, fills: context.fillStyles });
            return { width, height, getContext: () => context,
                toBlob: (callback) => callback(new Blob(["png"])) };
        },
        download: () => {},
    }, background, image));
    const load = async () => {
        fixture.imageInput.files = [{ type: "image/png" } as File];
        await fixture.imageInput.onchange?.();
    };
    fixture.canvasSettingsButton.onclick?.();
    assert.equal(fixture.elements.canvasPanel.hidden, false);
    await load();
    assert.equal(fixture.elements.imageControls.hidden, false);
    assert.equal(fixture.exportButton.disabled, false);
    assert.equal(fixture.imageInput.value, "");
    const cell = { row: 15, column: 15 };
    const center = getCellCenter(cell);
    fixture.context.fillStyles.length = 0;

    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y));

    assert.equal(fixture.context.fillStyles.length, 0);
    assert.equal(fixture.canvasSettingsButton.getAttribute("aria-pressed"), "true");
    assert.equal(fixture.image.style.pointerEvents, "auto");

    const layer = fixture.elements.imageLayerInput;
    layer.value = "background";
    layer.onchange?.(new Event("change"));
    assert.equal(fixture.image.style.opacity, "1");
    assert.equal(fixture.exportButton.disabled, false);
    assert.equal(fixture.elements.canvas.style.pointerEvents, "none");
    assert.ok(fixture.context.fillStyles.includes("transparent"));
    fixture.context.fillStyles.length = 0;
    fixture.paintButton.onclick?.();
    assert.equal(fixture.elements.canvas.style.pointerEvents, "");
    assert.equal(fixture.image.style.pointerEvents, "none");
    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y));

    assert.deepEqual(fixture.context.fillStyles, ["#ffffff"]);
    assert.equal(fixture.exportButton.disabled, false);
    fixture.exportButton.onclick?.();
    await fixture.exportConfirmButton.onclick?.();
    assert.deepEqual(exports, [{ width: fixture.canvas.width, height: fixture.canvas.height,
        fills: ["#000000", "image", "#ffffff"] }]);

    fixture.eraserButton.onclick?.();
    assert.equal(fixture.image.style.pointerEvents, "none");
    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y));
    assert.equal(fixture.exportButton.disabled, false);
    assert.deepEqual(fixture.context.fillStyles, ["#ffffff", "transparent"]);
    layer.value = "foreground";
    layer.onchange?.(new Event("change"));
    assert.equal(fixture.image.style.opacity, "0.5");
    assert.equal(fixture.exportButton.disabled, false);
    fixture.elements.imageSizeInput.value = "200";
    fixture.imageSizeInput.oninput?.();
    fixture.elements.imageOpacityInput.value = "10";
    fixture.imageOpacityInput.oninput?.();
    await load();
    assert.equal(fixture.eraserButton.getAttribute("aria-pressed"), "true");
    assert.equal(fixture.elements.imageSizeInput.value, "100");
    assert.equal(fixture.elements.imageOpacityInput.value, "50");
    fixture.canvasSettingsButton.onclick?.();
    await load();
    assert.equal(fixture.canvasSettingsButton.getAttribute("aria-pressed"), "true");
    fixture.paintButton.onclick?.();
    fixture.canvas.onpointerdown?.(pointerAt(center.x, center.y));
    fixture.exportButton.onclick?.();
    await fixture.exportConfirmButton.onclick?.();
    assert.deepEqual(exports[1].fills, ["#000000", "#ffffff", "image"]);
    fixture.exportMode.value = "transparent";
    fixture.exportButton.onclick?.();
    await fixture.exportConfirmButton.onclick?.();
    assert.deepEqual(exports[2].fills, ["#ffffff"]);
    fixture.exportMode.value = "solid";
    fixture.exportButton.onclick?.();
    await fixture.exportConfirmButton.onclick?.();
    assert.deepEqual(exports[3].fills, ["#000000", "#ffffff"]);
    fixture.canvasSettingsButton.onclick?.();
    fixture.elements.removeImageButton.onclick?.call(fixture.elements.removeImageButton, {} as PointerEvent);
    assert.equal(fixture.canvasSettingsButton.getAttribute("aria-pressed"), "true");
    assert.equal(fixture.elements.imageControls.hidden, true);
    assert.equal(fixture.elements.imageSizeInput.disabled, true);
    assert.equal(fixture.exportButton.disabled, false);
    fixture.exportButton.onclick?.();
    await fixture.exportConfirmButton.onclick?.();
    assert.deepEqual(exports[4], exports[3]);
    shortcut(fixture.view, "KeyZ");
    assert.equal(fixture.elements.imageControls.hidden, false);
    assert.equal(fixture.image.style.opacity, "0.5");
    shortcut(fixture.view, "KeyY");
    assert.equal(fixture.elements.imageControls.hidden, true);
});

test("Save and Load round-trip the editable map without the tracing image, with undo and redo", async (t) => {
    mockImage(t, DecodedImage);
    const storage = draftStorage();
    const map = {
        grid: { type: "flat", rows: 8, columns: 12 },
        background: "#123456", showGrid: false,
        cells: [
            { cell: { row: 1, column: 2 }, color: "#abcdef80", outline: { color: "#ff0000", thickness: 3 } },
            { cell: { row: 12, column: 15 }, color: "#000000" },
        ],
        labels: [{ x: 100, y: 110, text: "North\nGate", size: 24, color: "#ffffff", font: "hand", align: "right", opacity: 70 }],
    };
    const image = { left: 10, top: 20, width: 300, height: 200, size: 100, opacity: 100, background: true };
    storage.setItem(DRAFT_KEY, JSON.stringify({ ...map, image, brush: "#ffffff", opacity: 100 }));
    storage.setItem("ttrpg-map-editor:image:v1", "data:image/png;base64,AA==");
    const { elements, view, canvas, image: layer } = createElements(storage);
    const downloads: File[] = [];
    elements.download = (blob, name) => downloads.push(new File([blob], name));
    initializeEditor(elements, async () => true);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(layer.hidden, false);
    elements.saveMapButton.onclick?.(new Event("click") as PointerEvent);
    assert.equal(downloads[0].name, "map.json");
    assert.deepEqual(JSON.parse(await downloads[0].text()), { version: 1, ...map });
    assert.deepEqual(readDraft(storage)?.image, image);

    elements.columnsInput.value = "20";
    elements.columnsInput.onchange?.(new Event("change"));
    const picker = t.mock.method(elements.mapInput, "click");
    elements.loadMapButton.onclick?.(new Event("click") as PointerEvent);
    assert.equal(picker.mock.callCount(), 1);
    Object.assign(elements.mapInput, { files: downloads, value: "map.json" });
    await elements.mapInput.onchange?.(new Event("change"));
    assert.equal(elements.mapInput.value, "");
    assert.equal(elements.columnsInput.value, "12");
    assert.equal(elements.gridTypeInput.value, "flat");
    assert.equal(elements.showGridInput.checked, false);
    assert.equal(canvas.width, getCanvasSize({ ...map.grid, type: "flat" }).width);
    assert.equal(readDraft(storage)?.image, undefined);
    assert.equal(readImage(storage), null);
    assert.equal(layer.hidden, true);
    elements.saveMapButton.onclick?.(new Event("click") as PointerEvent);
    assert.equal(await downloads[1].text(), await downloads[0].text());
    shortcut(view, "KeyZ");
    assert.equal(elements.columnsInput.value, "20");
    assert.equal(layer.hidden, false);
    assert.deepEqual(readDraft(storage)?.image, image);
    shortcut(view, "KeyY");
    assert.equal(elements.columnsInput.value, "12");
    assert.equal(readDraft(storage)?.image, undefined);
});

test("invalid map files leave the current map and history intact", async () => {
    const storage = draftStorage();
    const { elements, canvas, status } = createElements(storage);
    initializeEditor(elements, async () => true);
    const { x, y } = getCellCenter({ row: 1, column: 1 });
    canvas.onpointerdown?.(pointerAt(x, y));
    canvas.onpointerup?.(pointerAt(x, y, 0, 0));
    const before = storage.getItem(DRAFT_KEY);
    const map = { ...readDraft(storage), version: 1 };
    for (const text of ["{", JSON.stringify({ ...map, version: 2 }),
        JSON.stringify({ ...map, cells: [null] }), JSON.stringify({ ...map, labels: [{}] })]) {
        Object.assign(elements.mapInput, { files: [new File([text], "map.json")] });
        await elements.mapInput.onchange?.(new Event("change"));
        assert.match(status.textContent ?? "", /Could not load/);
        assert.equal(storage.getItem(DRAFT_KEY), before);
        assert.equal(elements.undoButton.disabled, false);
    }
});

function draftStorage(): Storage {
    const values = new Map<string, string>();
    return {
        setItem: (key: string, value: string) => values.set(key, value),
        getItem: (key: string) => values.get(key) ?? null,
        removeItem: (key: string) => values.delete(key),
    } as unknown as Storage;
}

test("painting during draft image decoding preserves the image through undo, redo and reload", async (t) => {
    const pending: Array<() => void> = [];
    class DelayedImage {
        naturalWidth = 600;
        naturalHeight = 400;
        onload?: () => void;
        set src(_value: string) {
            pending.push(() => this.onload?.());
        }
    }
    mockImage(t, DelayedImage);
    const storage = draftStorage();
    const image = { left: 10, top: 20, width: 600, height: 400, size: 100, opacity: 50, background: false };
    storage.setItem(DRAFT_KEY, JSON.stringify({
        grid: { rows: 30, columns: 30, type: "pointy" },
        cells: [], background: "#000000", brush: "#ffffff", showGrid: true, opacity: 100, image,
    }));
    storage.setItem("ttrpg-map-editor:image:v1", "data:image/png;base64,AA==");
    const fixture = createElements(storage);
    let exportedImage = false;
    initializeEditor(fixture.elements, async (_state, _background, image) => {
        exportedImage = !!image;
        return true;
    });
    const { x, y } = getCellCenter({ row: 1, column: 1 });
    fixture.canvas.onpointerdown?.(pointerAt(x, y));
    fixture.canvas.onpointerup?.(pointerAt(x, y));
    assert.deepEqual(readDraft(storage)?.image, image);
    fixture.exportButton.onclick?.();
    await fixture.exportConfirmButton.onclick?.();
    assert.equal(fixture.exportDialog.open, true);
    assert.match(fixture.exportError.textContent ?? "", /tracing image/);
    pending.shift()!();
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(fixture.image.hidden, false);
    await fixture.exportConfirmButton.onclick?.();
    assert.equal(exportedImage, true);
    assert.equal(fixture.exportDialog.open, false);
    shortcut(fixture.view, "KeyZ");
    assert.equal(fixture.image.hidden, false);
    assert.deepEqual(readDraft(storage)?.cells, []);
    assert.ok(readImage(storage));
    shortcut(fixture.view, "KeyY");
    assert.equal(readDraft(storage)?.cells.length, 1);
    assert.deepEqual(readDraft(storage)?.image, image);
    assert.ok(readImage(storage));

    const reloaded = createElements(storage);
    initializeEditor(reloaded.elements, async () => true);
    pending.shift()!();
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(reloaded.image.hidden, false);
    assert.equal(reloaded.image.style.left, "10px");
    assert.equal(reloaded.elements.undoButton.disabled, true);
});

test("page exit finishes a selection opacity preview as one undoable edit", () => {
    const storage = draftStorage();
    const fixture = createElements(storage);
    initializeEditor(fixture.elements, async () => true);
    const { x, y } = getCellCenter({ row: 1, column: 1 });
    const click = () => {
        fixture.canvas.onpointerdown?.(pointerAt(x, y));
        fixture.canvas.onpointerup?.(pointerAt(x, y));
    };
    click();
    fixture.elements.selectButton.onclick?.(new Event("click") as PointerEvent);
    click();
    const slider = fixture.elements.selectionOpacityInput;
    for (const value of ["75", "50"]) {
        slider.value = value;
        slider.oninput?.(new Event("input") as InputEvent);
    }
    fixture.view.dispatchEvent(new Event("pagehide"));
    assert.equal(readDraft(storage)?.cells[0].color, "#ffffff80");
    shortcut(fixture.view, "KeyZ");
    assert.equal(readDraft(storage)?.cells[0].color, "#ffffff");
    shortcut(fixture.view, "KeyY");
    assert.equal(readDraft(storage)?.cells[0].color, "#ffffff80");
});
