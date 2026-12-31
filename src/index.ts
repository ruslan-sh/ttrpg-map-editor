import "@fontsource/neucha/latin-400.css";
import "@fontsource/neucha/cyrillic-400.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "@fontsource/jetbrains-mono/cyrillic-500.css";
import "@fontsource/oswald/latin-600.css";
import "@fontsource/oswald/cyrillic-600.css";
import "@fontsource/cormorant-garamond/latin-700.css";
import "@fontsource/cormorant-garamond/cyrillic-700.css";
import "@fortawesome/fontawesome-free/css/fontawesome.css";
import "@fortawesome/fontawesome-free/css/solid.css";
import "vanilla-colorful";
import "./index.scss";
import "./color-picker.scss";
import { initializeColorPicker } from "./color-picker";

import { AppElements, initializeEditor } from "./editor-app";
import { ExportCanvas, exportMapPng } from "./png-export";
import { SaveFilePicker, startPngSave } from "./png-save";

function requiredElement<T extends HTMLElement>(id: string): T {
    const element = document.getElementById(id);
    if (!element) {
        throw new Error(`Missing required element: ${id}`);
    }
    return element as T;
}

function download(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
}

const elements: AppElements = {
    canvas: requiredElement<HTMLCanvasElement>("map-canvas"),
    brush: initializeColorPicker(requiredElement("brush-color"), "Color", "#ffffff"),
    outlineInput: requiredElement<HTMLInputElement>("brush-outline"),
    outlinePanel: requiredElement("outline-settings"),
    outlineOpacityInput: requiredElement<HTMLInputElement>("outline-opacity"),
    outlineOpacityValue: requiredElement<HTMLInputElement>("outline-opacity-value"),
    outlineThicknessInput: requiredElement<HTMLInputElement>("outline-thickness"),
    outlineThicknessValue: requiredElement<HTMLInputElement>("outline-thickness-value"),
    outlineColor: initializeColorPicker(requiredElement("brush-outline-color"), "Outline color", "#000000"),
    preview: requiredElement<HTMLCanvasElement>("brush-preview"),
    eraserSizeInput: requiredElement<HTMLInputElement>("eraser-size"),
    eraserSizeValue: requiredElement<HTMLInputElement>("eraser-size-value"),
    brushSizeInput: requiredElement<HTMLInputElement>("brush-size"),
    brushSizeValue: requiredElement<HTMLInputElement>("brush-size-value"),
    brushOpacityInput: requiredElement<HTMLInputElement>("brush-opacity"),
    brushOpacityValue: requiredElement<HTMLInputElement>("brush-opacity-value"),
    text: {
        button: requiredElement<HTMLButtonElement>("text-tool"),
        settings: requiredElement("text-settings"),
        controls: requiredElement("text-controls"),
        layer: requiredElement<HTMLCanvasElement>("text-layer"),
        input: requiredElement<HTMLTextAreaElement>("label-text"),
        color: initializeColorPicker(requiredElement("text-color"), "Color", "#ffffff"),
        size: requiredElement<HTMLInputElement>("text-size"),
        sizeValue: requiredElement<HTMLInputElement>("text-size-value"),
        opacity: requiredElement<HTMLInputElement>("text-opacity"),
        opacityValue: requiredElement<HTMLInputElement>("text-opacity-value"),
        remove: requiredElement<HTMLButtonElement>("delete-text"),
    },
    selectButton: requiredElement<HTMLButtonElement>("select-tool"),
    marquee: requiredElement("selection-marquee"),
    selectionSettings: requiredElement("selection-settings"),
    selectionInfo: requiredElement("selection-info"),
    selectionProperties: requiredElement("selection-properties"),
    selectionColor: initializeColorPicker(requiredElement("selection-color"), "Color", "#ffffff"),
    selectionOpacityInput: requiredElement<HTMLInputElement>("selection-opacity"),
    selectionOpacityValue: requiredElement<HTMLInputElement>("selection-opacity-value"),
    paintButton: requiredElement<HTMLButtonElement>("paint-tool"),
    eraserButton: requiredElement<HTMLButtonElement>("eraser-tool"),
    undoButton: requiredElement<HTMLButtonElement>("undo"),
    redoButton: requiredElement<HTMLButtonElement>("redo"),
    panButton: requiredElement<HTMLButtonElement>("pan-tool"),
    brushSettings: requiredElement("brush-settings"),
    eraserSettings: requiredElement("eraser-settings"),
    panSettings: requiredElement("pan-settings"),
    canvasPanel: requiredElement("canvas-panel"),
    imageControls: requiredElement("image-controls"),
    chooseImageButton: requiredElement<HTMLButtonElement>("choose-image"),
    menu: requiredElement("app-menu"),
    saveMapButton: requiredElement<HTMLButtonElement>("save-map"),
    loadMapButton: requiredElement<HTMLButtonElement>("load-map"),
    mapInput: requiredElement<HTMLInputElement>("map-file"),
    download,
    canvasSettingsButton: requiredElement<HTMLButtonElement>("canvas-settings"),
    canvasColor: initializeColorPicker(requiredElement("canvas-background"), "Background color", "#000000"),
    columnsInput: requiredElement<HTMLInputElement>("grid-columns"),
    rowsInput: requiredElement<HTMLInputElement>("grid-rows"),
    gridTypeInput: requiredElement<HTMLSelectElement>("grid-type"),
    imageLayerInput: requiredElement<HTMLSelectElement>("image-layer"),
    showGridInput: requiredElement<HTMLInputElement>("show-grid"),
    imageInput: requiredElement<HTMLInputElement>("tracing-image"),
    removeImageButton: requiredElement<HTMLButtonElement>("remove-image"),
    imageSizeInput: requiredElement<HTMLInputElement>("image-size"),
    imageSizeValue: requiredElement<HTMLElement>("image-size-value"),
    imageOpacityInput: requiredElement<HTMLInputElement>("image-opacity"),
    imageOpacityValue: requiredElement<HTMLInputElement>("image-opacity-value"),
    workspace: requiredElement<HTMLElement>("map-workspace"),
    exportButton: requiredElement<HTMLButtonElement>("export-png"),
    exportDialog: requiredElement<HTMLDialogElement>("export-dialog"),
    exportMode: requiredElement<HTMLDialogElement>("export-dialog").querySelector("form")!.elements.namedItem("export-mode") as RadioNodeList,
    exportColor: initializeColorPicker(requiredElement("export-color"), "Solid color", "#000000", { popup: true }),
    exportGrid: requiredElement<HTMLInputElement>("export-grid"),
    exportCancelButton: requiredElement<HTMLButtonElement>("cancel-export"),
    exportConfirmButton: requiredElement<HTMLButtonElement>("confirm-export"),
    exportError: requiredElement<HTMLElement>("export-error"),
    viewport: requiredElement<HTMLElement>("map-viewport"),
    status: requiredElement<HTMLElement>("map-status"),
};

initializeEditor(elements, (state, background, image, showGrid) => {
    const pickerWindow = window as Window & { showSaveFilePicker?: SaveFilePicker };
    const picker = pickerWindow.showSaveFilePicker?.bind(pickerWindow);
    return exportMapPng(state, {
        createCanvas: (width, height) => {
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            return canvas as ExportCanvas;
        },
        download,
        save: startPngSave(picker, download),
    }, background, image, showGrid);
});
