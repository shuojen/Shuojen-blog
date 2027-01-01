// 疊塔的規則核心。瀏覽器（game.js）與排行榜後端（functions/api/stack.js）共用這一份：
// 全部用整數（1/100 像素）、每秒 60 步，同一個 seed 加同一份操作紀錄，重播結果一定相同。
// 改了這裡的速度、寬度或分數，部署當下還沒送出的那幾局會對不起來，其他沒影響。
export const START = 6400; // 第一塊的寬度
const REACH = 7600; // 方塊滑到離塔多遠才折返
const TOLERANCE = 200; // 差這麼多以內算完美
const GROW = 300; // 連續完美 3 次起，每次變寬多少

function createRandom(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function spawn(s) {
  s.frame = 0;
  s.dir = s.random() < 0.5 ? 1 : -1;
  s.speed = Math.min(110 + s.floors * 3, 270) + Math.floor(s.random() * 21);
}

export function createState(seed) {
  const s = { random: createRandom(seed), x: 0, w: START, floors: 0, score: 0, combo: 0, over: false };
  spawn(s);
  return s;
}

// 滑動中的方塊離「對齊」差多少（左負右正）
export function offsetOf(s) {
  const d = (s.frame * s.speed) % (4 * REACH);
  return s.dir * (d <= 2 * REACH ? d - REACH : 3 * REACH - d);
}

// 放下方塊，回傳這一下發生的事（給畫面與音效用）
export function drop(s) {
  const off = offsetOf(s);
  const size = Math.abs(off);
  let points = 10;
  let cut = null;
  const perfect = size <= TOLERANCE;
  if (perfect) {
    s.combo++;
    points += 10 * Math.min(s.combo, 10);
    if (s.combo >= 3 && s.w < START) {
      const grow = Math.min(GROW, START - s.w);
      s.x -= grow >> 1;
      s.w += grow;
    }
  } else {
    s.combo = 0;
    if (size >= s.w) {
      s.over = true;
      return { off, perfect, bonus: false, cut: { x: s.x + off, w: s.w } };
    }
    cut = off > 0 ? { x: s.x + s.w, w: size } : { x: s.x + off, w: size };
    s.w -= size;
    if (off > 0) s.x += off;
  }
  s.floors++;
  const bonus = s.floors % 10 === 0;
  s.score += points + (bonus ? 100 : 0);
  spawn(s);
  return { off, perfect, bonus, cut };
}

// 操作紀錄：每一塊等了幾步才放下（36 進位），用 . 分開。
// 紀錄不合法、或沒有玩到結束，回傳 null。
export function replay(seed, log) {
  if (typeof log !== 'string' || log.length > 20000 || !/^[0-9a-z]{1,5}(\.[0-9a-z]{1,5})*$/.test(log)) return null;
  const s = createState(seed);
  let frames = 0;
  for (const part of log.split('.')) {
    if (s.over) return null;
    s.frame = parseInt(part, 36);
    frames += s.frame;
    drop(s);
  }
  return s.over ? { score: s.score, floors: s.floors, frames } : null;
}
