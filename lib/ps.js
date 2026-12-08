'use strict';
// Photoshop との接点はこのファイルだけに置く。Node（テスト）では ps が null になり、各関数は使えない旨を投げる。
let ps = null;
try { ps = require('photoshop'); } catch (_) { ps = null; }

const available = () => !!ps;
const need = () => { if (!ps) throw new Error('Photoshop の外では使えません'); };

// 描画色を設定する。PS 23 以降は状態の変更に executeAsModal が要る。
async function setForeground([r, g, b]) {
  need();
  const { app, core } = ps;
  await core.executeAsModal(async () => {
    const c = new app.SolidColor();
    c.rgb.red = r; c.rgb.green = g; c.rgb.blue = b;
    app.foregroundColor = c;
  }, { commandName: 'サブビュー: 描画色を設定' });
}

function activeDocument() {
  if (!ps) return null;
  try { return ps.app.activeDocument || null; } catch (_) { return null; }
}

// いま開いている書類を画像として写す（表示されている全レイヤーの合成）。
// maxSide に収まる大きさで受け取るので、大きな書類でも軽い（縮めるのは Photoshop がする）。
// 返すのは受け取ったままの並び（raw。components が 3 なら RGB）。RGBA に直すのは呼ぶ側で、裏で区切りながら
// （Photoshop を待たせている間に JS で画素を回さない）。
// 読むだけなので、まず executeAsModal の外で読む（その間も描ける）。外では読めない版なら、それ以降は中で読む
let pixelsNeedModal = false;
async function captureDocument(docId, maxSide = 2048) {
  need();
  const { app, core, imaging } = ps;
  const grab = async () => {
    const doc = docId ? app.documents.find((d) => d.id === docId) : app.activeDocument;
    if (!doc) throw new Error('書類が開かれていません');
    const dw = Number(doc.width), dh = Number(doc.height);
    const opt = { documentID: doc.id, componentSize: 8, applyAlpha: true, colorSpace: 'RGB' };
    if (Math.max(dw, dh) > maxSide) opt.targetSize = dw >= dh ? { width: maxSide } : { height: maxSide };
    const got = await imaging.getPixels(opt);
    const id = got.imageData;
    try {
      const data = await id.getData({ chunky: true });
      const { width, height, components } = id;
      const raw = new Uint8Array(data.length); // 捨てた後も使えるように写しておく（まとめて写すだけなので速い）
      raw.set(data);
      return { id: doc.id, name: doc.title || doc.name || '書類', width, height, components, raw, fullWidth: dw, fullHeight: dh };
    } finally {
      id.dispose();
    }
  };
  if (!pixelsNeedModal) {
    try { return await grab(); } catch (_) { /* 中でもう一度 */ }
  }
  let result = null;
  await core.executeAsModal(async () => { result = await grab(); }, { commandName: 'サブビュー: キャンバスを写す' });
  pixelsNeedModal = true; // 外では失敗して中では読めた
  return result;
}

// RGB を JPEG の base64 にする（Photoshop の符号化を借りる。PNG より桁違いに小さい）。
async function encodeJpegBase64(rgb, width, height) {
  need();
  const { imaging } = ps;
  if (!imaging || !imaging.createImageDataFromBuffer || !imaging.encodeImageData) throw new Error('imaging API がありません');
  const id = await imaging.createImageDataFromBuffer(rgb, {
    width, height, components: 3, chunky: true, colorSpace: 'RGB', colorProfile: 'sRGB IEC61966-2.1',
  });
  try {
    const out = await imaging.encodeImageData({ imageData: id, base64: true });
    return typeof out === 'string' ? out : String(out);
  } finally {
    id.dispose();
  }
}

// 書類が変わったら呼ぶ（筆を置いた・取り消した・書類を切り替えた）。戻り値で解除。
function onDocumentChanged(cb) {
  if (!ps || !ps.action || !ps.action.addNotificationListener) return () => {};
  const events = ['historyStateChanged', 'select', 'open', 'close', 'make', 'delete'];
  const fn = (name) => { try { cb(name); } catch (_) { /* 握りつぶす */ } };
  ps.action.addNotificationListener(events, fn);
  return () => { try { ps.action.removeNotificationListener(events, fn); } catch (_) { /* 無視 */ } };
}

module.exports = { available, setForeground, activeDocument, captureDocument, encodeJpegBase64, onDocumentChanged };
