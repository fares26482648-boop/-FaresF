import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
const [base, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const report = {};
const shots = ['start', 'driving', 'turning', 'side', 'front', 'rear', 'wp25', 'wp55', 'wp80', '0.5@start', '0.5@wp55', '0.9@start', '0.9@wp55'];
async function open(viewport, url) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  // Never touch the real cloud database from a test run.
  await context.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.length < 30 && errors.push(m.text().slice(0, 400)));
  page.on('pageerror', (e) => errors.push('PAGEERROR ' + String(e.stack ?? e).slice(0, 600)));
  page.setDefaultTimeout(900000);
  await page.goto(url, { timeout: 120000 });
  return { context, page, errors };
}
for (const [device, viewport, q, full] of [['desktop', { width: 1280, height: 720 }, 'high', true], ['phone', { width: 800, height: 360 }, 'low', false]]) {
  const { context, page, errors } = await open(viewport, `${base}/tools/drivetest/index.html?q=${q}`);
  const r = (report[device] = { errors, tests: {}, render: {} });
  try {
    await page.waitForFunction(() => window.__ready || window.__failed, null, { timeout: 900000 });
    const failed = await page.evaluate(() => window.__failed);
    if (failed) throw new Error(failed);
    for (const name of full ? await page.evaluate(() => window.__names) : ['load', 'standing', 'forwardReverse']) {
      try { r.tests[name] = await page.evaluate((n) => window.__test(n), name); } catch (e) { r.tests[name] = { crashed: String(e).slice(0, 600) }; }
      console.log(device, name, JSON.stringify(r.tests[name]));
    }
    for (const s of full ? shots : ['start', 'driving']) {
      try {
        r.render[s] = await page.evaluate((n) => window.__shot(n), s);
        await page.screenshot({ path: `${out}/${device}-${s}.jpg`, type: 'jpeg', quality: 75 });
      } catch (e) { r.render[s] = { crashed: String(e).slice(0, 400) }; }
    }
  } catch (e) { r.fatal = String(e).slice(0, 1500); }
  await context.close();
}
// Smoke test of the real app: register locally, enter free drive, press keys.
{
  const { context, page, errors } = await open({ width: 1280, height: 720 }, base + '/');
  const r = (report.app = { errors });
  try {
    await page.fill('input[placeholder="اكتب اسمك في اللعبة..."]', 'CI Test');
    await page.click('text=تسجيل ودخول اللعبة');
    await page.click('text=القيادة الحرة', { timeout: 900000 });
    await page.waitForTimeout(20000);
    for (const k of ['w', 'a', 'd', 's']) { await page.keyboard.down(k); await page.waitForTimeout(4000); await page.keyboard.up(k); }
    await page.screenshot({ path: `${out}/app-drive.jpg`, type: 'jpeg', quality: 75 });
    r.entered = true;
  } catch (e) { r.fatal = String(e).slice(0, 800); await page.screenshot({ path: `${out}/app-fail.jpg`, type: 'jpeg', quality: 60 }).catch(() => {}); }
  await context.close();
}
await browser.close();
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
console.log('REPORT', JSON.stringify(report));
