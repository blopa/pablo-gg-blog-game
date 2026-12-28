// Numbers that look random and never change: the same two whole numbers always give the same one. For what has to
// be worked out again and again without keeping it: the forecast, the drops of rain, which window lights up first.

/** 0 up to (not including) 1. Neighbours have nothing to do with each other. */
export function scatter(a: number, b: number): number {
  let hash = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39);
  return ((hash ^ (hash >>> 15)) >>> 0) / 0x1_0000_0000;
}
