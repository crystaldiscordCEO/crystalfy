import { createRequire } from "module";
const require = createRequire("/opt/node22/lib/node_modules/");
const { chromium } = require("playwright");
const browser = await chromium.launch();
for (const url of ["https://crystaldiscordceo.github.io/crystaldiscord/play/", "http://localhost:8151/app/index.html"]) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.route(to => !["localhost", "crystaldiscordceo.github.io"].includes(to.hostname), route => route.abort());
  await page.goto(url, { waitUntil: "load" });
  await page.waitForSelector(".onb");
  await page.waitForTimeout(800);
  console.log(url.slice(0, 30), JSON.stringify(await page.evaluate(() => {
    const box = q => { const r = document.querySelector(q).getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round); };
    return { phone: document.body.classList.contains("phone"), card: box(".onb"), foot: box(".onb-foot"), genre: box(".genre") };
  })));
  await page.close();
}
await browser.close();
