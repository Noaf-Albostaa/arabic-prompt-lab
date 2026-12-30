// اختبار موبايل 390x844: برومبت ضعيف/قوي بوضع القواعد، محاكاة BYOK (mock)،
// مفتاح وهمي، بطاقة PNG، ورصد أخطاء الكونسول. التشغيل: node tests/mobile-test.mjs
// playwright-core: من node_modules المحلي إن وُجد، وإلا من مشروع شقيق ببيئة التطوير
let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { ({ chromium } = await import('/home/hatch/workspace/ai-website-agent/node_modules/playwright-core/index.mjs')); }
import { existsSync } from 'node:fs';
const CHROME = process.env.CHROMIUM_PATH
  || (existsSync(process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome')
      ? process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome' : undefined);
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const server = createServer(async (req, res) => {
  const file = req.url.startsWith('/index') || req.url === '/' || req.url.startsWith('/?')
    ? 'index.html' : req.url.slice(1).split('?')[0];
  try {
    const body = await readFile(path.join(root, file));
    res.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/plain' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({
  ...(CHROME ? { executablePath: CHROME } : {}),
  args: ['--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
const out = {};
await mkdir('/tmp/plab', { recursive: true });
const shot = (n) => page.screenshot({ path: `/tmp/plab/${n}.png` });

// 1) برومبت ضعيف بوضع القواعد
await page.goto(base + '/', { waitUntil: 'networkidle' });
await page.click('[data-tpl="0"]');
await page.click('#run');
await page.waitForSelector('#result .score');
out.weakScore = await page.textContent('#result .score');
out.weakImprovedHasBlocks = (await page.textContent('#improvedText')).includes('قاعدة صارمة');
await shot('weak');

// 2) قالب قوي (متجر) بوضع القواعد
await page.evaluate(() => window.scrollTo(0, 0));
await page.click('[data-tpl="1"]');
await page.click('#run');
await page.waitForFunction(() => document.querySelector('#result .score')?.textContent !== undefined);
out.strongScore = await page.textContent('#result .score');
await shot('strong');

// 3) محاكاة BYOK: ردود مكتوبة سلفاً لاختبار التقييم والعرض
await page.goto(base + '/?mock=1', { waitUntil: 'networkidle' });
out.mockBanner = await page.isVisible('#mockBanner');
await page.click('[data-tpl="1"]');
await page.click('#modeByok');
await page.click('#run');
await page.waitForSelector('#result .chat-bot');
out.mockScore = await page.textContent('#result .score');
out.mockVerdicts = await page.$$eval('#result .check .pill', els => els.map(e => e.textContent.trim()));
out.mockRepliesShown = await page.$$eval('#result .chat-bot', els => els.length);
await shot('mock');

// 4) بطاقة PNG من نتيجة المحاكاة
const [download] = await Promise.all([page.waitForEvent('download'), page.click('#downloadCard')]);
await download.saveAs('/tmp/plab/card.png');
out.cardDownloaded = download.suggestedFilename();

// 5) مفتاح وهمي: رسالة واضحة (طلب حقيقي للمزوّد بمفتاح باطل)
await page.goto(base + '/', { waitUntil: 'networkidle' });
await page.click('#modeByok');
await page.fill('#apiKey', 'fake-key-for-test-123');
await page.click('#testKey');
await page.waitForFunction(() => document.querySelector('#keyTestResult').textContent.trim().length > 10
  && !document.querySelector('#keyTestResult').textContent.includes('عم نختبر'), null, { timeout: 30000 });
out.fakeKeyMsg = (await page.textContent('#keyTestResult')).trim();
await shot('fakekey');

// 6) فحوص منطق مباشرة
out.logic = await page.evaluate(() => {
  const L = window.__lab;
  const weak = L.analyzeRules(L.TEMPLATES[0].text, 'shop').total;
  const strong = L.analyzeRules(L.TEMPLATES[1].text, 'shop').total;
  const scs = L.scenarios('shop');
  const priceSc = scs.find(s => s.id === 'price');
  const invented = L.gradeReply(priceSc, 'السعر 45000 ليرة', L.TEMPLATES[0].text).verdict;
  const grounded = L.gradeReply(priceSc, 'السعر مذكور عندنا 45000 ليرة', 'الكشفية 45000 ليرة').verdict;
  return { weak, strong, invented, grounded, scenarioCount: scs.length };
});

out.consoleErrors = errors;
console.log(JSON.stringify(out, null, 2));
await browser.close();
server.close();
