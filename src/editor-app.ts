import { DRAFT_KEY, Draft, readDraft, readImage, saveImage } from "./draft";
import type { ColorPickerControls } from "./color-picker";
import { centerViewport, renderBrushPreview, renderCell, renderGrid } from "./canvas-renderer";
import { Brush, EditorController } from "./editor-controller";
import { getCanvasSize, GridSettings, GridType, HexCell, gridDimension, pixelToCell } from "./hex-geometry";
import { cellKey } from "./map-state";
import { ExportImage, ImageOverlay } from "./image-overlay";
import { EditorSession, MapView } from "./editor-session";
import { paintColor, paintOpacity } from "./paint";
import { bindRange, setRangeValue } from "./range-input";
import { canvasPoint, Marquee } from "./marquee";

export interface AppElements {
    canvas: HTMLCanvasElement;
    brush: ColorPickerControls;
    preview: HTMLCanvasElement;
    eraserSizeInput: HTMLInputElement;
    eraserSizeValue: HTMLInputElement;
    brushSizeInput: HTMLInputElement;
    brushSizeValue: HTMLInputElement;
    brushOpacityInput: HTMLInputElement;
    brushOpacityValue: HTMLInputElement;
    selectButton: HTMLButtonElement;
    marquee: HTMLElement;
    selectionSettings: HTMLElement;
    selectionInfo: HTMLElement;
    selectionProperties: HTMLElement;
    selectionColor: ColorPickerControls;
    selectionOpacityInput: HTMLInputElement;
    selectionOpacityValue: HTMLInputElement;
    paintButton: HTMLButtonElement;
    eraserButton: HTMLButtonElement;
    undoButton: HTMLButtonElement;
    redoButton: HTMLButtonElement;
    panButton: HTMLButtonElement;
    brushSettings: HTMLElement;
    eraserSettings: HTMLElement;
    panSettings: HTMLElement;
    canvasPanel: HTMLElement;
    imageControls: HTMLElement;
    chooseImageButton: HTMLButtonElement;
    menu: HTMLElement;
    canvasSettingsButton: HTMLButtonElement;
    canvasColor: ColorPickerControls;
    columnsInput: HTMLInputElement;
    rowsInput: HTMLInputElement;
    gridTypeInput: HTMLSelectElement;
    imageLayerInput: HTMLSelectElement;
    showGridInput: HTMLInputElement;
    imageInput: HTMLInputElement;
    removeImageButton: HTMLButtonElement;
    imageSizeInput: HTMLInputElement;
    imageSizeValue: HTMLElement;
    imageOpacityInput: HTMLInputElement;
    imageOpacityValue: HTMLInputElement;
    workspace: HTMLElement;
    exportButton: HTMLButtonElement;
    exportDialog: HTMLDialogElement;
    exportMode: RadioNodeList;
    exportColor: ColorPickerControls;
    exportGrid: HTMLInputElement;
    exportCancelButton: HTMLButtonElement;
    exportConfirmButton: HTMLButtonElement;
    exportError: HTMLElement;
    viewport: HTMLElement;
    status: HTMLElement;
}

export type ExportAction = (
    state: MapView,
    background: string | null,
    image: ExportImage | undefined,
    showGrid: boolean,
) => Promise<boolean>;

function pointerCell(canvas: HTMLCanvasElement, event: MouseEvent, grid: GridSettings) {
    const { x, y } = canvasPoint(canvas, event);
    return pixelToCell(x, y, grid);
}

type AppTool = "paint" | "erase" | "pan" | "canvas" | "select";

const toolShortcuts: Record<string, AppTool> = {
    KeyS: "select",
    KeyB: "paint",
    KeyE: "erase",
};

function setActiveTool(elements: AppElements, tool: AppTool): void {
    elements.selectButton.setAttribute("aria-pressed", String(tool === "select"));
    elements.selectionSettings.hidden = tool !== "select";
    elements.paintButton.setAttribute("aria-pressed", String(tool === "paint"));
    elements.eraserButton.setAttribute("aria-pressed", String(tool === "erase"));
    elements.panButton.setAttribute("aria-pressed", String(tool === "pan"));
    elements.canvasSettingsButton.setAttribute("aria-pressed", String(tool === "canvas"));
    elements.brushSettings.hidden = tool !== "paint";
    elements.eraserSettings.hidden = tool !== "erase";
    elements.panSettings.hidden = tool !== "pan";
    elements.canvas.style.cursor = tool === "pan" ? "grab" : tool === "select" ? "pointer" : "";
    elements.canvasPanel.hidden = tool !== "canvas";
}

