import { useOverlayLayer } from "@/components/overlayLayer";

/** A stand-in for an overlay opened over another one: it is on the stack and nothing more. */
export function OnTop() {
  useOverlayLayer();
  return <p>on top</p>;
}
