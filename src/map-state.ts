import type { MapLabel } from "./map-label";
import { Outline, sameOutline } from "./paint";
import { getCanvasSize, adjacentCells, DEFAULT_GRID, getCellVertices, GridSettings, HexCell, isValidCell, PixelBounds } from "./hex-geometry";

export interface PaintedEntry {
    readonly cell: HexCell;
    readonly color: string;
    readonly outline?: Outline;
}

export function cellKey(cell: HexCell): string {
    return `${cell.row},${cell.column}`;
}

export class HexMapState {
    private readonly paints = new Map<string, PaintedEntry>();

    labels: readonly MapLabel[] = [];

    get visibleLabels(): readonly MapLabel[] {
        const { width, height } = getCanvasSize(this.grid);
        return this.labels.filter(({ x, y }) => x >= 0 && y >= 0 && x < width && y < height);
    }

    private visibleCount = 0;
    private settings = DEFAULT_GRID;

    get grid(): GridSettings {
        return this.settings;
    }

    setGrid(grid: GridSettings): void {
        this.settings = grid;
        this.visibleCount = this.getPaintedCells().length;
    }

    get size(): number {
        return this.visibleCount;
    }

    paint(cell: HexCell, color: string, outline?: Outline): boolean {
        const key = cellKey(cell);
        const previous = this.paints.get(key);
        if (!isValidCell(cell, this.grid) || (previous?.color === color && sameOutline(previous.outline, outline))) {
            return false;
        }

        if (!previous) {
            this.visibleCount++;
        }
        this.paints.set(key, outline ? { cell, color, outline } : { cell, color });
        return true;
    }

    erase(cell: HexCell): boolean {
        if (!isValidCell(cell, this.grid) || !this.paints.delete(cellKey(cell))) {
            return false;
        }
        this.visibleCount--;
        return true;
    }

    getPaint(cell: HexCell): PaintedEntry | undefined {
        return isValidCell(cell, this.grid) ? this.paints.get(cellKey(cell)) : undefined;
    }

    getColor(cell: HexCell): string | undefined {
        return this.getPaint(cell)?.color;
    }

    connectedCells(...starts: HexCell[]): HexCell[] {
        const cells: HexCell[] = [];
        const visited = new Set<string>();
        for (const start of starts) {
            const color = this.getColor(start);
            if (!color || visited.has(cellKey(start))) {
                continue;
            }
            const first = cells.length;
            cells.push(start);
            visited.add(cellKey(start));
            for (let index = first; index < cells.length; index++) {
                for (const neighbor of adjacentCells(cells[index], this.grid)) {
                    const key = cellKey(neighbor);
                    if (!visited.has(key) && this.getColor(neighbor) === color) {
                        visited.add(key);
                        cells.push(neighbor);
                    }
                }
            }
        }
        return cells;
    }

    shapesInside(bounds: PixelBounds): HexCell[] {
        const visited = new Set<string>();
        const selected: HexCell[] = [];
        for (const cell of this.getPaintedCells()) {
            if (visited.has(cellKey(cell))) {
                continue;
            }
            const shape = this.connectedCells(cell);
            for (const member of shape) {
                visited.add(cellKey(member));
            }
            const contained = shape.every((member) => getCellVertices(member, this.grid.type).every(
                ({ x, y }) => x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY,
            ));
            if (contained) {
                selected.push(...shape);
            }
        }
        return selected;
    }

    matchingCells(start: HexCell): HexCell[] {
        const color = this.getColor(start);
        return color ? this.getPaintedCells().filter((cell) => this.getColor(cell) === color) : [];
    }

    snapshot(): PaintedEntry[] {
        return Array.from(this.paints.values());
    }

    restore(entries: PaintedEntry[], grid: GridSettings): void {
        this.paints.clear();
        for (const { cell, color, outline } of entries) {
            const fill = color.toLowerCase();
            this.paints.set(cellKey(cell), outline
                ? { cell, color: fill, outline: { ...outline, color: outline.color.toLowerCase() } }
                : { cell, color: fill });
        }
        this.setGrid(grid);
    }

    getPaintedCells(): HexCell[] {
        return Array.from(this.paints.values(), entry => entry.cell).filter(cell => isValidCell(cell, this.grid));
    }
}
