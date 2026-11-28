'use strict';
/* ======================= 小工具 ======================= */
const $ = id => document.getElementById(id);
const db = window.LedgerDB;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, t) => a + (b - a) * t;
const yuan = c => (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const yuan0 = c => (c / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
const splitY = c => { const [a, b] = yuan(c).split('.'); return `¥${a}<small>.${b}</small>`; };
const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const pad = n => String(n).padStart(2, '0');
const ymOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const ymShift = (ym, k) => { const [y, m] = ym.split('-').map(Number); return ymOf(new Date(y, m - 1 + k, 1)); };
const MONTHS = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
const monthName = ym => MONTHS[Number(ym.slice(5)) - 1];
const sameDay = (a, b) => a.toDateString() === b.toDateString();
function when(iso) {
  const d = new Date(iso), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
  const t = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return sameDay(d, now) ? `今天 ${t}` : sameDay(d, y) ? `昨天 ${t}` : `${d.getMonth() + 1}月${d.getDate()}日 ${t}`;
}
function dayLabel(d) {
  const now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
  const wk = '日一二三四五六'[d.getDay()];
  return sameDay(d, now) ? '今天' : sameDay(d, y) ? '昨天' : `${d.getMonth() + 1}月${d.getDate()}日　星期${wk}`;
}
const toCents = s => { const v = Number(s); return Number.isFinite(v) ? Math.round(v * 100) : NaN; };

/* ======================= 彈簧引擎 =======================
   參數與 SwiftUI .spring(response, dampingFraction) 同義 */
const SP = (r, d) => ({ k: (2 * Math.PI / r) ** 2, c: 4 * Math.PI * d / r });
const springs = new Set(); let raf = 0, last = 0, dirty = true;
class Spring {
  constructor(v, cfg = SP(.45, .86), eps = .05) { this.v = v; this.t = v; this.vel = 0; this.eps = eps; this.k = cfg.k; this.c = cfg.c; }
  to(t, cfg, vel) { if (cfg) { this.k = cfg.k; this.c = cfg.c; } if (vel != null) this.vel = vel; this.t = t; springs.add(this); kick(); return this; }
  set(v) { this.v = this.t = v; this.vel = 0; springs.delete(this); kick(); }
}
function kick() { dirty = true; if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } }
function tick() {
  const now = performance.now(), dt = clamp((now - last) / 1000, 0, 1 / 24); last = now;
  const n = Math.max(1, Math.ceil(dt * 480)), h = dt / n;
  for (let i = 0; i < n; i++) for (const s of springs) { const a = -s.k * (s.v - s.t) - s.c * s.vel; s.vel += a * h; s.v += s.vel * h; }
  for (const s of springs) if (Math.abs(s.v - s.t) < s.eps && Math.abs(s.vel) < s.eps * 10) { s.v = s.t; s.vel = 0; springs.delete(s); }
  render(); dirty = false;
  raf = (springs.size || dirty) ? requestAnimationFrame(tick) : 0;
}
const rubber = (x, d) => (1 - 1 / (x * .55 / d + 1)) * d;
const tracker = () => ({ s: [], push(t, y) { this.s.push({ t, y }); while (this.s.length > 2 && t - this.s[0].t > 90) this.s.shift(); },
  vel() { const a = this.s[0], b = this.s[this.s.length - 1]; if (!a || !b || b.t <= a.t || performance.now() - b.t > 60) return 0; return (b.y - a.y) / (b.t - a.t) * 1000; } });

/* ======================= 狀態 ======================= */
/* 卡片調色盤：資料庫只存鍵名。g 卡面漸層，s 單色（統計條、色塊），light 表示淺色卡、字用深色 */
const PALETTE = {
  green: { g: 'linear-gradient(155deg,#2A6B56,#123E32)', s: '#2A6B56' }, indigo: { g: 'linear-gradient(155deg,#34407E,#1B2250)', s: '#3A4689' },
  wine: { g: 'linear-gradient(155deg,#923241,#5A1A25)', s: '#923241' }, graphite: { g: 'linear-gradient(155deg,#5D6167,#34373C)', s: '#5D6167' },
  gold: { g: 'linear-gradient(155deg,#E6D4AC,#B4975F)', s: '#B4975F', light: true }, teal: { g: 'linear-gradient(155deg,#2B7483,#0F3F4C)', s: '#2B7483' },
  rust: { g: 'linear-gradient(155deg,#B4633C,#6E3219)', s: '#B4633C' }, plum: { g: 'linear-gradient(155deg,#6D4580,#3A2148)', s: '#6D4580' },
  olive: { g: 'linear-gradient(155deg,#6F7238,#3C3F1B)', s: '#6F7238' }, ink: { g: 'linear-gradient(155deg,#3A3A41,#121215)', s: '#2B2B30' },
};
/* 預設的五張卡：[名稱, 卡面水印字, 顏色]。名稱與顏色之後可以改，這裡只在資料庫沒給（或壞掉）時當後備 */
const DEFAULTS = { food: ['吃飯池', '飯', 'green'], ai: ['ai池', '智', 'indigo'], team: ['團建池', '聚', 'wine'], misc: ['雜項池', '雜', 'graphite'], save: ['存款池', '存', 'gold'] };
/* st.pools 是首頁上的卡；st.all 另外包含已刪除的卡（舊流水還要顯示它的名稱和顏色） */
const st = { pools: [], all: [], bal: {}, tags: [], ym: ymOf(new Date()), entries: [], cache: new Map(), ready: false, busy: false, newId: null };
const broken = s => !s || /^[?？�]+$/.test(s);                    // 被編碼弄壞、只剩問號
const P = id => st.all.find(p => p.id === id) || { id, name: '' };
const pname = id => { const n = P(id).name; return broken(n) ? DEFAULTS[id]?.[0] || '未命名' : n; };
const colorKey = id => PALETTE[P(id).color] ? P(id).color : DEFAULTS[id]?.[2] || 'graphite';
const grad = id => PALETTE[colorKey(id)].g, solid = id => PALETTE[colorKey(id)].s, isLight = id => !!PALETTE[colorKey(id)].light;
const glyphFor = (id, name) => DEFAULTS[id]?.[0] === name ? DEFAULTS[id][1] : ([...name][0] || '').toUpperCase();   // 改過名的卡用名稱第一個字
const live = id => st.pools.some(p => p.id === id);
const cleanTags = ts => ts.filter(t => !broken(t.name));
const nameHTML = s => esc(s).replace(/(&\w+;)|([A-Za-z0-9]+)/g, (m, ent, lat) => ent || `<span class="lt">${lat}</span>`);   // 英文數字用數字字體
const pnameHTML = id => nameHTML(pname(id));
const CN = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'], countCN = n => CN[n] ?? String(n);
const isCloud = db.mode === 'cloud';

/* ======================= 版面 ======================= */
const app = $('app'), scroller = $('scroller'), content = $('content'), head = $('head'), recent = $('recent'), detail = $('detail');
const W = () => app.clientWidth, H = () => app.clientHeight;
const DESK_MQ = matchMedia('(min-width: 900px) and (min-height: 560px)');
let isDesk = DESK_MQ.matches;
const selectedPool = () => (isDesk || mode === 'detail') && sel ? sel.p.id : null;
let TOP = 14, CARD_TOP = 106, DETAIL_TOP = 80, RECENT_TOP = 0, BOT = 12;
const STEP = 62, CARD_H = 216;
function metrics() {
  const pr = $('safeProbe');
  TOP = Math.max(pr.offsetHeight, 14); BOT = Math.max(parseFloat(getComputedStyle(pr).paddingBottom) || 0, 12);
  CARD_TOP = TOP + 92; DETAIL_TOP = TOP + 66;
  RECENT_TOP = cards.length ? CARD_TOP + (cards.length - 1) * STEP + CARD_H + 18 : CARD_TOP;
  head.style.top = (TOP + 14) + 'px'; for (const id of ['addBtn', 'toolPill', 'doneBtn']) $(id).style.top = (TOP + 14) + 'px'; $('offline').style.top = (TOP + 4) + 'px';
  recent.style.top = RECENT_TOP + 'px';
  if (!isDesk) {
    detail.style.top = (DETAIL_TOP + CARD_H + 14) + 'px';
    detail.style.maxHeight = (H() - (DETAIL_TOP + CARD_H + 14) - 150 - 8) + 'px';
  }
  content.style.height = (RECENT_TOP + recent.offsetHeight + 110 + BOT) + 'px';
}

/* ---------- 卡片 ---------- */
let cards = [], poolSig = null;
const sigOf = ps => ps.map(p => `${p.id}|${p.name}|${p.color}`).join('\n');
/* 卡片有增刪改時整批重建；原本就在的卡沿用舊位置再彈到新位置，新卡從下面浮上來 */
function buildCards() {
  const old = new Map(cards.map(c => [c.p.id, c])), selId = sel?.p.id, firstTime = poolSig === null;
  $('cards').innerHTML = '';
  cards = st.pools.map((p, i) => {
    const el = document.createElement('div'), act = document.createElement('div'), o = old.get(p.id);
    el.className = 'card' + (isLight(p.id) ? ' light' : ''); el.style.background = grad(p.id);
    el.innerHTML = `<i class="guil"></i><i class="sheen"></i><i class="shine"></i><div class="glyph">${nameHTML(glyphFor(p.id, pname(p.id)))}</div>
      <div class="row"><span class="n">${pnameHTML(p.id)}<span class="low">偏低</span></span><span class="a"></span></div>
      <div class="foot"><div class="track"><i></i></div><div class="meta"><span class="m1"></span><span class="m2"></span></div></div>`;
    act.className = 'card-act'; act.innerHTML = '<button data-act="edit">編輯</button><button data-act="del" class="del">刪除</button>';
    $('cards').append(el, act);
    el.addEventListener('pointerenter', e => { if (isDesk && e.pointerType === 'mouse') { const c = cards.find(x => x.el === el); c && c.hv.to(1); } });
    el.addEventListener('pointerleave', () => { const c = cards.find(x => x.el === el); c && c.hv.to(0); });
    return { el, act, actOn: false, p, i, shine: el.querySelector('.shine'), aEl: el.querySelector('.a'), bar: el.querySelector('.track i'), m1: el.querySelector('.m1'), m2: el.querySelector('.m2'),
      y: new Spring(o ? o.y.v : 0), x: new Spring(0, SP(.38, .78), .05), sx: new Spring(0, SP(.38, .86), .2), hv: new Spring(0, SP(.3, .8), .002), s: new Spring(1, undefined, .0005), press: new Spring(1, SP(.3, .62), .0002),
      rx: new Spring(0, SP(.35, .8), .01), ry: new Spring(0, SP(.35, .8), .01), num: new Spring(o ? o.num.v : st.bal[p.id] || 0, SP(.9, 1), .3), shown: null, key: '' };
  });
  poolSig = sigOf(st.pools); openCard = null;
  sel = selId ? cards.find(c => c.p.id === selId) || null : null;
  if (!sel && mode === 'detail') mode = 'stack';
  metrics();
  cards.forEach((c, i) => {
    const y = CARD_TOP + i * STEP;
    if (firstTime) c.y.set(y);
    else if (old.has(c.p.id)) c.y.to(y, SP(.42, .84));
    else { c.y.set(y + 90); c.s.set(.9); c.y.to(y, SP(.5, .72)); c.s.to(1, SP(.5, .7)); }
  });
  if (isDesk || !firstTime) layout();
}
function poolMonth(id) {
  let inn = 0, spent = 0, out = 0;
  for (const e of st.entries) for (const l of e.lines) if (l.pool_id === id) {
    if (l.amount > 0) inn += l.amount; else if (e.kind === 'expense') spent -= l.amount; else out -= l.amount;
  }
  const bal = st.bal[id] || 0, base = bal + spent + out;
  return { inn, spent, out, bal, base };
}
function paintCard(c) {
  const id = c.p.id, v = Math.round(c.num.v), m = poolMonth(id);
  const key = v + '|' + m.base + '|' + m.spent + '|' + m.inn;
  if (key === c.key) return; c.key = key;
  c.aEl.innerHTML = splitY(v);
  const frac = m.base > 0 ? clamp(v / m.base) : 0;
  c.bar.style.transform = `scaleX(${frac})`;
  if (id === 'save') { c.m1.textContent = '累計存下'; c.m2.textContent = m.inn ? `本月存入 ${yuan(m.inn)}` : '本月尚未存入'; }
  else { c.m1.textContent = `已用 ${yuan(m.spent)}`; c.m2.textContent = m.base ? `本月可用 ${yuan(m.base)}` : '尚未存入'; }
  c.el.classList.toggle('is-low', id !== 'save' && m.base > 0 && v < m.base * .2);
}

let mode = 'stack', sel = null, gen = 0;
const off = new Spring(0, SP(.35, .9), .05), headO = new Spring(1, SP(.35, 1), .001), recentO = new Spring(1, SP(.4, 1), .001), detailO = new Spring(0, SP(.45, .9), .001);
function layout() {
  const g = ++gen, later = (ms, f) => setTimeout(() => { if (g === gen) f(); }, ms);
  app.classList.toggle('is-detail', mode === 'detail'); closeCardSwipe();
  if (isDesk) {
    cards.forEach((c, i) => { c.y.to(CARD_TOP + i * STEP, SP(.36, .82)); c.s.to(1, SP(.34, .85)); c.x.to(c === sel ? 22 : 0, SP(.38, .74)); });
    headO.to(1); recentO.to(1); detailO.set(1);
    drawDesk(true); kick(); return;
  }
  cards.forEach(c => c.x.to(0));
  if (mode === 'stack') {
    cards.forEach((c, i) => later(i * 10, () => { c.y.to(CARD_TOP + i * STEP, SP(.36, .82)); c.s.to(1, SP(.34, .85)); }));
    detailO.to(0, SP(.18, 1)); later(35, () => { headO.to(1, SP(.3, 1)); recentO.to(1, SP(.36, .9)); });
  } else {
    const s0 = scroller.scrollTop; if (s0) { scroller.scrollTop = 0; off.set(-s0); off.to(0, SP(.35, .9)); }
    sel.y.to(DETAIL_TOP, SP(.35, .8)); sel.s.to(1);
    const rest = cards.filter(c => c !== sel), m = Math.max(1, rest.length - 1), dy = Math.min(10, 40 / m), ds = Math.min(.014, .056 / m);   // 卡再多，收在底下那一疊也只佔這麼高
    rest.forEach((c, k) => later(12 + k * 14, () => { c.y.to(H() - 150 - BOT + k * dy, SP(.4, .86)); c.s.to(.93 + k * ds, SP(.36, .9)); }));
    headO.to(0, SP(.18, 1)); recentO.to(0, SP(.22, 1)); later(55, () => detailO.to(1, SP(.36, .88)));
  }
  kick();
}

/* ======================= 渲染：只寫 transform / opacity ======================= */
let movingNow = false, mvT;
function render() {
  content.style.transform = off.v ? `translate3d(0,${off.v}px,0)` : '';
  const over = mode === 'stack' ? Math.max(0, -scroller.scrollTop) : 0;
  for (const c of cards) {
    const y = c.y.v + over * c.i * .24 - c.hv.v * (c.i < cards.length - 1 ? 10 : 4), s = c.s.v * c.press.v;
    c.el.style.transform = `perspective(1100px) translate3d(${c.x.v + c.sx.v}px,${y}px,0) rotateX(${c.rx.v}deg) rotateY(${c.ry.v}deg) scale(${s})`;
    c.el.style.zIndex = c.i * 2 + 2;
    const open = -c.sx.v - 8;                                          // 左滑露出的按鈕：墊在這張卡底下、上一張卡上面
    if (open > 0) {
      if (!c.actOn) { c.actOn = true; c.act.style.visibility = 'visible'; c.act.style.zIndex = c.i * 2 + 1; c.act.style.height = ((c.i < cards.length - 1 ? STEP : CARD_H) - 10) + 'px'; }
      c.act.style.transform = `translate3d(0,${y + 5}px,0)`; c.act.style.width = open + 'px'; c.act.style.opacity = clamp(open / 30);
      c.act.classList.toggle('full', -c.sx.v > (c.w || 9999) * .62);
    } else if (c.actOn) { c.actOn = false; c.act.style.visibility = 'hidden'; c.act.style.opacity = 0; }
    c.shine.style.opacity = clamp((1 - c.press.v) / .03) * .9;
    paintCard(c);
  }
  head.style.opacity = headO.v; head.style.transform = `translate3d(0,${(1 - headO.v) * -12}px,0)`;
  recent.style.opacity = recentO.v; recent.style.transform = `translate3d(0,${(1 - recentO.v) * 80 + over * .96}px,0)`;
  recent.style.pointerEvents = recentO.t > .5 ? 'auto' : 'none';
  if (!isDesk) {
    detail.style.opacity = detailO.v; detail.style.transform = `translate3d(0,${(1 - detailO.v) * 28}px,0) scale(${.97 + .03 * detailO.v})`;
    detail.style.pointerEvents = detailO.t > .5 ? 'auto' : 'none';
  }
  const mv = !!(g && g.moved) || scrolling || cards.some(c => springs.has(c.y));
  if (mv !== movingNow) { movingNow = mv; clearTimeout(mvT); if (mv) capsule.classList.add('moving'); else mvT = setTimeout(() => capsule.classList.remove('moving'), 160); }
  renderDock(); renderMorph(); renderToast(); renderRows(); renderKeys(); renderPress();
}

/* ======================= 滾動（原生）與卡片手勢 ======================= */
let scrolling = false, scrollT;
scroller.addEventListener('scroll', () => { scrolling = true; clearTimeout(scrollT); scrollT = setTimeout(() => { scrolling = false; kick(); }, 140); kick(); }, { passive: true });
let g = null;
content.addEventListener('pointerdown', e => {
  if (mp.t > 0 || e.target.closest('.card-act') || e.button > 0) return;
  const el = e.target.closest('.card'), c = el ? cards.find(x => x.el === el) : null;
  if (!c) return;
  g = { y0: e.clientY, x0: e.clientX, tr: tracker(), moved: false, card: c, cy0: c.y.v, wasScrolling: scrolling,
    swipe: false, sx0: c.sx.v, wasOpen: openCard === c, noTap: performance.now() - cardClosedAt < 60 };
  g.tr.push(performance.now(), e.clientY);
  if (!scrolling) {
    const r = el.getBoundingClientRect(), rx = (e.clientX - r.left) / r.width, ry = (e.clientY - r.top) / r.height;
    el.style.setProperty('--mx', rx * 100 + '%'); el.style.setProperty('--my', ry * 100 + '%');
    c.press.to(.972, SP(.22, .9)); c.rx.to((.5 - ry) * 7); c.ry.to((rx - .5) * 5);
  }
  if (!isDesk && mode === 'detail' && c === sel) content.setPointerCapture(e.pointerId);
  kick();
});
content.addEventListener('pointermove', e => {
  if (!g) return;
  let dy = e.clientY - g.y0; const dx = e.clientX - g.x0; g.tr.push(performance.now(), e.clientY);
  if (!g.moved && Math.hypot(dx, dy) > 7) {
    g.moved = true; g.card.press.to(1); g.card.rx.to(0); g.card.ry.to(0);
    if ((isDesk || mode === 'stack') && !g.wasScrolling && Math.abs(dx) > Math.abs(dy) * 1.2) {          // 橫著滑：左滑露出編輯／刪除
      g.swipe = true; g.x0 = e.clientX; g.xt = tracker(); g.card.w = g.card.el.offsetWidth; try { content.setPointerCapture(e.pointerId); } catch {}
    } else { g.y0 = e.clientY; dy = 0; }
  }
  if (g.swipe) {
    const c = g.card, w = c.w; let x = g.sx0 + (e.clientX - g.x0);
    x = x > 0 ? rubber(x, 40) : x < -w ? -w - rubber(-w - x, 30) : x;
    const wasFull = -c.sx.v > w * .62; c.sx.set(x); g.xt.push(performance.now(), e.clientX);
    if (!wasFull && -x > w * .62) navigator.vibrate?.(8);
    return;
  }
  if (g.moved && !isDesk && mode === 'detail' && g.card === sel) sel.y.set(g.cy0 + (dy > 0 ? dy * .85 : -rubber(-dy, 50)));
});
function endG(e, cancel) {
  if (!g) return; const d = g; g = null;
  d.card.press.to(1, SP(.4, .55)); d.card.rx.to(0); d.card.ry.to(0);
  if (d.swipe) {
    const c = d.card, x = c.sx.v, vel = cancel ? 0 : d.xt.vel();
    if (!cancel && (-x > c.w * .62 || (vel < -1400 && -x > CARD_ACT_W))) { c.sx.to(-CARD_ACT_W, SP(.38, .8)); openCard = c; deleteCard(c); }   // 一滑到底：直接問要不要刪
    else if ((-x > CARD_ACT_W / 2 && vel < 500) || vel < -350) { c.sx.to(-CARD_ACT_W, SP(.38, .8), vel); openCard = c; }
    else { c.sx.to(0, SP(.36, .86), vel); if (openCard === c) openCard = null; }
    return;
  }
  if (!d.moved && !cancel) {
    if (d.wasScrolling || d.noTap) return kick();
    if (d.wasOpen) return closeCardSwipe();
    if (isDesk) { sel = sel === d.card ? null : d.card; if (sel) fillDetail(); layout(); return; }
    if (mode === 'stack') openDetail(d.card); else { mode = 'stack'; layout(); }
    return;
  }
  if (!isDesk && mode === 'detail' && d.card === sel) {
    const vel = d.tr.vel(), dy = e ? e.clientY - d.y0 : 0;
    if (dy > 90 || vel > 650) { sel.y.vel = vel; mode = 'stack'; layout(); } else sel.y.to(DETAIL_TOP, SP(.32, .8), vel);
  }
}
content.addEventListener('pointerup', e => endG(e));
content.addEventListener('pointercancel', e => endG(e, true));
function openDetail(c) { mode = 'detail'; sel = c; fillDetail(); layout(); }

/* ---------- 卡片左滑：編輯／刪除 ---------- */
const CARD_ACT_W = 164;                                // 停住時卡片讓出的寬度
let openCard = null, cardClosedAt = 0;
function closeCardSwipe() { if (openCard) { openCard.sx.to(0, SP(.36, .9)); openCard = null; } }
document.addEventListener('pointerdown', e => {       // 點別的地方：只收起，這一下不算點擊
  if (!openCard || e.target.closest('.card-act') || e.target.closest('.card') === openCard.el) return;
  closeCardSwipe(); cardClosedAt = performance.now();
}, true);
$('cards').addEventListener('click', e => {
  const b = e.target.closest('[data-act]'), c = b && cards.find(x => x.act === b.parentElement); if (!c) return;
  if (b.dataset.act === 'del') deleteCard(c); else openSheet('card', b, { id: c.p.id });
});
/* 刪除卡片：有餘額的不能刪（錢要先劃轉走）；確認後才刪。刪掉的卡只是不再顯示，舊流水還在 */
async function deleteCard(c) {
  const id = c.p.id, name = esc(pname(id)), b = st.bal[id] || 0;
  if (!canWrite()) return closeCardSwipe();
  if (b !== 0) {
    const can = st.pools.length > 1, go = await ask(`「${name}」裡還有錢`, `餘額 ¥${yuan(b)}。<br>先把錢劃轉到別的卡片，餘額歸零後才能刪除。`, can ? '去劃轉' : '知道了', false, '關閉');
    closeCardSwipe(); if (go && can) openSheet('transfer', isDesk ? document.querySelector('#desk [data-page=transfer]') : capBtns[1], { from: id });
    return;
  }
  if (!(await ask(`刪除「${name}」？`, '這張卡片會從首頁移除。<br>它以前的流水仍然保留在統計和歷史裡。', '刪除', true))) return closeCardSwipe();
  if (st.busy) return; st.busy = true;
  try {
    await db.removePool(id); pushUndo({ t: 'delPool', id, label: `刪除卡片「${pname(id)}」` });
    c.sx.to(-(c.el.offsetWidth + 60), SP(.32, 1)); await new Promise(r => setTimeout(r, 170));
    await refresh(); toast(`已刪除「${pname(id)}」`);
  } catch (err) { closeCardSwipe(); toast(errText(err)); refresh().catch(() => {}); }
  finally { st.busy = false; }
}

/* ======================= 流水列表 ======================= */
function entryView(e, pov) {
  const L = e.lines;
  if (e.kind === 'expense') {
    const l = L[0];
    return { sw: grad(l.pool_id), title: e.note || e.tag || '支出', sub: [pname(l.pool_id), e.tag && e.note ? e.tag : ''].filter(Boolean).join('　'), amt: `−${yuan(-l.amount)}`, cls: '' };
  }
  if (e.kind === 'income') {
    const total = L.reduce((s, l) => s + l.amount, 0), mine = pov ? L.find(l => l.pool_id === pov) : null;
    const sub = L.length === 1 ? pname(L[0].pool_id) : `拆入 ${L.length} 個池`;
    return { sw: L.length === 1 ? grad(L[0].pool_id) : `conic-gradient(from 200deg,${[...L, L[0]].map(l => solid(l.pool_id)).join(',')})`, title: e.note || '收入', sub,
      amt: `+${yuan(mine ? mine.amount : total)}`, cls: 'in' };
  }
  const from = L.find(l => l.amount < 0), to = L.find(l => l.amount > 0);
  let amt = yuan(to.amount), cls = 'mv';
  if (pov === from.pool_id) { amt = `−${yuan(to.amount)}`; cls = ''; } else if (pov === to.pool_id) { amt = `+${yuan(to.amount)}`; cls = 'in'; }
  return { sw: `linear-gradient(90deg,${solid(from.pool_id)} 50%,${solid(to.pool_id)} 50%)`, title: e.note || '劃轉', sub: `${pname(from.pool_id)} → ${pname(to.pool_id)}`, amt, cls };
}
function txHTML(e, pov, showDate = true) {
  const v = entryView(e, pov);
  return `<div class="tx${e.id === st.newId ? ' new' : ''}" data-id="${e.id}"><div class="txi"><i class="sw" style="background:${v.sw}"></i><div class="m"><div>${esc(v.title)}</div><small>${esc(v.sub)}${v.sub ? '　' : ''}${showDate ? when(e.at) : when(e.at).split(' ').pop()}</small></div><div class="r ${v.cls}">${v.amt}</div></div><button class="tx-act" tabindex="-1" aria-label="刪除這筆"><span>刪除</span></button></div>`;
}
function fillRecent() {
  const list = st.entries.slice(0, 8);
  const n = st.pools.length;
  $('recentList').innerHTML = list.length ? list.map(e => txHTML(e)).join('') :
    !n ? '<div class="empty">還沒有卡片。<br>按右上角的「＋」新增第一張。</div>' :
    `<div class="empty">${Object.values(st.bal).some(Boolean) ? '這個月還沒有流水。' : (n > 1 ? `${countCN(n)}個池都還是空的。` : '這個池還是空的。') + '<br>先記一筆收入，把錢分進池子。'}<button data-open="income">記一筆收入</button></div>`;
  $('seeAll').hidden = st.entries.length <= 8;
  metrics();
}
function fillDetail() {
  if (!sel) return;
  const id = sel.p.id, m = poolMonth(id);
  $('dIn').textContent = yuan(m.inn); $('dOut').textContent = yuan(m.spent); $('dBal').textContent = yuan(m.bal);
  const list = st.entries.filter(e => e.lines.some(l => l.pool_id === id));
  $('dList').innerHTML = '<h3><span>本月流水</span></h3>' + (list.length ? list.map(e => txHTML(e, id)).join('') : '<div class="empty">這個月還沒有動過這個池。</div>');
}
function totals() {
  const t = Object.values(st.bal).reduce((a, b) => a + b, 0);
  const sp = st.entries.filter(e => e.kind === 'expense').reduce((s, e) => s - e.lines[0].amount, 0);
  $('poolCount').textContent = countCN(st.pools.length); $('total').textContent = '¥' + yuan(t); $('spent').textContent = yuan(sp); $('monthName').textContent = monthName(st.ym);
}
document.addEventListener('click', e => {
  if (performance.now() - swipeEnd < 350) return;                       // 剛滑完，這次點擊不算
  const act = e.target.closest('.tx-act'); if (act) return swipeDelete(act.closest('.tx'));
  const tx = e.target.closest('.tx[data-id]');
  if (tx) { if (openRow) { closeRow(); return; } return entryDialog(Number(tx.dataset.id)); }
  if (openRow && !e.target.closest('.tx')) closeRow();
  const o = e.target.closest('[data-open]'); if (o) openSheet(o.dataset.open, o);
});

/* ======================= 流水左滑刪除 ======================= */
const ACT_W = 84;                                     // 停住時露出的按鈕寬度
const rows = new Map();                               // el → { x: Spring }
let openRow = null, sw = null, swipeEnd = 0;
function rowState(el) { let r = rows.get(el); if (!r) { r = { x: new Spring(0, SP(.38, .86), .2) }; rows.set(el, r); } return r; }
function renderRows() {
  for (const [el, r] of rows) {
    if (!el.isConnected) { rows.delete(el); continue; }
    const x = r.x.v, inner = el.firstElementChild, act = el.lastElementChild, w = el.clientWidth;
    inner.style.transform = x ? `translate3d(${x}px,0,0)` : '';
    const open = Math.max(0, -x - 6);
    act.style.width = open + 'px'; act.style.opacity = clamp(open / 30);
    act.classList.toggle('full', -x > w * .62);
    if (!springs.has(r.x) && x === 0 && !(sw && sw.el === el)) rows.delete(el);
  }
}
function closeRow(except) { if (openRow && !openRow.isConnected) openRow = null; if (openRow && openRow !== except) { rowState(openRow).x.to(0, SP(.36, .9)); openRow = null; } }
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('.tx[data-id]');
  if (openRow && openRow.isConnected && !e.target.closest('.tx-act') && (!el || el !== openRow || !e.target.closest('.tx'))) swipeEnd = performance.now();   // 這次點擊只用來收起
  if (!el || e.target.closest('.tx-act') || e.button > 0) { if (!e.target.closest('.tx-act')) closeRow(); return; }
  closeRow(el);
  sw = { el, id: e.pointerId, x0: e.clientX, y0: e.clientY, base: rowState(el).x.v, mode: null, tr: tracker() };
  sw.tr.push(performance.now(), e.clientX);
}, true);
document.addEventListener('pointermove', e => {
  if (!sw || e.pointerId !== sw.id) return;
  const dx = e.clientX - sw.x0, dy = e.clientY - sw.y0;
  if (!sw.mode) {
    if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.2) { sw.mode = 'h'; sw.x0 = e.clientX; try { sw.el.setPointerCapture(e.pointerId); } catch {} }
    else if (Math.abs(dy) > 8) { sw = null; return; }
    else return;
  }
  e.preventDefault();
  sw.tr.push(performance.now(), e.clientX);
  const w = sw.el.clientWidth; let x = sw.base + (e.clientX - sw.x0);
  x = x > 0 ? rubber(x, 40) : x < -w ? -w - rubber(-w - x, 30) : x;
  const r = rowState(sw.el), wasFull = -r.x.v > w * .62; r.x.set(x);
  if (!wasFull && -x > w * .62) navigator.vibrate?.(8);
}, { passive: false });
function endSwipe(e, cancel) {
  if (!sw || (e && e.pointerId !== sw.id)) return; const s = sw; sw = null;
  if (s.mode !== 'h') return;
  swipeEnd = performance.now();
  const r = rowState(s.el), w = s.el.clientWidth, x = r.x.v, vel = cancel ? 0 : s.tr.vel();
  if (-x > w * .62 || (vel < -1400 && -x > ACT_W)) return swipeDelete(s.el);
  if ((-x > ACT_W / 2 && vel < 500) || vel < -350) { r.x.to(-ACT_W, SP(.38, .8), vel); openRow = s.el; }
  else { r.x.to(0, SP(.36, .86), vel); if (openRow === s.el) openRow = null; }
}
document.addEventListener('pointerup', e => endSwipe(e), true);
document.addEventListener('pointercancel', e => endSwipe(e, true), true);
async function swipeDelete(el) {
  const id = Number(el.dataset.id), r = rowState(el), h = el.offsetHeight;
  if (openRow === el) openRow = null;
  if (!canWrite()) { r.x.to(0, SP(.36, .86)); return; }
  r.x.to(-el.clientWidth, SP(.3, 1));
  el.style.height = h + 'px'; el.offsetHeight; el.classList.add('gone'); el.style.height = '0px';
  try {
    await removeEntry(id);
    toast('已刪除'); await refresh(); if (page === 'stats' && mp.t === 1) drawStats();
  } catch (err) {
    el.classList.remove('gone'); el.style.height = '';
    r.x.to(0, SP(.42, .78));
    toast(err?.code === 'INSUFFICIENT' ? `刪除後${pname(err.pool)}會變成負數，先把錢劃轉回來再刪` : errText(err));
  }
}

