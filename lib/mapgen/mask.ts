import type { Rng } from "./random";

// A yes/no grid over the cells of a map: "this is land", "this is path", "nothing may stand here". The
// painter turns masks into tiles, and the generators build their maps by combining them. Positions are
// cells, and anything outside the grid reads as `outside` (false unless the mask says so).

export type Cell = { x: number; y: number };
export type CellRect = { x: number; y: number; width: number; height: number };

export class Mask {
  readonly cells: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
    /** What a cell outside the grid counts as: true for land that runs off the edge of the map. */
    readonly outside = false,
  ) {
    this.cells = new Uint8Array(width * height);
  }

  /** A mask from rows of text: `#` is set, anything else is not. The rows must be equally long. */
  static fromRows(rows: readonly string[], outside = false): Mask {
    const mask = new Mask(rows[0]?.length ?? 0, rows.length, outside);
    rows.forEach((row, y) => {
      if (row.length !== mask.width) throw new Error(`Row ${y} is ${row.length} cells long, the first one is ${mask.width}`);
      for (let x = 0; x < row.length; x++) mask.set(x, y, row[x] === "#");
    });
    return mask;
  }

  toRows(): string[] {
    return Array.from({ length: this.height }, (_, y) => Array.from({ length: this.width }, (_, x) => (this.get(x, y) ? "#" : ".")).join(""));
  }

  inside(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  get(x: number, y: number): boolean {
    return this.inside(x, y) ? this.cells[y * this.width + x] === 1 : this.outside;
  }

  /** Setting a cell outside the grid does nothing. */
  set(x: number, y: number, value = true): this {
    if (this.inside(x, y)) this.cells[y * this.width + x] = value ? 1 : 0;
    return this;
  }

  clone(outside = this.outside): Mask {
    const copy = new Mask(this.width, this.height, outside);
    copy.cells.set(this.cells);
    return copy;
  }

  count(): number {
    return this.cells.reduce((sum, cell) => sum + cell, 0);
  }

  each(visit: (x: number, y: number) => void): void {
    for (let y = 0; y < this.height; y++) for (let x = 0; x < this.width; x++) if (this.cells[y * this.width + x]) visit(x, y);
  }

  list(): Cell[] {
    const cells: Cell[] = [];
    this.each((x, y) => cells.push({ x, y }));
    return cells;
  }

  fill(value = true): this {
    this.cells.fill(value ? 1 : 0);
    return this;
  }

  rect(area: CellRect, value = true): this {
    for (let y = area.y; y < area.y + area.height; y++) for (let x = area.x; x < area.x + area.width; x++) this.set(x, y, value);
    return this;
  }

  /** A rectangle with its corners cut by `cut` cells: what most ground should look like, since a square looks built. */
  octagon(area: CellRect, cut: number, value = true): this {
    for (let y = 0; y < area.height; y++) {
      for (let x = 0; x < area.width; x++) {
        const left = x + y;
        const right = area.width - 1 - x + y;
        const bottomLeft = x + area.height - 1 - y;
        const bottomRight = area.width - 1 - x + (area.height - 1 - y);
        if (Math.min(left, right, bottomLeft, bottomRight) >= cut) this.set(area.x + x, area.y + y, value);
      }
    }
    return this;
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, value = true): this {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) this.set(x, y, value);
      }
    }
    return this;
  }

  /** A line of `size` x `size` squares through the points, one leg along each axis at a time or diagonally. */
  stroke(points: readonly (readonly [number, number])[], size = 2, value = true): this {
    const stamp = (x: number, y: number) => this.rect({ x: Math.round(x), y: Math.round(y), width: size, height: size }, value);
    points.forEach(([x, y], index) => {
      if (index === 0) return void stamp(x, y);
      const [fromX, fromY] = points[index - 1];
      const steps = Math.max(Math.abs(x - fromX), Math.abs(y - fromY));
      for (let step = 1; step <= steps; step++) stamp(fromX + ((x - fromX) * step) / steps, fromY + ((y - fromY) * step) / steps);
    });
    return this;
  }

  union(other: Mask): this {
    other.each((x, y) => this.set(x, y));
    return this;
  }

  subtract(other: Mask): this {
    other.each((x, y) => this.set(x, y, false));
    return this;
  }

  intersect(other: Mask): this {
    this.each((x, y) => {
      if (!other.get(x, y)) this.set(x, y, false);
    });
    return this;
  }

  invert(): Mask {
    const copy = new Mask(this.width, this.height, !this.outside);
    for (let index = 0; index < copy.cells.length; index++) copy.cells[index] = this.cells[index] ? 0 : 1;
    return copy;
  }

  /** Every cell within `by` cells (a square) of a set one. What is beyond the edge counts: when it is set, it grows inwards. */
  grow(by = 1): Mask {
    const copy = new Mask(this.width, this.height, this.outside);
    this.each((x, y) => copy.rect({ x: x - by, y: y - by, width: by * 2 + 1, height: by * 2 + 1 }));
    if (this.outside) {
      copy.rect({ x: 0, y: 0, width: this.width, height: by }).rect({ x: 0, y: this.height - by, width: this.width, height: by });
      copy.rect({ x: 0, y: 0, width: by, height: this.height }).rect({ x: this.width - by, y: 0, width: by, height: this.height });
    }
    return copy;
  }

  /** Every cell whose whole neighbourhood of `by` cells is set. */
  shrink(by = 1): Mask {
    return this.invert().grow(by).invert();
  }

  /** How many of the four sides of a cell are set. */
  sides(x: number, y: number): number {
    return Number(this.get(x, y - 1)) + Number(this.get(x + 1, y)) + Number(this.get(x, y + 1)) + Number(this.get(x - 1, y));
  }

  /** The cells connected to `start` up, down and sideways. Empty when `start` is not set. */
  flood(start: Cell): Mask {
    const seen = new Mask(this.width, this.height);
    if (!this.inside(start.x, start.y) || !this.get(start.x, start.y)) return seen;
    const queue: Cell[] = [start];
    seen.set(start.x, start.y);
    while (queue.length > 0) {
      const { x, y } = queue.pop()!;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (!this.inside(nx, ny) || !this.get(nx, ny) || seen.get(nx, ny)) continue;
        seen.set(nx, ny);
        queue.push({ x: nx, y: ny });
      }
    }
    return seen;
  }

  /**
   * Wobbles the outline: cells on the edge are added or taken away at random, `rounds` times. Used before
   * `settle`, so a room does not look like it was drawn with a ruler.
   */
  roughen(rng: Rng, amount = 0.25, rounds = 1): this {
    for (let round = 0; round < rounds; round++) {
      const before = this.clone();
      for (let y = 1; y < this.height - 1; y++) {
        for (let x = 1; x < this.width - 1; x++) {
          const sides = before.sides(x, y);
          if (sides === 0 || sides === 4 || !rng.chance(amount)) continue;
          this.set(x, y, sides >= 2);
        }
      }
    }
    return this;
  }

  /**
   * Makes the mask something the edge tiles can draw. They come as a corner, a side or the middle, so there is
   * no tile for a strip one cell wide or for two cells touching by a corner. Those cells are filled in (or,
   * with `carve`, taken away) until none are left. A gap of up to `gap` rows between two parts is filled too:
   * a cliff needs that many rows to hang down.
   */
  settle(options: { carve?: boolean; gap?: number } = {}): this {
    const { carve = false, gap = 0 } = options;
    const thin = (mask: Mask, x: number, y: number) =>
      mask.get(x, y) && ((!mask.get(x - 1, y) && !mask.get(x + 1, y)) || (!mask.get(x, y - 1) && !mask.get(x, y + 1)));
    for (let round = 0; round < this.width + this.height; round++) {
      let changed = false;
      for (let y = 0; y < this.height; y++) {
        for (let x = 0; x < this.width; x++) {
          if (thin(this, x, y)) {
            if (carve) this.set(x, y, false);
            else {
              if (!this.get(x - 1, y) && !this.get(x + 1, y)) this.set(this.inside(x + 1, y) ? x + 1 : x - 1, y);
              if (!this.get(x, y - 1) && !this.get(x, y + 1)) this.set(x, this.inside(x, y + 1) ? y + 1 : y - 1);
            }
            changed = true;
          }
          // Two cells that only touch by a corner: join them (or cut one off).
          if (this.get(x, y) && this.get(x + 1, y + 1) && !this.get(x + 1, y) && !this.get(x, y + 1)) {
            this.set(carve ? x : x + 1, y, !carve);
            changed = true;
          }
          if (this.get(x + 1, y) && this.get(x, y + 1) && !this.get(x, y) && !this.get(x + 1, y + 1)) {
            this.set(carve ? x + 1 : x, y, !carve);
            changed = true;
          }
        }
      }
      if (gap > 0) changed = this.closeRows(gap) || changed;
      if (!changed) break;
    }
    return this;
  }

  /** Fills vertical gaps of at most `gap` cells between two set cells. */
  private closeRows(gap: number): boolean {
    let changed = false;
    for (let x = 0; x < this.width; x++) {
      let last = -1;
      for (let y = 0; y < this.height; y++) {
        if (!this.get(x, y)) continue;
        if (last >= 0 && y - last > 1 && y - last - 1 <= gap) {
          for (let row = last + 1; row < y; row++) this.set(x, row);
          changed = true;
        }
        last = y;
      }
    }
    return changed;
  }
}
