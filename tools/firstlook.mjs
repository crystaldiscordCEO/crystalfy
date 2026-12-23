import { createRequire } from "module";
const require = createRequire("/opt/node22/lib/node_modules/");
const { chromium } = require("playwright");
const agent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1";
const url = process.argv[2] || "http://localhost:8151/app/index.html";
const tag = process.argv[3] || "now";
const allowed = ["localhost", "crystaldiscordceo.github.io", "api.audius.co", "itunes.apple.com", "api.deezer.com"];
const browser = await chromium.launch();
for (const [name, width, height, top, bottom] of [["tall", 393, 852, 59, 34], ["small", 375, 667, 20, 0], ["wide", 852, 393, 0, 21]]) {
  const context = await browser.newContext({ viewport: { width, height }, userAgent: agent, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: "ru-RU" });
  await context.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await context.route(to => !allowed.includes(to.hostname), route => route.abort());
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top, bottom, left: 0, right: 0 } });
  page.on("pageerror", e => console.log("error", e.message));
  await page.goto(url, { waitUntil: "load" });
  await page.waitForSelector(".onb");
  await page.waitForTimeout(700);
  const look = async step => {
    const seen = await page.evaluate(() => {
      const card = document.querySelector(".onb").getBoundingClientRect();
      const next = document.querySelector(".onb-foot .btn:last-child").getBoundingClientRect();
      const hit = document.elementFromPoint(next.x + next.width / 2, next.y + next.height / 2);
      return { card: [card.top, card.bottom, card.width].map(Math.round), next: [next.top, next.bottom, next.width].map(Math.round), press: !!hit?.closest(".onb-foot"), wide: document.querySelector(".onb").scrollWidth > document.querySelector(".onb").clientWidth };
    });
    const good = seen.card[0] >= top && seen.card[1] <= height - bottom && seen.next[1] <= height - bottom && seen.press && !seen.wide;
    console.log(good ? "ok  " : "FAIL", name, step, JSON.stringify(seen));
    await page.screenshot({ path: `/tmp/t/first-${tag}-${name}-${step}.png` });
  };
  await look("genres");
  await page.locator(".genre").first().click();
  await page.waitForTimeout(400);
  await look("picked");
  await page.locator(".onb [data-next]").click({ timeout: 3000 }).catch(() => console.log("cannot press next"));
  await page.waitForTimeout(600);
  await look("artists");
  await context.close();
}
await browser.close();
