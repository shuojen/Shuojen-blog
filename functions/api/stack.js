// 首頁小遊戲「疊塔」的排行榜 API（Cloudflare Pages Functions，網址 /api/stack）。
// 需要在 Pages 專案綁一個 D1 資料庫，變數名稱 STACK_DB；資料表第一次使用時會自動建立。
// 沒綁資料庫時回 503，前端就不顯示排行榜，遊戲照玩。
//
//   GET                                      → { week, all, recent }
//   POST { action: 'start', drop }           → { id, seed }        伺服器出題（drop：放棄的那局 id，可省略）
//   POST { action: 'finish', game, log }     → 三個榜              重播整局，分數由這裡算
//   POST { action: 'name', game, name, url } → 三個榜 + rank       登記名字
//
// 分數不收前端報的數字，只收操作紀錄；擋得掉亂改分數，擋不掉寫程式代玩。
// 刪掉某人的紀錄：到 D1 的 Console 執行 DELETE FROM stack_games WHERE name = '名字';
import { replay } from '../../src/components/StackGame/core.js';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const MAX_OPEN = 30; // 同一個 IP 同時最多幾局「開了沒玩完」

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS stack_games (
    id TEXT PRIMARY KEY, seed INTEGER NOT NULL, created INTEGER NOT NULL, ip TEXT,
    ended INTEGER, score INTEGER, floors INTEGER, country TEXT, name TEXT, url TEXT
  )`,
  'CREATE INDEX IF NOT EXISTS stack_games_ended ON stack_games (ended)',
  'CREATE INDEX IF NOT EXISTS stack_games_name ON stack_games (name, score)',
];

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (error, status = 400) => json({ error }, status);

// 本週一 00:00（台灣時間）；1970/1/1 是星期四
function weekStart(now) {
  const day = Math.floor((now + 8 * HOUR) / DAY);
  return (day - ((day + 3) % 7)) * DAY - 8 * HOUR;
}

// 每個名字只列最高的一局（SQLite 在只有一個 MAX 時，其他欄位會取自那一列）；同分先達到的在前
const BEST = `SELECT name, url, floors, ended AS time, MAX(score) AS score FROM stack_games
  WHERE name IS NOT NULL AND ended >= ? GROUP BY name ORDER BY score DESC, time LIMIT 50`;

async function boards(db, now) {
  const [week, all, recent] = await db.batch([
    db.prepare(BEST).bind(weekStart(now)),
    db.prepare(BEST).bind(0),
    db.prepare('SELECT name, url, floors, country, ended AS time, score FROM stack_games WHERE ended IS NOT NULL ORDER BY ended DESC LIMIT 30'),
  ]);
  return { week: week.results, all: all.results, recent: recent.results };
}

async function start(db, request, body, now) {
  const ip = request.headers.get('CF-Connecting-IP') || '';
  // 順手清掉：放著沒玩完的（連同 IP）、30 天前沒登記名字的
  await db.prepare('DELETE FROM stack_games WHERE (ended IS NULL AND created < ?) OR (name IS NULL AND ended < ?)')
    .bind(now - 3 * HOUR, now - 30 * DAY).run();
  // 玩到一半按 Restart：刪掉放棄的那局，才不會累積到上限
  if (body.drop) await db.prepare('DELETE FROM stack_games WHERE id = ? AND ended IS NULL').bind(String(body.drop)).run();
  const open = await db.prepare('SELECT COUNT(*) AS n FROM stack_games WHERE ended IS NULL AND ip = ?').bind(ip).first('n');
  if (open >= MAX_OPEN) return fail('busy', 429);
  const id = crypto.randomUUID();
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  await db.prepare('INSERT INTO stack_games (id, seed, created, ip) VALUES (?, ?, ?, ?)').bind(id, seed, now, ip).run();
  return json({ id, seed });
}

async function finish(db, request, body, now) {
  const game = await db.prepare('SELECT seed, created FROM stack_games WHERE id = ? AND ended IS NULL').bind(String(body.game)).first();
  const result = game && replay(game.seed, body.log);
  // 遊戲裡過的時間不可能比實際時間長（留 3 秒誤差）
  if (!result || (result.frames / 60) * 1000 > now - game.created + 3000) return fail('game');
  // 玩完就把 IP 清掉，只留國家給「最近」用
  await db.prepare('UPDATE stack_games SET ended = ?, score = ?, floors = ?, country = ?, ip = NULL WHERE id = ? AND ended IS NULL')
    .bind(now, result.score, result.floors, request.headers.get('CF-IPCountry') || '', String(body.game)).run();
  return json(await boards(db, now));
}

async function register(db, body, now) {
  const name = String(body.name ?? '').normalize('NFKC').replace(/[\p{C}\s]+/gu, ' ').trim();
  if (!name || [...name].length > 12) return fail('name');
  let url = String(body.url ?? '').trim();
  if (url) {
    try {
      const parsed = new URL(url);
      if (!/^https?:$/.test(parsed.protocol) || url.length > 200) return fail('url');
      url = parsed.href;
    } catch {
      return fail('url');
    }
  }
  // 一局只能登記一次，而且要在玩完後一天內
  const saved = await db.prepare('UPDATE stack_games SET name = ?, url = ? WHERE id = ? AND name IS NULL AND score > 0 AND ended > ?')
    .bind(name, url || null, String(body.game), now - DAY).run();
  if (!saved.meta.changes) return fail('game');
  const since = weekStart(now);
  const rank = await db.prepare(`SELECT COUNT(*) + 1 AS n FROM (SELECT MAX(score) AS best FROM stack_games WHERE name IS NOT NULL AND name <> ?1 AND ended >= ?2 GROUP BY name)
    WHERE best >= (SELECT MAX(score) FROM stack_games WHERE name = ?1 AND ended >= ?2)`).bind(name, since).first('n');
  return json({ ...(await boards(db, now)), rank });
}

async function handle(db, request) {
  const now = Date.now();
  if (request.method === 'GET') return json(await boards(db, now));
  if (request.method !== 'POST') return fail('method', 405);
  // 只收 JSON：別的網站的表單送不過來
  if (!(request.headers.get('Content-Type') || '').startsWith('application/json')) return fail('type', 415);
  const text = await request.text();
  if (text.length > 24000) return fail('size', 413);
  let body;
  try { body = JSON.parse(text); } catch { return fail('json'); }
  if (body?.action === 'start') return start(db, request, body, now);
  if (body?.action === 'finish') return finish(db, request, body, now);
  if (body?.action === 'name') return register(db, body, now);
  return fail('action');
}

export async function onRequest({ request, env }) {
  const db = env.STACK_DB;
  if (!db) return fail('no-database', 503);
  try {
    // clone：第一次用時資料表還沒建，建好再重跑一次
    return await handle(db, request.clone());
  } catch (err) {
    if (!/no such table/.test(String(err))) {
      console.error(err);
      return fail('server', 500);
    }
    await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    return handle(db, request);
  }
}
