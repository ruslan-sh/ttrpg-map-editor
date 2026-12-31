import type { ColorPickerControls } from "./color-picker";
import type { EditorSession } from "./editor-session";
import type { PixelBounds, Point } from "./hex-geometry";
import { drawLabels, labelBounds, labelFont, LabelFont, LabelAlignment, MapLabel, readLabel, sameLabel } from "./map-label";
import { canvasPoint } from "./marquee";
import { bindRange, setRangeValue } from "./range-input";

const LABEL_TYPE = "application/x-ttrpg-map-label";

export interface TextControls {
    button: HTMLButtonElement;
    settings: HTMLElement;
    controls: HTMLElement;
    layer: HTMLCanvasElement;
    input: HTMLTextAreaElement;
    color: ColorPickerControls;
    size: HTMLInputElement;
    sizeValue: HTMLInputElement;
    opacity: HTMLInputElement;
    opacityValue: HTMLInputElement;
    remove: HTMLButtonElement;
}

export class TextTool {
    private readonly context: CanvasRenderingContext2D;
    private pending?: MapLabel;
    private hovered?: MapLabel;
    private style: Pick<MapLabel, "size" | "font" | "align" | "opacity" | "color"> = {
        size: 24, font: "normal", align: "center", opacity: 100, color: "#ffffff",
    };
    private readonly buttons: HTMLButtonElement[];
    private drag?: { pointerId: number; start: Point; label: MapLabel; moved: boolean };

    constructor(
        private readonly controls: TextControls,
        private readonly canvas: HTMLCanvasElement,
        private readonly session: EditorSession,
        private readonly onChange: () => void,
    ) {
        this.context = controls.layer.getContext("2d")!;
        controls.input.oninput = () => this.update();
        controls.input.onblur = () => session.finish();
        controls.input.onkeydown = event => {
            if (event.key === "Escape" && !event.isComposing) {
                event.preventDefault();
                event.stopPropagation();
                canvas.focus({ preventScroll: true });
            }
        };
        this.buttons = Array.from(controls.controls.querySelectorAll(".text-buttons button"));
        for (const button of this.buttons) {
            if (button.dataset.font) {
                button.style.font = labelFont(button.dataset.font as LabelFont, 18);
            }
            button.onclick = () => this.choose(button);
        }
        this.syncButtons();
        this.canvas.ownerDocument.fonts?.addEventListener("loadingdone", () => this.draw());
        controls.color.onChange = () => {
            this.updateStyle({ color: controls.color.color });
            session.finish();
        };
        controls.color.onSamplingChange = () => this.hover();
        bindRange(controls.size, controls.sizeValue, () => this.commitSize(),
            () => this.updateStyle({ size: Number(controls.size.value) }));
        const updateOpacity = () => this.updateStyle({ opacity: Number(controls.opacity.value) });
        bindRange(controls.opacity, controls.opacityValue, () => {
            updateOpacity();
            session.finish();
        }, updateOpacity);
        controls.remove.onclick = () => this.deleteSelected();
    }

    private get selected(): MapLabel | undefined {
        return this.pending ?? this.session.selectedLabel;
    }

    deleteSelected(): boolean {
        if (!this.selected?.text) {
            return false;
        }
        this.stopDrag();
        this.session.deleteSelection();
        this.clear();
        return true;
    }

    commitSize(): void {
        this.updateStyle({ size: Number(this.controls.size.value) });
        this.session.finish();
    }

    private choose(button: HTMLButtonElement): void {
        const { font, align } = button.dataset;
        if (font) this.updateStyle({ font: font as LabelFont });
        if (align) this.updateStyle({ align: align as LabelAlignment });
        this.session.finish();
    }

    private updateStyle(change: Partial<typeof this.style>): void {
        this.style = { ...this.style, ...change };
        this.syncButtons();
        this.update();
    }

    private syncButtons(): void {
        for (const button of this.buttons) {
            const { font, align } = button.dataset;
            const pressed = font === this.style.font || align === this.style.align;
            button.setAttribute("aria-pressed", String(pressed));
        }
    }

    resize(): void {
        this.hovered = undefined;
        this.controls.layer.width = this.canvas.width;
        this.controls.layer.height = this.canvas.height;
        this.draw();
        this.onChange();
    }

    private draw(): void {
        const { context } = this;
        context.clearRect(0, 0, this.canvas.width, this.canvas.height);
        drawLabels(context, this.session.map.visibleLabels);
        const selection = this.pending ? [this.pending] : this.session.selectedLabels;
        for (const label of selection) {
            this.outline(label, false);
        }
        if (this.hovered && !selection.includes(this.hovered)) {
            this.outline(this.hovered, true);
        }
    }

    private outline(label: MapLabel, hover: boolean): void {
        const { context } = this;
        const { minX, minY, maxX, maxY } = labelBounds(context, label);
        context.save();
        context.strokeStyle = "#ffffff";
        context.lineWidth = 3;
        context.strokeRect(minX - 3, minY - 3, maxX - minX + 6, maxY - minY + 6);
        if (hover) {
            context.setLineDash([5, 3]);
        }
        context.strokeStyle = "#245ad1";
        context.lineWidth = 1.5;
        context.strokeRect(minX - 3, minY - 3, maxX - minX + 6, maxY - minY + 6);
        context.restore();
    }

