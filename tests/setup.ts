import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach } from "vitest";
import { setFallbackControls } from "@/components/ControlsContext";
import { blogFixtures } from "./helpers";

// findBy* and waitFor wait 1 s by default. The game overlays are big DOM trees, and when many workers render in jsdom
// at once a role query can pass that without anything being wrong. A failing wait still fails, it just takes longer.
configure({ asyncUtilTimeout: 5000 });

// The saved posts are read from here in tests, never from the real content/blog.
process.env.BLOG_DIR = blogFixtures;

// Overlays rendered on their own (a menu, the journal) read the key bindings of the real game, the way
// GameCanvas provides them in the browser.
setFallbackControls(JSON.parse(readFileSync(path.join(process.cwd(), "content", "controls.json"), "utf8")));

afterEach(() => {
  cleanup();
});
