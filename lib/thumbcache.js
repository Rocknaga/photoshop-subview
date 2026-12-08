'use strict';
// 並びのサムネイルを覚えておく（Photoshop を開き直すたびに全部の写真を読み直して作っていたのをやめる）。
// 中身は小さな画像の data URL。localStorage に 1 つの鍵でまとめて置く。
// - 鍵はファイルなら持ち続けの印（token）、棚なら置き場所と番号。写したキャンバスは覚えない
// - 1 枚が大きすぎるもの（PNG に落ちたときなど）は覚えない。全体の大きさと枚数にも上限があり、古いものから捨てる
// - 並びから外したものは keep() で捨てる
// 元のファイルが書き換わっても古い絵のまま出るが、その画像を開いて画素を読んだときに作り直す（main.js の makeThumb）

class ThumbCache {
  constructor(store, { key = 'subview.thumbs.v1', maxEntries = 400, maxChars = 2000000, maxEach = 60000 } = {}) {
    this.store = store;
    this.key = key;
    this.maxEntries = maxEntries;
    this.maxChars = maxChars;
    this.maxEach = maxEach;
    this.map = null; // 鍵 → {url, w, h}。入れた順（古い順）
    this.dirty = false;
  }

  load() {
    if (this.map) return this.map;
    this.map = new Map();
    try {
      const raw = JSON.parse(this.store.get(this.key) || '[]');
      if (Array.isArray(raw)) {
        for (const e of raw) {
          if (Array.isArray(e) && typeof e[0] === 'string' && e[1] && typeof e[1].url === 'string') this.map.set(e[0], e[1]);
        }
      }
    } catch (_) { /* 壊れていたら空から */ }
    return this.map;
  }

  get(k) {
    if (!k) return null;
    return this.load().get(k) || null;
  }

  // 覚えたら true。大きすぎて覚えないときは false
  put(k, { url, w, h }) {
    if (!k || typeof url !== 'string' || url.length > this.maxEach) return false;
    const m = this.load();
    m.delete(k); // いちばん新しい側へ
    m.set(k, { url, w, h });
    this.trim();
    this.dirty = true;
    return true;
  }

  delete(k) {
    if (this.load().delete(k)) this.dirty = true;
  }

  // 並びに残っているものだけを残す
  keep(keys) {
    const want = new Set(keys.filter(Boolean));
    const m = this.load();
    for (const k of [...m.keys()]) if (!want.has(k)) { m.delete(k); this.dirty = true; }
  }

  size() {
    let n = 0;
    for (const v of this.load().values()) n += v.url.length;
    return n;
  }

  trim(maxChars = this.maxChars) {
    const m = this.load();
    let total = this.size();
    for (const k of [...m.keys()]) {
      if (m.size <= this.maxEntries && total <= maxChars) break;
      total -= m.get(k).url.length;
      m.delete(k);
    }
  }

  // 保存する。入りきらなかったら（localStorage の容量）古い半分を捨ててもう一度
  flush() {
    if (!this.dirty || !this.map) return true;
    for (let tries = 0; tries < 3; tries++) {
      if (this.store.set(this.key, JSON.stringify([...this.map.entries()])) !== false) { this.dirty = false; return true; }
      this.trim(Math.floor(this.size() / 2));
    }
    return false;
  }
}

module.exports = { ThumbCache };