/* ======================= 底欄：液態玻璃透鏡 =======================
   按住底欄時浮起一塊比底欄大一圈的透鏡，跟著手指走。透鏡裡是底欄內容的一張圖（drawLensImage 用 canvas 照著真實位置畫的）：
   以透鏡中心放大，再過一道位移濾鏡（邊緣折射＋色散，見 buildLens）。真實內容在透鏡底下挖洞，不會疊影。 */
const capsule = $('capsule'), capItems = $('capItems'), blob = $('blob'), lensIn = $('lensIn'), plusBtn = $('plus'), topBtn = $('topBtn'), addBtn = $('addBtn'), undoBtn = $('undoBtn');
const bx = new Spring(0, SP(.3, .78), .1), bo = new Spring(0, SP(.16, 1), .002), ls = new Spring(.62, SP(.36, .58), .0005),
  capS = new Spring(1, SP(.32, .6), .0003), plusS = new Spring(1, SP(.32, .55), .0003);
const capBtns = [...capItems.querySelectorAll('button')];
const LENS = { w: 110, h: 82, e: 40, pad: 4, mag: 1.14, capW: 0, capH: 64 };   // e：濾鏡左右多取的寬度
function sizeLens() {
  const w = capsule.clientWidth, h = capsule.clientHeight; if (!w) return false;
  if (w === LENS.capW && h === LENS.capH) return true;
  LENS.capW = w; LENS.capH = h; LENS.w = Math.round((w - 2 * LENS.pad) / capBtns.length + 20); LENS.h = h + 18;
  for (const [k, v] of [['--lw', LENS.w + 'px'], ['--lh', LENS.h + 'px'], ['--le', LENS.e + 'px']]) capsule.style.setProperty(k, v);
  lensIn.style.backgroundSize = `${w * LENS.mag}px ${h * LENS.mag}px`;
  drawLensImage(); buildLens(); return true;
}
/* 把底欄的輪廓、圖示、文字照真實位置畫成一張圖，當作透鏡內容的背景（為什麼不用 DOM 複製，見 app.css 的 .lens 說明） */
function drawLensImage() {
  const W = LENS.capW, H = LENS.capH; if (!W) return;
  const S = LENS.mag * Math.min(3, Math.max(2, devicePixelRatio || 1)), cv = document.createElement('canvas'); cv.width = Math.ceil(W * S); cv.height = Math.ceil(H * S);
  const c = cv.getContext('2d'), cr = capsule.getBoundingClientRect(), k = cr.width / capsule.offsetWidth || 1, rel = r => ({ x: (r.left - cr.left) / k, y: (r.top - cr.top) / k, w: r.width / k, h: r.height / k });
  c.scale(S, S);
  for (const [lw, col] of [[1.6, 'rgba(40,40,60,.07)'], [1, 'rgba(255,255,255,.8)']]) { c.lineWidth = lw; c.strokeStyle = col; c.beginPath(); c.roundRect(lw / 2, lw / 2, W - lw, H - lw, H / 2); c.stroke(); }   // 底欄的輪廓，透過透鏡看會被擠彎
  for (const b of capBtns) {
    const cs = getComputedStyle(b), svg = b.querySelector('svg'), ir = rel(svg.getBoundingClientRect()), vb = svg.viewBox.baseVal, ics = getComputedStyle(svg);
    c.save(); c.translate(ir.x, ir.y); c.scale(ir.w / vb.width, ir.h / vb.height);
    c.strokeStyle = cs.color; c.lineWidth = parseFloat(ics.strokeWidth) || 1.8; c.lineCap = c.lineJoin = 'round';
    for (const p of svg.querySelectorAll('path')) c.stroke(new Path2D(p.getAttribute('d')));
    c.restore();
    const tn = [...b.childNodes].find(n => n.nodeType === 3 && n.nodeValue.trim()); if (!tn) continue;
    const rg = document.createRange(); rg.selectNodeContents(tn); const tr = rel(rg.getBoundingClientRect());
    c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; c.fillStyle = cs.color; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    const m = c.measureText(tn.nodeValue), asc = m.fontBoundingBoxAscent ?? m.actualBoundingBoxAscent, desc = m.fontBoundingBoxDescent ?? m.actualBoundingBoxDescent;
    c.fillText(tn.nodeValue.trim(), tr.x + tr.w / 2, tr.y + (tr.h - asc - desc) / 2 + asc);
  }
  lensIn.style.backgroundImage = `url(${cv.toDataURL()})`;
}
document.fonts?.ready.then(drawLensImage);          // 字體載入後重畫一次，文字才是昭源黑體
let capG = null, lensOn = false, lensT;
/* 底欄按住時自己會放大一點，所以螢幕座標要除以目前的縮放比，才是底欄內部的座標 */
const capBox = () => { const r = capsule.getBoundingClientRect(); return { r, k: r.width / capsule.offsetWidth || 1 }; };
const capLocal = e => { const { r, k } = capBox(); return clamp((e.clientX - r.left) / k, 4, capsule.offsetWidth - 4); };
const btnAt = x => { const { r, k } = capBox(), sx = r.left + x * k; return capBtns.find(b => { const q = b.getBoundingClientRect(); return sx >= q.left && sx <= q.right; }); };
const btnCenter = b => { const { r, k } = capBox(), q = b.getBoundingClientRect(); return (q.left - r.left + q.width / 2) / k; };
capsule.addEventListener('pointerdown', e => {
  if (!sizeLens()) return;
  const b = btnAt(capLocal(e)); if (!b) return;
  capG = { btn: b }; clearTimeout(lensT);
  if (bo.v < .05) { bx.set(btnCenter(b)); ls.set(.62); } else bx.to(btnCenter(b));
  bo.to(1, SP(.16, 1)); ls.to(1, SP(.36, .58)); capS.to(1.03, SP(.3, .6)); capsule.setPointerCapture(e.pointerId);
});
capsule.addEventListener('pointermove', e => { if (!capG) return; const x = capLocal(e); bx.to(x, SP(.22, .8)); capG.btn = btnAt(x) || capG.btn; });
const lensOff = () => { ls.to(.7, SP(.4, .9)); bo.to(0, SP(.26, 1)); };
capsule.addEventListener('pointerup', () => {
  if (!capG) return; const b = capG.btn; capG = null;
  openSheet(b.dataset.page, b);
  if (mp.t === 1) { bx.set(bx.v); ls.set(ls.v); bo.to(0, SP(.14, 1)); capS.to(1, SP(.3, .8)); }      // 面板要出來了：透鏡定住、只淡出（只動 opacity，不重繪），別跟面板搶
  else { bx.to(btnCenter(b), SP(.3, .75)); capS.to(1, SP(.4, .5)); lensT = setTimeout(lensOff, 140); }
});
capsule.addEventListener('pointercancel', () => { capG = null; lensOff(); capS.to(1); });
function holePath(cx, cy, w, h) {
  const r = Math.min(w, h) / 2, x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, f = n => n.toFixed(2), a = `A${f(r)} ${f(r)} 0 0 1 `;
  return `path(evenodd,"M-99 -99H9999V999H-99Z M${f(x0 + r)} ${f(y0)}H${f(x1 - r)}${a}${f(x1)} ${f(y0 + r)}V${f(y1 - r)}${a}${f(x1 - r)} ${f(y1)}H${f(x0 + r)}${a}${f(x0)} ${f(y1 - r)}V${f(y0 + r)}${a}${f(x0 + r)} ${f(y0)}Z")`;
}
function renderDock() {
  const o = clamp(bo.v);
  if (o < .004 && bo.t === 0) { if (lensOn) { lensOn = false; blob.style.opacity = 0; capItems.style.clipPath = capItems.style.webkitClipPath = ''; } }
  else {
    lensOn = true;
    const { w, h, e, pad, mag, capH } = LENS, sq = 1 + Math.min(.16, Math.abs(bx.vel) / 4500), sx = ls.v * sq, sy = ls.v / sq, left = bx.v - w / 2;
    blob.style.transform = `translate3d(${left - e}px,0,0) scale(${sx},${sy})`; blob.style.opacity = o;
    lensIn.style.backgroundPosition = `${(e + w / 2 - mag * bx.v).toFixed(2)}px ${(h / 2 - mag * capH / 2).toFixed(2)}px`;   // 底欄的圖對齊真實位置，再以透鏡中心放大
    capItems.style.clipPath = capItems.style.webkitClipPath = holePath(bx.v - pad, capH / 2 - pad, w * sx - 1, h * sy - 1);
  }
  capsule.style.transform = `scale(${capS.v})`;
}
/* 玻璃按鈕：按住就變大，放開彈回 */
plusBtn.addEventListener('pointerdown', () => plusS.to(1.16, SP(.28, .55)));
plusBtn.addEventListener('pointerleave', () => plusS.to(1));
plusBtn.addEventListener('pointercancel', () => plusS.to(1));
plusBtn.addEventListener('click', () => { plusS.to(1, SP(.4, .6)); openSheet('record', plusBtn, { pool: selectedPool() }); });
addBtn.addEventListener('click', () => openSheet('card', addBtn));

