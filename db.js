/* 資料層：賬目只存在這台裝置（localStorage），不登入、不連任何伺服器。
   金額一律是「分」為單位的整數。規則：任何卡的餘額都不能變成負數。 */

class LedgerError extends Error {
  constructor(code, info = {}) { super(code); this.code = code; Object.assign(this, info); }
}
/* pools() 回傳所有卡，包含已刪除的（archived：流水還要靠它顯示名稱）；addPool / updatePool / removePool / restorePool 管理卡片 */
const monthRange = ym => {           // 'YYYY-MM' → 當地時間的 [起, 迄)
  const [y, m] = ym.split('-').map(Number);
  return [new Date(y, m - 1, 1), new Date(y, m, 1)];
};

/* 第一次使用時預設的五張卡；之後卡片由用戶自己增、刪、改名 */
const DEFAULT_POOLS = [
  { id: 'food', name: '吃飯池', sort: 1, color: 'green' }, { id: 'ai', name: 'ai池', sort: 2, color: 'indigo' }, { id: 'team', name: '團建池', sort: 3, color: 'wine' },
  { id: 'misc', name: '雜項池', sort: 4, color: 'graphite' }, { id: 'save', name: '存款池', sort: 5, color: 'gold' },
];
const MAX_POOLS = 12, MAX_NAME = 8;
const DEFAULT_TAGS = { food: ['正餐', '零食', '水'], ai: ['訂閱', 'API'], team: ['團建', '請客'], misc: ['日用', '文具'], save: [] };

/* 檢查一份備份是否完整、合規，回傳整理過的 { pools, tags, entries, seq }；不合格丟 BAD_BACKUP */
function cleanBackup(d) {
  const bad = why => new LedgerError('BAD_BACKUP', { detail: why });
  if (!d || typeof d !== 'object' || !Array.isArray(d.pools) || !Array.isArray(d.entries)) throw bad('格式不對');
  const str = (v, n) => String(v ?? '').slice(0, n), ids = new Set();
  const pools = d.pools.map((p, i) => {
    const id = str(p?.id, 40), name = str(p?.name, 40).trim();
    if (!/^\w+$/.test(id) || ids.has(id) || !name) throw bad('卡片資料不對');
    ids.add(id); return { id, name, sort: Number.isFinite(+p.sort) ? +p.sort : i + 1, color: str(p.color, 20), archived: !!p.archived };
  });
  if (!pools.length || pools.filter(p => !p.archived).length > MAX_POOLS) throw bad('卡片數量不對');
  let seq = 1; const eids = new Set(), bal = Object.fromEntries(pools.map(p => [p.id, 0]));
  const entries = d.entries.map(e => {
    const id = Number(e?.id), at = new Date(e?.at), lines = (e?.lines || []).map(l => ({ pool_id: str(l?.pool_id, 40), amount: Number(l?.amount) }));
    if (!Number.isSafeInteger(id) || id < 1 || eids.has(id) || isNaN(at) || !['income', 'expense', 'transfer'].includes(e.kind)) throw bad('流水資料不對');
    if (!lines.length || lines.some(l => !ids.has(l.pool_id) || !Number.isSafeInteger(l.amount) || l.amount === 0)) throw bad('流水金額不對');
    eids.add(id); seq = Math.max(seq, id + 1); for (const l of lines) bal[l.pool_id] += l.amount;
    return { id, kind: e.kind, at: at.toISOString(), note: str(e.note, 200), tag: str(e.tag, 40), lines };
  });
  for (const p of pools) if (bal[p.id] < 0) throw bad('有卡片的餘額是負數');
  const tags = (Array.isArray(d.tags) ? d.tags : []).filter(t => ids.has(String(t?.pool_id)) && str(t?.name, 40).trim())
    .map((t, i) => ({ pool_id: String(t.pool_id), name: str(t.name, 40).trim(), sort: Number.isFinite(+t.sort) ? +t.sort : i + 1 }));
  return { pools, tags, entries, seq };
}