    hover(event?: PointerEvent): void {
        const label = event && !this.controls.color.sampling && !event.buttons && event.pointerType !== "touch" && !this.drag
            ? this.labelAt(canvasPoint(this.canvas, event))
            : undefined;
        if (label !== this.hovered) {
            this.hovered = label;
            this.draw();
        }
    }

    clear(): void {
        this.stopDrag();
        this.controls.color.close();
        this.session.setSelection([]);
        this.syncSelection();
    }

    private update(position?: Point): void {
        const previous = this.selected;
        if (!previous) {
            return;
        }
        const { input, remove } = this.controls;
        const next = {
            x: position?.x ?? previous.x,
            y: position?.y ?? previous.y,
            text: input.value.trim() ? input.value : "",
            ...this.style,
        };
        if (sameLabel(previous, next)) {
            return;
        }
        this.session.changeLabel(previous.text ? previous : undefined, next.text ? next : undefined);
        this.pending = next.text ? undefined : next;
        remove.disabled = !next.text;
        this.draw();
        this.onChange();
    }

    copy(event: ClipboardEvent): void {
        if (!this.selected?.text || !event.clipboardData) {
            return;
        }
        event.clipboardData.setData("text/plain", this.selected.text);
        event.clipboardData.setData(LABEL_TYPE, JSON.stringify(this.selected));
        event.preventDefault();
    }

    paste(event: ClipboardEvent, position: Point): void {
        const data = event.clipboardData?.getData(LABEL_TYPE);
        if (!data) {
            return;
        }
        let label: MapLabel | undefined;
        try {
            label = readLabel(JSON.parse(data));
        } catch {
            return;
        }
        if (!label) {
            return;
        }
        event.preventDefault();
        this.stopDrag();
        this.session.finish();
        const copy = {
            ...label,
            x: Math.max(0, Math.min(this.canvas.width - 1, position.x)),
            y: Math.max(0, Math.min(this.canvas.height - 1, position.y)),
        };
        this.session.changeLabel(undefined, copy);
        this.session.finish();
        this.syncSelection();
        this.canvas.focus({ preventScroll: true });
    }

    labelAt(point: Point): MapLabel | undefined {
        return [...this.session.map.visibleLabels].reverse().find(item => {
            const bounds = labelBounds(this.context, item);
            return point.x >= bounds.minX && point.x <= bounds.maxX &&
                point.y >= bounds.minY && point.y <= bounds.maxY;
        });
    }

    labelsInside(bounds: PixelBounds): MapLabel[] {
        return this.session.map.visibleLabels.filter(label => {
            const box = labelBounds(this.context, label);
            return box.minX >= bounds.minX && box.maxX <= bounds.maxX &&
                box.minY >= bounds.minY && box.maxY <= bounds.maxY;
        });
    }

    syncSelection(pending?: MapLabel): void {
        this.hovered = undefined;
        this.pending = pending;
        const selected = this.selected;
        const { controls } = this;
        controls.input.hidden = !selected;
        controls.remove.hidden = !selected;
        if (selected) {
            controls.input.value = selected.text;
            controls.remove.disabled = !selected.text;
            const { color, font, size, align, opacity } = selected;
            this.style = { color, font, size, align, opacity };
            controls.color.setColor(color);
            setRangeValue(controls.size, controls.sizeValue, size);
            setRangeValue(controls.opacity, controls.opacityValue, opacity);
            this.syncButtons();
        }
        this.draw();
        this.onChange();
    }

    pointerDown(event: PointerEvent, labelOnly = false): boolean {
        if (event.button !== 0 || this.drag) {
            return false;
        }
        const point = canvasPoint(this.canvas, event);
        const label = this.labelAt(point);
        if (!label && labelOnly) {
            return false;
        }
        event.preventDefault();
        const { controls, session } = this;
        session.finish();
        session.setSelection([], label ? [label] : []);
        this.syncSelection(label ? undefined : { ...point, text: "", ...this.style });
        if (label) {
            this.canvas.focus({ preventScroll: true });
            this.drag = { pointerId: event.pointerId, label, start: point, moved: false };
            this.canvas.setPointerCapture(event.pointerId);
        } else {
            controls.input.focus();
        }
        return true;
    }

    pointerMove(event: PointerEvent, released = false): void {
        const drag = this.drag;
        if (!drag || drag.pointerId !== event.pointerId) {
            return;
        }
        if (!released && !(event.buttons & 1)) {
            this.stopDrag();
            return;
        }
        const point = canvasPoint(this.canvas, event);
        const dx = point.x - drag.start.x;
        const dy = point.y - drag.start.y;
        if (!drag.moved && Math.hypot(dx, dy) < 3) {
            return;
        }
        drag.moved = true;
        this.update({
            x: Math.max(0, Math.min(this.canvas.width - 1, drag.label.x + dx)),
            y: Math.max(0, Math.min(this.canvas.height - 1, drag.label.y + dy)),
        });
    }

    stopDrag(): void {
        const drag = this.drag;
        if (!drag) {
            return;
        }
        this.drag = undefined;
        this.session.finish();
        if (this.canvas.hasPointerCapture(drag.pointerId)) {
            this.canvas.releasePointerCapture(drag.pointerId);
        }
    }
}
