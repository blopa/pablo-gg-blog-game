// Where the camera may look. A map bigger than the view scrolls with the hero and stops at its edges; a map
// smaller than the view (a one-room interior) stays centered in it, with the background around it, instead
// of sticking to the top left corner.

export type Size = { width: number; height: number };
export type Bounds = { x: number; y: number; width: number; height: number };

/** The camera bounds for a map of `map` pixels seen through a view of `view` world pixels (the canvas: one of its pixels is one of the world's). */
export function cameraBounds(map: Size, view: Size): Bounds {
  const axis = (mapSize: number, viewSize: number) =>
    mapSize >= viewSize ? { start: 0, size: mapSize } : { start: -(viewSize - mapSize) / 2, size: viewSize };
  const x = axis(map.width, view.width);
  const y = axis(map.height, view.height);
  return { x: x.start, y: y.start, width: x.size, height: y.size };
}
