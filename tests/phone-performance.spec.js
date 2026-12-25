// Guards the October 2026 phone fixes (commits 18af6be, 25fec6f, d89f7f1), which
// stopped iPhones discarding the exhibition. Each test names the fix it protects.
const { test: base, expect } = require("@playwright/test");

// A new browser for every test. Without a graphics card the previous page's
// unfinished drawing jams the shared browser, and the next page never starts.
const test = base.extend({
  context: async ({ playwright, launchOptions, contextOptions, baseURL }, use) => {
    const browser = await playwright.chromium.launch(launchOptions);
    await use(await browser.newContext({ ...contextOptions, baseURL }));
    await browser.close();
  },
});

const SURFACES = ["starfield", "constellation", "globe-bursts", "globe-webgl"];

// Counts real drawing on each canvas, and real animation frames. It is installed
// before the page's own scripts, so awake.js wraps this counter: frames it hands
// out while asleep are timers and are not counted.
function installCounters() {
  const counts = { frames: 0, draws: {} };
  window.__counts = counts;

  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => raf((t) => { counts.frames++; cb(t); });

  const countDraws = (proto, methods, nameOf) => {
    for (const method of methods) {
      const original = proto[method];
      proto[method] = function (...args) {
        const name = nameOf(this.canvas);
        counts.draws[name] = (counts.draws[name] || 0) + 1;
        return original.apply(this, args);
      };
    }
  };
  countDraws(CanvasRenderingContext2D.prototype, ["clearRect", "fill", "stroke", "fillText"],
    (canvas) => canvas.id || canvas.className || "offscreen");
  countDraws(WebGL2RenderingContext.prototype,
    ["clear", "drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"],
    () => "globe-webgl");
}

const resetCounts = (page) =>
  page.evaluate(() => { window.__counts.frames = 0; window.__counts.draws = {}; });
const readCounts = (page) => page.evaluate(() => window.__counts);

async function expectEverySurfaceDrawing(page) {
  await resetCounts(page);
  await expect
    .poll(async () => Object.keys((await readCounts(page)).draws), { timeout: 30000 })
    .toEqual(expect.arrayContaining(SURFACES));
}

async function expectNothingDrawing(page) {
  await resetCounts(page);
  await page.waitForTimeout(3000);
  expect(await readCounts(page)).toEqual({ frames: 0, draws: {} });
}

// Opens the exhibition on the Constellations view: the globe keeps drawing
// behind it, so all four animated canvases are running at once.
async function openWithEverythingDrawing(page) {
  await page.goto("/exhibition.html");
  await page.locator("#btn-constellation").tap();
  await expectEverySurfaceDrawing(page);
}

test.beforeEach(async ({ page, baseURL }) => {
  // Fonts and map tiles come from other sites; the checks do not depend on them.
  await page.route((url) => url.origin !== baseURL, (route) => route.abort());
  await page.addInitScript(installCounters);
});

test("the daylight globe uses the small texture on a phone", async ({ page }) => {
  const requested = [];
  page.on("request", (r) => requested.push(new URL(r.url()).pathname));

  await page.goto("/exhibition.html");
  await page.locator("#dc-fab").tap();
  await page.locator("label", { hasText: "Daylight globe" }).tap();

  const dayTextures = () => requested.filter((path) => path.includes("earth-day"));
  await expect.poll(dayTextures, { timeout: 30000 }).not.toEqual([]);
  expect([...new Set(dayTextures())]).toEqual(["/vendor/earth-day-mobile.jpg"]);

  // The name alone is not enough: the file itself has to stay small.
  const width = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img.naturalWidth;
  }, dayTextures()[0]);
  expect(width).toBeLessThanOrEqual(2048);
});

test("every canvas stays within MAX_DPR", async ({ page }) => {
  await openWithEverythingDrawing(page);
  const { deviceRatio, maxDpr, canvases } = await page.evaluate(async () => ({
    deviceRatio: window.devicePixelRatio,
    maxDpr: (await import("/src/util.js")).MAX_DPR,
    canvases: [...document.querySelectorAll("canvas")].map((c) => ({
      name: c.id || c.className || "globe-webgl",
      width: c.width, height: c.height,
      cssWidth: c.clientWidth, cssHeight: c.clientHeight,
    })),
  }));

  expect(deviceRatio).toBe(3); // otherwise the ceiling is never reached
  expect(maxDpr).toBeLessThanOrEqual(2); // lowering it is fine, raising it is not
  expect(canvases.map((c) => c.name).sort()).toEqual([...SURFACES].sort());
  for (const c of canvases) {
    expect(c.cssWidth, c.name).toBeGreaterThan(0);
    // one pixel of slack for rounding
    expect(c.width, `${c.name} width`).toBeLessThanOrEqual(c.cssWidth * maxDpr + 1);
    expect(c.height, `${c.name} height`).toBeLessThanOrEqual(c.cssHeight * maxDpr + 1);
  }
});

test("drawing stops on an untouched phone and resumes on touch", async ({ page }) => {
  await openWithEverythingDrawing(page);
  await page.touchscreen.tap(195, 300);
  await page.waitForTimeout(34000); // the idle limit in awake.js is 30 seconds
  await expectNothingDrawing(page);

  await page.touchscreen.tap(195, 300);
  await expectEverySurfaceDrawing(page);
});

test("drawing stops while the page is hidden", async ({ page }) => {
  await openWithEverythingDrawing(page);
  const setHidden = (hidden) => page.evaluate((value) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);

  await setHidden(true);
  await page.waitForTimeout(1000); // let frames already under way finish
  await expectNothingDrawing(page);

  await setHidden(false);
  await expectEverySurfaceDrawing(page);
});

test("the starfield repaints at half rate on a phone", async ({ page }) => {
  // The starfield alone, on a hand-cranked 60fps clock, so the result does not
  // depend on how fast the machine running the check is.
  await page.route("**/starfield-only.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<meta name="viewport" content="width=device-width"><canvas id="starfield"></canvas>',
    }));
  await page.goto("/starfield-only.html");
  const paints = await page.evaluate(async () => {
    let queue = [];
    window.requestAnimationFrame = (cb) => queue.push(cb);
    const { initStarfield } = await import("/src/starfield.js");
    initStarfield(document.getElementById("starfield"));

    let painted = 0;
    const ctx = document.getElementById("starfield").getContext("2d");
    ctx.clearRect = () => { painted++; };
    for (let i = 1; i <= 60; i++) {
      const due = queue;
      queue = [];
      for (const cb of due) cb(1000 + (i * 1000) / 60);
    }
    return painted;
  });
  expect(paints).toBeGreaterThan(0);
  expect(paints).toBeLessThanOrEqual(31);
});
