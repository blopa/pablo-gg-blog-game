"use client";

import MenuList from "./MenuList";

/** The controls help, one line per control, written from controls.json (lib/controls.ts helpLines). */
export default function ControlsView({ lines, title, closeLabel, onClose }: { lines: string[]; title: string; closeLabel: string; onClose: () => void }) {
  return (
    <>
      <ul className="mb-3 flex flex-col gap-1 text-sm">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <MenuList label={title} items={[{ id: "back", label: closeLabel }]} onSelect={onClose} />
    </>
  );
}