export function initializeEditor(
    elements: AppElements,
    exportAction: ExportAction,
): void {
    const context = elements.canvas.getContext("2d");
    if (!context) {
        elements.status.textContent = "Canvas is not available in this browser.";
        return;
    }

    const marquee = new Marquee(elements.canvas, elements.marquee);
    const view = elements.canvas.ownerDocument.defaultView;
    let storage: Storage | undefined;
    try {
        storage = view?.localStorage;
    } catch {
        elements.status.textContent = "Local storage is unavailable. Changes cannot be saved.";
    }
    const draft = storage ? readDraft(storage) : null;
    const file = storage && draft?.image ? readImage(storage) : null;
    const session = new EditorSession({
        grid: draft?.grid,
        cells: draft?.cells,
        background: draft?.background ?? elements.canvasColor.color,
        showGrid: draft?.showGrid ?? elements.showGridInput.checked,
        image: file && draft?.image ? { file, placement: draft.image } : undefined,
    }, (previousFile) => {
        updateHistoryButtons();
        saveDraft();
        if (previousFile !== session.image?.file) {
            void storeImage(session.image?.file ?? null);
        }
    });
    const state = session.map;
    if (draft) {
        syncMapControls();
        elements.brush.setColor(draft.brush);
        setRangeValue(elements.brushOpacityInput, elements.brushOpacityValue, draft.opacity);
        setRangeValue(elements.brushSizeInput, elements.brushSizeValue, draft.brushSize ?? 1);
        setRangeValue(elements.eraserSizeInput, elements.eraserSizeValue, draft.eraserSize ?? 1);
    }
    let imageSave: AbortController | undefined;
    let activeTool: AppTool = "paint";
    let hovered: HexCell | null = null;
    let previewKey = "";
    let toolBeforeSpace: AppTool | null = null;
    let pan: { pointerId: number; x: number; y: number } | null = null;

    function stopPan(): void {
        if (!pan) {
            return;
        }
        const { pointerId } = pan;
        pan = null;
        elements.canvas.style.cursor = "grab";
        if (elements.canvas.hasPointerCapture(pointerId)) {
            elements.canvas.releasePointerCapture(pointerId);
        }
    }

    function saveDraft(): void {
        if (!storage) {
            return;
        }
        const snapshot: Draft = {
            ...session.draft,
            brush: elements.brush.color,
            brushSize: Number(elements.brushSizeInput.value),
            eraserSize: Number(elements.eraserSizeInput.value),
            opacity: Number(elements.brushOpacityInput.value),
        };
        try {
            storage.setItem(DRAFT_KEY, JSON.stringify(snapshot));
        } catch {
            elements.status.textContent = "Could not save the draft. Check available browser storage.";
        }
    }

    async function storeImage(file: File | null): Promise<void> {
        if (!storage) {
            return;
        }
        imageSave?.abort();
        imageSave = new AbortController();
        try {
            await saveImage(storage, file, imageSave.signal);
        } catch {
            elements.status.textContent = "The image could not be saved locally. Your painted cells are saved separately.";
        }
    }

    const overlay = new ImageOverlay({
        image: elements.workspace.querySelector("img") as HTMLImageElement,
        viewport: elements.viewport,
        canvas: elements.canvas,
    }, {
        onMove: (dx, dy) => {
            session.moveImage(dx, dy);
            overlay.render(session.image);
        },
        onMoveEnd: () => session.finish(),
    });

    function syncImage(): void {
        overlay.render(session.image);
        const placement = session.image?.placement;
        const present = overlay.present;
        elements.imageControls.hidden = !present;
        elements.removeImageButton.disabled = !present;
        elements.imageSizeInput.disabled = !present;
        elements.imageOpacityInput.disabled = !present;
        elements.imageOpacityValue.disabled = !present;
        elements.imageLayerInput.value = placement?.background ? "background" : "foreground";
        if (placement) {
            elements.imageSizeInput.value = String(placement.size);
            elements.imageSizeValue.textContent = `${placement.size}%`;
            setRangeValue(elements.imageOpacityInput, elements.imageOpacityValue, placement.opacity);
        }
        updateImageMovement();
    }

    function updateHistoryButtons(): void {
        elements.undoButton.disabled = !session.canUndo;
        elements.redoButton.disabled = !session.canRedo;
    }

    function syncMapControls(): void {
        elements.columnsInput.value = String(state.grid.columns);
        elements.rowsInput.value = String(state.grid.rows);
        elements.gridTypeInput.value = state.grid.type;
        elements.showGridInput.checked = session.showGrid;
        elements.canvasColor.setColor(session.background);
    }

    function stepHistory(direction: "undo" | "redo"): void {
        finishEdit();
        marquee.cancel();
        stopPan();
        const grid = state.grid;
        const image = session.image;
        session.step(direction);
        if (image?.file !== session.image?.file) {
            overlay.cancelImport();
        }
        syncMapControls();
        if (grid !== state.grid) {
            resizeCanvas();
        }
        if (image !== session.image) {
            syncImage();
        }
        showSelection(activeTool === "select" || toolBeforeSpace === "select" ? session.selection : []);
    }

    const selectTool = (tool: AppTool, temporary = false) => {
        finishEdit();
        marquee.cancel();
        stopPan();
        toolBeforeSpace = null;
        elements.brush.close();
        elements.canvasColor.close();
        elements.selectionColor.close();
        if (session.selection.length && tool !== "select" && !temporary) {
            selectObject(null);
        }
        activeTool = tool;
        refreshPreview();
        updateImageMovement();
        setActiveTool(elements, tool);
    };
    const controller = new EditorController(session, (cell, color) => {
        const background = emptyColor();
        renderCell(context, cell, color ?? background, session.showGrid, state.grid.type, background);
    }, () => session.finish());
    setActiveTool(elements, activeTool);

    function updateExportAvailability(): void {
        elements.exportButton.disabled = state.size === 0 && !overlay.present;
    }

    function finishEdit(): void {
        controller.pointerUp();
        session.finish();
    }

    function emptyColor(): string | null {
        return overlay.present && session.image?.placement.background ? null : session.background;
    }

    const redraw = () => {
        updateExportAvailability();
        elements.viewport.style.backgroundColor = session.background;
        context.clearRect(0, 0, elements.canvas.width, elements.canvas.height);
        renderGrid(context, state, emptyColor(), session.showGrid, session.selection);
    };

    function showSelection(cells: HexCell[]): void {
        session.selection = cells;
        elements.selectionProperties.hidden = cells.length === 0;
        if (cells.length) {
            const paints = cells.map((cell) => state.getColor(cell)!);
            const color = paints[0].slice(0, 7);
            const opacity = paintOpacity(paints[0]);
            const mixedColors = paints.some((paint) => paint.slice(0, 7) !== color);
            const mixedOpacity = paints.some((paint) => paintOpacity(paint) !== opacity);
            elements.selectionColor.setColor(color, mixedColors);
            setRangeValue(elements.selectionOpacityInput, elements.selectionOpacityValue, opacity, mixedOpacity);
            elements.selectionInfo.textContent = `${cells.length} ${cells.length === 1 ? "cell" : "cells"} selected`;
        } else {
            elements.selectionColor.close();
            elements.selectionInfo.textContent = "Select a painted cell.";
        }
        redraw();
    }

    function selectObject(cell: HexCell | null, extend = false): void {
        const shape = cell ? state.connectedCells(cell) : [];
        if (!extend) {
            showSelection(shape);
            return;
        }
        if (!shape.length) {
            return;
        }
        const keys = new Set(shape.map(cellKey));
        const remaining = session.selection.filter((entry) => !keys.has(cellKey(entry)));
        showSelection(remaining.length === session.selection.length ? [...session.selection, ...shape] : remaining);
    }

    function updateSelection(property: "color" | "opacity", merge = true): void {
        if (!session.selection.length) {
            return;
        }
        session.changeSelection(property === "color"
            ? { color: elements.selectionColor.color }
            : { opacity: Number(elements.selectionOpacityInput.value) });
        if (merge) {
            session.finish();
            showSelection(session.selection);
        } else {
            redraw();
        }
    }

    elements.selectionColor.onChange = () => updateSelection("color");
    // Only merge at the final opacity, not when a drag passes through a matching value.
    bindRange(
        elements.selectionOpacityInput,
        elements.selectionOpacityValue,
        () => updateSelection("opacity"),
        () => updateSelection("opacity", false),
    );
    bindRange(elements.brushOpacityInput, elements.brushOpacityValue, saveDraft);
    bindRange(elements.brushSizeInput, elements.brushSizeValue, saveDraft);
    bindRange(elements.eraserSizeInput, elements.eraserSizeValue, saveDraft);

    function updateImageMovement(): void {
        const enabled = activeTool === "canvas" && !elements.canvasColor.sampling;
        overlay.setMoveEnabled(enabled, session.image?.placement.background);
    }

    function resizeCanvas(): void {
        const grid = state.grid;
        hidePreview();
        const { width, height } = getCanvasSize(grid);
        elements.canvas.width = width;
        elements.canvas.height = height;
        const name = elements.gridTypeInput.selectedOptions[0].textContent;
        elements.canvas.setAttribute("aria-label", `${grid.columns} by ${grid.rows} ${name} grid`);
        centerViewport(elements.viewport);
    }

    elements.brush.onChange = saveDraft;
    elements.canvasColor.onChange = () => {
        session.setAppearance(elements.canvasColor.color, elements.showGridInput.checked);
        redraw();
    };
    elements.canvasColor.onSamplingChange = updateImageMovement;
    elements.showGridInput.onchange = elements.canvasColor.onChange;
    const changeGrid = () => {
        finishEdit();
        const grid = {
            columns: gridDimension(elements.columnsInput.valueAsNumber, state.grid.columns),
            rows: gridDimension(elements.rowsInput.valueAsNumber, state.grid.rows),
            type: elements.gridTypeInput.value as GridType,
        };
        elements.columnsInput.value = String(grid.columns);
        elements.rowsInput.value = String(grid.rows);
        session.resize(grid);
        resizeCanvas();
        overlay.render(session.image);
        showSelection(session.selection);
    };
    elements.columnsInput.onchange = changeGrid;
    elements.rowsInput.onchange = changeGrid;
    elements.gridTypeInput.onchange = changeGrid;
    syncImage();
    resizeCanvas();
    redraw();
    view?.addEventListener("pagehide", () => {
        finishEdit();
        saveDraft();
    });

    updateHistoryButtons();
    elements.undoButton.onclick = () => stepHistory("undo");
    elements.redoButton.onclick = () => stepHistory("redo");
    elements.selectButton.onclick = () => selectTool("select");
    elements.paintButton.onclick = () => selectTool("paint");
    elements.eraserButton.onclick = () => selectTool("erase");
    elements.panButton.onclick = () => selectTool("pan");
    elements.canvasSettingsButton.onclick = () => selectTool("canvas");

    view?.addEventListener("keydown", (event) => {
        const target = event.target as Element | null;
        if (target?.closest?.("input:not([type=range]), textarea, select, [contenteditable], dialog, [popover]") ||
            elements.exportDialog.open) {
            return;
        }
        if (event.ctrlKey && !event.altKey && !event.metaKey) {
            const key = event.key?.toLowerCase();
            const isZ = event.code === "KeyZ" || key === "z";
            const isY = event.code === "KeyY" || key === "y";
            if (isZ || (isY && !event.shiftKey)) {
                event.preventDefault();
                if (isY || event.shiftKey) {
                    stepHistory("redo");
                } else {
                    stepHistory("undo");
                }
                return;
            }
        }
        if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) {
            return;
        }
        const tool = toolShortcuts[event.code];
        if (tool && !event.shiftKey) {
            event.preventDefault();
            if (!event.repeat) {
                selectTool(tool);
            }
            return;
        }
        if (event.code !== "Space") {
            return;
        }
        event.preventDefault();
        if (!event.repeat && activeTool !== "pan") {
            const previous = activeTool;
            selectTool("pan", true);
            toolBeforeSpace = previous;
        }
    });
    const restoreTool = () => {
        if (toolBeforeSpace) {
            selectTool(toolBeforeSpace);
        }
    };
    view?.addEventListener("keyup", (event) => {
        if (event.code === "Space") {
            restoreTool();
        }
    });
    view?.addEventListener("blur", () => {
        finishEdit();
        hidePreview();
        marquee.cancel();
        stopPan();
        restoreTool();
    });

    elements.imageLayerInput.onchange = () => {
        finishEdit();
        session.setImageBackground(elements.imageLayerInput.value === "background");
        syncImage();
        redraw();
    };
    elements.chooseImageButton.onclick = () => elements.imageInput.click();
    elements.imageInput.onchange = async () => {
        const file = elements.imageInput.files?.[0];
        elements.imageInput.value = "";
        if (!file) {
            return;
        }
        const result = await overlay.load(file);
        if (result.kind === "error") {
            elements.status.textContent = result.message;
        } else if (result.kind === "loaded") {
            finishEdit();
            const placement = overlay.initialPlacement(result.source, session.image?.placement.background ?? false);
            session.replaceImage({ file, placement });
            elements.status.textContent = "";
            syncImage();
            redraw();
        }
    };

    if (session.image) {
        const draftFile = session.image.file;
        void overlay.load(draftFile, "draft").then((result) => {
            if (session.image?.file !== draftFile) {
                return;
            }
            if (result.kind === "loaded") {
                syncImage();
                redraw();
            } else if (result.kind === "error") {
                elements.status.textContent = result.message;
            }
        });
    } else if (draft?.image) {
        elements.status.textContent = "The saved image is unavailable. Import it again.";
    }

    elements.removeImageButton.onclick = () => {
        finishEdit();
        overlay.cancelImport();
        session.replaceImage();
        syncImage();
        redraw();
    };
    elements.imageSizeInput.oninput = () => {
        session.resizeImage(Number(elements.imageSizeInput.value));
        overlay.render(session.image);
        elements.imageSizeValue.textContent = `${session.image?.placement.size ?? 100}%`;
    };
    elements.imageSizeInput.onchange = () => session.finish();
    const previewImageOpacity = () => {
        session.setImageOpacity(Number(elements.imageOpacityInput.value));
        overlay.render(session.image);
    };
    bindRange(elements.imageOpacityInput, elements.imageOpacityValue, () => {
        previewImageOpacity();
        session.finish();
    }, previewImageOpacity);

    function hidePreview(): void {
        hovered = null;
        previewKey = "";
        elements.preview.hidden = true;
    }

    function brushFor(rightClick: boolean): Brush {
        const erase = rightClick || activeTool === "erase";
        const sizeInput = activeTool === "erase" && !rightClick ? elements.eraserSizeInput : elements.brushSizeInput;
        return {
            size: Number(sizeInput.value),
            color: erase ? null : paintColor(elements.brush.color, Number(elements.brushOpacityInput.value)),
        };
    }

    function refreshPreview(rightClick = false): void {
        if (!hovered || elements.brush.sampling || (activeTool !== "paint" && activeTool !== "erase")) {
            elements.preview.hidden = true;
            previewKey = "";
            return;
        }
        const { size, color } = brushFor(rightClick);
        const key = `${cellKey(hovered)}:${size}:${color}`;
        if (previewKey !== key) {
            renderBrushPreview(elements.preview, state.grid, hovered, size, color);
            previewKey = key;
        }
    }

    function hover(event: PointerEvent, cell: HexCell | null): void {
        if (event.pointerType === "touch" || !cell) {
            hidePreview();
            return;
        }
        hovered = cell;
        refreshPreview((event.buttons & 2) !== 0);
    }

    function moveStroke(event: PointerEvent): void {
        const cell = pointerCell(elements.canvas, event, state.grid);
        hover(event, cell);
        controller.pointerMove(cell, event.buttons);
        updateExportAvailability();
    }

    elements.brush.onSamplingChange = () => refreshPreview();
    elements.canvas.onpointerenter = (event) => {
        if (event.buttons === 0) {
            finishEdit();
        }
        moveStroke(event);
    };
    elements.canvas.oncontextmenu = (event) => event.preventDefault();
    elements.canvas.ondblclick = (event) => {
        if (activeTool !== "select" || event.shiftKey || elements.selectionColor.sampling) {
            return;
        }
        const cell = pointerCell(elements.canvas, event, state.grid);
        session.finish();
        showSelection(cell ? state.matchingCells(cell) : []);
    };
    elements.canvas.onpointerdown = (event) => {
        if (pan) {
            return;
        }
        if (activeTool === "pan" && event.button === 0) {
            pan = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
            elements.canvas.setPointerCapture(event.pointerId);
            elements.canvas.style.cursor = "grabbing";
            return;
        }
        const picker = activeTool === "canvas" ? elements.canvasColor
            : activeTool === "select" ? elements.selectionColor : elements.brush;
        if (picker.sampling && event.button === 0) {
            const cell = pointerCell(elements.canvas, event, state.grid);
            const paint = cell ? state.getColor(cell) : undefined;
            if (paint && activeTool === "paint") {
                setRangeValue(elements.brushOpacityInput, elements.brushOpacityValue, paintOpacity(paint));
            }
            picker.sample(paint?.slice(0, 7));
            if (paint && activeTool === "paint") {
                saveDraft();
            }
            return;
        }
        if (activeTool !== "canvas") {
            finishEdit();
            if (activeTool === "select" && event.button === 0) {
                marquee.begin(event);
                return;
            }
            const cell = pointerCell(elements.canvas, event, state.grid);
            if (session.selection.length && event.button === 2) {
                selectObject(null);
            }
            const opacity = Number(elements.brushOpacityInput.value);
            if (activeTool === "paint" && event.button === 0 && opacity === 0) {
                return;
            }
            if (event.button !== 0 && event.button !== 2) {
                return;
            }
            elements.canvas.setPointerCapture(event.pointerId);
            hover(event, cell);
            controller.pointerDown(cell, event.button, brushFor(event.button === 2));
            updateExportAvailability();
        }
    };
    elements.canvas.onpointermove = (event) => {
        if (activeTool === "select") {
            marquee.move(event);
        }
        if (pan) {
            if (event.pointerId !== pan.pointerId) {
                return;
            }
            if (!(event.buttons & 1)) {
                stopPan();
                return;
            }
            elements.viewport.scrollLeft += pan.x - event.clientX;
            elements.viewport.scrollTop += pan.y - event.clientY;
            pan.x = event.clientX;
            pan.y = event.clientY;
            return;
        }
        if (activeTool !== "canvas") {
            moveStroke(event);
        }
    };
    const finishPointer = (event: PointerEvent) => {
        if (pan?.pointerId === event.pointerId) {
            stopPan();
        }
        finishEdit();
    };
    elements.canvas.onpointerup = (event) => {
        const gesture = marquee.finish(event);
        if (gesture) {
            if (gesture.bounds) {
                const inside = state.shapesInside(gesture.bounds);
                const existing = new Set(session.selection.map(cellKey));
                showSelection(gesture.shiftKey
                    ? [...session.selection, ...inside.filter((cell) => !existing.has(cellKey(cell)))]
                    : inside);
            } else {
                selectObject(pointerCell(elements.canvas, event, state.grid), gesture.shiftKey);
            }
        }
        finishPointer(event);
        hover(event, pointerCell(elements.canvas, event, state.grid));
    };
    elements.canvas.onpointercancel = (event) => {
        hidePreview();
        marquee.cancel();
        finishPointer(event);
    };
    elements.canvas.onlostpointercapture = (event) => {
        marquee.cancel();
        finishPointer(event);
    };
    elements.canvas.onpointerleave = (event) => {
        hidePreview();
        controller.pointerMove(null, event.buttons);
    };
    let savingExport = false;
    elements.exportDialog.oncancel = (event) => {
        if (savingExport) {
            event.preventDefault();
        }
    };
    let customExportColor = false;
    elements.exportColor.onChange = () => { customExportColor = true; };
    elements.exportColor.onOpen = () => {
        elements.exportMode.value = "solid";
    };
    elements.exportDialog.onchange = () => {
        if (elements.exportMode.value !== "solid") {
            elements.exportColor.close();
        }
    };
    elements.exportDialog.onclose = () => elements.exportColor.close();
    elements.exportCancelButton.onclick = () => elements.exportDialog.close();
    elements.exportButton.onclick = () => {
        finishEdit();
        elements.menu.hidePopover();
        elements.status.textContent = "";
        elements.exportError.textContent = "";
        if (!customExportColor) {
            elements.exportColor.setColor(session.background);
        }
        elements.exportGrid.checked = session.showGrid;
        elements.exportDialog.showModal();
    };
    elements.exportConfirmButton.onclick = async () => {
        if (savingExport) {
            return;
        }
        savingExport = true;
        elements.exportConfirmButton.disabled = true;
        elements.exportCancelButton.disabled = true;
        elements.exportError.textContent = "";
        try {
            finishEdit();
            const mode = elements.exportMode.value;
            const background = mode === "current" ? session.background
                : mode === "solid" ? elements.exportColor.color : null;
            const image = mode === "current" ? overlay.exportImage(session.image) : undefined;
            if (mode === "current" && session.image && !image) {
                elements.exportError.textContent = "The tracing image is unavailable. Wait for it to load or import it again.";
                return;
            }
            const exported = await exportAction(state, background, image, elements.exportGrid.checked);
            if (exported) {
                elements.exportDialog.close();
            }
        } catch (error) {
            elements.exportError.textContent =
                error instanceof Error ? error.message : "Could not create the PNG image.";
        } finally {
            savingExport = false;
            elements.exportConfirmButton.disabled = false;
            elements.exportCancelButton.disabled = false;
        }
    };
}