/* ---------- 所有按鈕：按住就變大，放開彈回 ----------
   底欄、記賬圓鈕、數字鍵各有自己的彈簧；其餘按鈕統一走這裡：彈簧寫 CSS 的 scale 屬性（和各自的 transform 互不干擾）。
   放大的幅度大約是四周各長 4～5px：小按鈕比例大、長按鈕比例小；data-grow 可以指定。 */
const PRESS_SEL = '.addbtn,.donebtn,.toolpill button,.go,.chip,.tags span,.swatches button,.dlg .btns button,.card-act button,.monthbar button,.dk-month button,.dk-btn,.dk-back,.dk-edit,.empty button,.cp-del,.lg-cancel,.sh [data-close],.sh .date,#seeAll,.tagman span button';
const presses = new Map(); let pressed = [];
function pressOn(el) {
  let s = presses.get(el);
  if (!s) { const r = el.getBoundingClientRect(); s = new Spring(1, SP(.26, .58), .0004); s.f = Number(el.dataset.grow) || clamp(1 + 9 / Math.max(r.width, r.height, 1), 1.03, 1.14); presses.set(el, s); }
  s.n = (s.n || 0) + 1; s.t0 = performance.now(); s.to(s.f, SP(.26, .58)); pressed.push(el);
}
function pressOff(el) {
  const s = presses.get(el); if (!s) return; const n = s.n;
  setTimeout(() => { if (s.n === n) s.to(1, SP(.42, .5)); }, Math.max(0, 90 - (performance.now() - s.t0)));   // 點得再快也看得到一下
}
document.addEventListener('pointerdown', e => {
  if (e.button > 0) return; const el = e.target.closest?.(PRESS_SEL); if (!el || el.disabled) return;
  pressOn(el); const pill = el.closest('.toolpill'); if (pill) pressOn(pill);                    // 膠囊裡的按鈕：圖示和整個膠囊一起變大
}, true);
for (const t of ['pointerup', 'pointercancel']) document.addEventListener(t, () => { for (const el of pressed) pressOff(el); pressed = []; }, true);
function renderPress() {
  for (const [el, s] of presses) {
    if (!el.isConnected) { presses.delete(el); continue; }
    el.style.scale = s.v === 1 ? '' : s.v.toFixed(4);
    if (s.v === 1 && s.t === 1) presses.delete(el);
  }
}

