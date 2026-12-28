import { HexCell, getBrushCells, getGridLine } from "./hex-geometry";
import { HexMapState } from "./map-state";

export interface Brush {
    color: string | null;
    size: number;
}

export class EditorController {
    private stroke?: { button: number; brush: Brush; last: HexCell | null };

    constructor(
        private readonly state: Pick<HexMapState, "paint" | "erase" | "grid">,
        private readonly renderCell: (cell: HexCell, color: string | null) => void,
        private readonly onStrokeEnd: () => void,
    ) {}

    pointerDown(cell: HexCell | null, button: number, brush: Brush): void {
        if (button !== 0 && button !== 2) {
            return;
        }
        this.pointerUp();
        // PointerEvent.button uses 0 for left. The buttons mask uses 1.
        this.stroke = { button: button === 2 ? 2 : 1, brush, last: null };
        this.pointerMove(cell, this.stroke.button);
    }

    pointerMove(cell: HexCell | null, buttons: number): void {
        const stroke = this.stroke;
        if (!stroke) {
            return;
        }
        if (!(buttons & stroke.button)) {
            this.pointerUp();
            return;
        }
        const { last, brush } = stroke;
        stroke.last = cell;
        if (!cell) {
            return;
        }
        const line = last ? getGridLine(last, cell, this.state.grid).slice(1) : [cell];
        for (const center of line) {
            for (const target of getBrushCells(center, brush.size, this.state.grid)) {
                const changed = brush.color === null
                    ? this.state.erase(target)
                    : this.state.paint(target, brush.color);
                if (changed) {
                    this.renderCell(target, brush.color);
                }
            }
        }
    }

    pointerUp(): void {
        if (this.stroke) {
            this.stroke = undefined;
            this.onStrokeEnd();
        }
    }
}
