import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createGame } from './game';
import styles from './styles.module.css';

// 首頁小遊戲「疊塔」。用法：<StackGame />
// 排行榜 API 在 functions/api/stack.js（Cloudflare Pages Functions + D1）；
// API 沒回應時（例如本機 npm start）排行榜不顯示，遊戲照玩。
const API = '/api/stack';
const PROFILE_KEY = 'guestbook_guest_profile'; // 跟留言板共用，填過一次就自動帶入
const TICKET_TTL = 30 * 60 * 1000;

const TABS = [['week', '本週'], ['all', '歷史'], ['recent', '最近']];
const ERRORS = {
  name: '稱呼要 1 到 12 個字',
  url: '網址要 http:// 或 https:// 開頭',
  game: '這局無法登記，再玩一局試試',
};

async function call(body) {
  const res = await fetch(API, body && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw Object.assign(new Error(`HTTP ${res.status}`), { code: data?.error });
  return data;
}

function readProfile() {
  try {
    const p = JSON.parse(window.localStorage.getItem(PROFILE_KEY)) || {};
    return { name: String(p.name || '').slice(0, 12), url: String(p.website || '') };
  } catch {
    return { name: '', url: '' };
  }
}

// 國旗＋國名，例如「🇹🇼 台灣」（Windows 沒有國旗字型，會顯示成 TW）
function countryOf(code) {
  if (!/^[A-Z]{2}$/.test(code || '') || code === 'XX') return '某個地方';
  const flag = String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0)));
  try {
    return `${flag} ${new Intl.DisplayNames(['zh-Hant-TW'], { type: 'region' }).of(code) || code}`;
  } catch {
    return `${flag} ${code}`;
  }
}

// 今天的只寫時間，更早的只寫日期
function timeOf(ms) {
  const t = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return t.toDateString() === new Date().toDateString()
    ? `${pad(t.getHours())}:${pad(t.getMinutes())}`
    : `${pad(t.getMonth() + 1)}/${pad(t.getDate())}`;
}

