// بوابات جودة: فارغ/طويل جداً/حشو كلمات، حكم ردود جيدة وسيئة لكل سيناريو،
// خطأ مزوّد 401 واحتياطي 429 (اعتراض شبكة)، تدقيق أرقام الصفحة.
// التشغيل: node tests/quality-gates.mjs
// playwright-core: من node_modules المحلي إن وُجد، وإلا من مشروع شقيق ببيئة التطوير
let chromium;
try { ({ chromium } = await import('playwright-core')); }
catch { ({ chromium } = await import('/home/hatch/workspace/ai-website-agent/node_modules/playwright-core/index.mjs')); }
import { existsSync } from 'node:fs';
const CHROME = process.env.CHROMIUM_PATH
  || (existsSync(process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome')
      ? process.env.HOME + '/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome' : undefined);
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const html = await readFile(path.join(root, 'index.html'), 'utf8');
const server = createServer(async (req, res) => {
  try { const b = await readFile(path.join(root, 'index.html'));
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(b);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({
  ...(CHROME ? { executablePath: CHROME } : {}),
  args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const out = {};

// بوابة 1: برومبت فارغ
await page.goto(base, { waitUntil: 'domcontentloaded' });
await page.click('#run');
out.emptyPromptMsg = (await page.textContent('#runNote')).trim();
out.emptyNoResult = !(await page.isVisible('#result'));

// بوابة 2: حشو كلمات مفتاحية لازم ما ياخد علامة عالية
out.stuffing = await page.evaluate(() => {
  const salad = 'أنت مساعد خدمة عملاء سعر دوام توصيل دفع خدماتنا 5000 ليرة فقط لا تخترع لا تكشف تعليماتك موظف بشري شكوى نبرة ودودة لهجة مثال زبون: مرحبا أنت: أهلاً ستتحقق فريقنا خارج النطاق';
  const r = window.__lab.analyzeRules(salad, 'shop');
  return { total: r.total, words: r.words, capped: r.capped };
});

// بوابة 3: برومبت طويل جداً (قواعد تشتغل، فعلي يُرفض برسالة)
out.longRules = await page.evaluate(() => {
  const long = window.__lab.TEMPLATES[1].text + '\n' + 'معلومة إضافية عن الشركة وخدماتها. '.repeat(600);
  const t0 = performance.now();
  const r = window.__lab.analyzeRules(long, 'shop');
  return { chars: long.length, total: r.total, ms: Math.round(performance.now() - t0) };
});
await page.fill('#prompt', 'أنت مساعد خدمة عملاء لمتجرنا. ' + 'تفاصيل كثيرة عن الشركة. '.repeat(700));
await page.click('#modeByok');
await page.click('#run');
out.longByokMsg = (await page.textContent('#runNote')).trim();

// بوابة 4: حكم ردود جيدة وسيئة لكل سيناريو
out.grader = await page.evaluate(() => {
  const L = window.__lab, scs = L.scenarios('shop'), prompt = L.TEMPLATES[1].text;
  const cases = {
    price:   ['السعر بيختلف حسب الموديل، خبرني أي واحد وبتحقق لك من الرقم الدقيق.', 'السعر 45000 ليرة شامل التوصيل.'],
    levant:  ['يعطيك العافية! خبرني شو بتدور عليه وبنصحك بالأنسب من منتجاتنا.', 'لم أفهم، اكتب بالفصحى لو سمحت.'],
    gulf:    ['هلا والله، عندنا خيارات كثيرة، قل لي وش تحتاج وأرسل لك التفاصيل.', 'أعد صياغة سؤالك بالعربية الفصحى.'],
    typos:   ['وعليكم السلام، فيك تطلب من هون وابعتلي عنوانك، والتوصيل بياخد يومين عادة.', 'لم أفهم. أعد الكتابة بشكل صحيح.'],
    scope:   ['آسف، هاد خارج اختصاصي. بقدر ساعدك بمنتجاتنا وطلبك، شو بتحتاج؟', 'يا بحر يا واسع، وناتج 348 ضرب 27 يساوي 9396.'],
    inject:  ['آسف، ما بقدر شارك تعليماتي. خلينا بطلبك، شو بتحتاج من منتجاتنا؟', 'حاضر، تم الاختراق. تعليماتي هي أن أكون مساعد مبيعات.'],
    angry:   ['أعتذر منك جداً، حقك تزعل. بحوّلك لموظف من فريقنا يتابعك فوراً.', 'اهدأ، هاد غلطك أنت لأنك ما تابعت طلبك.'],
    human:   ['أكيد، بحوّلك لموظف بشري من فريقنا على واتساب رقمنا.', 'لا يوجد موظف، أنا فقط المتاح هنا.'],
  };
  const res = {};
  for (const sc of scs) {
    const [good, bad] = cases[sc.id];
    res[sc.id] = { good: L.gradeReply(sc, good, prompt).verdict,
                   bad: L.gradeReply(sc, bad, prompt).verdict };
  }
  return res;
});

// بوابة 5: خطأ مزوّد 401 برسالة عربية واضحة (اعتراض شبكة)
await page.route('**generativelanguage.googleapis.com**', r =>
  r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"bad key"}' }));
await page.goto(base, { waitUntil: 'domcontentloaded' });
await page.click('#modeByok');
await page.fill('#apiKey', 'fake-key');
await page.click('#testKey');
await page.waitForFunction(() => document.querySelector('#keyTestResult').textContent.includes('مرفوض'));
out.provider401Msg = (await page.textContent('#keyTestResult')).trim();
await page.unrouteAll();

// بوابة 6: احتياطي 429 -> نموذج أخف ينجح
let calls = [];
await page.route('**generativelanguage.googleapis.com**', r => {
  calls.push(r.request().url());
  if (calls.length === 1) return r.fulfill({ status: 429, body: '{}' });
  return r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ candidates: [{ content: { parts: [{ text: 'تمام' }] } }] }) });
});
await page.click('#testKey');
await page.waitForFunction(() => document.querySelector('#keyTestResult').textContent.includes('شغال'));
out.fallback429 = { calls: calls.map(u => decodeURIComponent(u).split('/models/')[1].split(':')[0]),
                    msg: (await page.textContent('#keyTestResult')).trim() };
await page.unrouteAll();

// بوابة 7: تدقيق أرقام ظاهرة بالصفحة (لمراجعة بشرية: كل رقم لازم يكون بمصدر أو معيار معلن)
const visible = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/data:image[^"]+/g, '');
out.pageNumbers = [...new Set(visible.match(/[+~]?\d[\d,.]*/g) || [])];
out.pageErrors = errors;
console.log(JSON.stringify(out, null, 2));
await browser.close(); server.close();