/* ======================= 變形面板 =======================
   面板一開始就是最終大小，開合只動 transform / opacity：外層（.morph）縮放成按鈕到面板之間的矩形，
   內層（.mfix）反向縮放，所以內容不變形。全程不改寬高，不排版、不重繪。
   動畫不走上面的 rAF 彈簧：先用同一條彈簧公式把每一幀算好，再交給 Web Animations 播。
   transform / opacity 由系統合成器執行，不佔主線程，主線程忙的時候照樣滿幀，高刷新率螢幕也跟得上。
   只有圓角不是合成器屬性：sheetLoop() 每幀補償縮放（主線程慢了也只是圓角略遲，不影響位移）。 */
const morph = $('morph'), mfix = $('mfix'), sheetIn = $('sheetIn'), tint = $('tint'), mplus = $('mplus'), scrim = $('scrim'), mdeco = $('mdeco'), mshadow = $('mshadow');
const mp = { v: 0, t: 0, vel: 0 }, md = { v: 0, vel: 0 };        // 開合進度（0 按鈕 → 1 面板）、往下拖的距離
const SHEET_OPEN = SP(.32, .84), SHEET_CLOSE = SP(.32, .95), SHEET_HZ = 120;
let sheetH = 600, fromR = { l: 0, t: 0, w: 64, h: 64, r: 32 }, toR = { l: 8, t: 0, w: 300, h: 600 }, originEl = null, darkOrigin = true, page = null, run = null, decoKey = '', sheetDirty = false;
const TITLES = { record: '記一筆', transfer: '劃轉', income: '收入', stats: '統計', menu: '設定', card: '新增卡片' };
const sheetW = () => isDesk ? Math.min(460, W() - 48) : W() - 16;
function measure() {
  const sw = sheetW(); sheetIn.style.width = sw + 'px';
  const maxH = isDesk ? H() - 64 : H() - TOP - 24;
  sheetIn.style.height = page === 'stats' ? Math.min(maxH, 760) + 'px' : '';
  sheetH = Math.min(sheetIn.offsetHeight, maxH);
  if (page !== 'stats' && sheetIn.offsetHeight > maxH) sheetIn.style.height = maxH + 'px';
  toR = isDesk ? { l: (W() - sw) / 2, t: (H() - sheetH) / 2, w: sw, h: sheetH } : { l: 8, t: H() - 8 - sheetH, w: sw, h: sheetH };
  const dk = sw + 'x' + sheetH; if (dk !== decoKey) { decoKey = dk; for (const el of [morph, mdeco, mshadow]) { el.style.width = sw + 'px'; el.style.height = sheetH + 'px'; } }
  const ar = app.getBoundingClientRect(), r = (originEl || plusBtn).getBoundingClientRect();
  fromR = { l: r.left - ar.left, t: r.top - ar.top, w: r.width, h: r.height, r: Math.min(r.height / 2, 32) }; sheetDirty = true;
}
/* 進度 p、下拉 d 時各層的樣子。順序對應 SHEET_TRACKS */
const n2 = x => Math.round(x * 100) / 100, n5 = x => Math.round(x * 1e5) / 1e5;
function sheetGeo(p) {
  const pw = clamp(p, 0, 1.06), w = lerp(fromR.w, toR.w, Math.min(p * 1.15, Math.max(1, Math.min(p, 1.02)))), h = lerp(fromR.h, toR.h, pw);   // 寬度先到位；停穩時剛好是最終大小（縮放 = 1）
  return { pw, w, h, sx: w / toR.w, sy: h / toR.h };
}
function sheetFrame(p, d) {
  const { pw, w, h, sx, sy } = sheetGeo(p);
  const l = lerp(fromR.l + fromR.w / 2, toR.l + toR.w / 2, pw) - w / 2, t = lerp(fromR.t + fromR.h, toR.t + toR.h, pw) - h + d;
  const co = clamp((p - .18) / .4), fin = clamp((p - .5) / .5), at = `translate3d(${n2((w - toR.w) / 2)}px,${n2(h - toR.h)}px,0)`;
  return [
    `translate3d(${n2(l)}px,${n2(t)}px,0) scale(${n5(sx)},${n5(sy)})`,
    `scale(${n5(1 / sx)},${n5(1 / sy)})`,
    `${at} scale(${n5(lerp(.94, 1, co))})`, n5(co),
    at, n5(fin),
    `translate3d(${n2(w / 2 - 32)}px,${n2(h / 2 - 32)}px,0)`, darkOrigin ? n5(1 - clamp(p / .2)) : 0,
    darkOrigin ? n5(1 - clamp(p / .55)) : 0,
    `translate3d(${n2(toR.l)}px,${n2(toR.t + d)}px,0)`, n5(fin * (1 - clamp(d / 400))),
    n5(clamp(p) * .3 * (1 - clamp(d / 600))),
    n5(clamp((p - .006) / (darkOrigin ? .06 : .1))),                                  // 面板本身：靠近按鈕時淡掉，融回按鈕裡（不會停在按鈕上再突然消失）
    darkOrigin ? n5(1 - clamp((p - .06) / .06)) : 1,                         // 記賬圓鈕：面板還蓋著它的時候就先回來，接著面板淡出
  ];
}
const SHEET_TRACKS = [[morph, { transform: 0, opacity: 12 }], [plusBtn, { opacity: 13 }], [mfix, { transform: 1 }], [sheetIn, { transform: 2, opacity: 3 }], [mdeco, { transform: 4, opacity: 5 }],
  [mplus, { transform: 6, opacity: 7 }], [tint, { opacity: 8 }], [mshadow, { transform: 9, opacity: 10 }], [scrim, { opacity: 11 }]];
function sheetRadius(p) { const { sx, sy } = sheetGeo(p), r = lerp(fromR.r, isDesk ? 30 : 40, clamp(p)); morph.style.borderRadius = `${n2(r / sx)}px / ${n2(r / sy)}px`; }
function applySheet(p, d) { const fr = sheetFrame(p, d); for (const [el, props] of SHEET_TRACKS) for (const k in props) el.style[k] = fr[props[k]]; sheetRadius(p); }
/* 播到一半時，目前實際走到哪（給打斷、接手用） */
function syncSheet() {
  if (!run) return; const k = clamp(Math.round((performance.now() - run.t0) / run.step), 0, run.P.length - 1);
  mp.v = run.P[k]; mp.vel = run.PV[k]; md.v = run.D[k]; md.vel = run.DV[k];
}
function sheetLoop() { if (!run) return; syncSheet(); sheetRadius(mp.v); run.raf = requestAnimationFrame(sheetLoop); }
function dropRun() { if (!run) return; clearTimeout(run.timer); cancelAnimationFrame(run.raf); for (const a of run.anims) a.cancel(); run = null; }
function settleSheet() {
  dropRun(); mp.v = mp.t; mp.vel = 0; md.v = 0; md.vel = 0; applySheet(mp.v, 0);
  if (mp.t === 0) morph.style.visibility = 'hidden';
}
/* 讓面板從目前的狀態彈到 target（1 開、0 關）；下拉距離同時彈回 0 */
function playSheet(target, cfg, dCfg = cfg, dVel) {
  syncSheet(); const old = run; run = null; if (old) { clearTimeout(old.timer); cancelAnimationFrame(old.raf); }
  if (dVel != null) md.vel = dVel;
  mp.t = target; scrim.style.pointerEvents = target === 1 ? 'auto' : 'none';
  let p = mp.v, pv = mp.vel, d = md.v, dv = md.vel; const P = [p], PV = [pv], D = [d], DV = [dv], h = 1 / SHEET_HZ / 4;
  for (let i = 0; i < SHEET_HZ * 2; i++) {
    for (let s = 0; s < 4; s++) { pv += (-cfg.k * (p - target) - cfg.c * pv) * h; p += pv * h; dv += (-dCfg.k * d - dCfg.c * dv) * h; d += dv * h; }
    P.push(p); PV.push(pv); D.push(d); DV.push(dv);
    if (Math.abs(p - target) < (target ? .0012 : .004) && Math.abs(pv) < (target ? .02 : .08) && Math.abs(d) < .3 && Math.abs(dv) < 4) break;   // 關閉的尾巴看不見（面板已淡掉），不用拖
  }
  const n = P.length - 1; P[n] = target; PV[n] = 0; D[n] = 0; DV[n] = 0;
  if (n < 2 || !morph.animate) { for (const a of old?.anims || []) a.cancel(); return settleSheet(); }
  morph.style.visibility = 'visible';
  const frames = P.map((p, i) => sheetFrame(p, D[i])), dur = n * 1000 / SHEET_HZ, anims = [];
  for (const [el, props] of SHEET_TRACKS) {
    const keys = Object.keys(props); for (const k of keys) el.style[k] = frames[n][props[k]];            // 行內樣式先寫成終點，動畫播完直接交棒，不會閃
    if (keys.every(k => frames.every(fr => fr[props[k]] === frames[0][props[k]]))) continue;                // 整段不變的就不用動畫
    anims.push(el.animate(frames.map(fr => { const o = {}; for (const k of keys) o[k] = fr[props[k]]; return o; }), { duration: dur, fill: 'both', easing: 'linear' }));
  }
  for (const a of old?.anims || []) a.cancel();
  const me = run = { t0: performance.now(), step: 1000 / SHEET_HZ, P, PV, D, DV, anims, timer: setTimeout(settleSheet, dur + 60), raf: 0 };
  if (anims[0]) anims[0].onfinish = () => { if (run === me) settleSheet(); };
  sheetRadius(mp.v); run.raf = requestAnimationFrame(sheetLoop);
}
function renderMorph() {
  plusBtn.style.transform = `scale(${plusS.v})`;
  if (sheetDirty && !run) { sheetDirty = false; if (mp.t === 1) applySheet(1, md.v); }      // 開著的時候視窗大小變了（measure 之後）
}
function openSheet(name, origin, opts = {}) {
  if (!st.ready) return;
  if (['record', 'transfer', 'income', 'card'].includes(name) && !canWrite()) return;
  if (['record', 'transfer', 'income'].includes(name) && !st.pools.length) return toast('先按右上角的「＋」新增一張卡片');
  if (name === 'transfer' && st.pools.length < 2) return toast('至少要有兩張卡片才能劃轉');
  syncSheet();
  page = name; originEl = origin || plusBtn; darkOrigin = originEl === plusBtn || 'dark' in originEl.dataset;
  document.querySelectorAll('.page').forEach(s => s.classList.toggle('on', s.dataset.page === name));
  $('sheetTitle').textContent = TITLES[name];
  $('dateWrap').style.visibility = ['record', 'transfer', 'income'].includes(name) ? 'visible' : 'hidden';
  setDate(null);
  ({ record: initRecord, transfer: initTransfer, income: initIncome, stats: initStats, menu: initMenu, card: initCard })[name](opts);
  measure(); playSheet(1, SHEET_OPEN);
}
function closeSheet(vel = 0) { document.activeElement?.blur?.(); if (mp.t === 0 && !run) return; playSheet(0, SHEET_CLOSE, SHEET_CLOSE, vel || null); if (page === 'card') closeCardSwipe(); }
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => closeSheet());
scrim.onclick = () => closeSheet();
/* 抓住頂部往下拖：這一段跟手指走，直接寫樣式 */
let sd = null;
$('grabzone').addEventListener('pointerdown', e => {
  if (e.target.closest('button,label') || mp.t !== 1) return;
  syncSheet(); dropRun(); mp.v = 1; mp.vel = 0; applySheet(1, md.v);
  sd = { y0: e.clientY - md.v, tr: tracker() }; sd.tr.push(performance.now(), e.clientY); $('grabzone').setPointerCapture(e.pointerId);
});
$('grabzone').addEventListener('pointermove', e => { if (!sd) return; sd.tr.push(performance.now(), e.clientY); const dy = e.clientY - sd.y0; md.v = dy > 0 ? dy : -rubber(-dy, 40); md.vel = 0; applySheet(1, md.v); });
$('grabzone').addEventListener('pointerup', e => { if (!sd) return; const dy = e.clientY - sd.y0, v = sd.tr.vel(); sd = null; if (dy > 110 || v > 650) closeSheet(v); else playSheet(1, SHEET_OPEN, SP(.4, .82), v); });
$('grabzone').addEventListener('pointercancel', () => { if (!sd) return; sd = null; playSheet(1, SHEET_OPEN, SP(.4, .82)); });

