'use strict';
// 重い処理（復号・縮小・base64）を「区切りながら」進めるための道具。
// UXP のパネルは JS が走っている間、ドラッグもホイールもキーも受け付けない（写真 1 枚の復号で約 0.8 秒固まっていた）。
// そこで重い処理を generator（function*）で書き、ところどころで yield しておく。
// - runSync: 区切りを無視して最後まで走らせる（テスト・小さな画像用。前と同じ結果）
// - runAsync: 約 12 ミリ秒走ったら pause() を待ってから続ける（その間に画面の操作が通る）

function runSync(gen) {
  for (;;) {
    const r = gen.next();
    if (r.done) return r.value;
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function runAsync(gen, pause = tick, sliceMs = 12) {
  let t = Date.now();
  for (;;) {
    const r = gen.next();
    if (r.done) return r.value;
    if (Date.now() - t >= sliceMs) {
      await pause();
      t = Date.now();
    }
  }
}

module.exports = { runSync, runAsync, tick };
