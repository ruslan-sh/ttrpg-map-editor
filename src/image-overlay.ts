import type { ImagePlacement, MapImage } from "./editor-session";

interface ImageOverlayElements {
    image: HTMLImageElement;
    viewport: HTMLElement;
    canvas: HTMLCanvasElement;
}

export interface ExportImage {
    source: HTMLImageElement;
    placement: ImagePlacement;
}

interface ImageOverlayOptions {
    onMove: (dx: number, dy: number) => void;
    onMoveEnd: () => void;
    createImage?: () => HTMLImageElement;
}

type ImageLoadResult =
    | { kind: "loaded"; source: HTMLImageElement }
    | { kind: "ignored" }
    | { kind: "error"; message: string };

export class ImageOverlay {
    private request = 0;
    private readonly decoded = new WeakMap<File, HTMLImageElement>();
    private displayed?: { file: File; url: string };
    private drag?: { pointerId: number; x: number; y: number };

    constructor(
        private readonly elements: ImageOverlayElements,
        private readonly options: ImageOverlayOptions,
    ) {
        const { image } = elements;
        image.onpointerdown = (event) => this.pointerDown(event);
        image.onpointermove = (event) => this.pointerMove(event);
        image.onpointerup = () => this.stopMoving();
        image.onpointercancel = () => this.stopMoving();
        image.onlostpointercapture = () => this.stopMoving();
        image.draggable = false;
        image.ondragstart = (event) => event.preventDefault();
        image.hidden = true;
        this.setMoveEnabled(false);
    }

    get present(): boolean {
        return !!this.displayed;
    }

    exportImage(image?: MapImage): ExportImage | undefined {
        if (!image) {
            return undefined;
        }
        const source = this.decoded.get(image.file);
        return source && { source, placement: image.placement };
    }

    async load(file: File, mode: "import" | "draft" = "import"): Promise<ImageLoadResult> {
        // Draft decoding can finish after an import. Keep the result available for undo.
        const request = mode === "import" ? ++this.request : undefined;
        if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
            return { kind: "error", message: "Select a PNG, JPEG, or WebP image." };
        }
        const url = URL.createObjectURL(file);
        const source = this.options.createImage?.() ?? new Image();
        try {
            await new Promise<void>((resolve, reject) => {
                source.onload = () => resolve();
                source.onerror = () => reject();
                source.src = url;
            });
        } catch {
            if (request !== undefined && request !== this.request) {
                return { kind: "ignored" };
            }
            return { kind: "error", message: "Could not load this image." };
        } finally {
            URL.revokeObjectURL(url);
        }
        if (request !== undefined && request !== this.request) {
            return { kind: "ignored" };
        }
        if (!source.naturalWidth || !source.naturalHeight) {
            return { kind: "error", message: "Could not load this image." };
        }
        this.decoded.set(file, source);
        return { kind: "loaded", source };
    }

    initialPlacement(source: HTMLImageElement, background: boolean): ImagePlacement {
        const { canvas, viewport } = this.elements;
        const visibleWidth = Math.min(viewport.clientWidth, canvas.width);
        const visibleHeight = Math.min(viewport.clientHeight, canvas.height);
        const scale = Math.min(1, visibleWidth / source.naturalWidth, visibleHeight / source.naturalHeight);
        const width = source.naturalWidth * scale;
        const height = source.naturalHeight * scale;
        return {
            left: viewport.scrollLeft + (visibleWidth - width) / 2,
            top: viewport.scrollTop + (visibleHeight - height) / 2,
            width, height, size: 100, background, opacity: background ? 100 : 50,
        };
    }

    render(mapImage?: MapImage): void {
        const { image } = this.elements;
        const visible = mapImage && this.decoded.has(mapImage.file) ? mapImage : undefined;
        if (this.displayed?.file !== visible?.file) {
            this.stopMoving();
            if (this.displayed) {
                URL.revokeObjectURL(this.displayed.url);
                image.removeAttribute("src");
                this.displayed = undefined;
            }
            if (visible) {
                const url = URL.createObjectURL(visible.file);
                this.displayed = { file: visible.file, url };
                image.src = url;
            }
        }
        image.hidden = !visible;
        if (visible) {
            const { left, top, width, height, opacity, background } = visible.placement;
            image.style.zIndex = background ? "0" : "2";
            image.style.left = `${left}px`;
            image.style.top = `${top}px`;
            image.style.width = `${width}px`;
            image.style.height = `${height}px`;
            image.style.opacity = String(opacity / 100);
        }
    }

    cancelImport(): void {
        this.request++;
    }

    setMoveEnabled(enabled: boolean, background = false): void {
        this.stopMoving();
        this.elements.image.style.pointerEvents = enabled && this.present ? "auto" : "none";
        this.elements.canvas.style.pointerEvents = enabled && this.present && background ? "none" : "";
    }

    private pointerDown(event: PointerEvent): void {
        if (event.button !== 0 || !this.present) {
            return;
        }
        this.drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
        this.elements.image.setPointerCapture(event.pointerId);
    }

    private pointerMove(event: PointerEvent): void {
        if (!this.drag || this.drag.pointerId !== event.pointerId) {
            return;
        }
        const { x, y } = this.drag;
        this.drag.x = event.clientX;
        this.drag.y = event.clientY;
        this.options.onMove(event.clientX - x, event.clientY - y);
    }

    private stopMoving(): void {
        if (!this.drag) {
            return;
        }
        const { pointerId } = this.drag;
        this.drag = undefined;
        const { image } = this.elements;
        if (image.hasPointerCapture(pointerId)) {
            image.releasePointerCapture(pointerId);
        }
        this.options.onMoveEnd();
    }
}