/* 日期：預設今天，可改成過去的日子補記 */
let pickedDate = null;
function setDate(d) {
  pickedDate = d; const today = new Date();
  $('dateInput').max = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  if (!d) { $('dateText').textContent = '今天'; $('dateInput').value = $('dateInput').max; return; }
  const y = new Date(); y.setDate(y.getDate() - 1);
  $('dateText').textContent = sameDay(d, y) ? '昨天' : `${d.getMonth() + 1}月${d.getDate()}日`;
}
$('dateInput').addEventListener('change', e => {
  const v = e.target.value; if (!v) return setDate(null);
  const [y, m, d] = v.split('-').map(Number), now = new Date(), t = new Date(y, m - 1, d, now.getHours(), now.getMinutes());
  setDate(sameDay(t, now) ? null : t);
});
const entryTime = () => pickedDate || new Date();

/* ---------- 數字鍵盤 ---------- */
const BACKSPACE = '<svg class="ico" viewBox="0 0 24 24"><path d="M9 6h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5-6z"/><path d="m12 10 4 4m0-4-4 4"/></svg>';
const keypads = {};
function pressKey(name, key) {
  const kp = keypads[name]; let a = kp.value;
  if (key === '⌫') a = a.slice(0, -1);
  else if (key === '.') { if (!a.includes('.')) a = (a || '0') + '.'; }
  else { if (/\.\d\d$/.test(a) || a.replace('.', '').length >= 7) return shake(kp.amtEl); a = (a === '0' ? '' : a) + key; }
  kp.value = a; kp.onChange(true);
}
/* 按鍵回饋：手指一碰到就記數並開始變大（不等放開後的 click），縮放用彈簧寫 transform */
const keySprings = new Map(), bumps = new Map();
function keyDown(b) {
  let s = keySprings.get(b); if (!s) { s = new Spring(1, SP(.18, .6), .0005); s.n = 0; keySprings.set(b, s); }
  s.n++; s.t0 = performance.now(); b.classList.add('dn'); s.to(1.08, SP(.18, .6));
}
function keyUp(b) {
  const s = keySprings.get(b); if (!s) return; const n = s.n;
  setTimeout(() => { if (s.n !== n) return; b.classList.remove('dn'); s.to(1, SP(.36, .5)); }, Math.max(0, 80 - (performance.now() - s.t0)));   // 點得再快也看得到一下
}
function renderKeys() {
  for (const [b, s] of keySprings) { b.style.transform = s.v === 1 ? '' : `scale(${s.v})`; if (s.v === 1 && s.t === 1) keySprings.delete(b); }
  for (const [el, s] of bumps) { el.style.transform = s.v === 1 ? '' : `scale(${s.v})`; if (s.v === 1) bumps.delete(el); }
}
document.querySelectorAll('[data-keys]').forEach(k => {
  const name = k.dataset.keys;
  k.innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map(x => `<button data-k="${x}" aria-label="${x === '⌫' ? '刪除' : x}">${x === '⌫' ? BACKSPACE : x}</button>`).join('');
  keypads[name] = { value: '', onChange: () => {} };
  k.addEventListener('pointerdown', e => {
    const b = e.target.closest('button'); if (!b || e.button > 0) return;
    e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch {}
    keyDown(b); pressKey(name, b.dataset.k);
  });
  const up = e => { const b = e.target.closest('button'); if (b) keyUp(b); };
  k.addEventListener('pointerup', up); k.addEventListener('pointercancel', up);
  k.addEventListener('click', e => { if (e.detail) return; const b = e.target.closest('button'); if (b) pressKey(name, b.dataset.k); });   // 只處理程式觸發的點擊（電腦鍵盤、測試）；手指和滑鼠已在 pointerdown 記過
});
function shake(el) { el?.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-9px)' }, { transform: 'translateX(7px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(2px)' }, { transform: 'translateX(0)' }], { duration: 380, easing: 'ease-out' }); }
function bump(el) { let s = bumps.get(el); if (!s) { s = new Spring(1, SP(.3, .5), .0005); bumps.set(el, s); } s.v = 1.05; s.vel = 0; s.to(1, SP(.3, .5)); }
const chipHTML = (p, extra = '') => `<button class="chip ${extra}" data-p="${p.id}" style="background:${grad(p.id)};${isLight(p.id) ? 'color:#2B2315' : ''}"><span>${pnameHTML(p.id)}</span><small>${yuan(st.bal[p.id] || 0)}</small></button>`;

/* ---------- 記一筆 ---------- */
const rec = { pool: 'food', tag: '' };
function initRecord(o) {
  rec.pool = [o.pool, rec.pool].find(live) || st.pools[0].id; rec.tag = ''; $('recNote').value = '';
  keypads.rec.value = ''; keypads.rec.amtEl = $('recAmt'); keypads.rec.onChange = drawRecAmt;
  drawRecord();
  requestAnimationFrame(() => $('recChips').querySelector('.on')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }));
}
function drawRecAmt(pressed) {
  const v = toCents(keypads.rec.value || '0'), b = st.bal[rec.pool] || 0, over = v > b;
  $('recV').innerHTML = `<small>¥</small>${keypads.rec.value || '0'}`;
  const was = $('recAmt').classList.contains('over'); $('recAmt').classList.toggle('over', over);
  $('recHint').innerHTML = over ? `${pnameHTML(rec.pool)}只剩 ${yuan(b)}<br>可先從別的池劃轉過來` : v > 0 ? `記下後<br>${pnameHTML(rec.pool)}剩 ${yuan(b - v)}` : `${pnameHTML(rec.pool)}<br>現有 ${yuan(b)}`;
  $('recGo').disabled = !(v > 0) || over || st.busy;
  if (pressed === true) { if (!was && over) shake($('recAmt')); else bump($('recV')); }
}
function drawRecord() {
  $('recChips').innerHTML = st.pools.map(p => chipHTML(p, p.id === rec.pool ? 'on' : '')).join('');
  const tags = st.tags.filter(t => t.pool_id === rec.pool);
  $('recTags').innerHTML = tags.map(t => `<span class="${t.name === rec.tag ? 'on' : ''}" data-t="${esc(t.name)}">${esc(t.name)}</span>`).join('') + `<span data-add>＋ 標籤</span>`;
  drawRecAmt();
}
$('recChips').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; rec.pool = c.dataset.p; rec.tag = ''; drawRecord(); c.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' }); });
$('recTags').addEventListener('click', e => {
  const t = e.target.closest('[data-t]'); if (t) { rec.tag = rec.tag === t.dataset.t ? '' : t.dataset.t; return drawRecord(); }
  const add = e.target.closest('[data-add]'); if (!add) return;
  const inp = document.createElement('input'); inp.placeholder = '新標籤'; inp.maxLength = 12; inp.enterKeyHint = 'done';
  add.replaceWith(inp); inp.focus();
  const done = async () => {
    const name = inp.value.trim(); inp.onblur = null;
    if (name) { try { await db.addTag(rec.pool, name); st.tags = cleanTags(await db.tags()); rec.tag = name; } catch (err) { toast(errText(err)); } }
    drawRecord();
  };
  inp.onblur = done; inp.onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); inp.blur(); } };
});
$('recGo').onclick = () => {
  const v = toCents(keypads.rec.value); const p = rec.pool;
  save(() => db.post('expense', [{ pool: p, amount: -v }], $('recNote').value.trim(), rec.tag, entryTime()), `已記下　${pname(p)} −${yuan(v)}`, `記一筆：${pname(p)} −${yuan(v)}`);
};

/* ---------- 劃轉 ---------- */
const tr = { from: 'food', to: 'team' };
function initTransfer(o) {
  tr.from = [o.from, selectedPool(), tr.from].find(live) || st.pools[0].id; if (!live(tr.to) || tr.to === tr.from) tr.to = st.pools.find(p => p.id !== tr.from).id;
  $('trNote').value = ''; keypads.tr.value = ''; keypads.tr.amtEl = $('trAmt'); keypads.tr.onChange = drawTrAmt; drawTransfer();
}
function drawTrAmt(pressed) {
  const v = toCents(keypads.tr.value || '0'), b = st.bal[tr.from] || 0, over = v > b;
  $('trV').innerHTML = `<small>¥</small>${keypads.tr.value || '0'}`;
  const was = $('trAmt').classList.contains('over'); $('trAmt').classList.toggle('over', over);
  $('trHint').innerHTML = over ? `${pnameHTML(tr.from)}只剩 ${yuan(b)}` : v > 0 ? `${pnameHTML(tr.from)}剩 ${yuan(b - v)}<br>${pnameHTML(tr.to)}變成 ${yuan((st.bal[tr.to] || 0) + v)}` : `${pnameHTML(tr.from)} → ${pnameHTML(tr.to)}`;
  $('trGo').disabled = !(v > 0) || over || st.busy;
  if (pressed === true) { if (!was && over) shake($('trAmt')); else bump($('trV')); }
}
function drawTransfer() {
  $('trFrom').innerHTML = st.pools.map(p => chipHTML(p, p.id === tr.from ? 'on' : '')).join('');
  $('trTo').innerHTML = st.pools.map(p => chipHTML(p, p.id === tr.to ? 'on' : p.id === tr.from ? 'off' : '')).join('');
  drawTrAmt();
}
$('trFrom').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; tr.from = c.dataset.p; if (tr.to === tr.from) tr.to = st.pools.find(p => p.id !== tr.from).id; drawTransfer(); });
$('trTo').addEventListener('click', e => { const c = e.target.closest('.chip'); if (!c) return; tr.to = c.dataset.p; drawTransfer(); });
$('trGo').onclick = async () => {
  const v = toCents(keypads.tr.value), f = tr.from, t = tr.to;
  if (f === 'save' && !(await ask('從存款池取錢', `確定要從存款池轉出 ¥${yuan(v)} 到${pname(t)}嗎？`, '轉出'))) return;
  save(() => db.post('transfer', [{ pool: f, amount: -v }, { pool: t, amount: v }], $('trNote').value.trim(), '', entryTime()), `已劃轉　${pname(f)} → ${pname(t)} ${yuan(v)}`, `劃轉：${pname(f)} → ${pname(t)} ${yuan(v)}`);
};

