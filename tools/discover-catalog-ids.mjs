// Finds the two access values the public re:Invent catalog page sends with its
// session query and stores them in ~/.config/my-reinvent/catalog.json.
// The values are never printed.
//
// Usage:
//   npm install --no-save playwright
//   npx playwright install chromium-headless-shell
//   node tools/discover-catalog-ids.mjs 2026
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const year = process.argv[2];
if (!/^\d{4}$/.test(year ?? '')) {
  console.error('usage: node tools/discover-catalog-ids.mjs <year>');
  process.exit(2);
}

const pageUrl = `https://registration.awsevents.com/flow/awsevents/reinvent${year}/eventcatalog/page/eventcatalog`;
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
let found = null;
page.on('request', (request) => {
  if (request.url() !== 'https://catalog.awsevents.com/api/sessions') return;
  const headers = request.headers();
  if (headers.rfapiprofileid && headers.rfwidgetid) {
    found = { api_profile_id: headers.rfapiprofileid, widget_id: headers.rfwidgetid };
  }
});
await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 90000 });
for (let waited = 0; waited < 30000 && !found; waited += 500) {
  await page.waitForTimeout(500);
}
await browser.close();

if (!found) {
  console.error('the page did not call the session query within 30 seconds');
  process.exit(1);
}

const dir = process.env.REINVENT_CONFIG_DIR || path.join(os.homedir(), '.config', 'my-reinvent');
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const file = path.join(dir, 'catalog.json');
const current = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
current[year] = found;
fs.writeFileSync(file, JSON.stringify(current), { mode: 0o600 });
console.log(`stored the access values for ${year} in ${file}`);
