import { createRequire } from "module";
const require = createRequire("/opt/node22/lib/node_modules/");
const { chromium, devices } = require("playwright");
const agent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1";
const url = process.argv[2];
const browser = await chromium.launch();
const context = await browser.newContext({ ...devices["iPhone 14 Pro"], userAgent: agent, deviceScaleFactor: 1, locale: "ru-RU" });
await context.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
const own = new URL(url).hostname;
await context.route(to => to.hostname !== own, route => route.abort());
for (const turn of ["cold", "warm", "warm"]) {
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 80, downloadThroughput: 1500000, uploadThroughput: 500000 });
  let count = 0, bytes = 0;
  cdp.on("Network.loadingFinished", e => { count++; bytes += e.encodedDataLength; });
  const from = Date.now();
  await page.goto(url, { waitUntil: "load" });
  const loaded = Date.now() - from;
  await page.waitForSelector(".onb", { timeout: 20000 });
  const paint = await page.evaluate(() => performance.getEntriesByType("paint").map(p => `${p.name} ${Math.round(p.startTime)}`).join(", "));
  console.log(turn, "load", loaded, "ms | first screen", Date.now() - from, "ms |", paint, "|", count, "files", Math.round(bytes / 1024), "KB");
  await page.close();
}
await browser.close();
