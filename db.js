/* 資料層：同一套介面，兩種實作
   - CloudDB：Supabase（登入、資料庫函數保證不為負）
   - LocalDB：本機演示，規則與資料庫函數一致
   金額一律是「分」為單位的整數。 */

class LedgerError extends Error {
  constructor(code, info = {}) { super(code); this.code = code; Object.assign(this, info); }
}
function parseDbError(msg) {
  const m = /INSUFFICIENT:(\w+):(-?\d+)/.exec(msg || '');
  if (m) return new LedgerError('INSUFFICIENT', { pool: m[1], after: Number(m[2]) });
  for (const c of ['NOT_SIGNED_IN', 'BAD_LINES', 'BAD_POOL', 'BAD_AMOUNT', 'NOT_FOUND', 'BAD_KIND'])
    if ((msg || '').includes(c)) return new LedgerError(c);
  return new LedgerError('UNKNOWN', { detail: msg });
}
const monthRange = ym => {           // 'YYYY-MM' → 當地時間的 [起, 迄)
  const [y, m] = ym.split('-').map(Number);
  return [new Date(y, m - 1, 1), new Date(y, m, 1)];
};

const DEFAULT_POOLS = [
  { id: 'food', name: '吃飯池', sort: 1 }, { id: 'ai', name: 'ai池', sort: 2 }, { id: 'team', name: '團建池', sort: 3 },
  { id: 'misc', name: '雜項池', sort: 4 }, { id: 'save', name: '存款池', sort: 5 },
];
const DEFAULT_TAGS = { food: ['正餐', '零食', '水'], ai: ['訂閱', 'API'], team: ['團建', '請客'], misc: ['日用', '文具'], save: [] };