/* ---------- 收入（可拆到多個池） ---------- */
function initIncome() {
  $('incRows').innerHTML = st.pools.map(p => `<label class="inc-row"><i style="background:${grad(p.id)}"></i><span class="nm">${pnameHTML(p.id)}</span><small>現有 ${yuan(st.bal[p.id] || 0)}</small>
    <input inputmode="decimal" placeholder="0" data-p="${p.id}" enterkeyhint="next" autocomplete="off"></label>`).join('');
  $('incNote').value = ''; drawIncome();
}
function incLines() {
  const lines = []; let bad = false;
  $('incRows').querySelectorAll('input').forEach(i => {
    const s = i.value.trim(); if (!s) return;
    if (!/^\d{1,7}(\.\d{0,2})?$/.test(s)) { bad = true; return; }
    const c = toCents(s); if (c > 0) lines.push({ pool: i.dataset.p, amount: c });
  });
  return { lines, bad };
}
function drawIncome() {
  const { lines, bad } = incLines(), sum = lines.reduce((s, l) => s + l.amount, 0);
  $('incSum').textContent = bad ? '格式不對' : '¥' + yuan(sum);
  $('incGo').disabled = bad || !sum || st.busy;
}
$('incRows').addEventListener('input', drawIncome);
$('incRows').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return; e.preventDefault();
  const ins = [...$('incRows').querySelectorAll('input')], i = ins.indexOf(e.target);
  (ins[i + 1] || $('incNote')).focus();
});
$('incGo').onclick = () => {
  const { lines } = incLines(), sum = lines.reduce((s, l) => s + l.amount, 0);
  save(() => db.post('income', lines, $('incNote').value.trim(), '', entryTime()), `已存入 ¥${yuan(sum)}${lines.length > 1 ? `，分到 ${lines.length} 個池` : `　${pname(lines[0].pool)}`}`, `收入：¥${yuan(sum)}${lines.length > 1 ? `（分到 ${lines.length} 個池）` : `　${pname(lines[0].pool)}`}`);
};

/* ---------- 新增／編輯卡片（右上角「＋」新增；卡片左滑按「編輯」修改） ---------- */
const cp = { id: null, color: 'green' };
function initCard(o) {
  cp.id = o.id && live(o.id) ? o.id : null;
  $('sheetTitle').textContent = cp.id ? '編輯卡片' : '新增卡片';
  $('cpName').value = cp.id ? pname(cp.id) : '';
  const used = new Set(st.pools.map(p => colorKey(p.id)));
  cp.color = cp.id ? colorKey(cp.id) : Object.keys(PALETTE).find(k => !used.has(k)) || 'graphite';       // 新卡先挑一個還沒用過的顏色
  $('cpColors').innerHTML = Object.entries(PALETTE).map(([k, v]) => `<button data-c="${k}" style="background:${v.g}" aria-label="顏色"></button>`).join('');
  $('cpGo').textContent = cp.id ? '儲存' : '新增'; $('cpDel').hidden = !cp.id;
  drawCard();
  if (isDesk) setTimeout(() => $('cpName').focus(), 60);
}
function drawCard() {
  const name = $('cpName').value.trim(), col = PALETTE[cp.color], pv = $('cpPrev');
  pv.style.background = col.g; pv.classList.toggle('light', !!col.light);
  $('cpPrevN').innerHTML = name ? nameHTML(name) : '<span style="opacity:.5">卡片名稱</span>';
  $('cpPrevG').innerHTML = nameHTML(glyphFor(cp.id, name)); $('cpPrevA').innerHTML = splitY(cp.id ? st.bal[cp.id] || 0 : 0);
  $('cpColors').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.c === cp.color));
  const dup = !!name && st.pools.some(p => p.id !== cp.id && pname(p.id) === name);
  $('cpHint').textContent = dup ? '已經有一張同名的卡片' : !cp.id && st.pools.length >= 12 ? '最多 12 張卡片' : '';
  $('cpGo').disabled = !name || dup || st.busy || (!cp.id && st.pools.length >= 12);
}
$('cpName').addEventListener('input', drawCard);
$('cpName').addEventListener('keydown', e => { if (e.key !== 'Enter' || e.isComposing) return; e.preventDefault(); if ($('cpGo').disabled) e.target.blur(); else $('cpGo').click(); });
$('cpColors').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (!b) return; cp.color = b.dataset.c; drawCard(); });
$('cpGo').onclick = async () => {
  const name = $('cpName').value.trim(), id = cp.id, color = cp.color;
  if (st.busy || !name || !canWrite()) return; st.busy = true; drawCard();
  try {
    const was = id ? { name: pname(id), color: colorKey(id) } : null;
    const nid = id ? (await db.updatePool(id, name, color), null) : await db.addPool(name, color);
    if (nid) pushUndo({ t: 'addPool', id: nid, label: `新增卡片「${name}」` });
    else if (was.name !== name || was.color !== color) pushUndo({ t: 'editPool', id, name: was.name, color: was.color, label: `編輯卡片「${was.name}」` });
    closeSheet(); await refresh(); toast(id ? '已儲存' : `已新增「${name}」`);
    const i = cards.findIndex(c => c.p.id === nid);                                               // 新卡在最下面，滾過去讓它露出來
    if (i >= 0 && !isDesk) scroller.scrollTo({ top: Math.max(0, CARD_TOP + i * STEP + CARD_H + 120 + BOT - H()), behavior: 'smooth' });
  } catch (e) { toast(errText(e)); }
  finally { st.busy = false; drawCard(); }
};
$('cpDel').onclick = () => { const c = cards.find(x => x.p.id === cp.id); if (!c) return; closeSheet(); deleteCard(c); };

/* ---------- 統計與歷史流水（手機面板與電腦右欄共用） ---------- */
async function monthEntries(ym) {
  if (ym === st.ym) return st.entries;
  if (!st.cache.has(ym)) st.cache.set(ym, await db.entries(ym));
  return st.cache.get(ym);
}
function listHTML(cur) {
  if (!cur.length) return '<div class="empty">這個月沒有流水。</div>';
  let html = '', day = '';
  for (const e of cur) { const d = dayLabel(new Date(e.at)); if (d !== day) { html += `${day ? '</div>' : ''}<div class="dayhead">${d}</div><div class="list2">`; day = d; } html += txHTML(e, null, false); }
  return html + '</div>';
}
function summaryHTML(ui, cur, prev) {
  const spend = list => { const m = {}; for (const e of list) if (e.kind === 'expense') { const k = e.lines[0].pool_id; m[k] = (m[k] || 0) - e.lines[0].amount; } return m; };
  const inc = list => list.filter(e => e.kind === 'income').reduce((s, e) => s + e.lines.reduce((a, l) => a + l.amount, 0), 0);
  const a = spend(cur), b = spend(prev), ta = Object.values(a).reduce((x, y) => x + y, 0), tb = Object.values(b).reduce((x, y) => x + y, 0);
  const diff = tb ? Math.round((ta - tb) / tb * 100) : null;
  const max = Math.max(1, ...Object.values(a), ...Object.values(b));
  let html = `<div class="sumrow"><div>本月支出<b>${yuan0(ta)}</b><em class="${diff > 0 ? 'up' : 'down'}">${diff == null ? '上月沒有支出' : diff === 0 ? '與上月持平' : `比上月${diff > 0 ? '多' : '少'} ${Math.abs(diff)}%`}</em></div>
    <div>本月收入<b>${yuan0(inc(cur))}</b><em>上月 ${yuan0(inc(prev))}</em></div></div>`;
  const shown = [...st.pools, ...st.all.filter(p => p.archived && (a[p.id] || b[p.id]))];          // 已刪除的卡，這兩個月有支出的也列出來
  if (!shown.length) return html + '<div class="legend">還沒有卡片。</div>';
  const nmw = clamp(Math.max(...shown.map(p => [...pname(p.id)].reduce((w, ch) => w + (ch.charCodeAt(0) < 256 ? 8.5 : 15), 4))), 64, 128);   // 名稱欄跟著最長的名字變寬
  html += `<div class="bars" style="--nmw:${Math.ceil(nmw)}px">`;
  for (const p of shown) {
    const va = a[p.id] || 0, vb = b[p.id] || 0;
    html += `<div class="bar${ui.pool === p.id ? ' on' : ''}${p.archived ? ' gone' : ''}" data-pool="${p.id}"><span class="nm">${pnameHTML(p.id)}</span>
      <span class="tr"><i style="width:${va / max * 100}%;background:${grad(p.id)}"></i>${vb ? `<u style="left:calc(${vb / max * 100}% - 1px)"></u>` : ''}</span>
      <span class="v">${yuan0(va)}<small>上月 ${yuan0(vb)}</small></span></div>`;
    if (ui.pool === p.id) {
      const by = {}; for (const e of cur) if (e.kind === 'expense' && e.lines[0].pool_id === p.id) { const k = e.tag || '未分類'; by[k] = (by[k] || 0) - e.lines[0].amount; }
      const rows = Object.entries(by).sort((x, y) => y[1] - x[1]), tm = Math.max(1, ...rows.map(r => r[1]));
      html += `<div class="tagbars">${rows.length ? rows.map(([k, v]) => `<div>${esc(k)}<span><i style="width:${v / tm * 100}%;background:${solid(p.id)}"></i></span><b>${yuan0(v)}</b></div>`).join('') : '<div style="color:var(--muted)">這個月沒有支出</div>'}</div>`;
    }
  }
  return html + `</div><div class="legend">長條是本月支出，細線是上月位置。點一個池可以看標籤明細。</div>`;
}
function makeStatsUI(o) {
  const ui = { ym: st.ym, seg: 'sum', pool: null, ...o };
  ui.draw = async () => {
    ui.name.textContent = `${ui.ym.slice(0, 4)} 年 ${monthName(ui.ym)}`;
    ui.next.disabled = ui.ym >= st.ym;
    if (ui.seg) { ui.segEl.classList.toggle('r', ui.seg === 'list'); ui.segEl.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === ui.seg)); }
    const ym = ui.ym; let cur, prev;
    try { [cur, prev] = await Promise.all([monthEntries(ym), monthEntries(ymShift(ym, -1))]); }
    catch (e) { ui.body.innerHTML = `<div class="empty">${errText(e)}</div>`; return; }
    if (ym !== ui.ym) return;
    if (ui.both) { ui.body.innerHTML = summaryHTML(ui, cur, prev); ui.list.innerHTML = listHTML(cur); return; }
    ui.body.innerHTML = ui.seg === 'list' ? listHTML(cur) : summaryHTML(ui, cur, prev);
  };
  ui.body.addEventListener('click', e => { const b = e.target.closest('.bar'); if (!b) return; ui.pool = ui.pool === b.dataset.pool ? null : b.dataset.pool; ui.draw(); });
  ui.prev.onclick = () => { ui.ym = ymShift(ui.ym, -1); ui.pool = null; ui.draw(); };
  ui.next.onclick = () => { if (ui.ym < st.ym) { ui.ym = ymShift(ui.ym, 1); ui.pool = null; ui.draw(); } };
  ui.segEl?.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; ui.seg = b.dataset.v; ui.draw(); });
  return ui;
}
const sheetStats = makeStatsUI({ name: $('mName'), prev: $('mPrev'), next: $('mNext'), segEl: $('seg'), body: $('statBody') });
const deskStats = makeStatsUI({ name: $('dkMonth'), prev: $('dkPrev'), next: $('dkNext'), body: $('dkSum'), list: $('dkList'), both: true, seg: null });
function initStats(o) { sheetStats.ym = st.ym; sheetStats.seg = o.seg || 'sum'; sheetStats.pool = null; sheetStats.draw(); }
const drawStats = () => sheetStats.draw();
$('seeAll').onclick = e => openSheet('stats', e.currentTarget, { seg: 'list' });

/* ---------- 電腦右欄 ---------- */
function drawDesk(animate) {
  if (!isDesk) return;
  const pane = $('desk'), id = sel?.p.id;
  pane.classList.toggle('has-sel', !!id);
  $('dkTitle').innerHTML = id ? pnameHTML(id) : `${monthName(st.ym)}總覽`;
  $('dkSub').textContent = id ? `餘額 ¥${yuan(st.bal[id] || 0)}` : `${countCN(st.pools.length)}池共 ¥${yuan(Object.values(st.bal).reduce((a, b) => a + b, 0))}`;
  $('dkBack').hidden = $('dkEdit').hidden = !id;
  if (id) fillDetail(); else deskStats.draw();
  if (animate) $('dkBody').animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.9,.3,1)' });
}
$('dkBack').onclick = () => { sel = null; layout(); };
$('dkEdit').onclick = e => { if (sel) openSheet('card', e.currentTarget, { id: sel.p.id }); };
document.querySelectorAll('#desk [data-page]').forEach(b => b.onclick = () => openSheet(b.dataset.page, b, { pool: selectedPool(), from: selectedPool() }));

/* 依視窗寬度切換手機／電腦版面 */
function applyFormFactor() {
  isDesk = DESK_MQ.matches;
  app.classList.toggle('desk', isDesk);
  const slot = isDesk ? $('dkDetailSlot') : app;
  if (detail.parentElement !== slot) { if (isDesk) slot.appendChild(detail); else app.insertBefore(detail, app.querySelector('.edge')); }
  detail.style.cssText = '';
  if (isDesk) { mode = 'stack'; } else { sel = mode === 'detail' ? sel : null; detailO.set(mode === 'detail' ? 1 : 0); }
  metrics(); layout();
}
DESK_MQ.addEventListener('change', () => { if (mp.t > 0) closeSheet(); applyFormFactor(); applyLens(); sizeLens(); });

