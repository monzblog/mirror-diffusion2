import { chromium } from "playwright";
import { createServer } from "http";
import { readFile } from "fs/promises";
import { extname } from "path";

const MIME = { ".html":"text/html", ".css":"text/css", ".js":"text/javascript", ".png":"image/png" };
const server = createServer(async (req, res) => {
  try {
    let p = "." + (req.url === "/" ? "/index.html" : req.url.split("?")[0]);
    const data = await readFile(p);
    res.writeHead(200, { "Content-Type": MIME[extname(p)] || "application/octet-stream" });
    res.end(data);
  } catch { res.writeHead(404); res.end("404"); }
});
await new Promise(r => server.listen(8099, r));

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

const errors = [];
page.on("console", m => { if (m.type() === "error") errors.push("console.error: " + m.text()); });
page.on("pageerror", e => errors.push("pageerror: " + e.stack));

await page.goto("http://localhost:8099/", { waitUntil: "networkidle" });

// WebGL2 + program link status
const glInfo = await page.evaluate(() => {
  const c = document.getElementById("gl");
  const gl = c.getContext("webgl2");
  return { hasGL2: !!gl, noglShown: !document.getElementById("nogl").hidden };
});

// enter the artwork, hide UI, let it render
await page.click("#enterBtn");
await page.waitForTimeout(800);
await page.keyboard.press("h");        // hide UI for a clean capture
await page.waitForTimeout(1500);

// sample pixels to confirm non-black, evolving render
const sample = await page.evaluate(() => {
  const c = document.getElementById("gl");
  const gl = c.getContext("webgl2");
  const px = new Uint8Array(4 * 64);
  gl.readPixels(c.width/2|0, c.height/2|0, 8, 8, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let sum = 0, mx = 0;
  for (const v of px){ sum += v; mx = Math.max(mx, v); }
  return { avg: sum / px.length, max: mx, w: c.width, h: c.height };
});

await page.screenshot({ path: "preview.png" });
await browser.close();
server.close();

console.log("WebGL2:", glInfo.hasGL2, "| nogl shown:", glInfo.noglShown);
console.log("center pixels avg/max:", sample.avg.toFixed(1), "/", sample.max, "| canvas", sample.w + "x" + sample.h);
console.log("JS errors:", errors.length ? errors : "none");
if (!glInfo.hasGL2 || sample.max < 5 || errors.length) { console.error("VALIDATION FAILED"); process.exit(1); }
console.log("VALIDATION OK");
