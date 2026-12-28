import { PixelBounds, Point } from "./hex-geometry";

export function canvasPoint(canvas: HTMLCanvasElement, event: MouseEvent): Point {
    const bounds = canvas.getBoundingClientRect();
    return {
        x: (event.clientX - bounds.left) * (canvas.width / bounds.width),
        y: (event.clientY - bounds.top) * (canvas.height / bounds.height),
    };
}

export class Marquee {
    private start: { pointerId: number; point: Point; shiftKey: boolean } | null = null;

    constructor(private readonly canvas: HTMLCanvasElement, private readonly box: HTMLElement) {}

    begin(event: PointerEvent): void {
        this.start = {
            pointerId: event.pointerId,
            point: canvasPoint(this.canvas, event),
            shiftKey: event.shiftKey,
        };
        this.canvas.setPointerCapture(event.pointerId);
    }

    private bounds(event: PointerEvent): PixelBounds | null {
        if (!this.start || this.start.pointerId !== event.pointerId) {
            return null;
        }
        const { point } = this.start;
        const end = canvasPoint(this.canvas, event);
        return {
            minX: Math.min(point.x, end.x), minY: Math.min(point.y, end.y),
            maxX: Math.max(point.x, end.x), maxY: Math.max(point.y, end.y),
        };
    }

    move(event: PointerEvent): void {
        const bounds = this.bounds(event);
        if (!bounds) {
            return;
        }
        const width = bounds.maxX - bounds.minX;
        const height = bounds.maxY - bounds.minY;
        this.box.hidden = Math.max(width, height) < 4;
        this.box.style.left = `${bounds.minX}px`;
        this.box.style.top = `${bounds.minY}px`;
        this.box.style.width = `${width}px`;
        this.box.style.height = `${height}px`;
    }

    finish(event: PointerEvent): { bounds: PixelBounds | null; shiftKey: boolean } | null {
        const bounds = this.bounds(event);
        if (!bounds || !this.start) {
            return null;
        }
        const { shiftKey } = this.start;
        this.cancel();
        const dragged = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY) >= 4;
        return { bounds: dragged ? bounds : null, shiftKey };
    }

    cancel(): void {
        if (!this.start) {
            return;
        }
        const { pointerId } = this.start;
        this.start = null;
        this.box.hidden = true;
        if (this.canvas.hasPointerCapture(pointerId)) {
            this.canvas.releasePointerCapture(pointerId);
        }
    }
}