/* 電腦鍵盤：數字直接輸入金額，Enter 記下，Esc 關閉，N / I / T 開面板 */
document.addEventListener('keydown', e => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && !typing && mp.t === 0 && !$('dlgWrap').classList.contains('on')) { e.preventDefault(); return undoLast(); }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Escape') { if ($('dlgWrap').classList.contains('on')) return $('dlgNo').click(); if (mp.t > 0) { e.preventDefault(); return closeSheet(); } if (isDesk && sel) { sel = null; layout(); } return; }
  if (mp.t > 0 && (page === 'record' || page === 'transfer')) {
    const kp = page === 'record' ? 'rec' : 'tr', go = page === 'record' ? $('recGo') : $('trGo');
    if (e.key === 'Enter') { e.preventDefault(); if (!go.disabled) go.click(); return; }
    if (typing) return;
    const k = /^[0-9.]$/.test(e.key) ? e.key : e.key === 'Backspace' ? '⌫' : null;
    if (k) { e.preventDefault(); document.querySelector(`[data-keys="${kp}"] [data-k="${k}"]`)?.click(); }
    return;
  }
  if (mp.t > 0 || typing || !st.ready) return;
  const map = { n: 'record', i: 'income', t: 'transfer' }, name = map[e.key.toLowerCase()];
  if (name) { e.preventDefault(); const b = isDesk ? document.querySelector(`#desk [data-page="${name}"]`) : name === 'record' ? plusBtn : capBtns.find(x => x.dataset.page === name); openSheet(name, b, { pool: selectedPool(), from: selectedPool() }); }
});

/* ---------- 設定 ---------- */
async function initMenu() {
  const s = await db.session().catch(() => null);
  $('whoL').textContent = isCloud ? '帳號' : '資料'; $('who').textContent = isCloud ? (s?.user?.email || '') : '只存在這台裝置，不會上傳';
  $('signOut').querySelector('span').textContent = isCloud ? '登出' : '清除全部資料';
  for (const el of document.querySelectorAll('[data-local]')) el.hidden = isCloud;
  $('legacyBtn').hidden = !canMigrate(); drawBackupAge();
  drawTagMan();
}
function drawTagMan() {
  $('tagMan').innerHTML = st.pools.map(p => {
    const ts = st.tags.filter(t => t.pool_id === p.id);
    return `<div class="pl">${pnameHTML(p.id)}</div><div class="row">${ts.length ? ts.map(t => `<span>${esc(t.name)}<button data-del="${t.id}" aria-label="刪除標籤">✕</button></span>`).join('') : '<small style="color:var(--muted);font-size:12px">沒有標籤，記賬時可以新增</small>'}</div>`;
  }).join('');
}
$('tagMan').addEventListener('click', async e => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  try { await db.removeTag(Number(b.dataset.del)); st.tags = cleanTags(await db.tags()); drawTagMan(); } catch (err) { toast(errText(err)); }
});
topBtn.onclick = () => openSheet('menu', topBtn);
$('doneBtn').onclick = () => { if (mode === 'detail') { mode = 'stack'; layout(); } };
$('exportBtn').onclick = async () => {
  try {
    const rows = await db.exportAll(), kinds = { income: '收入', expense: '支出', transfer: '劃轉' };
    const lines = [['日期', '類型', '池', '金額', '標籤', '備註']];
    for (const e of rows) for (const l of e.lines) lines.push([new Date(e.at).toLocaleString('zh-HK', { hour12: false }), kinds[e.kind], pname(l.pool_id), (Number(l.amount) / 100).toFixed(2), e.tag, e.note]);
    const csv = '﻿' + lines.map(r => r.map(x => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `額度池-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('已匯出');
  } catch (err) { toast(errText(err)); }
};
$('signOut').onclick = async () => {
  if (isCloud) { if (!(await ask('登出', '登出後需要重新輸入電郵和密碼。', '登出'))) return; await db.signOut(); clearUndo(); closeSheet(); showLogin(); }
  else {
    if (!(await ask('清除全部資料', '這台裝置上的所有卡片和流水都會刪除，回到剛安裝的樣子。<br>沒有備份的話找不回來。', '清除', true))) return;
    if (st.all.some(p => (st.bal[p.id] || 0) !== 0) && !(await ask('真的要清除？', '賬上還有餘額。清除之後無法復原。', '全部清除', true))) return;
    localStorage.removeItem(db.key); localStorage.removeItem(BACKUP_KEY); clearUndo(); location.reload();
  }
};

/* ---------- 備份與恢復（本機模式）：一個 JSON 檔，包含卡片、標籤、流水 ---------- */
const BACKUP_KEY = 'pool-ledger-last-backup';
function drawBackupAge() {
  const t = Number(localStorage.getItem(BACKUP_KEY)), d = t ? Math.floor((Date.now() - t) / 864e5) : -1;
  $('backupAge').textContent = d < 0 ? '還沒備份過' : d === 0 ? '今天備份過' : `${d} 天前備份過`;
  $('backupAge').classList.toggle('stale', d < 0 ? st.entries.length > 0 : d >= 30);
}
async function backupText() { return JSON.stringify(await db.backup()); }
$('backupBtn').onclick = async () => {
  try {
    const name = `額度池備份-${new Date().toLocaleDateString('sv')}.json`, text = await backupText();
    const file = new File([text], name, { type: 'application/json' });
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {      // 手機：叫出分享面板，選「儲存到檔案」
      try { await navigator.share({ files: [file] }); } catch (e) { if (e?.name === 'AbortError') return; throw e; }
    } else {
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
    localStorage.setItem(BACKUP_KEY, Date.now()); drawBackupAge(); toast('已備份');
  } catch (err) { toast(errText(err)); }
};
/* 換一整份資料之後：撤銷紀錄作廢、畫面全部重畫 */
async function afterReplace() { clearUndo(); st.cache.clear(); st.ym = ymOf(new Date()); if (mode === 'detail') { mode = 'stack'; sel = null; layout(); } await refresh(); }
async function restoreBackup(text) {
  let data; try { data = JSON.parse(text); } catch { throw new LedgerError('BAD_BACKUP', { detail: '不是備份檔' }); }
  if (data?.app !== 'pool-ledger') throw new LedgerError('BAD_BACKUP', { detail: '不是額度池的備份檔' });
  const n = data.entries?.length || 0, when = data.exportedAt ? new Date(data.exportedAt).toLocaleDateString('sv') : '';
  if (!(await ask('用備份取代現有資料？', `備份檔${when ? `（${when}）` : ''}裡有 ${n} 筆流水。<br>這台裝置上現有的卡片和流水會被取代。`, '恢復', true))) return false;
  await db.restore(data); await afterReplace(); return true;
}
$('restoreBtn').onclick = () => { $('restoreFile').value = ''; $('restoreFile').click(); };
$('restoreFile').onchange = async e => {
  const f = e.target.files?.[0]; if (!f) return;
  try { if (await restoreBackup(await f.text())) { closeSheet(); toast('已恢復'); } } catch (err) { toast(errText(err)); }
};

/* ---------- 過渡：以前用雲端版的裝置，把賬一次搬到本機（只讀雲端，不改不刪） ---------- */
const WAS_CLOUD = 'pool-ledger-was-cloud', MIGRATED = 'pool-ledger-migrated';
const legacyDB = () => window.LedgerLegacyCloud;
const canMigrate = () => !isCloud && !!legacyDB() && !!localStorage.getItem(WAS_CLOUD);
async function migrateFromCloud() {
  const src = legacyDB(), before = await db.backup();
  try { if (!(await src.session())) return legacyLogin(); } catch (e) { if (e?.code === 'AUTH') return legacyLogin(); throw e; }
  toast('正在從雲端讀取…');
  const [pools, tags, entries, bal] = await Promise.all([src.pools(), src.tags(), src.exportAll(), src.balances()]);
  await db.restore({ pools, tags, entries });
  const mine = await db.balances(), diff = pools.find(p => (mine[p.id] || 0) !== (bal[p.id] || 0));
  if (diff) { await db.restore(before); await afterReplace(); throw new LedgerError('BAD_BACKUP', { detail: `「${diff.name}」的餘額和雲端對不上，沒有搬` }); }
  localStorage.setItem(MIGRATED, new Date().toISOString());
  await afterReplace(); closeSheet(); toast(`已搬到這台裝置：${entries.length} 筆流水`);
}
let legacyLoginOn = false;
function legacyLogin() {
  legacyLoginOn = true; $('lgNote').textContent = '登入原來的雲端帳號，把賬搬到這台裝置。只需要這一次。'; $('lgCancel').hidden = false; $('lgErr').textContent = ''; closeSheet(); $('login').classList.add('on');
}
$('lgCancel').onclick = () => { legacyLoginOn = false; $('login').classList.remove('on'); };
async function offerMigration() {
  if (legacyDB()?.sess) localStorage.setItem(WAS_CLOUD, '1');
  if (!canMigrate() || localStorage.getItem(MIGRATED)) return;
  const n = (await db.exportAll()).length;
  if (!(await ask('把雲端的賬搬到這台裝置？', `額度池現在不用登入，賬目只存在自己的裝置裡。<br>雲端的資料不會被刪除。${n ? `<br>這台裝置上現有的 ${n} 筆流水會被取代。` : ''}`, '搬過來', false, '以後再說'))) return toast('之後可以在設定裡搬');
  try { await migrateFromCloud(); } catch (err) { toast(errText(err)); }
}
$('legacyBtn').onclick = async () => {
  const n = (await db.exportAll()).length;
  if (n && !(await ask('從雲端再搬一次？', `這台裝置上現有的 ${n} 筆流水會被雲端的資料取代。`, '搬過來', true))) return;
  try { await migrateFromCloud(); } catch (err) { toast(errText(err)); }
};

/* ======================= 寫入：統一處理忙碌、錯誤、刷新 ======================= */
function canWrite() { if (isCloud && !navigator.onLine) { toast('離線中，暫時不能記賬'); return false; } return true; }
function errText(e) {
  if (e?.code === 'INSUFFICIENT') return `${pname(e.pool)}只剩 ¥${yuan(st.bal[e.pool] ?? 0)}`;
  if (e?.code === 'NOT_SIGNED_IN') { showLogin(); return '登入已過期，請重新登入'; }
  if (e?.code === 'POOL_NOT_EMPTY') return `${pname(e.pool)}裡還有 ¥${yuan(e.after)}，先劃轉走再刪`;
  if (e?.code === 'POOL_ARCHIVED') return '這筆流水牽涉已刪除的卡片，不能再刪';
  if (e?.code === 'NAME_TAKEN') return '已經有一張同名的卡片';
  if (e?.code === 'BAD_NAME') return '卡片名稱要 1 到 8 個字';
  if (e?.code === 'TOO_MANY') return '最多 12 張卡片';
  if (e?.code === 'BAD_POOL') return '這張卡片已經不在了';
  if (e?.code === 'BAD_BACKUP') return '沒有成功：' + (e.detail || '備份檔不對');
  if (e?.code === 'STORAGE') return '這台裝置的儲存空間滿了，剛才那筆沒有存進去';
  if (e?.code === 'AUTH') return e.detail === 'Invalid login credentials' ? '電郵或密碼不對' : e.detail || '登入失敗';
  if (e instanceof TypeError) return '連不上伺服器，請檢查網路';
  return '沒有成功：' + (e?.detail || e?.code || e?.message || '未知錯誤');
}
async function save(fn, okText, undoLabel) {
  if (st.busy || !canWrite()) return; st.busy = true; document.querySelectorAll('.go').forEach(b => b.disabled = true);
  try {
    const id = await fn(); st.newId = id; if (undoLabel) pushUndo({ t: 'post', id, label: undoLabel }); closeSheet(); await refresh(); toast(okText);
  } catch (e) {
    toast(errText(e)); if (e?.code === 'INSUFFICIENT') refresh();
  } finally { st.busy = false; if (page === 'record') drawRecord(); if (page === 'transfer') drawTransfer(); if (page === 'income') drawIncome(); }
}
async function entryDialog(id) {
  const e = findEntry(id); if (!e) return;
  const v = entryView(e), d = new Date(e.at);
  const detailTxt = e.kind === 'income' && e.lines.length > 1 ? e.lines.map(l => `${pname(l.pool_id)} +${yuan(l.amount)}`).join('、') : v.sub;
  const msg = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}<br>${esc(detailTxt)}　<b>${v.amt}</b>${e.tag && e.note ? `<br>標籤：${esc(e.tag)}` : ''}`;
  if (!(await ask(esc(v.title), msg, '刪除這筆', true, '關閉'))) return;
  if (!canWrite()) return;
  try { await removeEntry(id); await refresh(); if (page === 'stats' && mp.t === 1) drawStats(); drawDesk(); toast('已刪除'); }
  catch (err) { toast(err?.code === 'INSUFFICIENT' ? `刪除後${pname(err.pool)}會變成負數，先把錢劃轉回來再刪` : errText(err)); }
}

/* ======================= 撤銷：這台裝置上最近 3 次操作 =======================
   記一筆／收入／劃轉、刪除流水、卡片的新增／編輯／刪除，做完都會記一筆「怎麼還原」進 undoStack（最多 3 筆，存在 localStorage，關掉再開還在）。
   撤銷就是做相反的事，所以一樣受「不准為負」等規則約束：做不到就提示原因，那一步留在原處。只能撤銷，沒有重做。 */
const UNDO_KEY = 'pool-ledger-undo-' + db.mode, UNDO_MAX = 3;
let undoStack = []; try { undoStack = JSON.parse(localStorage.getItem(UNDO_KEY)) || []; } catch {}
function saveUndo() { try { localStorage.setItem(UNDO_KEY, JSON.stringify(undoStack)); } catch {} undoBtn.classList.toggle('off', !undoStack.length); }
function pushUndo(op) { undoStack.push(op); while (undoStack.length > UNDO_MAX) undoStack.shift(); saveUndo(); }
function clearUndo() { undoStack = []; saveUndo(); }
const findEntry = id => st.entries.find(x => x.id === id) || [...st.cache.values()].flat().find(x => x.id === id);
async function removeEntry(id) {                     // 刪除流水，並記下怎麼補回來
  const e = findEntry(id); await db.remove(id);
  if (e) { const v = entryView(e); pushUndo({ t: 'del', oldId: id, e: { kind: e.kind, lines: e.lines.map(l => ({ pool: l.pool_id, amount: l.amount })), note: e.note, tag: e.tag, at: e.at }, label: `刪除流水：${v.title} ${v.amt}` }); }
}
function undoErrText(e) {
  if (e?.code === 'INSUFFICIENT') return `撤銷不了：${pname(e.pool)}的錢已經用掉，撤銷後會變成負數`;
  if (e?.code === 'POOL_NOT_EMPTY') return `撤銷不了：${pname(e.pool)}裡已經有錢，先劃轉走`;
  if (e?.code === 'POOL_ARCHIVED') return '撤銷不了：牽涉的卡片已經刪除';
  if (e?.code === 'NAME_TAKEN') return '撤銷不了：已經有一張同名的卡片';
  if (e?.code === 'NOT_FOUND' || e?.code === 'BAD_POOL') return '這一步已經不存在，不用撤銷了';
  return errText(e);
}
async function undoLast() {
  const op = undoStack[undoStack.length - 1], n = undoStack.length;
  if (!op) return toast('沒有可以撤銷的操作');
  if (st.busy || !st.ready || !canWrite()) return;
  if (!(await ask('撤銷上一步？', `${esc(op.label)}${n > 1 ? `<br><small>之後還可以再撤銷 ${n - 1} 步</small>` : ''}`, '撤銷'))) return;
  if (st.busy) return; st.busy = true;
  try {
    if (op.t === 'post') await db.remove(op.id);
    else if (op.t === 'del') { const nid = await db.post(op.e.kind, op.e.lines, op.e.note, op.e.tag, op.e.at); for (const o of undoStack) if (o.t === 'post' && o.id === op.oldId) o.id = nid; st.newId = nid; }   // 補回來的流水是新編號，更早那一步若指著舊編號要跟著改
    else if (op.t === 'addPool') await db.removePool(op.id);
    else if (op.t === 'editPool') await db.updatePool(op.id, op.name, op.color);
    else if (op.t === 'delPool') await db.restorePool(op.id);
    undoStack.pop(); saveUndo(); await refresh(); if (page === 'stats' && mp.t === 1) drawStats(); toast('已撤銷　' + op.label);
  } catch (e) {
    if (e?.code === 'NOT_FOUND' || e?.code === 'BAD_POOL') { undoStack.pop(); saveUndo(); }       // 那筆已經不在了（例如在另一台裝置刪掉）：這一步作廢
    toast(undoErrText(e)); refresh().catch(() => {});
  } finally { st.busy = false; }
}
undoBtn.onclick = undoLast; saveUndo();

/* ======================= 對話框、提示 ======================= */
function ask(title, msg, okText = '確定', danger = false, noText = '取消') {
  return new Promise(res => {
    $('dlgT').innerHTML = title; $('dlgM').innerHTML = msg; $('dlgOk').textContent = okText; $('dlgNo').textContent = noText;
    $('dlgOk').classList.toggle('danger', danger); $('dlgWrap').classList.add('on');
    const done = v => { $('dlgWrap').classList.remove('on'); $('dlgOk').onclick = $('dlgNo').onclick = $('dlgWrap').onclick = null; res(v); };
    $('dlgOk').onclick = ev => { ev.stopPropagation(); done(true); }; $('dlgNo').onclick = ev => { ev.stopPropagation(); done(false); };
    $('dlgWrap').onclick = ev => { if (ev.target === $('dlgWrap')) done(false); };
  });
}
const toastEl = $('toast'), ty = new Spring(-90, SP(.5, .72), .1); let tt;
function toast(s) { toastEl.textContent = s; ty.to(TOP + 10, SP(.5, .7)); clearTimeout(tt); tt = setTimeout(() => ty.to(-90, SP(.45, 1)), 2200); }
function renderToast() { toastEl.style.transform = `translate3d(-50%,${ty.v}px,0)`; }

/* ======================= 資料載入 ======================= */
const CACHE_KEY = 'pool-ledger-snapshot';
function applyData(d, animate) {
  st.all = d.pools; st.pools = d.pools.filter(p => !p.archived); st.bal = d.bal; st.tags = cleanTags(d.tags); st.entries = d.entries; st.ym = d.ym;
  if (sigOf(st.pools) !== poolSig) buildCards();
  for (const c of cards) animate ? c.num.to(st.bal[c.p.id] || 0, SP(.9, 1)) : c.num.set(st.bal[c.p.id] || 0);
  totals(); fillRecent(); fillDetail(); drawDesk(); kick();
}
async function refresh() {
  const ym = ymOf(new Date());
  const [pools, bal, tags, entries] = await Promise.all([db.pools(), db.balances(), db.tags(), db.entries(ym)]);
  st.cache.clear();
  const d = { pools, bal, tags, entries, ym };
  applyData(d, st.ready);
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch {}
  st.ready = true;
  setTimeout(() => { st.newId = null; }, 1500);
}
function showLogin() { $('login').classList.add('on'); $('boot').classList.add('gone'); }
$('login').addEventListener('submit', async e => {
  e.preventDefault(); $('lgErr').textContent = ''; $('lgGo').disabled = true; $('lgGo').textContent = '登入中…';
  try {
    if (legacyLoginOn) { await legacyDB().signIn($('lgEmail').value.trim(), $('lgPass').value); legacyLoginOn = false; $('login').classList.remove('on'); $('lgPass').value = ''; await migrateFromCloud(); }
    else { await db.signIn($('lgEmail').value.trim(), $('lgPass').value); await refresh(); $('login').classList.remove('on'); }
  } catch (err) { $('lgErr').textContent = errText(err); }
  finally { $('lgGo').disabled = false; $('lgGo').textContent = '登入'; }
});
function setOffline() { app.classList.toggle('is-offline', isCloud && !navigator.onLine); }
addEventListener('online', () => { setOffline(); if (st.ready) refresh().catch(() => {}); });
addEventListener('offline', setOffline);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && st.ready && mp.t === 0) refresh().catch(() => {}); });

