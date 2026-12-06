// お店の毎日帳(shop-tool)の動作確認。段階1の完了条件1〜9を、本物のブラウザ(スマホの幅)で順に確かめる。
//   node shop-tool/test/check.js
// Playwright(Chromium)が必要。外へは通信しない(手元に小さなサーバーを立てて開く)。
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const results = [];
const check = (no, name, ok, detail = '') => { results.push({ no, name, ok }); console.log(`${ok ? 'OK ' : 'NG '} [${no}] ${name}${detail ? ' … ' + detail : ''}`); };

// 小さな PNG(レシート写真の代わり)
function png(w, hgt) {
  const raw = Buffer.alloc((w * 3 + 1) * hgt, 0xcc); for (let y = 0; y < hgt; y++) raw[y * (w * 3 + 1)] = 0;
  const crc = (b) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } c = 0xffffffff; for (const x of b) c = t[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(hgt, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

(async () => {
  const server = http.createServer((req, res) => {
    const f = path.join(ROOT, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, acceptDownloads: true, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  const page = await ctx.newPage();
  const external = []; const errors = [];
  page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) external.push(r.url()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('dialog', async (d) => { await d.accept(d.type() === 'prompt' ? '二重に入れた' : undefined); });
  const go = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(150); };
  const save = async () => { await page.click('#dlgSave'); await page.waitForTimeout(250); };
  await page.goto(base + '#home'); await page.waitForSelector('[data-tile="count"]');
  // ダウンロードのファイル名は、アプリが付けた名前(a.download)を記録して確かめる(この環境のブラウザは blob の名前を返さないため)
  await page.addInitScript(() => { const c = HTMLAnchorElement.prototype.click; window.__names = []; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__names.push(this.download); return c.call(this); }; });
  await page.reload(); await page.waitForSelector('[data-tile="count"]');

  // ---------- 1. 品目・棚卸し・未入力・不足・コピー ----------
  await go('#count');
  for (const [n, u, p, m] of [['玉ねぎ', 'kg', '常温の棚', '5'], ['卵', 'パック', '冷蔵庫', '3']]) {
    await page.click('#addItemBtn'); await page.fill('#f_name', n); await page.fill('#f_unit', u); await page.fill('#f_place', p); await page.fill('#f_min', m); await save();
  }
  const onion = await page.$eval('input[aria-label="玉ねぎの数"]', (e) => e.dataset.item);
  await page.fill('input[aria-label="玉ねぎの数"]', '2'); await page.press('input[aria-label="玉ねぎの数"]', 'Enter'); await page.dispatchEvent('input[aria-label="玉ねぎの数"]', 'change'); await page.waitForTimeout(200);
  await page.click('#filterBtn');
  const filtered = await page.$$eval('#countList input', (xs) => xs.map((x) => x.getAttribute('aria-label')));
  await page.reload(); await page.waitForSelector('#app h1'); await go('#count');
  const kept = await page.$eval('input[aria-label="玉ねぎの数"]', (e) => e.value).catch(() => null);
  await go('#short');
  const shortText = await page.$eval('#shortText', (e) => e.textContent).catch(() => '');
  await page.click('#copyBtn'); await page.waitForTimeout(200);
  const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  check(1, '品目登録・棚卸し入力・未入力の絞り込み・途中保存・不足リスト・コピー',
    filtered.length === 1 && filtered[0] === '卵の数' && kept === '2' && /玉ねぎ あと3kg/.test(shortText) && clip === shortText && !!onion,
    `未入力だけ=${JSON.stringify(filtered)} 再読込後=${kept} 不足=${JSON.stringify(shortText.split('\n')[1])} コピー一致=${clip === shortText}`);

  // ---------- 2. 温度(基準外が目立つ・対応メモ) ----------
  await go('#settings');
  await page.click('[data-add="place"]');
  await page.fill('#p_name', '冷蔵庫1'); await page.fill('#p_min', '0'); await page.fill('#p_max', '10'); await save();
  await go('#temp');
  await page.fill('input[aria-label="冷蔵庫1の温度"]', '15'); await page.click('button[data-rec]'); await page.waitForTimeout(250);
  const ngCard = await page.$('.card.ng [class="badge ng"]');
  const ngBg = await page.$eval('.card.ng', (e) => getComputedStyle(e).borderColor);
  await page.fill('textarea[data-memo]', '扉を閉め直し30分後に再測定'); await page.click('button[data-savememo]'); await page.waitForTimeout(250);
  const temps = await page.evaluate(() => window.__shop.currentRecords('temp').map((r) => ({ v: r.data.value, ok: r.data.ok, memo: r.data.memo, at: r.data.at, ver: r.version })));
  check(2, '温度の基準外が赤く目立ち、日時と対応メモが残る', !!ngCard && temps.length === 1 && temps[0].ok === false && temps[0].memo.includes('再測定') && !!temps[0].at && temps[0].ver === 2,
    `基準外の表示=${!!ngCard} 枠の色=${ngBg} 記録=${JSON.stringify(temps)}`);

  // ---------- 3. 衛生チェック・大事な工程の設定と記録 ----------
  await go('#settings'); await page.click('#hygExample'); await page.waitForTimeout(300);
  await page.click('[data-add="ccp"]'); await page.fill('#k_name', '唐揚げの加熱'); await page.selectOption('#k_kind', 'heat'); await page.fill('#k_crit', '中心温度75℃で1分以上'); await page.fill('#k_min', '75'); await save();
  await go('#hyg');
  const hygCount = await page.$$eval('[data-hyg]', (x) => x.length);
  const handId = await page.$eval('[data-hyg]:has(b:text("手洗い"))', (e) => e.dataset.hyg);
  await page.click(`[data-ok="${await page.$eval('[data-hyg]', (e) => e.dataset.hyg)}"]`); await page.waitForTimeout(150);
  await page.click(`[data-ng="${handId}"]`); await page.waitForTimeout(150);
  await page.fill(`[data-hygmemo="${handId}"]`, '石けん切れ。補充して洗い直した'); await page.click(`[data-hyg="${handId}"] button:has-text("メモを残す")`); await page.waitForTimeout(150);
  await page.fill('input[aria-label="唐揚げの加熱の値"]', '70'); await page.click('button[data-ccprec]'); await page.waitForTimeout(200);
  const hyg = await page.evaluate(() => window.__shop.currentRecords('hyg').map((r) => ({ n: r.data.name, res: r.data.result, memo: r.data.memo })));
  const ccp = await page.evaluate(() => window.__shop.currentRecords('ccp').map((r) => ({ n: r.data.name, v: r.data.value, ok: r.data.ok })));
  check(3, '衛生チェック項目と大事な工程を設定し、記録できる', hygCount === 9 && hyg.some((x) => x.n === '手洗い' && x.res === 'ng' && x.memo.includes('補充')) && hyg.some((x) => x.res === 'ok') && ccp.length === 1 && ccp[0].ok === false,
    `項目数=${hygCount} 衛生=${JSON.stringify(hyg)} 工程=${JSON.stringify(ccp)}`);

  // ---------- 4. レシート写真・売上/仕入・月合計・CSV ----------
  await go('#receipt');
  await page.click('#newCost'); await page.setInputFiles('#t_photo', { name: 'r.png', mimeType: 'image/png', buffer: png(1600, 1200) }); await page.waitForSelector('#t_photos img');
  await page.fill('#t_amount', '3240'); await page.fill('#t_cp', '〇〇青果'); await save();
  await page.click('#newSale'); await page.fill('#t_amount', '10000'); await page.fill('#t_cp', '店頭'); await save();
  const sums = await page.$$eval('#monthSum b', (x) => x.map((e) => e.textContent));
  const photo = await page.evaluate(async () => { const r = window.__shop.currentRecords('txn').find((x) => x.data.kind === 'purchase'); return { ids: r.data.photoIds.length }; });
  const photoSize = await page.evaluate(() => new Promise((res) => { const rq = indexedDB.open('shop-tool-real'); rq.onsuccess = () => { const t = rq.result.transaction('photos').objectStore('photos').getAll(); t.onsuccess = () => res(t.result.map((p) => ({ w: p.width, h: p.height, bytes: p.blob.size }))); }; }));
  const month = await page.evaluate(() => new Date().toISOString().slice(0, 7));
  const dl = page.waitForEvent('download'); await page.click('#csvBtn'); const download = await dl;
  const csv = fs.readFileSync(await download.path(), 'utf8');
  const csvName = await page.evaluate(() => window.__names[window.__names.length - 1]);
  const csvHead = csv.replace(/^﻿/, '').split('\r\n')[0];
  const needCols = ['取引ID', '日付', '金額', '取引先', '科目', '借方科目', '借方金額', '貸方科目', '貸方金額', '消費税区分', '税率', '証憑ID', '版', '作成日時', '更新日時', '月次締め'];
  check(4, 'レシート写真・売上/仕入の記録・月の合計・CSV書き出し',
    sums[0] === '10,000円' && sums[1] === '3,240円' && sums[2] === '6,760円' && photo.ids === 1 && photoSize[0].w === 1280 && needCols.every((c) => csvHead.includes(c)) && csv.includes('〇〇青果') && csv.includes('仕入高') && csvName === `取引-${month}.csv`,
    `合計=${sums.join('/')} 写真=${JSON.stringify(photoSize)}(縮小済み) CSV見出し=${csvHead.split(',').length}列 ファイル名=${csvName}`);

  // ---------- 5. 消せない・訂正は追記 ----------
  const before = await page.evaluate(() => window.__shop.S.records.length);
  const purchaseId = await page.evaluate(() => window.__shop.currentRecords('txn').find((x) => x.data.kind === 'purchase').entityId);
  await page.click(`[data-txn="${purchaseId}"]`); await page.click('#txnCorrect'); await page.fill('#t_amount', '3300'); await page.fill('#t_reason', '金額の打ち間違い'); await save();
  await page.click(`[data-txn="${purchaseId}"]`); await page.click('#txnVoid'); await page.waitForTimeout(250);
  const vs = await page.evaluate((id) => window.__shop.versionsOf(id).map((v) => ({ ver: v.version, amt: v.data.amount, void: v.data.void, reason: v.reason, at: v.createdAt, sup: !!v.supersedes })), purchaseId);
  const after = await page.evaluate(() => window.__shop.S.records.length);
  const delButtons = [];
  for (const r of ['#home', '#count', '#short', '#temp', '#hyg', '#receipt', '#settings', '#backup']) { await go(r); delButtons.push(...await page.$$eval('button, a', (xs) => xs.filter((x) => x.offsetParent && (/削除|消去/.test(x.textContent) || (/消す/.test(x.textContent) && !/取り消す/.test(x.textContent)))).map((x) => x.textContent))); }
  check(5, '保存済みの記録は消せず、訂正・取り消しは追記で残る(前・後・日時)',
    vs.length === 3 && vs[0].amt === 3240 && vs[1].amt === 3300 && vs[1].reason.includes('打ち間違い') && vs[2].void === true && vs.every((v) => v.at) && vs.slice(1).every((v) => v.sup) && after === before + 2 && delButtons.length === 0,
    `版=${JSON.stringify(vs.map((v) => [v.ver, v.amt, v.void, v.reason]))} 記録数 ${before}→${after} 削除ボタン=${delButtons.length}`);

  // ---------- 6. バックアップと復元(データと写真) ----------
  await go('#backup'); const bdl = page.waitForEvent('download'); await page.click('#exportBtn'); const bfile = await bdl;
  const backupText = fs.readFileSync(await bfile.path(), 'utf8');
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } }); const p2 = await ctx2.newPage();
  p2.on('dialog', (d) => d.accept());
  await p2.goto(base + '#backup'); await p2.waitForSelector('#restoreFile');
  const emptyBefore = await p2.evaluate(() => window.__shop.S.records.length);
  await p2.setInputFiles('#restoreFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backupText) }); await p2.waitForTimeout(800);
  const restored = await p2.evaluate(() => ({ recs: window.__shop.S.records.length, masters: window.__shop.S.masters.length }));
  const orig = await page.evaluate(() => ({ recs: window.__shop.S.records.length, masters: window.__shop.S.masters.length }));
  await p2.evaluate(() => { location.hash = '#receipt'; }); await p2.waitForTimeout(400);
  const imgOk = await p2.$$eval('img.thumb', (xs) => xs.length > 0 && xs.every((i) => i.complete && i.naturalWidth > 0)).catch(() => false);
  check(6, 'バックアップの書き出しと復元で、データと写真が戻る', emptyBefore === 0 && restored.recs === orig.recs && restored.masters === orig.masters && imgOk,
    `復元前=${emptyBefore} 復元後=${JSON.stringify(restored)} 元=${JSON.stringify(orig)} 写真表示=${imgOk}`);
  await ctx2.close();

  // ---------- 7. デモは本番と混ざらない ----------
  await go('#home'); await page.click('#modeBtn'); await page.waitForSelector('#demoBar:not(.hidden)');
  const demo = await page.evaluate(() => ({ mode: window.__shop.mode(), items: window.__shop.S.masters.filter((m) => m.type === 'item').map((m) => m.name).sort() }));
  await page.click('#modeBtn'); await page.waitForTimeout(400);
  const real = await page.evaluate(() => ({ mode: window.__shop.mode(), items: window.__shop.S.masters.filter((m) => m.type === 'item').map((m) => m.name).sort(), recs: window.__shop.S.records.length }));
  const demoBarHidden = await page.$eval('#demoBar', (e) => e.classList.contains('hidden'));
  check(7, 'サンプル入りデモが、本番のデータと混ざらない', demo.mode === 'demo' && demo.items.includes('鶏もも肉') && real.mode === 'real' && !real.items.includes('鶏もも肉') && real.items.join() === ['玉ねぎ', '卵'].sort().join() && real.recs === orig.recs && demoBarHidden,
    `デモの品目=${demo.items.join('・')} 本番の品目=${real.items.join('・')}`);

  // ---------- 8. スマホの幅で崩れない・片手で押せる ----------
  const layout = [];
  for (const r of ['#home', '#count', '#short', '#temp', '#hyg', '#receipt', '#settings', '#backup', '#startup', '#about']) {
    await go(r);
    layout.push(await page.evaluate((r) => ({ r, over: document.documentElement.scrollWidth > window.innerWidth, small: [...document.querySelectorAll('main button, main a.tile, main a.btn')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 40).length }), r));
  }
  await go('#home'); await page.screenshot({ path: path.join(process.env.SHOT_DIR || require('os').tmpdir(), 'shop-tool-home-390.png'), fullPage: true });
  check(8, 'スマホの幅(390px)で横にはみ出さず、押す所が十分に大きい(40px以上)', layout.every((x) => !x.over && x.small === 0), JSON.stringify(layout.filter((x) => x.over || x.small)));

  // ---------- 9. 大げさな表現がない・外へ通信しない ----------
  const banned = ['完全対応', '税理士不要', '税理士はいりません', '確定申告完了', '申告が完了', 'これだけで', '保証します', '絶対'];
  const texts = [];
  for (const r of ['#home', '#count', '#short', '#temp', '#hyg', '#receipt', '#settings', '#backup', '#startup', '#about']) { await go(r); texts.push(await page.evaluate(() => document.body.innerText)); }
  const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const hits = banned.filter((b) => texts.some((t) => t.includes(b)) || src.includes(b));
  const hasNotes = texts.join('\n').includes('業種別の手引書') && texts.join('\n').includes('税務署や税理士に相談');
  check(9, 'HACCP・税務について大げさな表現がなく、注意書きがある/外へ通信しない', hits.length === 0 && hasNotes && external.length === 0 && errors.length === 0,
    `禁止語=${JSON.stringify(hits)} 注意書き=${hasNotes} 外への通信=${external.length} エラー=${JSON.stringify(errors)}`);

  await browser.close(); server.close();
  const ng = results.filter((r) => !r.ok);
  console.log(`\n${results.length}項目中 ${results.length - ng.length}項目 合格`);
  process.exit(ng.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
