import { createRequire } from "module";
const require = createRequire("/opt/node22/lib/node_modules/");
const { chromium, devices } = require("playwright");
const agents = {
  ios26: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1",
  ios18: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1",
  telegram: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
};
const browser = await chromium.launch();
await Promise.all(Object.entries(agents).map(async ([name, userAgent]) => {
  const context = await browser.newContext({ ...devices["iPhone 14"], userAgent, deviceScaleFactor: 1 });
  const page = await context.newPage();
  page.on("pageerror", e => console.log(name, "error", e.message));
  await page.goto(process.argv[2], { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".home-screen", { timeout: 15000 });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `/tmp/t/sheet-${name}.png` });
  await context.close();
}));
await browser.close();
