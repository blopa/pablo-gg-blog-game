type Props = {
  /** Health in half hearts. */
  hp: number;
  /** The most health, in half hearts. */
  max: number;
  /** The accessible name, e.g. "Health". The numbers are added. */
  label: string;
};

// A 9 x 8 pixel heart. "o" is the outline, "x" the fill, "h" a highlight.
const HEART = [
  ".oo...oo.",
  "oxxo.oxxo",
  "oxhxoxxxo",
  "oxxxxxxxo",
  ".oxxxxxo.",
  "..oxxxo..",
  "...oxo...",
  "....o....",
];

function Heart({ fill, id }: { fill: "full" | "half" | "empty"; id: string }) {
  const rects = (colors: Record<string, string>, clip?: string) =>
    HEART.flatMap((row, y) =>
      [...row].map((cell, x) =>
        colors[cell] ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" className={colors[cell]} clipPath={clip} /> : null,
      ),
    );
  const empty = { o: "fill-neutral", x: "fill-base-300", h: "fill-base-300" };
  const full = { o: "fill-neutral", x: "fill-error", h: "fill-error-content" };
  return (
    <svg viewBox="0 0 9 8" className="h-[calc(8px*var(--px,3))] w-[calc(9px*var(--px,3))]" shapeRendering="crispEdges" aria-hidden="true">
      {fill === "half" && (
        <clipPath id={id}>
          <rect x="0" y="0" width="4.5" height="8" />
        </clipPath>
      )}
      {rects(fill === "full" ? full : empty)}
      {fill === "half" && rects(full, `url(#${id})`)}
    </svg>
  );
}

/** The health bar: one heart per two health points, full, half or empty. */
export default function Hearts({ hp, max, label }: Props) {
  const total = Math.ceil(max / 2);
  const hearts = Array.from({ length: total }, (_, index) => {
    const left = hp - index * 2;
    return left >= 2 ? "full" : left === 1 ? "half" : "empty";
  });
  return (
    <div role="img" aria-label={`${label}: ${hp}/${max}`} className="flex gap-1 drop-shadow">
      {hearts.map((fill, index) => (
        <Heart key={index} fill={fill} id={`heart-half-${index}`} />
      ))}
    </div>
  );
}
