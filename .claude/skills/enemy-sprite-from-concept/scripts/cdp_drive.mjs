// Drives headless Chromium over the DevTools protocol, for checking the game in a real browser.
//
//   node cdp_drive.mjs <out-dir> <scenario.mjs>
//
// The scenario's default export gets { send, key, down, up, shot, sleep, ev, logs } and does the playing.
// Env: CHROME (the browser binary; default: Playwright's headless shell), CDP_PORT (default 9444).
// Exceptions and console warnings/errors of the page are printed at the end. Node 22+ (global WebSocket).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [outDir, scenarioPath] = process.argv.slice(2);
if (!outDir || !scenarioPath) {
  console.error("usage: node cdp_drive.mjs <out-dir> <scenario.mjs>");
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const root = path.join(os.homedir(), ".cache", "ms-playwright");
  const shells = fs.existsSync(root) ? fs.readdirSync(root).filter((name) => name.startsWith("chromium_headless_shell-")).sort() : [];
  for (const shell of shells.reverse()) {
    const binary = path.join(root, shell, "chrome-headless-shell-linux64", "chrome-headless-shell");
    if (fs.existsSync(binary)) return binary;
  }
  throw new Error("no headless Chromium found: set CHROME, or run `npx playwright install chromium-headless-shell`");
}

const port = Number(process.env.CDP_PORT ?? 9444);
const flags = ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", `--remote-debugging-port=${port}`, "--window-size=640,360", "about:blank"];
const chrome = spawn(findChrome(), flags, { stdio: "ignore" });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let tabs = [];
for (let tries = 0; tries < 50 && !tabs.some((tab) => tab.type === "page"); tries++) {
  try {
    tabs = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  } catch {
    await sleep(200);
  }
}
const socket = new WebSocket(tabs.find((tab) => tab.type === "page").webSocketDebuggerUrl);
await new Promise((resolve) => (socket.onopen = resolve));

let nextId = 0;
const pending = new Map();
const logs = [];
socket.onmessage = (event) => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) {
    pending.get(message.id)(message.result);
    pending.delete(message.id);
  } else if (message.method === "Runtime.consoleAPICalled" && ["warning", "error"].includes(message.params.type)) {
    logs.push(`${message.params.type}: ${message.params.args.map((arg) => arg.value ?? arg.description).join(" ").slice(0, 300)}`);
  } else if (message.method === "Runtime.exceptionThrown") {
    const details = message.params.exceptionDetails;
    logs.push(`exception: ${(details.exception?.description ?? details.text).slice(0, 400)}`);
  }
};
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++nextId;
    pending.set(id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });

await send("Runtime.enable");
await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: 640, height: 360, deviceScaleFactor: 1, mobile: false });

const CODES = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27, " ": 32 };
const keyOf = (name) => {
  const code = CODES[name] ?? name.toUpperCase().charCodeAt(0);
  return { key: name, code: name.length === 1 && name !== " " ? `Key${name.toUpperCase()}` : name, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
};
const down = (name) => send("Input.dispatchKeyEvent", { type: "keyDown", ...keyOf(name) });
const up = (name) => send("Input.dispatchKeyEvent", { type: "keyUp", ...keyOf(name) });
const key = async (name, hold = 80) => {
  await down(name);
  await sleep(hold);
  await up(name);
};
let shots = 0;
const shot = async (name) => {
  const result = await send("Page.captureScreenshot", { format: "png" });
  const file = path.join(outDir, `${String(++shots).padStart(3, "0")}-${name}.png`);
  fs.writeFileSync(file, Buffer.from(result.data, "base64"));
  return file;
};
const ev = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;

const scenario = (await import(pathToFileURL(path.resolve(scenarioPath)).href)).default;
try {
  await scenario({ send, key, down, up, shot, sleep, ev, logs });
} finally {
  console.log(logs.length ? `page warnings and errors:\n${logs.join("\n")}` : "page: no warnings or errors");
  chrome.kill();
}
process.exit(0);