export default function StackGame() {
  const canvasRef = useRef(null);
  const gameRef = useRef(null);
  const ticketRef = useRef(null); // 這一局的 { id, seed }，沒連上就是 null
  const nextRef = useRef(null); // 先要好的下一局
  const boardsRef = useRef(null);

  const [mode, setMode] = useState('demo');
  const [result, setResult] = useState(null);
  const [sound, setSound] = useState(false);
  const [boards, setBoards] = useState(null);
  const [offline, setOffline] = useState(false); // 排行榜連不上：電腦版不留右邊的位置
  const [wide, setWide] = useState(false); // 電腦版：排行榜在遊戲右邊，預設展開
  const [tab, setTab] = useState('week');
  const [pending, setPending] = useState(null); // 還沒登記的最好一局
  const [form, setForm] = useState({ name: '', url: '' });
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState('');
  const [me, setMe] = useState(''); // 自己登記的稱呼，榜上用粗體標出來

  const showBoards = useCallback((data) => {
    boardsRef.current = data;
    setBoards(data);
  }, []);

  useEffect(() => {
    let alive = true;
    const requestTicket = (drop) => {
      if (!boardsRef.current) return Promise.resolve(null);
      return call({ action: 'start', drop }).then((t) => ({ ...t, at: Date.now() })).catch(() => null);
    };

    const game = createGame(canvasRef.current, {
      onMode: (m) => alive && setMode(m),
      // 題目（seed）由伺服器出；1.5 秒內要不到就自己出題，照玩但不能登記
      async getSeed() {
        const dropped = ticketRef.current?.id; // 玩到一半重來：請伺服器刪掉放棄的那局
        ticketRef.current = null;
        let ticket = nextRef.current && (await Promise.race([nextRef.current, new Promise((r) => { setTimeout(r, 1500, null); })]));
        nextRef.current = null;
        if (!ticket || Date.now() - ticket.at > TICKET_TTL) {
          ticket = await Promise.race([requestTicket(dropped), new Promise((r) => { setTimeout(r, 1500, null); })]);
        }
        ticketRef.current = ticket;
        return ticket ? ticket.seed : Math.floor(Math.random() * 4294967296);
      },
      onOver(r) {
        if (!alive) return;
        const ticket = ticketRef.current;
        ticketRef.current = null;
        const rival = (boardsRef.current?.week || []).filter((x) => x.score > r.score).pop();
        setResult({ ...r, rival });
        setMessage('');
        if (!ticket) return;
        nextRef.current = requestTicket();
        const saved = call({ action: 'finish', game: ticket.id, log: r.log });
        saved.then((data) => alive && showBoards(data)).catch(() => {});
        if (r.score > 0) {
          setPending((old) => (old && old.score >= r.score ? old : { id: ticket.id, score: r.score, saved }));
        }
      },
    });
    gameRef.current = game;
    const profile = readProfile();
    setForm(profile);
    setMe(profile.name);

    // 捲到附近才去拿排行榜
    const observer = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      observer.disconnect();
      call().then((data) => {
        if (!alive) return;
        showBoards(data);
        if (!data.week.length && data.all.length) setTab('all');
      }).catch(() => alive && setOffline(true));
    }, { rootMargin: '300px' });
    observer.observe(canvasRef.current);

    return () => {
      alive = false;
      observer.disconnect();
      game.destroy();
    };
  }, [showBoards]);

  useEffect(() => {
    const query = window.matchMedia('(min-width: 900px)'); // 跟 styles.module.css 的斷點一致
    const update = () => setWide(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  const toggleSound = () => {
    gameRef.current?.setSound(!sound);
    setSound(!sound);
  };

  const submit = async (e) => {
    e.preventDefault();
    const name = form.name.replace(/\s+/g, ' ').trim();
    const url = form.url.trim();
    if (!name) { setMessage(ERRORS.name); return; }
    setSending(true);
    setMessage('');
    try {
      await pending.saved;
      const data = await call({ action: 'name', game: pending.id, name, url });
      try {
        window.localStorage.setItem(PROFILE_KEY, JSON.stringify({ name, website: url }));
      } catch { /* 存不了就算了，下次重填 */ }
      setMe(name);
      showBoards(data);
      setPending(null);
      setTab('week');
      setMessage(`已登記，你目前是本週第 ${data.rank} 名`);
    } catch (err) {
      setMessage(ERRORS[err.code] || '登記失敗，稍後再試');
    } finally {
      setSending(false);
    }
  };

  const rows = boards?.[tab] || [];
  const gap = result && result.previous - result.score;

  return (
    <section className={offline ? styles.wrap : `${styles.wrap} ${styles.split}`} aria-label="小遊戲：疊塔">
      <div>
        <div className={styles.bar}>
          <button type="button" className={styles.icon} onClick={() => gameRef.current?.restart()} aria-label="重來一局" title="重來一局">
            {/* Lucide 的 rotate-ccw */}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </button>
          <button type="button" className={styles.icon} onClick={toggleSound} aria-label={sound ? '關閉音效' : '開啟音效'} title={sound ? '關閉音效' : '開啟音效'}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" />
              {sound
                ? <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
                : <path d="m16 9 6 6M22 9l-6 6" />}
            </svg>
          </button>
        </div>

        <div className={styles.screen}>
          <canvas
            ref={canvasRef}
            width={160}
            height={240}
            tabIndex={0}
            role="button"
            aria-label="疊塔遊戲，點一下或按空白鍵放下方塊"
          />
          {mode === 'over' && result && (
            <div className={styles.panel} role="status">
              <strong>{result.score.toLocaleString()} 分</strong>
              <p>疊了 {result.floors} 層</p>
              <p>{gap < 0 ? '個人新紀錄！' : gap === 0 ? '追平個人紀錄' : `再 ${gap} 分就追平個人紀錄`}</p>
              {result.rival && <p className={styles.rival}>再 {result.rival.score - result.score + 10} 分就超過 {result.rival.name}</p>}
              <p className={styles.go}>點一下再玩</p>
            </div>
          )}
        </div>
      </div>

      <div className={styles.side}>
        {boards && pending && mode !== 'play' && (
          <form className={styles.form} onSubmit={submit}>
            <div>你有一局 <b>{pending.score.toLocaleString()}</b> 分，要登記嗎？</div>
            <input
              type="text" maxLength={12} required autoComplete="nickname" placeholder="稱呼" aria-label="稱呼"
              value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <input
              type="url" maxLength={200} pattern="https?://.+" title={ERRORS.url} placeholder="網站（選填）" aria-label="網站（選填）"
              value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })}
            />
            <div className={styles.buttons}>
              <button type="submit" disabled={sending}>{sending ? '登記中…' : '登記'}</button>
              <button type="button" onClick={() => { setPending(null); setMessage(''); }}>略過</button>
            </div>
          </form>
        )}
        <p className={styles.message} role="status">{message}</p>

        {boards && (
          <details className={styles.board} open={wide}>
            <summary>排行榜</summary>
            <div className={styles.tabs}>
              {TABS.map(([key, label]) => (
                <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>
              ))}
            </div>
            <ol key={tab}>
              {rows.length === 0 && <li className={styles.empty}>{tab === 'week' ? '本週還沒有紀錄，來當第一個吧' : '還沒有紀錄'}</li>}
              {rows.map((r, i) => {
                const name = r.name || countryOf(r.country);
                return (
                  <li key={i} className={r.name && r.name.normalize('NFKC') === me.normalize('NFKC') ? styles.me : undefined}>
                    <span className={tab === 'recent' ? styles.time : styles.rank}>{tab === 'recent' ? timeOf(r.time) : i + 1}</span>
                    {r.url
                      ? <a className={styles.name} title={name} href={r.url} target="_blank" rel="noopener noreferrer nofollow ugc">{name}</a>
                      : <span className={styles.name} title={name}>{name}</span>}
                    <span className={styles.floors}>{r.floors} 層</span>
                    <span className={styles.score}>{r.score.toLocaleString()}</span>
                  </li>
                );
              })}
            </ol>
          </details>
        )}
      </div>
    </section>
  );
}
