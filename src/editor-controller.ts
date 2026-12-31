import { getBrushCells } from "./brush";
import { HexCell, Point } from "./hex-geometry";
import type { Outline } from "./paint";
import { HexMapState } from "./map-state";

export interface Brush {
    color: string | null;
    size: number;
    outline?: Outline;
}

interface Stroke {
    button: number;
    brush: Brush;
    last: Point | null;
}

export class EditorController {
    private stroke?: Stroke;

    get drawing(): boolean {
        return !!this.stroke;
    }

    constructor(
        private readonly state: Pick<HexMapState, "paint" | "erase" | "grid">,
        private readonly onChange: (cells: HexCell[]) => void,
        private readonly onStrokeEnd: () => void,
    ) {}

    pointerDown(point: Point | null, button: number, brush: Brush): void {
        if (button !== 0 && button !== 2) {
            return;
        }
        this.pointerUp();
        // PointerEvent.button uses 0 for left. The buttons mask uses 1.
        this.stroke = { button: button === 2 ? 2 : 1, brush, last: null };
        this.pointerMove(point, this.stroke.button);
    }

    pointerMove(point: Point | null, buttons: number): void {
        const stroke = this.stroke;
        if (!stroke) {
            return;
        }
        if (!(buttons & stroke.button)) {
            this.pointerUp();
            return;
        }
        if (!point) {
            stroke.last = null;
            return;
        }
        this.paintAt(stroke, point);
    }

    private paintAt(stroke: Stroke, point: Point): void {
        const { last, brush } = stroke;
        if (last?.x === point.x && last.y === point.y) {
            return;
        }
        stroke.last = point;
        const changed: HexCell[] = [];
        for (const cell of getBrushCells(point, brush.size, this.state.grid, last ?? point)) {
            const painted = brush.color === null
                ? this.state.erase(cell)
                : this.state.paint(cell, brush.color, brush.outline);
            if (painted) {
                changed.push(cell);
            }
        }
        if (changed.length) {
            this.onChange(changed);
        }
    }

    pointerUp(point?: Point | null): void {
        if (this.stroke) {
            if (point) {
                this.paintAt(this.stroke, point);
            }
            this.stroke = undefined;
            this.onStrokeEnd();
        }
    }
}
