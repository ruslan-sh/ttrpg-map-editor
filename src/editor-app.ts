import type { MapLabel } from "./map-label";
import { TextControls, TextTool } from "./text-tool";
import { createMapFile, DRAFT_KEY, Draft, readDraft, readImage, readMapFile, saveImage } from "./draft";
import type { ColorPickerControls } from "./color-picker";
import { centerViewport, renderBrushPreview, renderChangedCells, renderGrid } from "./canvas-renderer";
import { Brush, EditorController } from "./editor-controller";
import { getCanvasSize, getCellCenter, GridSettings, GridType, HexCell, Point, gridDimension, pixelToCell } from "./hex-geometry";
import { cellKey } from "./map-state";
import { ExportImage, ImageOverlay } from "./image-overlay";
import { EditorSession, MapView } from "./editor-session";
import { DEFAULT_OUTLINE_THICKNESS, paintColor, paintOpacity } from "./paint";
import { bindRange, setRangeValue } from "./range-input";
import { canvasPoint, Marquee } from "./marquee";

export interface AppElements {
    canvas: HTMLCanvasElement;
    brush: ColorPickerControls;
    text: TextControls;
    outlineInput: HTMLInputElement;
    outlinePanel: HTMLElement;
    outlineColor: ColorPickerControls;
    outlineOpacityInput: HTMLInputElement;
    outlineOpacityValue: HTMLInputElement;
    outlineThicknessInput: HTMLInputElement;
    outlineThicknessValue: HTMLInputElement;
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
    saveMapButton: HTMLButtonElement;
    loadMapButton: HTMLButtonElement;
    mapInput: HTMLInputElement;
    download: (blob: Blob, filename: string) => void;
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

type AppTool = "paint" | "erase" | "pan" | "canvas" | "select" | "text";

const toolShortcuts: Record<string, AppTool> = {
    KeyS: "select",
    KeyB: "paint",
    KeyE: "erase",
    KeyT: "text",
};

function toolCursor(tool: AppTool): string {
    if (tool === "text") {
        return "text";
    }
    return tool === "pan" ? "grab" : tool === "select" ? "pointer" : "";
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
        labels: draft?.labels,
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
    const tools = {
        paint: { button: elements.paintButton, panel: elements.brushSettings },
        erase: { button: elements.eraserButton, panel: elements.eraserSettings },
        pan: { button: elements.panButton, panel: elements.panSettings },
        canvas: { button: elements.canvasSettingsButton, panel: elements.canvasPanel },
        select: { button: elements.selectButton, panel: elements.selectionSettings },
        text: { button: elements.text.button, panel: elements.text.settings },
    };

    function syncToolPanels(): void {
        const panel = activeTool === "select" && !elements.text.input.hidden ? "text" : activeTool;
        for (const [name, controls] of Object.entries(tools)) {
            controls.panel.hidden = name !== panel;
        }
    }

    function syncActiveTool(): void {
        for (const [name, controls] of Object.entries(tools)) {
            controls.button.setAttribute("aria-pressed", String(name === activeTool));
        }
        syncToolPanels();
        elements.canvas.style.cursor = toolCursor(activeTool);
    }

    const text = new TextTool(elements.text, elements.canvas, session, () => {
        updateExportAvailability();
        updateHistoryButtons();
        if (activeTool === "select") {
            syncToolPanels();
            if (!session.selectedLabels.length && !session.selection.length) {
                elements.selectionInfo.textContent = "Select a painted cell or text.";
            }
        }
    });
    if (draft) {
        syncMapControls();
        elements.brush.setColor(draft.brush);
        elements.outlineInput.checked = draft.outlineEnabled === true;
        if (draft.brushOutline) {
            elements.outlineColor.setColor(draft.brushOutline);
        }
        setRangeValue(elements.brushOpacityInput, elements.brushOpacityValue, draft.opacity);
        setRangeValue(elements.outlineOpacityInput, elements.outlineOpacityValue, draft.outlineOpacity ?? 100);
        setRangeValue(elements.outlineThicknessInput, elements.outlineThicknessValue,
            draft.outlineThickness ?? DEFAULT_OUTLINE_THICKNESS);
        setRangeValue(elements.brushSizeInput, elements.brushSizeValue, draft.brushSize ?? 1);
        setRangeValue(elements.eraserSizeInput, elements.eraserSizeValue, draft.eraserSize ?? 1);
    }
    elements.outlinePanel.hidden = !elements.outlineInput.checked;
    let imageSave: AbortController | undefined;
    let activeTool: AppTool = "paint";
    let hovered: Point | null = null;
    let pointer: PointerEvent | undefined;
    let previewKey = "";
    let toolBeforeSpace: AppTool | null = null;
    let shapeDrag: {
        pointerId: number;
        start: Point;
        anchor: HexCell;
        target: HexCell | null;
        moved: boolean;
    } | undefined;
    let pan: { pointerId: number; buttonMask: number; x: number; y: number } | null = null;

    function stopPan(): void {
        if (!pan) {
            return;
        }
        const { pointerId } = pan;
        pan = null;
        elements.canvas.style.cursor = toolCursor(activeTool);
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
            outlineEnabled: elements.outlineInput.checked,
            brushOutline: elements.outlineColor.color,
            outlineOpacity: Number(elements.outlineOpacityInput.value),
            outlineThickness: Number(elements.outlineThicknessInput.value),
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
        syncMap(grid, image !== session.image);
    }

    function syncMap(previousGrid: GridSettings, imageChanged: boolean): void {
        syncMapControls();
        if (previousGrid !== state.grid) {
            resizeCanvas();
        }
        if (imageChanged) {
            syncImage();
        }
        const tool = toolBeforeSpace ?? activeTool;
        showSelection(tool === "select" ? session.selection : [],
            tool === "select" || tool === "text" ? session.selectedLabels : []);
    }

    const selectTool = (tool: AppTool, temporary = false) => {
        finishEdit();
        marquee.cancel();
        stopPan();
        const previous = toolBeforeSpace ?? activeTool;
        toolBeforeSpace = null;
        elements.text.color.close();
        elements.brush.close();
        elements.outlineColor.close();
        elements.canvasColor.close();
        elements.selectionColor.close();
        if (!temporary && (previous === "select" || previous === "text")) {
            showSelection([]);
        }
        activeTool = tool;
        refreshPreview();
        updateImageMovement();
        syncActiveTool();
    };
    const controller = new EditorController(session, cells => {
        renderChangedCells(context, state, cells, session.showGrid, emptyColor());
        updateExportAvailability();
    }, () => session.finish());
    syncActiveTool();

    function updateExportAvailability(): void {
        elements.exportButton.disabled = state.size === 0 && !overlay.present && state.visibleLabels.length === 0;
    }

    function finishEdit(): void {
        stopShapeDrag(true);
        controller.pointerUp();
        text.stopDrag();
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

    function showSelection(cells: HexCell[], labels: MapLabel[] = []): void {
        session.setSelection(cells, labels);
        text.syncSelection();
        elements.selectionProperties.hidden = cells.length === 0 || labels.length > 0;
        if (labels.length) {
            elements.selectionColor.close();
            const count = labels.length + cells.length;
            elements.selectionInfo.textContent = `${count} selected`;
        } else if (cells.length) {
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
            elements.selectionInfo.textContent = "Select a painted cell or text.";
        }
        redraw();
    }

    function beginShapeDrag(event: PointerEvent): boolean {
        const anchor = pointerCell(elements.canvas, event, state.grid);
        if (!anchor || !session.selection.some(cell => cellKey(cell) === cellKey(anchor))) {
            return false;
        }
        shapeDrag = {
            pointerId: event.pointerId,
            start: canvasPoint(elements.canvas, event),
            anchor,
            target: anchor,
            moved: false,
        };
        elements.canvas.setPointerCapture(event.pointerId);
        elements.canvas.style.cursor = "grabbing";
        return true;
    }

    function moveShape(event: PointerEvent): void {
        const drag = shapeDrag;
        if (!drag || drag.pointerId !== event.pointerId) {
            return;
        }
        const point = canvasPoint(elements.canvas, event);
        const dx = point.x - drag.start.x;
        const dy = point.y - drag.start.y;
        if (!drag.moved && Math.max(Math.abs(dx), Math.abs(dy)) < 4) {
            return;
        }
        drag.moved = true;
        const center = getCellCenter(drag.anchor, state.grid.type);
        const target = pixelToCell(center.x + dx, center.y + dy, state.grid);
        if (target?.row === drag.target?.row && target?.column === drag.target?.column) {
            return;
        }
        drag.target = target;
        session.moveSelection(drag.anchor, target);
        if (session.selectedLabels.length) {
            text.syncSelection();
        }
        redraw();
    }

    function stopShapeDrag(cancel: boolean): void {
        const drag = shapeDrag;
        if (!drag) {
            return;
        }
        shapeDrag = undefined;
        if (cancel && drag.moved) {
            session.moveSelection(drag.anchor, null);
            showSelection(session.selection, session.selectedLabels);
        }
        session.finish();
        elements.canvas.style.cursor = toolCursor(activeTool);
        if (elements.canvas.hasPointerCapture(drag.pointerId)) {
            elements.canvas.releasePointerCapture(drag.pointerId);
        }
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
        showSelection(remaining.length === session.selection.length ? [...session.selection, ...shape] : remaining,
            session.selectedLabels);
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
    const brushChanged = () => {
        refreshPreview();
        saveDraft();
    };
    bindRange(elements.brushOpacityInput, elements.brushOpacityValue, brushChanged);
    bindRange(elements.outlineOpacityInput, elements.outlineOpacityValue, brushChanged);
    bindRange(elements.outlineThicknessInput, elements.outlineThicknessValue, brushChanged);
    bindRange(elements.brushSizeInput, elements.brushSizeValue, brushChanged);
    bindRange(elements.eraserSizeInput, elements.eraserSizeValue, brushChanged);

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
        text.resize();
        const name = elements.gridTypeInput.selectedOptions[0].textContent;
        elements.canvas.setAttribute("aria-label", `${grid.columns} by ${grid.rows} ${name} grid`);
        centerViewport(elements.viewport);
    }

    elements.brush.onChange = brushChanged;
    elements.outlineColor.onChange = brushChanged;
    elements.outlineInput.onchange = () => {
        elements.outlinePanel.hidden = !elements.outlineInput.checked;
        if (elements.outlinePanel.hidden) {
            elements.outlineColor.close();
        }
        brushChanged();
    };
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
        showSelection(session.selection, session.selectedLabels);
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

    elements.saveMapButton.onclick = () => {
        elements.menu.hidePopover();
        finishEdit();
        elements.download(createMapFile(session.data), "map.json");
    };
    elements.loadMapButton.onclick = () => {
        elements.menu.hidePopover();
        elements.mapInput.click();
    };
    let mapRequest = 0;
    elements.mapInput.onchange = async () => {
        const file = elements.mapInput.files?.[0];
        elements.mapInput.value = "";
        if (!file) {
            return;
        }
        const request = ++mapRequest;
        const map = await file.text().then(readMapFile, () => null);
        if (request !== mapRequest) {
            return;
        }
        if (!map) {
            elements.status.textContent = "Could not load this map. Choose a map JSON file.";
            return;
        }
        elements.status.textContent = "";
        finishEdit();
        marquee.cancel();
        stopPan();
        overlay.cancelImport();
        const grid = state.grid;
        session.replaceMap(map);
        syncMap(grid, true);
    };

    for (const tool of Object.keys(tools) as AppTool[]) {
        tools[tool].button.onclick = () => selectTool(tool);
    }

    function editingField(event: Event): boolean {
        const target = event.target as Element | null;
        return elements.exportDialog.open || !!target?.closest?.("input:not([type=range]), textarea, select, [contenteditable], dialog, [popover]");
    }

    view?.addEventListener("copy", event => {
        if ((activeTool === "text" || activeTool === "select") && !editingField(event)) {
            text.copy(event);
        }
    });
    view?.addEventListener("paste", event => {
        if ((activeTool === "text" || activeTool === "select") && !editingField(event)) {
            const { canvas, viewport } = elements;
            const position = pointer ? canvasPoint(canvas, pointer) : {
                x: viewport.scrollLeft + viewport.clientWidth / 2,
                y: viewport.scrollTop + viewport.clientHeight / 2,
            };
            if (shapeDrag || controller.drawing) {
                return;
            }
            text.paste(event, position);
            if (event.defaultPrevented && activeTool === "select") {
                redraw();
            }
        }
    });
    view?.addEventListener("keydown", (event) => {
        if (editingField(event)) {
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
        if (event.key === "Delete" || event.key === "Backspace" || event.code === "Delete" || event.code === "Backspace") {
            if (activeTool === "text" && text.deleteSelected()) {
                event.preventDefault();
            } else if (activeTool === "select" && (session.selection.length || session.selectedLabels.length)) {
                event.preventDefault();
                marquee.cancel();
                finishEdit();
                session.deleteSelection();
                showSelection([]);
            }
            return;
        }
        if (activeTool === "select" && event.key === "Escape") {
            if (shapeDrag) {
                stopShapeDrag(true);
                return;
            }
            finishEdit();
            marquee.cancel();
            showSelection([]);
            return;
        }
        if (activeTool === "text" && event.key === "Escape") {
            finishEdit();
            text.clear();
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
            selectTool(toolBeforeSpace, true);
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
        text.hover();
        hovered = null;
        previewKey = "";
        elements.preview.hidden = true;
    }

    function brushFor(rightClick: boolean): Brush {
        const erase = rightClick || activeTool === "erase";
        const sizeInput = activeTool === "erase" && !rightClick ? elements.eraserSizeInput : elements.brushSizeInput;
        const outlineOpacity = Number(elements.outlineOpacityInput.value);
        const outline = !erase && elements.outlineInput.checked && outlineOpacity > 0
            ? {
                color: paintColor(elements.outlineColor.color, outlineOpacity),
                thickness: Number(elements.outlineThicknessInput.value),
            }
            : undefined;
        return {
            size: Number(sizeInput.value),
            outline,
            color: erase ? null : paintColor(elements.brush.color, Number(elements.brushOpacityInput.value)),
        };
    }

    function refreshPreview(rightClick = false): void {
        if (!hovered || elements.brush.sampling || elements.outlineColor.sampling || (activeTool !== "paint" && activeTool !== "erase")) {
            elements.preview.hidden = true;
            previewKey = "";
            return;
        }
        const { size, color, outline } = brushFor(rightClick);
        const key = `${hovered.x}:${hovered.y}:${size}:${color}:${outline?.color}:${outline?.thickness}`;
        if (previewKey !== key) {
            renderBrushPreview(elements.preview, state.grid, hovered, size, color, outline);
            previewKey = key;
        }
    }

    function hover(event: PointerEvent): Point | null {
        if (activeTool === "text") {
            text.hover(event);
            return null;
        }
        const point = canvasPoint(elements.canvas, event);
        const cell = pixelToCell(point.x, point.y, state.grid);
        if (event.pointerType === "touch" || !cell) {
            hidePreview();
            return cell ? point : null;
        }
        hovered = point;
        refreshPreview((event.buttons & 2) !== 0);
        return point;
    }

    elements.brush.onSamplingChange = () => refreshPreview();
    elements.outlineColor.onSamplingChange = () => refreshPreview();
    elements.brush.onOpen = () => elements.outlineColor.close();
    elements.outlineColor.onOpen = () => elements.brush.close();
    elements.viewport.onwheel = (event) => {
        if (!event.deltaY || event.ctrlKey || (activeTool !== "paint" && activeTool !== "erase" && activeTool !== "text")) {
            return;
        }
        event.preventDefault();
        const range = activeTool === "text" ? elements.text.size
            : activeTool === "paint" ? elements.brushSizeInput : elements.eraserSizeInput;
        const field = activeTool === "text" ? elements.text.sizeValue
            : activeTool === "paint" ? elements.brushSizeValue : elements.eraserSizeValue;
        const size = Number(range.value) - Math.sign(event.deltaY);
        if (size < Number(range.min) || size > Number(range.max)) {
            return;
        }
        setRangeValue(range, field, size);
        if (activeTool === "text") {
            text.commitSize();
        } else {
            brushChanged();
        }
    };
    elements.canvas.onpointerenter = (event) => {
        pointer = event;
        if (event.buttons === 0) {
            finishEdit();
        }
        controller.pointerMove(hover(event), event.buttons);
    };
    elements.canvas.oncontextmenu = (event) => event.preventDefault();
    elements.canvas.ondblclick = (event) => {
        if ((activeTool === "text" || activeTool === "select") && !elements.text.input.hidden) {
            elements.text.input.focus();
            return;
        }
        if (activeTool !== "select" || event.shiftKey || elements.selectionColor.sampling) {
            return;
        }
        const cell = pointerCell(elements.canvas, event, state.grid);
        session.finish();
        showSelection(cell ? state.matchingCells(cell) : []);
    };
    elements.canvas.onpointerdown = (event) => {
        pointer = event;
        if (pan) {
            return;
        }
        if (event.button === 1 || (activeTool === "pan" && event.button === 0)) {
            event.preventDefault();
            hidePreview();
            pan = {
                pointerId: event.pointerId,
                buttonMask: event.button === 1 ? 4 : 1,
                x: event.clientX,
                y: event.clientY,
            };
            elements.canvas.setPointerCapture(event.pointerId);
            elements.canvas.style.cursor = "grabbing";
            return;
        }
        if (!elements.text.settings.hidden && elements.text.color.sampling && event.button === 0) {
            const label = text.labelAt(canvasPoint(elements.canvas, event));
            const cell = pointerCell(elements.canvas, event, state.grid);
            elements.text.color.sample(label?.color ?? (cell && state.getColor(cell)?.slice(0, 7)) ?? undefined);
            return;
        }
        if (activeTool === "text") {
            text.pointerDown(event);
            return;
        }
        if (activeTool === "paint" && elements.outlineColor.sampling && event.button === 0) {
            const cell = pointerCell(elements.canvas, event, state.grid);
            const paint = cell && state.getPaint(cell);
            const color = paint?.outline?.color ?? paint?.color;
            if (color) {
                setRangeValue(elements.outlineOpacityInput, elements.outlineOpacityValue, paintOpacity(color));
                elements.outlineColor.sample(color.slice(0, 7));
                brushChanged();
            }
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
                if (!event.shiftKey && text.pointerDown(event, true)) {
                    redraw();
                    return;
                }
                if (!event.shiftKey && beginShapeDrag(event)) {
                    return;
                }
                marquee.begin(event);
                return;
            }
            if (activeTool === "select" && event.button === 2) {
                showSelection([]);
            }
            if (event.button !== 0 && event.button !== 2) {
                return;
            }
            const brush = brushFor(event.button === 2);
            if (brush.color && paintOpacity(brush.color) === 0 && !brush.outline) {
                return;
            }
            elements.canvas.setPointerCapture(event.pointerId);
            controller.pointerDown(hover(event), event.button, brush);
        }
    };
    elements.canvas.onpointermove = (event) => {
        pointer = event;
        if (shapeDrag) {
            if (event.pointerId === shapeDrag.pointerId) {
                if (event.buttons & 1) {
                    moveShape(event);
                } else {
                    stopShapeDrag(false);
                }
            }
            return;
        }
        if (activeTool === "select") {
            marquee.move(event);
        }
        if (pan) {
            if (event.pointerId !== pan.pointerId) {
                return;
            }
            if (!(event.buttons & pan.buttonMask)) {
                stopPan();
                return;
            }
            elements.viewport.scrollLeft += pan.x - event.clientX;
            elements.viewport.scrollTop += pan.y - event.clientY;
            pan.x = event.clientX;
            pan.y = event.clientY;
            return;
        }
        if (activeTool === "text" || activeTool === "select") {
            text.pointerMove(event);
            if (activeTool === "text") {
                text.hover(event);
            }
        }
        if (activeTool === "paint" || activeTool === "erase" || (activeTool === "select" && controller.drawing)) {
            controller.pointerMove(hover(event), event.buttons);
        }
    };
    const finishPointer = (event: PointerEvent) => {
        if (pan?.pointerId === event.pointerId) {
            stopPan();
        }
        finishEdit();
    };
    elements.canvas.onpointerup = (event) => {
        pointer = event;
        text.pointerMove(event, true);
        if (shapeDrag?.pointerId === event.pointerId) {
            moveShape(event);
            const { moved, anchor } = shapeDrag;
            stopShapeDrag(false);
            if (!moved) {
                selectObject(anchor);
            }
            return;
        }
        const gesture = marquee.finish(event);
        if (gesture) {
            if (gesture.bounds) {
                const inside = state.shapesInside(gesture.bounds);
                const labels = text.labelsInside(gesture.bounds);
                const existing = new Set(session.selection.map(cellKey));
                showSelection(gesture.shiftKey
                    ? [...session.selection, ...inside.filter((cell) => !existing.has(cellKey(cell)))]
                    : inside, gesture.shiftKey ? [...new Set([...session.selectedLabels, ...labels])] : labels);
            } else {
                const label = text.labelAt(canvasPoint(elements.canvas, event));
                if (label && gesture.shiftKey) {
                    const labels = session.selectedLabels.includes(label)
                        ? session.selectedLabels.filter(item => item !== label)
                        : [...session.selectedLabels, label];
                    showSelection(session.selection, labels);
                } else {
                    selectObject(pointerCell(elements.canvas, event, state.grid), gesture.shiftKey);
                }
            }
        }
        controller.pointerUp(hover(event));
        finishPointer(event);
    };
    elements.canvas.onpointercancel = (event) => {
        pointer = undefined;
        hidePreview();
        marquee.cancel();
        finishPointer(event);
    };
    elements.canvas.onlostpointercapture = (event) => {
        marquee.cancel();
        finishPointer(event);
    };
    elements.canvas.onpointerleave = (event) => {
        pointer = undefined;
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