/* ---------------- 本機儲存 ---------------- */
class LocalDB {
  constructor() { this.mode = 'local'; this.key = 'pool-ledger-demo-v1'; this._load(); }
  _load() {
    try { this.s = JSON.parse(localStorage.getItem(this.key)); } catch { this.s = null; }
    if (!this.s) {
      this.s = { seq: 1, entries: [], tags: [] };
      for (const p of DEFAULT_POOLS) DEFAULT_TAGS[p.id].forEach((n, i) => this.s.tags.push({ id: this.s.seq++, pool_id: p.id, name: n, sort: i + 1 }));
      this._save();
    }
    if (!this.s.pools) { this.s.pools = DEFAULT_POOLS.map(p => ({ ...p, archived: false })); this._save(); }   // 舊版演示資料沒有這個欄位
  }
  _save() {
    try { localStorage.setItem(this.key, JSON.stringify(this.s)); }
    catch (e) { this._load(); throw new LedgerError('STORAGE'); }             // 存不進去（空間滿了）：退回上次存好的狀態，不讓畫面和儲存不一致
  }
  /* 完整備份：卡片、標籤、流水。restore() 讀的就是這個格式 */
  async backup() { return { app: 'pool-ledger', version: 1, exportedAt: new Date().toISOString(), pools: structuredClone(this.s.pools), tags: structuredClone(this.s.tags), entries: structuredClone(this.s.entries) }; }
  /* 用一份備份取代這台裝置上的全部資料。先整份檢查，不合格就什麼都不動 */
  async restore(data) {
    const c = cleanBackup(data), prev = this.s; let seq = c.seq;
    this.s = { seq: 0, pools: c.pools, entries: c.entries, tags: c.tags.map(t => ({ id: seq++, ...t })) }; this.s.seq = seq;
    try { this._save(); } catch (e) { this.s = prev; throw e; }
    return { pools: c.pools.filter(p => !p.archived).length, entries: c.entries.length };
  }
  _balances(entries = this.s.entries) {
    const b = Object.fromEntries(this.s.pools.map(p => [p.id, 0]));
    for (const e of entries) for (const l of e.lines) b[l.pool_id] = (b[l.pool_id] || 0) + l.amount;
    return b;
  }
  _check(entries, pools) {
    const b = this._balances(entries);
    for (const p of pools) if (b[p] < 0) throw new LedgerError('INSUFFICIENT', { pool: p, after: b[p] });
  }
  async pools() { return this.s.pools.map(p => ({ ...p })).sort((a, b) => a.sort - b.sort); }
  _live(id) { return this.s.pools.find(p => p.id === id && !p.archived); }
  _name(name, except) {
    const nm = String(name ?? '').trim();
    if ([...nm].length < 1 || [...nm].length > MAX_NAME) throw new LedgerError('BAD_NAME');
    if (this.s.pools.some(p => !p.archived && p.name === nm && p.id !== except)) throw new LedgerError('NAME_TAKEN');
    return nm;
  }
  async addPool(name, color = '') {
    const nm = this._name(name);
    if (this.s.pools.filter(p => !p.archived).length >= MAX_POOLS) throw new LedgerError('TOO_MANY');
    let id; do id = 'p' + (this.s.seq++); while (this.s.pools.some(p => p.id === id));
    this.s.pools.push({ id, name: nm, sort: Math.max(0, ...this.s.pools.map(p => p.sort)) + 1, color, archived: false });
    this._save(); return id;
  }
  async updatePool(id, name, color) {
    const p = this._live(id); if (!p) throw new LedgerError('BAD_POOL');
    p.name = this._name(name, id); if (color != null) p.color = color; this._save();
  }
  async removePool(id) {
    const p = this._live(id); if (!p) throw new LedgerError('BAD_POOL');
    const b = this._balances()[id] || 0; if (b !== 0) throw new LedgerError('POOL_NOT_EMPTY', { pool: id, after: b });
    p.archived = true; this._save();
  }
  async restorePool(id) {
    const p = this.s.pools.find(x => x.id === id && x.archived); if (!p) throw new LedgerError('BAD_POOL');
    this._name(p.name, id);
    if (this.s.pools.filter(x => !x.archived).length >= MAX_POOLS) throw new LedgerError('TOO_MANY');
    p.archived = false; this._save();
  }
  async balances() { return this._balances(); }
  async tags() { return this.s.tags.map(t => ({ ...t })).sort((a, b) => a.sort - b.sort); }
  async entries(ym) {
    const [a, b] = monthRange(ym);
    return this.s.entries.filter(e => { const t = new Date(e.at); return t >= a && t < b; })
      .sort((x, y) => new Date(y.at) - new Date(x.at) || y.id - x.id).map(e => structuredClone(e));
  }
  async post(kind, lines, note = '', tag = '', at = new Date()) {
    validate(kind, lines);
    if (lines.some(l => !this._live(l.pool))) throw new LedgerError('BAD_POOL');
    const e = { id: this.s.seq++, kind, at: new Date(at).toISOString(), note, tag, lines: lines.map(l => ({ pool_id: l.pool, amount: l.amount })) };
    const next = [...this.s.entries, e];
    this._check(next, [...new Set(lines.map(l => l.pool))]);
    this.s.entries = next; this._save(); return e.id;
  }
  async remove(id) {
    const e = this.s.entries.find(x => x.id === id); if (!e) throw new LedgerError('NOT_FOUND');
    if (e.lines.some(l => !this._live(l.pool_id))) throw new LedgerError('POOL_ARCHIVED');
    const next = this.s.entries.filter(x => x.id !== id);
    this._check(next, e.lines.map(l => l.pool_id));
    this.s.entries = next; this._save();
  }
  async addTag(pool_id, name) {
    if (this.s.tags.some(t => t.pool_id === pool_id && t.name === name)) return;
    const sort = Math.max(0, ...this.s.tags.filter(t => t.pool_id === pool_id).map(t => t.sort)) + 1;
    this.s.tags.push({ id: this.s.seq++, pool_id, name, sort }); this._save();
  }
  async removeTag(id) { this.s.tags = this.s.tags.filter(t => t.id !== id); this._save(); }
  async exportAll() { return structuredClone(this.s.entries); }
}
function validate(kind, lines) {
  const amts = lines.map(l => l.amount);
  if (amts.some(a => !Number.isInteger(a) || a === 0)) throw new LedgerError('BAD_AMOUNT');
  if (lines.some(l => !l.pool)) throw new LedgerError('BAD_POOL');
  const sum = amts.reduce((a, b) => a + b, 0);
  if (kind === 'income' && (lines.length < 1 || amts.some(a => a < 0))) throw new LedgerError('BAD_LINES');
  if (kind === 'expense' && (lines.length !== 1 || sum >= 0)) throw new LedgerError('BAD_LINES');
  if (kind === 'transfer' && (lines.length !== 2 || sum !== 0 || lines[0].pool === lines[1].pool)) throw new LedgerError('BAD_LINES');
}

window.LedgerDB = new LocalDB();
window.LedgerError = LedgerError;
