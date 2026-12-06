// 作品集の画像を、3つの道具の本物の画面から作る。
//   node portfolio/tools/capture.js
// 1) portfolio/images/  … 作品集ページに載せるスマホ画面(390×844 の幅で撮影)
// 2) portfolio/gallery/ … 各サービスの出品画像に使う横長の画像(1280×769、日本語版と英語版)
// 画面のデータはデモ・ためし文だけ(実在のお店や人のデータは使わない)。外へは通信しない。
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const REPO = path.join(__dirname, '..', '..');
const OUT_IMG = path.join(REPO, 'portfolio', 'images');
const OUT_GAL = path.join(REPO, 'portfolio', 'gallery');

const TYPES = { '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.css': 'text/css' };
function serve() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(REPO, p);
    if (!f.startsWith(REPO) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

(async () => {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  // 広告画像(A8.net)は取りに行かず、空の画像で置き換える(画面写真に広告を写さないため)
  await ctx.route(/a8\.net/, (r) => r.fulfill({ status: 204, body: '' }));
  const page = await ctx.newPage();
  const shot = async (name) => { await page.waitForTimeout(400); await page.screenshot({ path: path.join(OUT_IMG, name) }); console.log('撮影', name); };

  // お店の毎日帳(デモのサンプルで撮る)
  await page.addInitScript(() => { try { localStorage.setItem('shop-tool-mode', 'demo'); } catch (e) { /* 無視 */ } });
  await page.goto(base + 'shop-tool/#home'); await page.waitForSelector('[data-tile="count"]'); await shot('shop-home.png');
  await page.evaluate(() => { location.hash = '#short'; }); await shot('shop-short.png');
  await page.evaluate(() => { location.hash = '#temp'; }); await page.waitForSelector('input[data-place]');
  await page.fill('input[data-place]', '14'); await page.click('button[data-rec]'); await page.waitForTimeout(2600); await shot('shop-temp.png');
  await page.evaluate(() => { location.hash = '#receipt'; }); await shot('shop-receipt.png');

  // 規約チェッカー(ためし文)
  await page.goto(base + 'terms-checker/'); await page.click('#sample'); await page.click('#run');
  await page.evaluate(() => document.querySelector('#view').scrollIntoView({ block: 'start' })); await shot('terms-result.png');

  // ブラウザ情報もれ診断(下で別に撮る)
  await ctx.close();
  // 撮影用ブラウザの名前(HeadlessChrome)が写らないよう、よくあるスマホの Chrome として開く
  const bctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ja-JP', timezoneId: 'Asia/Tokyo',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' });
  await bctx.route(/a8\.net/, (r) => r.fulfill({ status: 204, body: '' }));
  const bpage = await bctx.newPage();
  await bpage.goto(base + 'browser-check/'); await bpage.waitForFunction(() => document.querySelectorAll('#items li').length === 10); await bpage.waitForTimeout(400);
  await bpage.screenshot({ path: path.join(OUT_IMG, 'browser-result.png') }); console.log('撮影', 'browser-result.png');
  await bctx.close();

  // 出品用の横長画像(1280×769)。作品集ページの「#gallery-card」を、道具・言語ごとに描いて撮る
  const g = await browser.newContext({ viewport: { width: 1280, height: 769 }, deviceScaleFactor: 1 });
  const gp = await g.newPage();
  for (const tool of ['shop', 'terms', 'browser']) {
    for (const lang of ['ja', 'en']) {
      await gp.goto(`${base}portfolio/?card=${tool}&lang=${lang}`);
      await gp.waitForSelector('#gallery-card img'); await gp.waitForTimeout(300);
      await gp.screenshot({ path: path.join(OUT_GAL, `${tool}-${lang}.png`) });
      console.log('出品画像', `${tool}-${lang}.png`);
    }
  }
  await browser.close(); server.close();
})().catch((e) => { console.error(e); process.exit(1); });
