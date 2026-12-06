// 作品集ページの確認。  node portfolio/test/check.js
// スマホ幅(390)とパソコン幅(1280)で崩れない/日本語・英語の切り替え/画像がすべて出る/外へ通信しない/
// 大げさな表現がない/公開前のデモは「準備中」/出品画像が 1280×769 で6枚そろっている、を確かめる。Playwright が必要。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'OK ' : 'NG '} ${name}${detail ? ' … ' + detail : ''}`); };
function pngSize(f) { const b = fs.readFileSync(f); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; }

(async () => {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': f.endsWith('.png') ? 'image/png' : 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const external = []; const errors = [];
  const banned = ['完全対応', '税理士不要', '確定申告完了', '絶対', '保証', 'No.1', 'guarantee', 'fully compliant', 'no accountant needed', '#1'];

  for (const vp of [{ name: 'スマホ', width: 390, height: 844 }, { name: 'パソコン', width: 1280, height: 900 }]) {
    const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
    page.on('request', (r) => { if (!r.url().startsWith(base)) external.push(r.url()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    for (const lang of ['ja', 'en']) {
      await page.goto(`${base}?lang=${lang}`); await page.waitForSelector('#work-shop img');
      await page.evaluate(async () => { for (const i of document.images) { i.loading = 'eager'; if (!i.complete) await new Promise((r) => { i.onload = i.onerror = r; }); } });
      const info = await page.evaluate(() => ({
        over: document.documentElement.scrollWidth > window.innerWidth,
        imgs: [...document.images].map((i) => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 })),
        text: document.body.innerText, lang: document.documentElement.lang,
        demos: [...document.querySelectorAll('[data-demo]')].map((d) => ({ id: d.dataset.demo, link: d.tagName === 'A' })),
      }));
      const bad = banned.filter((b) => info.text.toLowerCase().includes(b.toLowerCase()));
      const japaneseInEn = lang === 'en' ? (info.text.match(/[ぁ-んァ-ン]/g) || []).length : 0;
      check(`${vp.name}・${lang}: 横にはみ出さない・画像${info.imgs.length}枚が出る・言語が合う`, !info.over && info.imgs.length === 6 && info.imgs.every((i) => i.ok) && info.lang === lang && japaneseInEn === 0,
        `はみ出し=${info.over} 出ない画像=${JSON.stringify(info.imgs.filter((i) => !i.ok))} 英語版の日本語=${japaneseInEn}`);
      check(`${vp.name}・${lang}: 大げさな表現がなく、サンプルである注記がある`, bad.length === 0 && /自作のサンプル|self-made samples/i.test(info.text), `禁止語=${JSON.stringify(bad)}`);
      check(`${vp.name}・${lang}: 公開前のデモ(お店の毎日帳)は「準備中」`, info.demos.find((d) => d.id === 'shop').link === false && info.demos.filter((d) => d.link).length === 2, JSON.stringify(info.demos));
    }
    // 切り替えボタン
    await page.goto(`${base}?lang=ja`); await page.click('button[data-lang="en"]');
    const switched = await page.evaluate(() => document.documentElement.lang + ':' + document.getElementById('title').textContent.slice(0, 20));
    check(`${vp.name}: 日本語→English の切り替え`, switched.startsWith('en:I build'), switched);
    await page.close();
  }

  const gal = ['shop', 'terms', 'browser'].flatMap((t) => ['ja', 'en'].map((l) => `${t}-${l}.png`));
  const sizes = gal.map((g) => { const f = path.join(ROOT, 'gallery', g); return fs.existsSync(f) ? { g, ...pngSize(f) } : { g, missing: true }; });
  check('出品画像が6枚そろい、どれも 1280×769', sizes.every((s) => s.w === 1280 && s.h === 769), JSON.stringify(sizes.filter((s) => s.missing || s.w !== 1280 || s.h !== 769)));
  check('外へ通信しない・エラーがない', external.length === 0 && errors.length === 0, `外への通信=${external.length} エラー=${JSON.stringify(errors)}`);

  await browser.close(); server.close();
  const ng = results.filter((r) => !r).length;
  console.log(`\n${results.length}項目中 ${results.length - ng}項目 合格`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
