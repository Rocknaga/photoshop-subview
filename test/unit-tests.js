'use strict';
// 表示の幾何の単体テスト
const assert = require('assert');
const V = require('../lib/view');

let pass = 0, fail = 0;
async function test(name, fn) {
  try { await fn(); pass++; console.log('  ok', name); }
  catch (e) { fail++; console.log('  NG', name, '\n    ', e.message); }
}

(async () => {
  // ---- サムネイルを覚えておく（lib/thumbcache.js）
  const { ThumbCache } = require('../lib/thumbcache');
  const fakeStore = (cap = Infinity) => {
    const m = new Map();
    return {
      m,
      get: (k) => (m.has(k) ? m.get(k) : null),
      set: (k, v) => { if (v.length > cap) return false; m.set(k, v); return true; }, // 入りきらないと false（main.js の store と同じ）
    };
  };
  const u = (n, c = 'a') => 'data:image/jpeg;base64,' + c.repeat(n);

  await test('サムネイル: 覚えて、開き直しても（別の ThumbCache でも）読める', () => {
    const st = fakeStore();
    const a = new ThumbCache(st);
    assert.strictEqual(a.get('f:1'), null);
    assert.ok(a.put('f:1', { url: u(10), w: 112, h: 80 }));
    a.flush();
    const b = new ThumbCache(st);
    assert.deepStrictEqual(b.get('f:1'), { url: u(10), w: 112, h: 80 });
    assert.strictEqual(b.get(null), null, '鍵が無いもの（キャンバス）は覚えない');
  });

  await test('サムネイル: 1 枚が大きすぎるものは覚えない。枚数と全体の大きさを超えたら古いものから捨てる', () => {
    const c = new ThumbCache(fakeStore(), { maxEntries: 3, maxChars: 1000, maxEach: 400 });
    assert.strictEqual(c.put('big', { url: u(500), w: 1, h: 1 }), false);
    for (const k of ['a', 'b', 'c', 'd']) c.put(k, { url: u(50), w: 1, h: 1 });
    assert.strictEqual(c.get('a'), null, '4 枚目で 1 枚目が消える');
    assert.ok(c.get('d'));
    c.put('b', { url: u(50, 'b'), w: 1, h: 1 }); // 入れ直すと新しい側へ
    c.put('e', { url: u(300), w: 1, h: 1 });
    c.put('f', { url: u(300), w: 1, h: 1 });
    assert.ok(c.size() <= 1000, `全体 ${c.size()}`);
    assert.strictEqual(c.get('c'), null, '古い c が先に消える');
  });

  await test('サムネイル: 並びから外したものは keep で捨てる。保存しきれないときは古い半分を捨てて入れる', () => {
    const st = fakeStore();
    const c = new ThumbCache(st);
    c.put('f:1', { url: u(10), w: 1, h: 1 });
    c.put('f:2', { url: u(10), w: 1, h: 1 });
    c.keep(['f:2', null]);
    assert.strictEqual(c.get('f:1'), null);
    assert.ok(c.get('f:2'));
    const small = fakeStore(800); // localStorage が残り少ない
    const d = new ThumbCache(small);
    for (let i = 0; i < 6; i++) d.put('k' + i, { url: u(200), w: 1, h: 1 });
    assert.ok(d.flush(), '捨てれば入る');
    const back = new ThumbCache(small);
    assert.ok(back.get('k5'), '新しいものは残る');
    assert.strictEqual(back.get('k0'), null, '古いものから捨てる');
  });

  await test('サムネイル: 壊れた保存内容でも落ちず、空から始める', () => {
    const st = fakeStore();
    st.set('subview.thumbs.v1', '{壊れている');
    const c = new ThumbCache(st);
    assert.strictEqual(c.get('x'), null);
    st.set('subview.thumbs.v1', JSON.stringify([['ok', { url: u(5), w: 1, h: 1 }], ['bad', null], [1, {}]]));
    const d = new ThumbCache(st);
    assert.ok(d.get('ok'));
    assert.strictEqual(d.get('bad'), null);
  });

  const W = 1000, H = 500, vw = 300, vh = 400;

  await test('全体表示は余白 8px を残して窓に収まる', () => {
    const L = V.layout({ ppo: null }, W, H, vw, vh);
    assert.ok(Math.abs(L.width - 284) < 0.01);
    assert.ok(Math.abs(L.left - 8) < 0.01);
  });

  await test('カーソル位置を動かさずに拡大する', () => {
    const v0 = { ppo: null, cx: 0.5, cy: 0.5 };
    const px = 200, py = 210;
    const f0 = V.pointToFraction(v0, W, H, vw, vh, px, py);
    const v1 = V.zoomAt(v0, W, H, vw, vh, 1, px, py);
    const f1 = V.pointToFraction(v1, W, H, vw, vh, px, py);
    assert.ok(Math.abs(f0[0] - f1[0]) < 1e-9 && Math.abs(f0[1] - f1[1]) < 1e-9);
  });

  await test('段階縮小で全体より小さくなったら全体表示に戻る', () => {
    let v = { ppo: 1, cx: 0.5, cy: 0.5 };
    for (let i = 0; i < 20; i++) v = V.stepZoom(v, W, H, vw, vh, -1);
    assert.strictEqual(v.ppo, null);
    v = V.stepZoom(v, W, H, vw, vh, 1);
    assert.ok(v.ppo > V.fitScale(W, H, vw, vh));
  });

  await test('移動しても画像が窓から消えない（48px は残る）', () => {
    let v = { ppo: 1, cx: 0.5, cy: 0.5 };
    v = V.pan(v, W, H, vw, vh, -100000, 100000);
    const L = V.layout(v, W, H, vw, vh);
    assert.ok(L.left + L.width >= 48 - 0.01, '右端が残る');
    assert.ok(L.top <= vh - 48 + 0.01, '上端が残る');
  });

  await test('画像の外は null', () => {
    assert.strictEqual(V.pointToFraction({ ppo: null }, W, H, vw, vh, 2, 2), null);
  });

  console.log(`\nunit: ${pass} ok / ${fail} NG`);
  process.exitCode = fail ? 1 : 0;
})();
