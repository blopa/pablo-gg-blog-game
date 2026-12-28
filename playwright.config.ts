import { defineConfig, devices } from "@playwright/test";

// Browser tests, against the static export in out/ (npm run build first: `npm run test:e2e` does). They build with no
// base path, so the game is at /en/. E2E_URL points them at a site that is already served, one under a base path too
// (http://localhost:8000/pablo-gg-blog-game/). They are not part of CI: it only runs the unit tests.
const PORT = 4173;
const url = process.env.E2E_URL;

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  expect: { timeout: 20_000 },
  // One browser at a time: the game draws with WebGL, which a headless browser does on the CPU.
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: url ?? `http://localhost:${PORT}/` },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1152, height: 648 } } },
    { name: "mobile", use: { ...devices["Pixel 7 landscape"] } },
  ],
  webServer: url
    ? undefined
    : {
        command: `npx serve out -l ${PORT} --no-clipboard`,
        url: `http://localhost:${PORT}/en/`,
        reuseExistingServer: true,
        timeout: 60_000,
      },
});
