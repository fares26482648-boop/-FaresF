// Usage: node shoot.mjs <url> <outDir>
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const [url, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const report = {};
for (const [device, options] of Object.entries({
  desktop: { viewport: { width: 1280, height: 720 } },
  phone: { viewport: { width: 800, height: 360 }, hasTouch: true, isMobile: true },
})) {
  const page = await browser.newPage(options);
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 600)));
  const logs = [];
  page.on('console', (m) => m.text().startsWith('streetscape') && logs.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 600)));
  await page.goto(url, { timeout: 120000 });
  await page.waitForFunction(() => window.__views || window.__failed, null, { timeout: 300000 });
  const views = await page.evaluate(() => window.__views ?? []);
  report[device] = { errors, logs, views: {} };
  for (const view of views) {
    await page.evaluate((v) => window.__show(v), view);
    await page.waitForTimeout(2500); // let textures finish uploading
    report[device].views[view] = await page.evaluate((v) => window.__show(v), view);
    await page.screenshot({ path: `${out}/${device}-${view}.jpg`, type: 'jpeg', quality: 80, timeout: 120000 });
  }
  await page.close();
}
await browser.close();
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (Object.values(report).some((r) => Object.keys(r.views).length === 0)) process.exit(1);
