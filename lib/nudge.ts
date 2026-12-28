import type { Rect } from "./combat";

// Walking straight at a doorway a few pixels off its middle catches on the frame, and the player blames
// the game. So a hero who walks straight into a corner is slid round it: when the way ahead is shut but
// would be open a little to one side, he moves to that side. Pure.

type Vec = { x: number; y: number };

/** How far to a side, in pixels, the way may be open for the hero to be slid there. */
export const NUDGE_REACH = 8;

/**
 * The side to slide to (-1, 0 or 1 on the axis across the walk), for a hero whose body is `body` and who
 * walks along `move`. Nothing when he walks diagonally (he slides along the wall already), when nothing is
 * in the way, or when it is a wall and not a corner. `solid` says whether a point is inside something.
 */
export function cornerNudge(body: Rect, move: Vec, solid: (point: Vec) => boolean, reach = NUDGE_REACH): Vec {
  const still = { x: 0, y: 0 };
  if ((move.x === 0) === (move.y === 0)) return still;
  const upright = move.x === 0;
  const ahead = { x: Math.sign(move.x) * 2, y: Math.sign(move.y) * 2 };
  const free = (dx: number, dy: number) => {
    const [left, top] = [body.x + dx, body.y + dy];
    const [right, bottom] = [left + body.width - 0.01, top + body.height - 0.01];
    return ![left, right].some((x) => [top, bottom].some((y) => solid({ x, y })));
  };
  if (free(ahead.x, ahead.y)) return still;
  for (let offset = 1; offset <= reach; offset++) {
    for (const side of [-1, 1]) {
      const dx = upright ? side * offset : 0;
      const dy = upright ? 0 : side * offset;
      if (free(dx + ahead.x, dy + ahead.y) && free(dx, dy)) return upright ? { x: side, y: 0 } : { x: 0, y: side };
    }
  }
  return still;
}
