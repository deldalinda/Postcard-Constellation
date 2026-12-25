const { defineConfig, devices } = require("@playwright/test");

// An iPhone's screen size, 3x pixel ratio and touch, in Chromium. This is not
// Safari: it checks what the code asks for, not how iOS copes with it.
const { defaultBrowserType, ...iPhone } = devices["iPhone 13"];

module.exports = defineConfig({
  testDir: "tests",
  timeout: 120000,
  fullyParallel: true,
  workers: 2, // software WebGL is heavy; more pages at once would starve each other
  use: {
    contextOptions: iPhone,
    baseURL: "http://127.0.0.1:4173",
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
  webServer: {
    command: "python3 -m http.server 4173 --bind 127.0.0.1",
    url: "http://127.0.0.1:4173/exhibition.html",
    stdout: "ignore",
    stderr: "ignore",
  },
});
