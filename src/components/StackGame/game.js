// 疊塔的畫面、音效與操作（canvas，不經過 React）。規則在 core.js。
import { START, createState, drop, offsetOf } from './core';

const W = 160;
const H = 240;
const BLOCK = 10;
const STEP = 1000 / 60;
const BEST_KEY = 'stack_game_best';

// 3×5 像素字，每列用 3 個位元表示
const FONT = {
  0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7], 3: [7, 1, 7, 1, 7], 4: [5, 5, 7, 1, 1],
  5: [7, 4, 7, 1, 7], 6: [7, 4, 7, 5, 7], 7: [7, 1, 1, 1, 1], 8: [7, 5, 7, 5, 7], 9: [7, 5, 7, 1, 7],
  F: [7, 4, 7, 4, 4], H: [5, 5, 7, 5, 5], I: [7, 2, 2, 2, 7], x: [0, 5, 2, 5, 0],
};
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16]; // 連擊音階（半音）

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ getSeed: () => Promise<number>, onMode: (mode: string) => void, onOver: (r: object) => void }} hooks
 */
export function createGame(canvas, { getSeed, onMode, onOver }) {
  const g = canvas.getContext('2d');
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const abort = new AbortController();
  const listen = (type, fn) => canvas.addEventListener(type, fn, { signal: abort.signal });

  let mode = 'demo'; // demo 電腦示範 | wait 等伺服器給題目 | play | over
  let s, blocks, cuts, ring, cam, log, aim;
  let best = 0;
  let overAt = 0;
  let acc = 0; // 還沒換算成步數的時間（毫秒）
  try { best = Number(window.localStorage.getItem(BEST_KEY)) || 0; } catch { /* 讀不到就從 0 開始 */ }

  // --- 音效 ---
  let audio = null;
  let sound = false;
  const beep = (from, length, to = from, delay = 0, volume = 0.06) => {
    if (!sound || !audio || mode === 'demo') return;
    const t = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + length);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + length + 0.02);
  };

  // --- 流程 ---
  const setMode = (next) => {
    mode = next;
    canvas.style.touchAction = next === 'play' ? 'none' : ''; // 沒在玩時手指可以正常捲動頁面
    onMode(next);
  };
  const reset = (seed) => {
    s = createState(seed);
    blocks = [{ x: 0, w: START }];
    cuts = [];
    ring = null;
    cam = 0;
    log = [];
  };
  // 電腦示範：找最準的時間點，再加一點手誤
  const think = () => {
    const c = { ...s };
    let closest = Infinity;
    for (c.frame = 12; c.frame < 160; c.frame++) {
      const d = Math.abs(offsetOf(c));
      if (d < closest) { closest = d; aim = c.frame; }
    }
    if (Math.random() < 0.45) aim += Math.random() < 0.5 ? -3 : 4;
  };
  const demo = () => {
    setMode('demo');
    reset(Math.floor(Math.random() * 4294967296));
    think();
  };
  const start = async () => {
    setMode('wait');
    const seed = await getSeed();
    if (abort.signal.aborted) return;
    reset(seed);
    setMode('play');
  };
  const finish = () => {
    overAt = performance.now();
    const previous = best;
    if (s.score > best) {
      best = s.score;
      try { window.localStorage.setItem(BEST_KEY, String(best)); } catch { /* 存不了就只在這次有效 */ }
    }
    (s.score > previous ? [523, 659, 784, 1047] : [330, 262, 196]).forEach((f, i) => beep(f, 0.14, f, i * 0.11));
    setMode('over');
    onOver({ score: s.score, floors: s.floors, previous, log: log.join('.') });
  };
  const place = () => {
    // 以玩家看到的位置為準：畫面已經走到下一步的後半，就算下一步
    if (shown >= 0.5) { s.frame++; acc -= STEP; }
    shown = 0;
    log.push(s.frame.toString(36));
    const y = blocks.length * BLOCK;
    const e = drop(s);
    if (e.cut) cuts.push({ ...e.cut, y, vy: 0, vx: e.off > 0 ? 40 : -40 });
    if (s.over) {
      if (mode === 'play') finish(); else demo();
      return;
    }
    blocks.push({ x: s.x, w: s.w });
    if (e.perfect) {
      ring = { x: s.x, w: s.w, y, t: 0 };
      const f = 440 * 2 ** (SCALE[Math.min(s.combo, 10) - 1] / 12);
      beep(f, 0.16);
      beep(f * 2, 0.12, f * 2, 0.05, 0.03);
    } else {
      beep(180, 0.07, 90);
    }
    if (e.bonus) [784, 988, 1175].forEach((f, i) => beep(f, 0.1, f, 0.1 + i * 0.07));
    if (mode === 'demo') think();
  };

  // --- 操作：遊戲中按下就放；其他時候用 click 開始，手指捲過去不會誤觸 ---
  const begin = () => {
    if (mode === 'demo' || (mode === 'over' && performance.now() - overAt > 500)) start();
  };
  let consumed = false;
  listen('pointerdown', (e) => {
    if (e.button) return;
    consumed = mode === 'play';
    if (consumed) { e.preventDefault(); place(); }
  });
  listen('click', () => { if (!consumed) begin(); consumed = false; });
  listen('contextmenu', (e) => { if (mode === 'play') e.preventDefault(); });
  // 只有遊戲畫面被選取時才接鍵盤，不搶整頁的空白鍵
  listen('keydown', (e) => {
    if (e.code !== 'Space' && e.code !== 'Enter') return;
    e.preventDefault();
    if (e.repeat) return;
    if (mode === 'play') place(); else begin();
  });

  // --- 畫面 ---
  // 顏色寫在 styles.module.css（日夜各一組），切換日夜模式時重讀一次
  let BG, INK, FADE;
  const readColors = () => {
    const css = window.getComputedStyle(canvas);
    BG = css.backgroundColor;
    INK = css.color;
    const from = INK.match(/[\d.]+/g).map(Number);
    const to = BG.match(/[\d.]+/g).map(Number);
    // 「完美」外框線：從方塊的顏色分四段淡到底色
    FADE = [0.1, 0.3, 0.55, 0.77].map((k) => `rgb(${[0, 1, 2].map((i) => Math.round(from[i] + (to[i] - from[i]) * k)).join(', ')})`);
  };
  // 座標一律用 160×240 的格子，畫的時候才換成螢幕的實際像素，移動才會細緻
  let scale = 1; // 一格等於幾個實際像素
  let shown = 0; // 畫面比規則多走了幾分之幾步（0～1），補上更新率跟 60 對不齊的落差
  let view = 0; // 這一格畫面的鏡頭高度
  const snap = (v) => Math.round(v * scale) / scale;
  const rect = (color, x, y, w, h) => {
    const left = Math.round(x * scale);
    const top = Math.round(y * scale);
    g.fillStyle = color;
    g.fillRect(left, top, Math.max(1, Math.round((x + w) * scale) - left), Math.max(1, Math.round((y + h) * scale) - top));
  };
  const widthOf = (text, k) => (String(text).length * 4 - 1) * k;
  const write = (text, x, y, k) => {
    [...String(text)].forEach((ch, i) => FONT[ch]?.forEach((bits, row) => {
      for (let c = 0; c < 3; c++) if (bits & (4 >> c)) rect(INK, x + (i * 4 + c) * k, y + row * k, k, k);
    }));
  };
  const center = (text, y, k) => write(text, Math.round((W - widthOf(text, k)) / 2), y, k);
  const toX = (v) => W / 2 + (v - START / 2) / 100;
  const toY = (v) => H - 40 - v + view;
  const block = (x, y, w) => rect(INK, snap(toX(x)), toY(y), snap(w / 100), BLOCK - 1);
  const target = () => Math.max(0, blocks.length * BLOCK - 90);
  const draw = () => {
    view = snap(cam + (target() - cam) * 0.12 * shown);
    rect(BG, 0, 0, W, H);
    rect(INK, 0, toY(-BLOCK), W, 1);
    for (let n = Math.max(0, Math.floor((cam - 50) / BLOCK)); n < blocks.length; n++) block(blocks[n].x, n * BLOCK, blocks[n].w);
    for (const c of cuts) block(c.x + c.vx * shown, c.y - (c.vy + 0.22) * shown, c.w);
    if (mode === 'demo' || mode === 'play') block(s.x + offsetOf({ ...s, frame: s.frame + shown }), blocks.length * BLOCK, s.w);
    if (ring) {
      // 完美：外圍一圈細線，往外擴一點就淡掉
      const d = calm ? 3 : 2 + Math.floor(ring.t / 3);
      const color = FADE[ring.t >> 2];
      const left = snap(toX(ring.x)) - d;
      const top = toY(ring.y) - d;
      const w = snap(ring.w / 100) + d * 2;
      const h = BLOCK - 1 + d * 2;
      rect(color, left, top, w, 1);
      rect(color, left, top + h - 1, w, 1);
      rect(color, left, top, 1, h);
      rect(color, left + w - 1, top, 1, h);
    }
    write(`HI ${mode === 'play' ? Math.max(best, s.score) : best}`, 5, 5, 1);
    write(`${s.floors}F`, W - 5 - widthOf(`${s.floors}F`, 1), 5, 1);
    center(s.score, 12, 4);
    if (s.combo > 1) center(`x${s.combo}`, 38, 2);
  };
  const tick = () => {
    if (mode === 'demo' || mode === 'play') s.frame++;
    if (mode === 'demo' && s.frame >= aim) place();
    cam += (target() - cam) * 0.12;
    if (ring && ++ring.t >= 14) ring = null;
    for (const c of cuts) { c.vy += 0.22; c.y -= c.vy; c.x += c.vx; }
    cuts = cuts.filter((c) => c.y > cam - 60);
  };

  // 捲出畫面或切到別的分頁就完全停下來，不耗電
  let raf = 0;
  let last = 0;
  let visible = false;
  const loop = (now) => {
    raf = requestAnimationFrame(loop);
    acc += Math.min(now - last, 100);
    last = now;
    const still = calm && mode === 'demo';
    for (; acc >= STEP; acc -= STEP) if (!still) tick();
    shown = still ? 0 : Math.max(0, acc / STEP);
    draw();
  };
  const run = () => {
    cancelAnimationFrame(raf);
    if (visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(loop); }
  };
  const observer = new IntersectionObserver(([e]) => { visible = e.isIntersecting; run(); });
  observer.observe(canvas);
  const resizer = new ResizeObserver(() => {
    const width = Math.round(canvas.clientWidth * Math.min(window.devicePixelRatio || 1, 3));
    if (!width || width === canvas.width) return;
    scale = width / W;
    canvas.width = width;
    canvas.height = Math.round(H * scale);
    draw(); // 改大小會清空畫布，馬上補畫
  });
  resizer.observe(canvas);
  document.addEventListener('visibilitychange', run, { signal: abort.signal });

  const theme = new MutationObserver(() => { readColors(); draw(); });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  readColors();
  demo();
  draw();

  return {
    // 隨時重來一局；焦點還給遊戲畫面，接著按空白鍵才是放方塊
    restart() {
      if (mode === 'wait') return;
      canvas.focus({ preventScroll: true });
      start();
    },
    setSound(on) {
      sound = on;
      if (!on) return;
      try {
        audio ??= new (window.AudioContext || window.webkitAudioContext)();
        audio.resume();
      } catch { sound = false; }
    },
    destroy() {
      abort.abort();
      observer.disconnect();
      resizer.disconnect();
      theme.disconnect();
      cancelAnimationFrame(raf);
      audio?.close();
    },
  };
}