/* ---------------- 本機演示 ---------------- */
class LocalDB {
  constructor() { this.mode = 'local'; this.key = 'pool-ledger-demo-v1'; this._load(); }
  _load() {
    try { this.s = JSON.parse(localStorage.getItem(this.key)); } catch { this.s = null; }
    if (!this.s) {
      this.s = { seq: 1, entries: [], tags: [] };
      for (const p of DEFAULT_POOLS) DEFAULT_TAGS[p.id].forEach((n, i) => this.s.tags.push({ id: this.s.seq++, pool_id: p.id, name: n, sort: i + 1 }));
      this._save();
    }
  }
  _save() { localStorage.setItem(this.key, JSON.stringify(this.s)); }
  _balances(entries = this.s.entries) {
    const b = Object.fromEntries(DEFAULT_POOLS.map(p => [p.id, 0]));
    for (const e of entries) for (const l of e.lines) b[l.pool_id] += l.amount;
    return b;
  }
  _check(entries, pools) {
    const b = this._balances(entries);
    for (const p of pools) if (b[p] < 0) throw new LedgerError('INSUFFICIENT', { pool: p, after: b[p] });
  }
  async session() { return { user: { email: '本機演示' } }; }
  async signIn() {} async signOut() {}
  async pools() { return DEFAULT_POOLS.map(p => ({ ...p })); }
  async balances() { return this._balances(); }
  async tags() { return this.s.tags.map(t => ({ ...t })).sort((a, b) => a.sort - b.sort); }
  async entries(ym) {
    const [a, b] = monthRange(ym);
    return this.s.entries.filter(e => { const t = new Date(e.at); return t >= a && t < b; })
      .sort((x, y) => new Date(y.at) - new Date(x.at) || y.id - x.id).map(e => structuredClone(e));
  }
  async post(kind, lines, note = '', tag = '', at = new Date()) {
    validate(kind, lines);
    const e = { id: this.s.seq++, kind, at: new Date(at).toISOString(), note, tag, lines: lines.map(l => ({ pool_id: l.pool, amount: l.amount })) };
    const next = [...this.s.entries, e];
    this._check(next, [...new Set(lines.map(l => l.pool))]);
    this.s.entries = next; this._save(); return e.id;
  }
  async remove(id) {
    const e = this.s.entries.find(x => x.id === id); if (!e) throw new LedgerError('NOT_FOUND');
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
  if (lines.some(l => !DEFAULT_POOLS.some(p => p.id === l.pool))) throw new LedgerError('BAD_POOL');
  const sum = amts.reduce((a, b) => a + b, 0);
  if (kind === 'income' && (lines.length < 1 || amts.some(a => a < 0))) throw new LedgerError('BAD_LINES');
  if (kind === 'expense' && (lines.length !== 1 || sum >= 0)) throw new LedgerError('BAD_LINES');
  if (kind === 'transfer' && (lines.length !== 2 || sum !== 0 || lines[0].pool === lines[1].pool)) throw new LedgerError('BAD_LINES');
}

/* ---------------- Supabase ---------------- */
class CloudDB {
  constructor(url, key) {
    this.mode = 'cloud'; this.url = url.replace(/\/$/, ''); this.key = key; this.skey = 'pool-ledger-session';
    try { this.sess = JSON.parse(localStorage.getItem(this.skey)); } catch { this.sess = null; }
  }
  _store(s) { this.sess = s; s ? localStorage.setItem(this.skey, JSON.stringify(s)) : localStorage.removeItem(this.skey); }
  async _auth(grant, body) {
    const r = await fetch(`${this.url}/auth/v1/token?grant_type=${grant}`, {
      method: 'POST', headers: { apikey: this.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new LedgerError('AUTH', { detail: j.error_description || j.msg || j.message || r.statusText });
    this._store({ access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in - 60) * 1000, user: j.user });
  }
  async session() {
    if (!this.sess) return null;
    if (Date.now() > this.sess.exp) {
      try { await this._auth('refresh_token', { refresh_token: this.sess.refresh }); }
      catch (e) { if (navigator.onLine) this._store(null); throw e; }
    }
    return this.sess;
  }
  async signIn(email, password) { await this._auth('password', { email, password }); await this._rpc('ensure_pools', {}); }
  async signOut() { this._store(null); }
  async _req(path, opt = {}) {
    await this.session(); if (!this.sess) throw new LedgerError('NOT_SIGNED_IN');
    const r = await fetch(`${this.url}${path}`, { ...opt, headers: {
      apikey: this.key, Authorization: `Bearer ${this.sess.access}`, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
    const text = await r.text(); const j = text ? JSON.parse(text) : null;
    if (!r.ok) throw parseDbError(j && (j.message || j.hint) || r.statusText);
    return j;
  }
  _rpc(fn, args) { return this._req(`/rest/v1/rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) }); }
  async pools() { return this._req('/rest/v1/pools?select=id,name,sort&order=sort'); }
  async balances() {
    const rows = await this._req('/rest/v1/balances?select=pool_id,balance');
    return Object.fromEntries(rows.map(r => [r.pool_id, Number(r.balance)]));
  }
  async tags() { return this._req('/rest/v1/tags?select=id,pool_id,name,sort&order=sort'); }
  async entries(ym) {
    const [a, b] = monthRange(ym);
    const rows = await this._req(`/rest/v1/entries?select=id,kind,at,note,tag,entry_lines(pool_id,amount)` +
      `&at=gte.${encodeURIComponent(a.toISOString())}&at=lt.${encodeURIComponent(b.toISOString())}&order=at.desc,id.desc`);
    return rows.map(r => ({ id: r.id, kind: r.kind, at: r.at, note: r.note, tag: r.tag, lines: r.entry_lines.map(l => ({ pool_id: l.pool_id, amount: Number(l.amount) })) }));
  }
  async post(kind, lines, note = '', tag = '', at = new Date()) {
    validate(kind, lines);
    return this._rpc('post_entry', { kind, lines, note, tag, at: new Date(at).toISOString() });
  }
  async remove(id) { await this._rpc('delete_entry', { entry: id }); }
  async addTag(pool_id, name) {
    await this._req('/rest/v1/tags?on_conflict=user_id,pool_id,name', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' },
      body: JSON.stringify({ pool_id, name, sort: Date.now() % 100000 }) });
  }
  async removeTag(id) { await this._req(`/rest/v1/tags?id=eq.${id}`, { method: 'DELETE' }); }
  async exportAll() {
    const rows = await this._req('/rest/v1/entries?select=id,kind,at,note,tag,entry_lines(pool_id,amount)&order=at');
    return rows.map(r => ({ ...r, lines: r.entry_lines }));
  }
}

const cfg = window.LEDGER_CONFIG || {};
window.LedgerDB = cfg.supabaseUrl && cfg.supabaseAnonKey ? new CloudDB(cfg.supabaseUrl, cfg.supabaseAnonKey) : new LocalDB();
window.LedgerError = LedgerError;