async function boot() {
  $('modeTag').hidden = true; setOffline();
  if (!isCloud) navigator.storage?.persist?.().catch(() => {});      // 請瀏覽器別自動清掉這份資料（裝到主畫面後本來就不會清）
  try {
    if (isCloud && !(await db.session())) { showLogin(); return; }
    await refresh();
  } catch (e) {
    const snap = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (snap) { applyData(snap, false); st.ready = true; toast('連不上伺服器，顯示的是上次的資料'); }
    else if (e?.code === 'NOT_SIGNED_IN' || e?.code === 'AUTH') showLogin();
    else toast(errText(e));
  }
  $('boot').classList.add('gone');
  (window.requestIdleCallback || setTimeout)(prewarm, { timeout: 800 });
  if (st.ready) offerMigration().catch(() => {});
}
/* 預熱詳情頁，第一次點開不頓 */
function prewarm() { if (!cards.length || mode !== 'stack' || isDesk) return; sel = cards[0]; fillDetail(); detail.style.opacity = '.002';
  const warmLens = sizeLens() && !lensOn; if (warmLens) blob.style.opacity = '.002';      // 透鏡的濾鏡也先畫一次，第一次按底欄不頓
  requestAnimationFrame(() => requestAnimationFrame(() => { if (mode === 'stack') { detail.style.opacity = '0'; sel = null; } if (warmLens && !lensOn) blob.style.opacity = 0; })); }

/* ======================= 玻璃細節 ======================= */
const glassEls = [...document.querySelectorAll('.glass')];
app.addEventListener('pointermove', e => {
  if (g || scrolling || e.pointerType === 'touch') return;
  for (const el of glassEls) { const r = el.getBoundingClientRect(); if (!r.width) continue;
    el.style.setProperty('--lx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
    el.style.setProperty('--ly', clamp((e.clientY - r.top) / r.height, -.4, 1.4) * 100 + '%'); }
}, { passive: true });
/* Chrome / Edge：SVG 位移貼圖做邊緣折射（Safari 不支援，自動略過） */
function lens(id, w, h, r, bezel, scale) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d'), img = cx.createImageData(w, h), d = img.data;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const px = x + .5 - w / 2, py = y + .5 - h / 2, qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
    const sdist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r, depth = -sdist;
    let nx = 0, ny = 0, m = 0;
    if (depth > 0 && depth < bezel) {
      const t = 1 - depth / bezel; m = t * t * (3 - 2 * t);
      if (qx > 0 && qy > 0) { const L = Math.hypot(qx, qy) || 1; nx = qx / L * Math.sign(px); ny = qy / L * Math.sign(py); }
      else if (qx > qy) nx = Math.sign(px); else ny = Math.sign(py);
    }
    const o = (y * w + x) * 4; d[o] = 128 - nx * m * 127; d[o + 1] = 128 - ny * m * 127; d[o + 2] = 128; d[o + 3] = 255;
  }
  cx.putImageData(img, 0, 0);
  $('defs').insertAdjacentHTML('beforeend', `<filter id="${id}" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
    <feImage href="${cv.toDataURL()}" x="0" y="0" width="${w}" height="${h}" result="map" preserveAspectRatio="none"/>
    <feGaussianBlur in="SourceGraphic" stdDeviation="2.5" result="b"/><feDisplacementMap in="b" in2="map" scale="${scale}" xChannelSelector="R" yChannelSelector="G"/></filter>`);
}
function applyLens() {
  if (!navigator.userAgentData) return;
  const w = Math.round(capsule.offsetWidth), h = Math.round(capsule.offsetHeight); if (!w) return;
  $('defs').innerHTML = ''; lens('lens-cap', w, h, h / 2, 18, 36);
  const f = 'url(#lens-cap) saturate(1.9) brightness(1.05)'; capsule.style.backdropFilter = f; capsule.style.webkitBackdropFilter = f;
}

/* 透鏡的折射：一張位移貼圖。中間不動（放大由複製內容的 scale 負責），邊緣一圈往外取樣、越靠邊取得越遠，
   像魚眼一樣把透鏡外面的圖形擠進邊上；三個色版用不同強度各位移一次，分別染成青、洋紅、黃再相乘，
   對得上的地方還原成原色，對不上的邊緣就是色散。
   濾鏡是掛在透鏡內容（.lens-in 的背景圖）上的普通 filter，Safari 和 iPhone 都支援（backdrop-filter 用 SVG 濾鏡只有 Chrome 支援）。 */
let lensN = 0;
function buildLens() {
  const { w, h, e } = LENS, fw = w + 2 * e, k = 2, W2 = fw * k, H2 = h * k, r = h / 2, bezX = Math.min(26, h * .32), bezY = 9, A = e - 4;   // 上下的折射帶要窄，不能壓到圖示和文字
  const cv = document.createElement('canvas'); cv.width = W2; cv.height = H2; const cx = cv.getContext('2d'), img = cx.createImageData(W2, H2), d = img.data;
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
    const px = (x + .5) / k - fw / 2, py = (y + .5) / k - h / 2, qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
    const depth = r - Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - Math.min(Math.max(qx, qy), 0);
    let nx = 0, ny = 0, f = 0;
    if (depth > 0) {
      if (qx > 0 && qy > 0) { const L = Math.hypot(qx, qy) || 1; nx = qx / L * Math.sign(px); ny = qy / L * Math.sign(py); } else if (qx > qy) nx = Math.sign(px); else ny = Math.sign(py);
      const t = clamp(1 - depth / (bezY + (bezX - bezY) * nx * nx)); f = t * t;
    }
    const o = (y * W2 + x) * 4; d[o] = 128 + nx * f * 127; d[o + 1] = 128 + ny * f * 127 * .3; d[o + 2] = 128; d[o + 3] = 255;   // 上下沒有東西可擠，位移小一些
  }
  cx.putImageData(img, 0, 0);
  const id = 'lens-blob-' + (++lensN), disp = (s, res) => `<feDisplacementMap in="SourceGraphic" in2="map" scale="${(2 * A * s).toFixed(1)}" xChannelSelector="R" yChannelSelector="G" result="${res}"/>`;
  $('defsLens').innerHTML = `<filter id="${id}" x="0" y="0" width="${fw}" height="${h}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
    <feImage href="${cv.toDataURL()}" x="0" y="0" width="${fw}" height="${h}" preserveAspectRatio="none" result="map"/>
    ${disp(.74, 'd1')}<feColorMatrix in="d1" type="matrix" values="1 0 0 0 0  0 0 0 0 1  0 0 0 0 1  0 0 0 1 0" result="c"/>
    ${disp(.87, 'd2')}<feColorMatrix in="d2" type="matrix" values="0 0 0 0 1  0 1 0 0 0  0 0 0 0 1  0 0 0 1 0" result="m"/>
    ${disp(1, 'd3')}<feColorMatrix in="d3" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 1 0 0  0 0 0 1 0" result="y"/>
    <feBlend in="c" in2="m" mode="multiply" result="cm"/><feBlend in="cm" in2="y" mode="multiply"/></filter>`;
  lensIn.style.filter = lensIn.style.webkitFilter = `url(#${id})`;
}

/* ======================= 啟動 ======================= */
let rT; addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => { metrics(); applyLens(); sizeLens(); if (mode === 'detail' || isDesk) layout(); else cards.forEach((c, i) => c.y.set(CARD_TOP + i * STEP)); if (mp.t === 1) measure(); kick(); }, 80); });
applyFormFactor(); applyLens(); sizeLens(); boot();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
