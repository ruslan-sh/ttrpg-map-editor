import { adjacentCells, DEFAULT_GRID, getCellVertices, GridSettings, HexCell, isValidCell, PixelBounds } from "./hex-geometry";

export interface PaintedEntry {
    cell: HexCell;
    color: string;
}

export function cellKey(cell: HexCell): string {
    return `${cell.row},${cell.column}`;
}

function keyCell(key: string): HexCell {
    const [row, column] = key.split(",").map(Number);
    return { row, column };
}

export class HexMapState {
    private readonly colors = new Map<string, string>();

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

    paint(cell: HexCell, color: string): boolean {
        const key = cellKey(cell);
        if (!isValidCell(cell, this.grid) || this.colors.get(key) === color) {
            return false;
        }

        if (!this.colors.has(key)) {
            this.visibleCount++;
        }
        this.colors.set(key, color);
        return true;
    }

    erase(cell: HexCell): boolean {
        if (!isValidCell(cell, this.grid) || !this.colors.delete(cellKey(cell))) {
            return false;
        }
        this.visibleCount--;
        return true;
    }

    getColor(cell: HexCell): string | undefined {
        return isValidCell(cell, this.grid) ? this.colors.get(cellKey(cell)) : undefined;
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
        return Array.from(this.colors, ([key, color]) => ({ cell: keyCell(key), color }));
    }

    restore(entries: PaintedEntry[], grid: GridSettings): void {
        this.colors.clear();
        for (const { cell, color } of entries) {
            this.colors.set(cellKey(cell), color.toLowerCase());
        }
        this.setGrid(grid);
    }

    getPaintedCells(): HexCell[] {
        return Array.from(this.colors.keys(), keyCell).filter((cell) => isValidCell(cell, this.grid));
    }

    getPaintedEntries(): PaintedEntry[] {
        return this.getPaintedCells().map((cell) => ({ cell, color: this.colors.get(cellKey(cell))! }));
    }
}
