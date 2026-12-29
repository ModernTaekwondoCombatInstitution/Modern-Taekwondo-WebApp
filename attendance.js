/* Modern Taekwondo Attendance - PWA
   Data is stored on the phone (IndexedDB). Backup / Excel / Google Sheets sync are in Settings. */
(() => {
'use strict';

/* ============ helpers ============ */
const APP_VERSION = '13.3';
const TZ = 'Asia/Kuala_Lumpur';
const DB_NAME = 'mt-webapp-attendance', STORE = 'kv', KEY = 'data';
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MON3 = MONTHS.map(m => m.slice(0, 3));
const DOWS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
let ROOT = document;
const $ = (s, r = ROOT) => r.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const clone = o => JSON.parse(JSON.stringify(o));
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

function nowKL() {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const g = t => p.find(x => x.type === t).value;
  let h = g('hour'); if (h === '24') h = '00';
  return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${h}:${g('minute')}` };
}
const parseDate = d => d.split('-').map(Number);
const dowOf = d => { const [y, m, dd] = parseDate(d); return new Date(Date.UTC(y, m - 1, dd)).getUTCDay(); };
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const fmtDateLong = d => { const [y, m, dd] = parseDate(d); return `${DOWS[dowOf(d)]}, ${dd} ${MONTHS[m - 1]} ${y}`; };
const fmtDateShort = d => { const [y, m, dd] = parseDate(d); return `${pad(dd)}-${MON3[m - 1]}-${y}`; };
const fmtTime = t => { if (!t) return ''; const [h, mi] = t.split(':').map(Number); return `${h % 12 || 12}:${pad(mi)} ${h >= 12 ? 'PM' : 'AM'}`; };
const periodLabel = p => p.type === 'all' ? 'All time' : p.type === 'year' ? String(p.y) : `${MONTHS[p.m - 1]} ${p.y}`;
const ago = ts => { if (!ts) return 'never'; const d = Math.floor((Date.now() - ts) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };
const agoLong = ts => { if (!ts) return 'never'; const m = Math.floor((Date.now() - ts) / 60000); if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; const h = Math.floor(m / 60); if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago'); const d = Math.floor(h / 24); return d === 1 ? '1 day ago' : d + ' days ago'; };
const fmtStamp = ts => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts)).replace(/\b(am|pm)\b/, x => x.toUpperCase());

const ICON = {
  school: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
  gear: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  left: '<polyline points="15 18 9 12 15 6"/>',
  right: '<polyline points="9 18 15 12 9 6"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  informed: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'
};
const icon = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ============ data ============ */
let data;
function emptyData() {
  return { v: 1, schools: [], students: [], sessions: [], coaches: [], syncLog: {}, deleted: {}, members: [], classSnap: [],
    settings: { coach: '', coachId: '', sheetsUrl: '', sheetsKey: '', weekStart: 0, lastBackup: 0, lastSync: 0, lastMembers: 0 } };
}
function normalize(d) {
  const e = emptyData();
  const o = Object.assign(e, d || {});
  o.settings = Object.assign(emptyData().settings, (d && d.settings) || {});
  ['schools', 'students', 'sessions', 'coaches', 'members', 'classSnap'].forEach(k => { if (!Array.isArray(o[k])) o[k] = []; });
  if (!o.deleted || typeof o.deleted !== 'object') o.deleted = {};
  if (!o.syncLog || typeof o.syncLog !== 'object') o.syncLog = {};
  o.sessions.forEach(s => { if (!s.marks) s.marks = {}; });
  return o;
}
function idbOpen() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbGet(k) {
  const db = await idbOpen();
  return new Promise((res, rej) => { const q = db.transaction(STORE).objectStore(STORE).get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
}
async function idbSet(k, v) {
  const db = await idbOpen();
  return new Promise((res, rej) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).put(v, k); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}
async function loadData() {
  try { const v = await idbGet(KEY); if (v) return normalize(v); } catch (e) { /* fall through */ }
  try { const s = localStorage.getItem(KEY); if (s) return normalize(JSON.parse(s)); } catch (e) { /* ignore */ }
  return emptyData();
}
let saveTimer;
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(flush, 150); }
async function flush() {
  clearTimeout(saveTimer);
  try { await idbSet(KEY, data); }
  catch (e) { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e2) { toast('Could not save! Please make a backup now.'); } }
}
const touch = o => { o.updatedAt = Date.now(); return o; };

/* ---- queries ---- */
const sortedSchools = () => [...data.schools].sort((a, b) => collator.compare(a.name, b.name));
const isLive = s => !s.left;
const sortedStudents = sid => data.students.filter(s => s.schoolId === sid && isLive(s)).sort((a, b) => collator.compare(a.name, b.name));
/* students for reports and exports: also the ones who moved away, but only if they have attendance history */
const histStudents = sid => {
  const marked = new Set(); data.sessions.forEach(x => { if (x.schoolId === sid && x.marks) for (const k in x.marks) marked.add(k); });
  return data.students.filter(s => s.schoolId === sid && (isLive(s) || marked.has(s.id))).sort((a, b) => collator.compare(a.name, b.name));
};
const liveStudents = () => data.students.filter(isLive);
const getSchool = id => data.schools.find(s => s.id === id);
const getStudent = id => data.students.find(s => s.id === id);
const getSession = id => data.sessions.find(s => s.id === id);
const getCoach = id => data.coaches.find(c => c.id === id);
const myCoachName = () => { const c = getCoach(data.settings.coachId); return c ? c.name : ''; };
const sortedCoaches = () => [...data.coaches].sort((a, b) => collator.compare(a.name, b.name));
/* ---- class types: names, order and "can repeat" come from the web app (Admin > Class types) ---- */
const BR = () => window.MTAttBridge || {};
const CLS_FALLBACK = [{ id: 'c1', name: 'Basic class' }, { id: 'c2', name: 'Development class' }, { id: 'c3', name: 'BAKAT' }];
let CLS = [];
function setClasses(list) {
  if (Array.isArray(list) && list.length) { CLS = list.map(c => ({ id: c.id, name: c.name, repeat: !!c.repeat })); if (data) data.classSnap = clone(CLS); }
  else if (!CLS.length) CLS = (data && data.classSnap && data.classSnap.length) ? clone(data.classSnap) : clone(CLS_FALLBACK);
}
const clsById = id => CLS.find(c => c.id === id);
const roleId = (id, re, pos) => (clsById(id) || CLS.find(c => re.test(c.name)) || CLS[pos] || {}).id || '';
const basicId = () => roleId('c1', /basic/i, 0), devId = () => roleId('c2', /dev/i, 1);
const typeOf = sc => !sc ? '' : sc.type === 'basic' ? basicId() : sc.type === 'dev' ? devId() : sc.type;
const isBasic = sc => !!sc && typeOf(sc) === basicId();
const isDev = sc => !!sc && !!devId() && typeOf(sc) === devId();
const isBakat = sc => { const b = roleId('c3', /bakat/i, 2); return !!sc && !!b && typeOf(sc) === b; };
const classNameOf = id => (clsById(id) || {}).name || 'Other';
const canRepeat = () => false;   // a student is in one place per class type
/* the class type in Members Info decides where a student may be added (needs one “Sync from Members Info”).
   Basic school: Basic or Development students. Development place: Development students. BAKAT place: BAKAT students. */
function blockedClass(name, sc) {
  const t = typeOf(sc); if (!clsById(t)) return null;
  const ms = (data.members || []).filter(m => norm(m.name) === norm(name) && clsById(m.classId));
  if (!ms.length) return null;
  const ok = ms.some(m => t === basicId() ? (m.classId === basicId() || m.classId === devId()) : m.classId === t);
  return ok ? null : classNameOf(ms[0].classId);
}
const orphanSchools = () => data.schools.filter(sc => !clsById(typeOf(sc)));
function curCls() { if (ui.cls === '__other' && orphanSchools().length) return '__other'; return clsById(ui.cls) ? ui.cls : (basicId() || (CLS[0] && CLS[0].id) || ''); }
/* a student may be in only one place of a class type unless the class type allows repeats */
function otherPlaceOf(name, sc) {
  const t = typeOf(sc); if (canRepeat(t)) return null;
  const k = norm(name);
  return data.students.find(s => isLive(s) && s.schoolId !== sc.id && norm(s.name) === k && typeOf(getSchool(s.schoolId)) === t) || null;
}
function classLinks() {
  const m = new Map();
  data.students.forEach(st => {
    if (!isLive(st)) return;
    const sc = getSchool(st.schoolId); if (!sc) return;
    const k = norm(st.name), e = m.get(k) || { b: 0, d: 0, codes: new Set(), others: new Set() };
    if (isDev(sc)) { e.d++; e.codes.add(devCode(sc)); } else if (isBasic(sc)) e.b++; else e.others.add(classNameOf(typeOf(sc)));
    m.set(k, e);
  });
  return m;
}
const isBoth = (st, links) => { const e = links.get(norm(st.name)); return !!(e && ((e.b ? 1 : 0) + (e.d ? 1 : 0) + e.others.size) > 1); };
const cmpSession = (a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''));
const sessionsOfSchool = sid => data.sessions.filter(s => s.schoolId === sid).sort(cmpSession);
function inPeriod(date, p) {
  if (p.type === 'all') return true;
  if (p.type === 'year') return date.slice(0, 4) === String(p.y);
  return date.slice(0, 7) === `${p.y}-${pad(p.m)}`;
}
const sessionsFor = (sid, p) => sessionsOfSchool(sid).filter(s => inPeriod(s.date, p));
function studentStats(st, sessions) {
  let att = 0, tot = 0;
  for (const s of sessions) {
    if (s.holiday) continue;
    const m = s.marks && s.marks[st.id];
    if (m === true) { att++; tot++; } else if (m === false) tot++;
  }
  return { att, tot, pct: tot ? Math.round(att * 100 / tot) : null };
}
const countMarks = s => { let p = 0, a = 0; for (const k in s.marks) { if (s.marks[k] === true) p++; else if (s.marks[k] === false) a++; } return { p, a }; };

/* ---- delete with tombstones (so merging between phones works) ---- */
function tomb(id) { data.deleted[id] = Date.now(); }
function deleteStudent(id) {
  data.students = data.students.filter(s => s.id !== id); tomb(id);
  data.sessions.forEach(s => { if (s.marks && id in s.marks) { delete s.marks[id]; touch(s); } });
}
function deleteSession(id) { data.sessions = data.sessions.filter(s => s.id !== id); tomb(id); }
function deleteSchool(id) {
  data.students.filter(s => s.schoolId === id).forEach(s => tomb(s.id));
  data.sessions.filter(s => s.schoolId === id).forEach(s => tomb(s.id));
  data.students = data.students.filter(s => s.schoolId !== id);
  data.sessions = data.sessions.filter(s => s.schoolId !== id);
  data.schools = data.schools.filter(s => s.id !== id); tomb(id);
}

/* ---- merge (used by Restore->Merge and Google Sheets sync) ---- */
function mergeData(local, remote) {
  const out = clone(local);
  out.deleted = Object.assign({}, remote.deleted || {}, local.deleted || {});
  for (const k in (remote.deleted || {})) out.deleted[k] = Math.max(out.deleted[k] || 0, remote.deleted[k]);
  const mergeList = (a, b) => {
    const m = new Map();
    for (const x of a) m.set(x.id, x);
    for (const x of b) { const y = m.get(x.id); if (!y || (x.updatedAt || 0) > (y.updatedAt || 0)) m.set(x.id, x); }
    return [...m.values()].filter(x => !(out.deleted[x.id] && out.deleted[x.id] >= (x.updatedAt || 0)));
  };
  out.schools = mergeList(local.schools, remote.schools || []);
  out.students = mergeList(local.students, remote.students || []);
  out.sessions = mergeList(local.sessions, remote.sessions || []);
  out.coaches = mergeList(local.coaches || [], remote.coaches || []);
  out.syncLog = Object.assign({}, remote.syncLog || {}, local.syncLog || {});
  for (const k in (remote.syncLog || {})) out.syncLog[k] = Math.max(out.syncLog[k] || 0, remote.syncLog[k]);
  const sc = new Set(out.schools.map(s => s.id));
  out.students = out.students.filter(s => sc.has(s.schoolId));
  out.sessions = out.sessions.filter(s => sc.has(s.schoolId));
  const st = new Set(out.students.map(s => s.id));
  out.sessions.forEach(s => { for (const k in s.marks) if (!st.has(k)) delete s.marks[k]; });
  return out;
}
const dataForShare = () => ({ v: 1, schools: data.schools, students: data.students, sessions: data.sessions, coaches: data.coaches, syncLog: data.syncLog, deleted: data.deleted });
function applyMerged(m) { data.schools = m.schools; data.students = m.students; data.sessions = m.sessions; data.deleted = m.deleted; data.coaches = m.coaches; data.syncLog = m.syncLog; dedupeCoaches(); }
function dedupeCoaches() {
  const by = new Map();
  [...data.coaches].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).forEach(c => {
    const k = norm(c.name), keep = by.get(k);
    if (!keep) { by.set(k, c); return; }
    const t = Math.max(data.syncLog[keep.id] || 0, data.syncLog[c.id] || 0); if (t) data.syncLog[keep.id] = t;
    if (data.settings.coachId === c.id) data.settings.coachId = keep.id;
    data.coaches = data.coaches.filter(x => x.id !== c.id); tomb(c.id); delete data.syncLog[c.id];
  });
}

/* ============ UI state ============ */
const today0 = nowKL();
const ui = {
  tab: 'schools', schoolId: null, sub: 'students',
  q: '', sq: '',
  cal: { y: +today0.date.slice(0, 4), m: +today0.date.slice(5, 7) }, selDate: today0.date,
  period: { type: 'month', y: +today0.date.slice(0, 4), m: +today0.date.slice(5, 7) },
  exp: { cls: 'all', schoolId: 'all', studentId: 'all', period: { type: 'all', y: +today0.date.slice(0, 4), m: +today0.date.slice(5, 7) } },
  take: null, installEvt: null, cls: '', ovCls: 'all'
};

const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel) ? 'selected' : ''}>${esc(l)}</option>`).join('');
const monthOpts = sel => opts(MONTHS.map((m, i) => [i + 1, m]), sel);
function yearList() {
  const cy = +nowKL().date.slice(0, 4); let lo = cy, hi = cy + 2;
  data.sessions.forEach(s => { const y = +s.date.slice(0, 4); if (y < lo) lo = y; if (y > hi) hi = y; });
  const l = []; for (let y = lo; y <= hi; y++) l.push([y, y]); return l;
}
function periodControls(prefix) {
  const p = prefix.split('.').reduce((o, k) => o[k], ui);
  return `<div class="row period">
    <select data-pc="${prefix}" data-pk="y" aria-label="Year">${opts([['all', 'All time'], ...yearList()], p.type === 'all' ? 'all' : p.y)}</select>
    ${p.type !== 'all' ? `<select data-pc="${prefix}" data-pk="m" aria-label="Month">${opts([[0, 'Whole year'], ...MONTHS.map((m, i) => [i + 1, m])], p.type === 'month' ? p.m : 0)}</select>` : ''}
  </div>`;
}

/* ============ views ============ */
function topbar(title, sub, back) {
  if (title === 'Modern Taekwondo') return '';
  return `<div class="topbar">
    <div class="grow"><h1>${esc(title)}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>
  </div>`;
}
function navHTML() {
  const t = (id, ic, label) => `<button class="${ui.tab === id ? 'on' : ''}" data-act="tab" data-tab="${id}">${icon(ic)}<span>${label}</span></button>`;
  return `<nav class="nav"><div class="in">${t('schools', 'school', 'Schools')}${t('overview', 'chart', 'Overview')}${t('settings', 'gear', 'Settings')}</div></nav>`;
}

/* ---- Schools ---- */
function clsTabsHTML() {
  const cur = curCls();
  const tab = (id, name) => { const n = data.schools.filter(sc => id === '__other' ? !clsById(typeOf(sc)) : typeOf(sc) === id).length;
    return `<button class="${cur === id ? 'on' : ''}" data-act="clsTab" data-id="${esc(id)}">${esc(name)}<small>${n}</small></button>`; };
  return `<div class="seg ctabs">${CLS.map(c => tab(c.id, c.name)).join('')}${orphanSchools().length ? tab('__other', 'Other') : ''}</div>`;
}
/* students from Members Info who are in a class type but not yet in one of its training places */
function unassignedFor(cid) {
  if (!cid || cid === '__other' || cid === basicId()) return [];
  const present = new Set();
  data.students.forEach(s => { if (!isLive(s)) return; const sc = getSchool(s.schoolId); if (sc && typeOf(sc) === cid) present.add(norm(s.name)); });
  const seen = new Set(), out = [];
  (data.members || []).filter(m => m.classId === cid).forEach(m => { const k = norm(m.name); if (present.has(k) || seen.has(k)) return; seen.add(k); out.push(m); });
  return out.sort((a, b) => collator.compare(a.name, b.name));
}
const pillFor = sc => isBasic(sc) ? '' : ' <span class="pill gold">' + esc(schoolLabel(sc)) + '</span>';
function schoolRow(sc) {
  const n = sortedStudents(sc.id).length, last = sessionsOfSchool(sc.id).filter(s => !s.holiday).pop();
  return `<button class="item" data-act="openSchool" data-id="${sc.id}">
    <div class="grow"><div class="t">${esc(sc.name)}${pillFor(sc)}</div>
    <div class="s">${n} student${n === 1 ? '' : 's'}${last ? ' · last class ' + fmtDateShort(last.date) : ''}</div></div>
    <span class="chev">${icon('right')}</span></button>`;
}
function schoolsListHTML() {
  const q = norm(ui.q);
  if (q) {
    const sch = sortedSchools().filter(s => norm(s.name).includes(q));
    const stu = liveStudents().filter(s => norm(s.name).includes(q)).sort((a, b) => collator.compare(a.name, b.name));
    if (!sch.length && !stu.length) return `<div class="empty">No school or student found.</div>`;
    const rows = sch.map(sc => { const n = sortedStudents(sc.id).length;
      return `<button class="item" data-act="openSchool" data-id="${sc.id}">
        <div class="grow"><div class="t">${esc(sc.name)}</div><div class="s">${esc(schoolLabel(sc))} · ${n} student${n === 1 ? '' : 's'}</div></div><span class="pill gold">School</span><span class="chev">${icon('right')}</span></button>`; })
      .concat(stu.map(s => { const sc = getSchool(s.schoolId);
      return `<button class="item" data-act="openSchool" data-id="${s.schoolId}" data-sub="students" data-open="${s.id}">
        <div class="grow"><div class="t">${esc(s.name)}</div><div class="s">${esc(sc ? sc.name + ' · ' + schoolLabel(sc) : '')}</div></div><span class="pill hol">Student</span><span class="chev">${icon('right')}</span></button>`; }));
    return `<div class="list">${rows.join('')}</div>`;
  }
  if (!data.schools.length) return `<div class="empty"><div><b>No schools yet</b></div><div class="hint">Tap “Add school” to create your first training place.</div></div>
    <button class="btn block" style="margin-top:12px" data-act="setupModal">Already use attendance on another phone? Download it from the Google Sheet</button>`;
  const cur = curCls();
  const schools = sortedSchools().filter(sc => cur === '__other' ? !clsById(typeOf(sc)) : typeOf(sc) === cur);
  const pool = unassignedFor(cur);
  const poolCard = pool.length ? `<button class="item" data-act="poolOpen" data-id="${esc(cur)}"><div class="grow"><div class="t">Not assigned yet</div>
    <div class="s">${pool.length} student${pool.length === 1 ? '' : 's'} from Members Info. Tap to choose their training place.</div></div><span class="pill gold">${pool.length}</span><span class="chev">${icon('right')}</span></button>` : '';
  if (!schools.length) return `${poolCard ? `<div class="list" style="margin-bottom:12px">${poolCard}</div>` : ''}<div class="empty"><div><b>No training places in ${esc(cur === '__other' ? 'Other' : classNameOf(cur))} yet</b></div><div class="hint">Tap “Add training place” below.</div></div>`;
  return `<div class="list">${poolCard}${schools.map(schoolRow).join('')}</div>`;
}
function viewSchools() {
  const s = data.settings;
  const stale = data.sessions.length && Date.now() - Math.max(s.lastBackup || 0, s.lastSync || 0) > 14 * 86400000;
  return `${stale ? `<div class="banner">Last backup: <b>${ago(Math.max(s.lastBackup || 0, s.lastSync || 0))}</b>. Your data lives on this phone, so please <a href="#" data-act="backup">back up now</a>.</div>` : ''}
  <div class="stack">
    ${clsTabsHTML()}
    <div class="searchbox">${icon('search')}<input type="search" placeholder="Search student or school name…" value="${esc(ui.q)}" data-bind="q" data-live="schoolsList" autocomplete="off"></div>
    <div id="schoolsList">${schoolsListHTML()}</div>
    <button class="btn primary block" data-act="addSchool">${icon('plus')} Add ${curCls() === basicId() ? 'school' : 'training place'}</button>
  </div>`;
}

/* ---- One school ---- */
function studentListHTML(sc) {
  const q = norm(ui.sq);
  let studs = sortedStudents(sc.id);
  const total = studs.length;
  if (q) studs = studs.filter(s => norm(s.name).includes(q));
  if (!studs.length) return `<div class="empty">${total ? 'No student found.' : 'No students yet. Tap “Add students”.'}</div>`;
  const all = sessionsOfSchool(sc.id), links = classLinks();
  return `<div class="list">${studs.map((s, i) => {
    const st = studentStats(s, all);
    return `<button class="item" data-act="openStudent" data-id="${s.id}">
      <div class="grow"><div class="t">${esc(s.name)}${isBoth(s, links) ? ' <span class="pill gold">' + esc(studentLabel(s, links)) + '</span>' : ''}</div></div>
      <span class="pill ${st.pct == null ? '' : st.pct >= 75 ? 'ok' : st.pct < 40 ? 'bad' : 'gold'}">${st.tot ? st.att + '/' + st.tot : '–'}</span></button>`;
  }).join('')}</div>`;
}
function viewSchool() {
  const sc = getSchool(ui.schoolId);
  if (!sc) { ui.schoolId = null; return viewSchools(); }
  const seg = `<div class="seg">${[['students', 'Students'], ['attendance', 'Attendance'], ['reports', 'Reports']]
    .map(([k, l]) => `<button class="${ui.sub === k ? 'on' : ''}" data-act="sub" data-sub="${k}">${l}</button>`).join('')}</div>`;
  let body = '';
  if (ui.sub === 'students') {
    const n = sortedStudents(sc.id).length;
    body = `<div class="stack">
      <div class="searchbox">${icon('search')}<input type="search" placeholder="Search student (${n})…" value="${esc(ui.sq)}" data-bind="sq" data-live="studentList" autocomplete="off"></div>
      <div id="studentList">${studentListHTML(sc)}</div>
      <button class="btn primary block" data-act="addStudents">${icon('plus')} Add students</button></div>`;
  } else if (ui.sub === 'attendance') body = (ui.draft && ui.draft.schoolId === sc.id ? `<div class="card stack" style="margin-bottom:12px"><div><b>Unsaved attendance</b></div><div class="hint">You left the attendance page before saving (${esc(fmtDateShort(ui.draft.date))}).</div><div class="row"><button class="btn primary grow" data-act="resumeDraft">Continue</button><button class="btn grow" data-act="dropDraft">Discard</button></div></div>` : '') + viewCalendar(sc);
  else body = viewReports(sc);
  return `<div class="topbar">
      <div class="grow"><h1>${esc(sc.name)}</h1><div class="sub">${esc(classNameOf(typeOf(sc)) + (isDev(sc) ? ' · ' + (devCode(sc) === 'A' ? 'Afternoon' : 'Morning') : ''))}</div></div>
      <button class="iconbtn" data-act="editSchool" aria-label="Edit school">${icon('edit')}</button>
    </div>${seg}${body}`;
}

/* ---- Calendar ---- */
function viewCalendar(sc) {
  const { y, m } = ui.cal, ws = 0;
  const first = dowOf(`${y}-${pad(m)}-01`), lead = (first - ws + 7) % 7, dim = daysInMonth(y, m);
  const today = nowKL().date, prefix = `${y}-${pad(m)}-`;
  const by = {};
  sessionsOfSchool(sc.id).forEach(s => { if (s.date.startsWith(prefix) && !s.whole) (by[s.date] = by[s.date] || []).push(s); });
  const whole = sessionsOfSchool(sc.id).find(s => s.whole && s.date.startsWith(prefix));
  const month = whole ? `<div class="card stack"><div><b>Whole month holiday</b><div class="hint">${MONTHS[m - 1]} ${y} · ${esc(whole.label || 'No class')}. No monthly fee for this place.</div></div>
      <button class="btn" data-act="delMonth">Remove month holiday</button></div>`
    : `<button class="btn" data-act="monthModal">Mark whole ${MONTHS[m - 1]} as holiday</button>`;
  let cells = '';
  for (let i = 0; i < 7; i++) cells += `<div class="dow">${DOWS[(ws + i) % 7]}</div>`;
  for (let i = 0; i < lead; i++) cells += `<div class="day blank"></div>`;
  for (let d = 1; d <= dim; d++) {
    const ds = prefix + pad(d), list = by[ds] || [];
    const dots = (list.some(s => !s.holiday) ? '<b class="dot-ok"></b>' : '') + (list.some(s => s.holiday) ? '<b class="dot-hol"></b>' : '');
    cells += `<button class="day ${ds === today ? 'today' : ''} ${ds === ui.selDate ? 'sel' : ''}" data-act="selDate" data-date="${ds}"><span>${d}</span><i class="dots">${dots}</i></button>`;
  }
  let panel = `<div class="card hint">Tap a date to see or take attendance.</div>`;
  if (ui.selDate && ui.selDate.startsWith(prefix)) {
    const list = (by[ui.selDate] || []).sort(cmpSession);
    const rows = list.map(s => {
      if (s.holiday) return `<div class="item"><div class="grow"><div class="t">Holiday</div><div class="s">${esc(s.label || 'No class')}</div></div>
        <button class="btn small" data-act="holidayModal" data-date="${s.date}" data-id="${s.id}">Edit</button></div>`;
      const c = countMarks(s);
      return `<button class="item" data-act="editSession" data-id="${s.id}">
        <div class="grow"><div class="t">${fmtTime(s.time)} <span class="pill ok">✓ ${c.p}</span> <span class="pill bad">✗ ${c.a}</span></div>
        ${s.note ? `<div class="s">${esc(s.note.length > 80 ? s.note.slice(0, 80) + '…' : s.note)}</div>` : ''}</div>
        <span class="chev">${icon('edit')}</span></button>`;
    }).join('');
    panel = `<div class="card stack"><div class="row"><div class="grow"><b>${fmtDateLong(ui.selDate)}</b></div>${ui.selDate === today ? '<span class="pill gold">Today</span>' : ''}</div>
      ${rows ? `<div class="list">${rows}</div>` : '<div class="hint">No class recorded for this date.</div>'}
      <div class="row wrap"><button class="btn primary grow" data-act="take" data-date="${ui.selDate}">${icon('plus')} Take attendance</button>
      <button class="btn grow" data-act="holidayModal" data-date="${ui.selDate}">Mark holiday</button></div></div>`;
  }
  return `<div class="stack">
    <div class="calhead">
      <button class="iconbtn" data-act="calPrev" aria-label="Previous month">${icon('left')}</button>
      <select data-bind="cal.m" data-num="1" data-rerender="1" aria-label="Month">${monthOpts(m)}</select>
      <select data-bind="cal.y" data-num="1" data-rerender="1" aria-label="Year" style="max-width:110px">${opts(yearList(), y)}</select>
      <button class="iconbtn" data-act="calNext" aria-label="Next month">${icon('right')}</button>
    </div>
    <div class="cal">${cells}</div>
    <div class="row hint"><span class="pill ok">● class</span><span class="pill hol">● holiday</span><span class="grow"></span><button class="btn small" data-act="calToday">Today</button></div>
    ${panel}
    ${month}</div>`;
}

/* ---- Take attendance ---- */
function viewTake() {
  const t = ui.take, sc = getSchool(t.schoolId), studs = sortedStudents(t.schoolId);
  const inform = isDev(sc) || isBakat(sc); if (!t.inf) t.inf = {};
  let p = 0, a = 0, u = 0;
  studs.forEach(s => { const v = t.marks[s.id]; if (v === true) p++; else if (v === false) a++; else u++; });
  const rows = studs.map(s => {
    const v = t.marks[s.id];
    const i = inform && v === false && t.inf[s.id];
    return `<div class="srow${inform ? ' three' : ''}"><div class="nm">${esc(s.name)}${i ? '<small class="inftxt">Informed</small>' : ''}</div>
      <button class="mk yes ${v === true ? 'on' : ''}" data-act="mark" data-id="${s.id}" data-v="1" aria-label="Present">${icon('check')}</button>
      <button class="mk no ${v === false && !i ? 'on' : ''}" data-act="mark" data-id="${s.id}" data-v="0" aria-label="Absent">${icon('x')}</button>${inform ? `
      <button class="mk inf ${i ? 'on' : ''}" data-act="mark" data-id="${s.id}" data-v="i" aria-label="Informed the coach">${icon('informed')}</button>` : ''}</div>`;
  }).join('');
  return `${topbar(sc ? sc.name : 'Attendance', t.id ? 'Edit attendance' : 'Take attendance', 'cancelTake')}
  <div class="stack">
    <div class="card stack">
      <div class="row"><div class="grow"><label class="f">Date</label><input type="date" value="${t.date}" data-bind="take.date"></div>
      <div class="grow"><label class="f">Time (Malaysia)</label><input type="time" value="${t.time}" data-bind="take.time"></div></div>
      <div><label class="f">Description</label><textarea data-bind="take.note">${esc(t.note)}</textarea></div>
    </div>
    <div class="takebar"><div class="counts">
      <div class="c ok">${p}<small>Present</small></div><div class="c bad">${a}<small>Absent</small></div><div class="c">${u}<small>Not marked</small></div></div>
      <div class="row" style="margin-top:8px"><button class="btn small grow" data-act="markAll" data-v="1">All present</button>
      <button class="btn small grow" data-act="markAll" data-v="0">All absent</button><button class="btn small grow" data-act="markAll" data-v="">Clear</button></div></div>
    ${studs.length ? `<div class="list">${rows}</div>` : `<div class="empty">This school has no students yet.<br>Go back and add students first.</div>`}
  </div>
  <div class="savebar"><div class="in">${t.id ? `<button class="btn danger" data-act="delSession">Delete</button>` : ''}
    <button class="btn primary" data-act="saveTake">Save attendance</button></div></div>`;
}

/* ---- Reports (one school) ---- */
function viewReports(sc) {
  const sess = sessionsFor(sc.id, ui.period), classes = sess.filter(s => !s.holiday), hol = sess.filter(s => s.holiday);
  const rows = histStudents(sc.id).map(st => Object.assign({ st }, studentStats(st, sess)));
  const came = rows.filter(r => r.att > 0), none = rows.filter(r => r.att === 0 && r.tot > 0), norec = rows.filter(r => r.tot === 0);
  const sumA = rows.reduce((n, r) => n + r.att, 0), sumT = rows.reduce((n, r) => n + r.tot, 0);
  const avg = sumT ? Math.round(sumA * 100 / sumT) + '%' : '–';
  const item = (r, bad) => `<button class="item" data-act="openStudent" data-id="${r.st.id}">
    <div class="grow"><div class="t">${esc(r.st.name)}</div>${r.tot ? `<div class="bar"><i style="width:${r.pct}%"></i></div>` : ''}</div>
    <div style="text-align:right"><b>${r.att}/${r.tot}</b><div class="s">${r.pct == null ? '' : r.pct + '%'}</div></div></button>`;
  const section = (title, list, cls, emptyMsg) => `<div><div class="row" style="margin-bottom:8px"><div class="section-title grow" style="margin:0">${title}</div><span class="pill ${cls}">${list.length}</span></div>
    ${list.length ? `<div class="list">${list.map(r => item(r)).join('')}</div>` : `<div class="hint">${emptyMsg}</div>`}</div>`;
  return `<div class="stack">${periodControls('period')}
    <div class="tiles"><div class="tile"><b>${classes.length}</b><span>Classes</span></div><div class="tile"><b>${hol.length}</b><span>Holidays</span></div><div class="tile"><b>${avg}</b><span>Avg attendance</span></div></div>
    ${section('Came at least once', came, 'ok', 'Nobody has attended in this period.')}
    ${section('Did not come at all', none, 'bad', 'Everyone came at least once.')}
    ${norec.length ? section('No class recorded for them', norec, '', '') : ''}
    <div class="hint">Showing: ${periodLabel(ui.period)}. Holidays are not counted. Tap a student to see the history.</div></div>`;
}

/* ---- Overview (all schools) ---- */
function viewOverview() {
  const schools = sortedSchools().filter(sc => ui.ovCls === 'all' || typeOf(sc) === ui.ovCls);
  let tc = 0, th = 0, ta = 0, tt = 0;
  const rows = schools.map(sc => {
    const sess = sessionsFor(sc.id, ui.period), classes = sess.filter(s => !s.holiday).length, hol = sess.filter(s => s.holiday).length;
    let att = 0, tot = 0, none = 0;
    const studs = histStudents(sc.id), nLive = sortedStudents(sc.id).length;
    studs.forEach(st => { const x = studentStats(st, sess); att += x.att; tot += x.tot; if (x.tot > 0 && x.att === 0) none++; });
    tc += classes; th += hol; ta += att; tt += tot;
    return `<button class="item" data-act="openSchool" data-id="${sc.id}" data-sub="reports">
      <div class="grow"><div class="t">${esc(sc.name)}</div><div class="s">${nLive} students · ${classes} classes · ${hol} holiday${hol === 1 ? '' : 's'}</div>
      ${tot ? `<div class="bar"><i style="width:${Math.round(att * 100 / tot)}%"></i></div>` : ''}</div>
      <div style="text-align:right"><b>${tot ? Math.round(att * 100 / tot) + '%' : '–'}</b>${none ? `<div class="s" style="color:var(--bad)">${none} absent all period</div>` : ''}</div></button>`;
  }).join('');
  return `${topbar('Overview', 'All schools')}<div class="stack"><div class="row"><select data-bind="ovCls" data-rerender="1" aria-label="Class type" style="max-width:260px">${opts([['all', 'All class types'], ...CLS.map(c => [c.id, c.name])], ui.ovCls)}</select></div>${periodControls('period')}
    <div class="tiles"><div class="tile"><b>${schools.length}</b><span>Schools</span></div><div class="tile"><b>${schools.reduce((n, sc) => n + sortedStudents(sc.id).length, 0)}</b><span>Students</span></div>
    <div class="tile"><b>${tt ? Math.round(ta * 100 / tt) + '%' : '–'}</b><span>Avg attendance</span></div></div>
    ${schools.length ? `<div class="list">${rows}</div>` : '<div class="empty">No schools yet.</div>'}
    <div class="hint">Showing: ${periodLabel(ui.period)}. Tap a school for its report.</div></div>`;
}

/* ---- Settings ---- */
function coachesCardHTML() {
  const coaches = sortedCoaches(), me = data.settings.coachId;
  return `<div class="card stack"><h2>Coaches</h2>
    <div><label class="f">I am (saved with each attendance)</label><select data-bind="settings.coachId" data-save="1" data-rerender="1">${opts([['', 'Choose…'], ...coaches.map(c => [c.id, c.name])], me)}</select></div>
    ${coaches.length ? `<div class="list">${coaches.map(c => { const t = data.syncLog[c.id];
      return `<button class="item" data-act="coachModal" data-id="${c.id}"><div class="grow"><div class="t">${esc(c.name)}${c.id === me ? ' <span class="pill gold">You</span>' : ''}</div>
        <div class="s">${t ? 'Last sync: ' + agoLong(t) + ' · ' + fmtStamp(t) : 'Never synced'}</div></div><span class="chev">${icon('edit')}</span></button>`; }).join('')}</div>` : '<div class="hint">No coaches yet. Add yourself and the other coach.</div>'}
    <button class="btn block" data-act="coachModal">${icon('plus')} Add coach</button>
  </div>`;
}
function viewSettings() {
  const s = data.settings, e = ui.exp;
  const schools = sortedSchools().filter(x => e.cls === 'all' || typeOf(x) === e.cls);
  if (e.schoolId !== 'all' && !schools.some(x => x.id === e.schoolId)) { e.schoolId = 'all'; e.studentId = 'all'; }
  const studs = e.schoolId !== 'all' ? sortedStudents(e.schoolId) : [];
  const sheetsOn = !!s.sheetsUrl;
  return `${topbar('Settings')}
  <div class="stack">
    ${coachesCardHTML()}

    <div class="card stack"><h2>Export to Excel / CSV</h2>
      <div><label class="f">Class type</label><select data-bind="exp.cls" data-rerender="1">${opts([['all', 'All class types'], ...CLS.map(c => [c.id, c.name])], e.cls)}</select></div>
      <div><label class="f">School</label><select data-bind="exp.schoolId" data-rerender="1">${opts([['all', e.cls === 'all' ? 'All schools (mixed together)' : 'All schools of this class type'], ...schools.map(x => [x.id, x.name])], e.schoolId)}</select></div>
      ${e.schoolId !== 'all' ? `<div><label class="f">Student</label><select data-bind="exp.studentId">${opts([['all', 'All students'], ...studs.map(x => [x.id, x.name])], e.studentId)}</select></div>` : ''}
      <div><label class="f">Period</label>${periodControls('exp.period')}</div>
      <div class="row"><button class="btn primary grow" data-act="exportXlsx">Download Excel</button><button class="btn grow" data-act="exportCsv">Download CSV</button></div>
    </div>

    <div class="card stack"><h2>Members Info</h2>
      <div class="hint">Nothing you typed is replaced or deleted.</div>
      <button class="btn primary block" data-act="syncMembers">Sync from Members Info</button>
      <div class="hint">Last sync: <b>${s.lastMembers ? agoLong(s.lastMembers) : 'never'}</b></div>
    </div>

    <div class="card stack"><h2>Google Sheets sync</h2>
      ${sheetsOn ? '' : '<div class="hint"><b>Not set up yet.</b> Fill in the two boxes below first.</div>'}
      <div><label class="f">Web App URL</label><input type="url" value="${esc(s.sheetsUrl)}" data-bind="settings.sheetsUrl" data-save="1" placeholder="https://script.google.com/macros/s/…/exec"></div>
      <div><label class="f">Secret key (same as in the script)</label><input type="text" value="${esc(s.sheetsKey)}" data-bind="settings.sheetsKey" data-save="1" placeholder="your-secret-word"></div>
      <div class="row"><button class="btn primary grow" data-act="syncNow" ${sheetsOn && !(ui.sync && ui.sync.running) ? '' : 'disabled'}>Sync now</button><button class="btn grow" data-act="testSync" ${sheetsOn && !(ui.sync && ui.sync.running) ? '' : 'disabled'}>Test</button></div>
      ${syncProgressHTML()}
      <button class="btn small" data-act="sheetsHelp">How to set this up</button>
    </div>

    <div class="card stack"><h2>Backup &amp; restore</h2>
      <div class="hint">Last backup: <b>${ago(s.lastBackup)}</b>. The app keeps data on this phone, so back up regularly.</div>
      <div class="row"><button class="btn primary grow" data-act="backup">Backup now</button><button class="btn grow" data-act="restorePick">Restore…</button></div>
      <input type="file" id="restoreFile" accept=".json,application/json" hidden>
    </div>

    <div class="card stack"><h2>App</h2>
      <div class="hint" id="storageInfo"></div>
      <button class="btn danger block" data-act="eraseAll">Erase all data on this phone</button>
    </div>

  </div>`;
}

/* ============ route sync with the web app (the web app owns the phone Back button) ============ */
let applyingRoute = false, lastRoute = null;
const routeParts = () => ui.take ? [ui.take.schoolId, 'take'] : ui.tab === 'overview' ? ['overview'] : ui.tab === 'settings' ? ['settings'] : (ui.tab === 'schools' && ui.schoolId) ? [ui.schoolId] : [];
function syncHistory() {
  const r = routeParts().join('/');
  if (applyingRoute) { lastRoute = r; return; }
  if (r === lastRoute) return;
  lastRoute = r;
  try { if (BR().route) BR().route(routeParts()); } catch (e) { /* ignore */ }
}
function leaveTake() { render(false); }
function applyRoute(parts) {
  parts = (parts || []).filter(Boolean);
  const wasTake = !!ui.take, wantTake = parts[1] === 'take';
  if (wasTake && !wantTake) { if (ui.take.dirty) ui.draft = ui.take; ui.take = null; }
  if (parts[0] === 'overview') { ui.tab = 'overview'; ui.schoolId = null; }
  else if (parts[0] === 'settings') { ui.tab = 'settings'; ui.schoolId = null; }
  else if (parts[0] && getSchool(parts[0])) {
    if (ui.schoolId !== parts[0]) { ui.sub = 'students'; ui.sq = ''; ui.selDate = nowKL().date; ui.cal = { y: +ui.selDate.slice(0, 4), m: +ui.selDate.slice(5, 7) }; }
    ui.tab = 'schools'; ui.schoolId = parts[0];
    if (wantTake && !ui.take) { if (ui.draft && ui.draft.schoolId === parts[0]) { ui.take = ui.draft; ui.draft = null; } else openTake(parts[0]); }
  } else { ui.tab = 'schools'; ui.schoolId = null; }
  applyingRoute = true; render(false); applyingRoute = false;
}

/* ============ render ============ */
function render(keepScroll = true) {
  const y = window.scrollY;
  const app = $('#app');
  let html;
  if (ui.take) html = viewTake();
  else if (ui.tab === 'schools') html = ui.schoolId ? viewSchool() : viewSchools();
  else if (ui.tab === 'overview') html = viewOverview();
  else html = viewSettings();
  app.className = (ui.take ? 'no-nav ' : '') + (!ui.take && (ui.tab === 'settings' || ui.tab === 'overview') ? 'wide' : '');
  app.innerHTML = html + (ui.take ? '' : navHTML());
  window.scrollTo(0, keepScroll ? y : 0);
  syncHistory();
  if (ui.tab === 'settings' && !ui.take) storageInfo();
}
async function storageInfo() {
  const el = $('#storageInfo'); if (!el || !navigator.storage) return;
  try {
    const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    el.textContent = persisted ? 'Storage protected: this phone will not clear the app data automatically.' : 'Tip: install the app to the home screen so the phone keeps the data safely.';
  } catch (e) { /* ignore */ }
}
const go = fn => { fn(); render(false); };

/* ============ modals ============ */
function showModal(html) {
  $('#modal-root').innerHTML = `<div class="overlay" data-act="overlay"><div class="modal" role="dialog">${html}</div></div>`;
  lockScroll(true); tellModal(true);
  const f = $('#modal-root input[type=text],#modal-root textarea'); if (f) setTimeout(() => f.focus(), 60);
}
function tellModal(open) { try { if (BR().modal) BR().modal(open); } catch (e) { /* ignore */ } }
function lockScroll(on) { try { document.body.style.overflow = on ? 'hidden' : ''; } catch (e) { /* ignore */ } }
function closeModal() { if (!$('#modal-root')) return; $('#modal-root').innerHTML = ''; lockScroll(false); tellModal(false); }
const mval = id => ($('#' + id) ? $('#' + id).value : '');

function modalAddSchool() {
  const cur = curCls(), isB = cur === basicId();
  showModal(`<h3>Add ${isB ? 'school' : 'training place'}</h3><label class="f">School / training place name</label>
    <input type="text" id="m-name" data-enter="1" placeholder="e.g. SJK(C) Seremban" autocomplete="off">
    <label class="f" style="margin-top:12px">Class type</label><select id="m-type">${opts(CLS.map(c => [c.id, c.name]), cur === '__other' ? basicId() : cur)}</select>
    <div id="m-sess-row" style="${cur === devId() ? '' : 'display:none;'}margin-top:12px"><label class="f">Session</label><select id="m-sess"><option value="M">Morning</option><option value="A">Afternoon</option></select></div>
    <div class="actions"><button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="saveAddSchool">Add</button></div>`);
}
function modalEditSchool() {
  const sc = getSchool(ui.schoolId), t = typeOf(sc), list = CLS.map(c => [c.id, c.name]); if (!clsById(t)) list.push([t, 'Other (removed class type)']);
  showModal(`<h3>Edit school</h3><label class="f">Name</label><input type="text" id="m-name" data-enter="1" value="${esc(sc.name)}">
    <label class="f" style="margin-top:12px">Class type</label><select id="m-type">${opts(list, t)}</select>
    <div id="m-sess-row" style="${isDev(sc) ? '' : 'display:none;'}margin-top:12px"><label class="f">Session</label><select id="m-sess"><option value="M" ${devCode(sc) === 'M' ? 'selected' : ''}>Morning</option><option value="A" ${devCode(sc) === 'A' ? 'selected' : ''}>Afternoon</option></select></div>
    <div class="actions"><button class="btn danger" data-act="delSchool">Delete</button><button class="btn primary" data-act="saveSchool">Save</button></div>
    <div class="actions" style="margin-top:8px"><button class="btn" data-act="closeModal">Close</button></div>`);
}
/* a student is in one place only (class types that do not allow repeats): offer to move them */
function modalConflict() {
  const p = ui.pending, sc = getSchool(p.schoolId);
  showModal(`<h3>Already in another place</h3><div class="hint" style="margin:-6px 0 10px">In ${esc(classNameOf(typeOf(sc)))} a student can only be in one place. You can move them here. Their old attendance stays where it was taken.</div>
    <div class="list">${p.conf.map(c => `<div class="item"><div class="grow"><div class="t">${esc(c.name)}</div><div class="s">Now in ${esc(c.where)}</div></div></div>`).join('')}</div>
    <div class="actions"><button class="btn primary" data-act="conflictMove">Move to ${esc(sc.name)}</button><button class="btn" data-act="conflictSkip">Skip them</button></div>
    <div class="actions" style="margin-top:8px"><button class="btn" data-act="closeModal">Cancel</button></div>`);
}
function modalPool(cid) {
  const pool = unassignedFor(cid), places = sortedSchools().filter(sc => typeOf(sc) === cid);
  if (!pool.length) { closeModal(); return render(); }
  if (!places.length) return showModal(`<h3>Not assigned yet</h3><div class="hint">Add a training place for ${esc(classNameOf(cid))} first. Then come back here to choose where these ${pool.length} students train.</div>
    <div class="actions"><button class="btn" data-act="closeModal">Close</button><button class="btn primary" data-act="addSchool">Add training place</button></div>`);
  showModal(`<h3>Not assigned yet</h3><div class="hint" style="margin:-6px 0 10px">${esc(classNameOf(cid))}: tick the students, choose the training place, then tap Add.</div>
    <label class="f">Training place</label><select id="m-venue">${opts(places.map(x => [x.id, x.name]), places[0].id)}</select>
    <div class="stack" style="margin-top:12px">${pool.map(m => `<label class="pick"><input type="checkbox" class="cp" value="${esc(m.name)}"><span>${esc(m.name)}${m.school ? ' <span class="hint">(' + esc(m.school) + ')</span>' : ''}</span></label>`).join('')}</div>
    <div class="actions"><button class="btn" data-act="copyAll">Select all</button><button class="btn primary" data-act="poolAdd">Add selected</button></div>
    <div class="actions" style="margin-top:8px"><button class="btn" data-act="closeModal">Cancel</button></div>`);
}
function modalSetup() {
  const s = data.settings;
  showModal(`<h3>Download from the Google Sheet</h3><div class="hint" style="margin:-6px 0 10px">For a new phone or laptop. Fill in the three boxes, then tap Download. Everything your other devices synced will come here.</div>
    <label class="f">Web App URL</label><input type="url" id="m-url" value="${esc(s.sheetsUrl)}" placeholder="https://script.google.com/macros/s/…/exec">
    <label class="f" style="margin-top:12px">Secret key</label><input type="text" id="m-key" value="${esc(s.sheetsKey)}" placeholder="your-secret-word">
    <label class="f" style="margin-top:12px">Your coach name</label><input type="text" id="m-coach" data-enter="1" value="${esc(myCoachName())}" placeholder="e.g. Eugene" autocomplete="off">
    <div class="actions"><button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="setupGo">Download</button></div>`);
}
function modalMembersResult(r) {
  const waiting = CLS.filter(c => c.id !== basicId()).map(c => [c.name, unassignedFor(c.id).length]).filter(x => x[1]);
  showModal(`<h3>Members Info synced ✓</h3><div class="card" style="padding:8px 12px">
    <div class="kv"><span>${esc(classNameOf(basicId()))}: students added</span><b>${r.added}</b></div>
    ${r.missing.size ? `<div class="kv"><span>School not added yet</span><b>${esc([...r.missing].sort().join(', '))}</b></div>` : ''}
    ${waiting.map(w => `<div class="kv"><span>${esc(w[0])}: waiting for a place</span><b>${w[1]}</b></div>`).join('')}
    ${r.other ? `<div class="kv"><span>Skipped (already in another school)</span><b>${r.other}</b></div>` : ''}
    ${r.noClass ? `<div class="kv"><span>No class type or school in Members Info</span><b>${r.noClass}</b></div>` : ''}</div>
    <div class="hint" style="margin-top:10px">${r.missing.size ? 'Students of a school you have not added are skipped. Add the school on the Basic tab, then sync again. ' : ''}Nothing you typed was replaced or deleted.${waiting.length ? ' Open the “Not assigned yet” card on the Schools page to choose training places.' : ''}</div>
    <div class="actions"><button class="btn primary" data-act="closeModal">OK</button></div>`);
}

function modalAddStudents() {
  showModal(`<h3>Add students</h3><label class="f">One name per line. You can paste a whole list.</label>
    <textarea id="m-names" style="min-height:160px" placeholder="Ali bin Ahmad&#10;Tan Mei Ling&#10;Kumar a/l Raj"></textarea>
    <button class="btn block" style="margin-top:12px" data-act="copyModal">Copy from another school</button>
    <div class="actions"><button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="saveStudents">Add</button></div>`);
}
function modalStudent(id) {
  const st = getStudent(id); if (!st) return;
  const sc = getSchool(st.schoolId), all = sessionsOfSchool(st.schoolId), cur = sessionsFor(st.schoolId, ui.period);
  const a = studentStats(st, all), c = studentStats(st, cur);
  const linked = data.students.filter(x => norm(x.name) === norm(st.name));
  let comboRows = '';
  if (linked.length > 1) {
    let ca = 0, ct = 0; linked.forEach(x => { const r = studentStats(x, sessionsOfSchool(x.schoolId)); ca += r.att; ct += r.tot; });
    comboRows = `<div class="kv"><span>All classes combined</span><b>${ca} of ${ct}${ct ? ' (' + Math.round(ca * 100 / ct) + '%)' : ''}</b></div><div class="kv"><span>Also listed in</span><b style="text-align:right">${linked.filter(x => x.id !== st.id).map(x => esc((getSchool(x.schoolId) || {}).name || '')).join(', ')}</b></div>`;
  }
  const hist = all.filter(s => !s.holiday && s.marks && s.marks[st.id] !== undefined).reverse();
  showModal(`<h3>${esc(st.name)}${isBoth(st, classLinks()) ? ' <span class="pill gold">' + esc(studentLabel(st, classLinks())) + '</span>' : ''}</h3><div class="hint" style="margin:-8px 0 10px">${esc(sc ? sc.name : '')}</div>
    <div class="card" style="padding:8px 12px">
      <div class="kv"><span>All time</span><b>${a.att} of ${a.tot} classes${a.pct == null ? '' : ' (' + a.pct + '%)'}</b></div>
      <div class="kv"><span>${periodLabel(ui.period)}</span><b>${c.att} of ${c.tot}${c.pct == null ? '' : ' (' + c.pct + '%)'}</b></div>${comboRows}</div>
    <div class="section-title" style="margin:14px 0 8px">History</div>
    ${hist.length ? `<div class="hist">${hist.map(s => `<div><span class="d">${fmtDateShort(s.date)} · ${fmtTime(s.time)}${s.note ? ' · ' + esc(s.note.slice(0, 40)) : ''}</span>${s.marks[st.id] ? '<span class="pill ok">✓ Came</span>' : '<span class="pill bad">✗ Absent</span>'}</div>`).join('')}</div>` : '<div class="hint">No attendance yet.</div>'}
    <label class="f" style="margin-top:14px">Rename</label><input type="text" id="m-name" data-enter="1" value="${esc(st.name)}" data-sid="${st.id}">
    <div class="actions"><button class="btn danger" data-act="delStudent" data-id="${st.id}">Delete</button><button class="btn primary" data-act="saveStudentName" data-id="${st.id}">Save name</button></div>
    <div class="actions" style="margin-top:8px"><button class="btn" data-act="closeModal">Close</button></div>`);
}
function modalHoliday(date, id) {
  const s = id && getSession(id);
  showModal(`<h3>${s ? 'Edit holiday' : 'Mark as holiday'}</h3><div class="hint" style="margin:-6px 0 12px">${fmtDateLong(date)}. No class, so it is not counted.</div>
    <label class="f">Reason</label><input type="text" id="m-label" data-enter="1" value="${esc(s ? s.label : 'Public holiday')}" list="holidayReasons">
    <datalist id="holidayReasons"><option value="Public holiday"><option value="School holiday"><option value="Exam week"><option value="No class"></datalist>
    ${s ? '' : `<label class="row" style="margin-top:14px;gap:10px"><input type="checkbox" id="m-all" style="width:22px;height:22px"> <span>Apply to all schools</span></label>`}
    <div class="actions">${s ? `<button class="btn danger" data-act="delHoliday" data-id="${s.id}">Remove</button>` : `<button class="btn" data-act="closeModal">Cancel</button>`}
    <button class="btn primary" data-act="saveHoliday" data-date="${date}" data-id="${s ? s.id : ''}">Save</button></div>`);
}
function modalMonth() {
  const { y, m } = ui.cal, sc = getSchool(ui.schoolId);
  showModal(`<h3>Whole month holiday</h3><div class="hint" style="margin:-6px 0 12px">${MONTHS[m - 1]} ${y}. No class in the whole month, so students do not pay the monthly fee for it.</div>
    <label class="f">Reason</label><input type="text" id="m-label" data-enter="1" value="School holiday">
    <label class="row" style="margin-top:14px;gap:10px"><input type="checkbox" id="m-all" style="width:22px;height:22px"> <span>Apply to all places in ${esc(classNameOf(typeOf(sc)))}</span></label>
    <div class="actions"><button class="btn" data-act="closeModal">Cancel</button><button class="btn primary" data-act="saveMonth">Save</button></div>`);
}
function modalSheetsHelp() {
  showModal(`<h3>Google Sheets setup</h3><ol class="steps">
    <li>Create a new Google Sheet (any name, e.g. “MT Attendance”).</li>
    <li>In the sheet: <b>Extensions → Apps Script</b>.</li>
    <li>Delete the sample code and paste everything from the file <code>Code.gs</code>. Change <code>SECRET</code> at the top to your own secret word. Save.</li>
    <li>Click <b>Deploy → New deployment</b>, type <b>Web app</b>. Execute as: <b>Me</b>. Who has access: <b>Anyone</b>. Deploy, and allow the permissions.</li>
    <li>Copy the <b>Web app URL</b>. Paste it here in Settings, with the same secret word.</li>
    <li>Tap <b>Test</b>, then <b>Sync now</b>.</li></ol>
    <div class="hint">Both coaches use the same URL and secret. Each time you tap Sync, the app first downloads the other coach’s changes, merges them, then uploads everything and refreshes the readable sheets.</div>
    <div class="actions"><button class="btn primary" data-act="closeModal">Close</button></div>`);
}

function modalCopy(srcId) {
  const others = sortedSchools().filter(s => s.id !== ui.schoolId);
  if (!others.length) return toast('There is no other school yet.');
  if (!others.some(s => s.id === srcId)) srcId = others[0].id;
  const have = new Set(sortedStudents(ui.schoolId).map(s => norm(s.name)));
  const list = sortedStudents(srcId);
  showModal(`<h3>Copy students</h3><div class="hint" style="margin:-6px 0 10px">Tick the students to add to this school. Names are copied exactly, so basic and development records stay linked.</div>
    <label class="f">From school</label><select id="m-src">${opts(others.map(s => [s.id, s.name]), srcId)}</select>
    <div class="stack" style="margin-top:12px">${list.length ? list.map(st => { const dup = have.has(norm(st.name));
      return `<label class="pick ${dup ? 'dis' : ''}"><input type="checkbox" class="cp" value="${st.id}" ${dup ? 'disabled' : ''}><span>${esc(st.name)}${dup ? ' <span class="hint">(already here)</span>' : ''}</span></label>`; }).join('') : '<div class="hint">That school has no students.</div>'}</div>
    <div class="actions"><button class="btn" data-act="copyAll">Select all</button><button class="btn primary" data-act="saveCopy">Add selected</button></div>
    <div class="actions" style="margin-top:8px"><button class="btn" data-act="closeModal">Cancel</button></div>`);
}
function modalCoach(id) {
  const c = id && getCoach(id);
  showModal(`<h3>${c ? 'Edit coach' : 'Add coach'}</h3><label class="f">Coach name</label>
    <input type="text" id="m-name" data-enter="1" value="${esc(c ? c.name : '')}" autocomplete="off">
    <div class="actions">${c ? `<button class="btn danger" data-act="delCoach" data-id="${c.id}">Remove</button>` : `<button class="btn" data-act="closeModal">Cancel</button>`}
    <button class="btn primary" data-act="saveCoach" data-id="${c ? c.id : ''}">Save</button></div>
    ${c ? '<div class="actions" style="margin-top:8px"><button class="btn" data-act="closeModal">Close</button></div>' : ''}`);
}

/* ============ export ============ */
const autoWidth = rows => {
  const w = [];
  rows.forEach(r => r.forEach((v, i) => { const l = String(v ?? '').split('\n').reduce((m, x) => Math.max(m, x.length), 0); w[i] = Math.min(40, Math.max(w[i] || 8, l + 2)); }));
  return w.map(x => ({ wch: x }));
};

/* ---- labels and colours used in Excel and Google Sheets ---- */
const PALETTE = ['DDEBF7', 'EDEDED', 'D9F2F7', 'F3E9DC', 'E6F0DC', 'F0E1EC', 'DCE3F0', 'F5F0D8'];
const CLASS_COLORS = { 'Basic': '9FC5E8', 'M Dev': 'A9D08E', 'A Dev': 'F4A6A6' };
const COMBO_COLOR = 'B4A7D6';
const devCode = sc => sc && sc.session === 'A' ? 'A' : 'M';
const schoolLabel = sc => isDev(sc) ? devCode(sc) + ' Dev' : isBasic(sc) ? 'Basic' : classNameOf(typeOf(sc));
const shortLabel = sc => isDev(sc) ? 'Dev' : isBasic(sc) ? 'Basic' : classNameOf(typeOf(sc)).slice(0, 10);
const schoolColor = sc => PALETTE[((sc && sc.ci) || 0) % PALETTE.length];
const OTHER_COLORS = ['C9DAF8', 'D5A6BD', 'B6D7A8', 'FFD966', 'A2C4C9', 'F9CB9C'];
const labelColor = l => CLASS_COLORS[l] || (String(l).includes(' + ') || !l ? COMBO_COLOR : OTHER_COLORS[[...String(l)].reduce((n, ch) => n + ch.charCodeAt(0), 0) % OTHER_COLORS.length]);
function nextColorIdx() {
  const cnt = PALETTE.map(() => 0);
  data.schools.forEach(sc => { if (sc.ci !== undefined) cnt[sc.ci % PALETTE.length]++; });
  return cnt.indexOf(Math.min(...cnt));
}
function studentLabel(st, links) {
  const e = links.get(norm(st.name)); if (!e) return '';
  const parts = []; if (e.b) parts.push('Basic');
  ['M', 'A'].forEach(c => { if (e.codes.has(c)) parts.push(c + ' Dev'); });
  [...e.others].sort().forEach(n => parts.push(n));
  return parts.join(' + ');
}

/* ---- sheet description (used for Excel and for Google Sheets) ---- */
const newSheet = (name, extra) => Object.assign({ name, rows: [], bold: [], fills: [], grid: [], outline: [], freeze: 0 }, extra);
const padRow = (row, w) => { const r = row.slice(); while (r.length < w) r.push(''); return r; };
function addRow(sh, row, o) {
  o = o || {};
  const r = sh.rows.length; sh.rows.push(row);
  if (o.bold) sh.bold.push(r);
  if (o.fill) sh.fills.push({ r, c0: 0, c1: row.length - 1, color: o.fill });
  (o.cells || []).forEach(([c, color]) => sh.fills.push({ r, c0: c, c1: c, color }));
  return r;
}
function matrixBlock(sc, studs, sess, links) {
  const blk = newSheet(sc.name), color = schoolColor(sc), W = 2 + sess.length + 3;
  addRow(blk, padRow([sc.name + ' · ' + schoolLabel(sc)], W), { bold: true, fill: color });
  addRow(blk, ['Student', 'Class', ...sess.map(x => fmtDateShort(x.date)), 'Attended', 'Absent', '%'], { bold: true, fill: color });
  addRow(blk, ['Time', '', ...sess.map(x => x.holiday ? 'HOLIDAY' : fmtTime(x.time)), '', '', ''], { fill: color });
  for (const st of studs) {
    const x = studentStats(st, sess), sl = studentLabel(st, links);
    addRow(blk, [st.name, sl, ...sess.map(z => z.holiday ? '–' : z.marks[st.id] === true ? '✓' : z.marks[st.id] === false ? '✗' : ''), x.tot ? x.att + '/' + x.tot : '', x.tot - x.att, x.pct == null ? '' : x.pct],
      { fill: color, cells: [[1, labelColor(sl)]] });
  }
  addRow(blk, ['Description', '', ...sess.map(x => x.holiday ? (x.label || '') : (x.note || '')), '', '', ''], { fill: color });
  addRow(blk, ['Coach', '', ...sess.map(x => x.holiday ? '' : (x.coach || '')), '', '', ''], { fill: color });
  sess.forEach((x, j) => { if (x.holiday) for (let r = 1; r < blk.rows.length; r++) blk.fills.push({ r, c0: 2 + j, c1: 2 + j, color: 'D9D9D9' }); });
  blk.grid.push({ r: 0, c: 0, h: blk.rows.length, w: W });
  blk.outline.push({ r: 0, c: 0, h: blk.rows.length, w: W });
  return blk;
}
function appendBlock(all, blk) {
  if (all.rows.length) all.rows.push([]);
  const o = all.rows.length;
  blk.rows.forEach(r => all.rows.push(r));
  blk.bold.forEach(r => all.bold.push(r + o));
  ['fills', 'grid', 'outline'].forEach(k => blk[k].forEach(f => all[k].push(Object.assign({}, f, { r: f.r + o }))));
}
function buildSheets(opt) {
  const schoolId = opt.schoolId || 'all', studentId = opt.studentId || 'all', period = opt.period || { type: 'all' };
  const links = classLinks();
  const schools = sortedSchools().filter(x => (schoolId === 'all' || x.id === schoolId) && (!opt.cls || opt.cls === 'all' || typeOf(x) === opt.cls));
  const sum = newSheet('Summary', { freeze: 1 }), rec = newSheet('Records', { freeze: 1 }), ses = newSheet('Sessions', { freeze: 1 });
  const all = newSheet('All Schools'), per = [];
  addRow(sum, ['School', 'Class', 'Student', 'Attended', 'Absent', 'Attendance %'], { bold: true });
  addRow(rec, ['School', 'Student', 'Class', 'Date', 'Day', 'Time', 'Status', 'Description', 'Coach'], { bold: true });
  addRow(ses, ['School', 'Class', 'Date', 'Day', 'Time', 'Type', 'Holiday reason', 'Present', 'Absent', 'Description', 'Coach'], { bold: true });
  for (const sc of schools) {
    let studs = histStudents(sc.id); if (studentId !== 'all') studs = studs.filter(x => x.id === studentId);
    const sess = sessionsFor(sc.id, period), color = schoolColor(sc), lab = schoolLabel(sc);
    const blk = matrixBlock(sc, studs, sess, links); blk.tag = shortLabel(sc);
    appendBlock(all, blk); per.push(blk);
    const r0 = sum.rows.length;
    studs.forEach((st, i) => {
      const x = studentStats(st, sess), sl = studentLabel(st, links);
      addRow(sum, [i === 0 ? sc.name : '', sl, st.name, x.tot ? x.att + '/' + x.tot : '', x.tot - x.att, x.pct == null ? '' : x.pct], { fill: color, cells: [[1, labelColor(sl)]] });
      for (const z of sess) {
        if (z.holiday || z.marks[st.id] === undefined) continue;
        addRow(rec, [sc.name, st.name, lab, z.date, DOWS[dowOf(z.date)], fmtTime(z.time), z.marks[st.id] ? 'Present' : 'Absent', z.note || '', z.coach || ''], { fill: color, cells: [[2, labelColor(lab)]] });
      }
    });
    if (studs.length) sum.outline.push({ r: r0, c: 0, h: studs.length, w: 6 });
    for (const z of sess) {
      let p = 0, a = 0; studs.forEach(st => { if (z.marks[st.id] === true) p++; else if (z.marks[st.id] === false) a++; });
      addRow(ses, [sc.name, lab, z.date, DOWS[dowOf(z.date)], z.holiday ? '' : fmtTime(z.time), z.holiday ? 'Holiday' : 'Class', z.holiday ? (z.label || '') : '', z.holiday ? '' : p, z.holiday ? '' : a, z.holiday ? '' : (z.note || ''), z.holiday ? '' : (z.coach || '')], { fill: color, cells: [[1, labelColor(lab)]] });
    }
  }
  [[sum, 6], [rec, 9], [ses, 11]].forEach(([sh, w]) => sh.grid.push({ r: 0, c: 0, h: sh.rows.length, w }));
  if (!all.rows.length) all.rows.push(['No data']);
  const used = new Set(['summary', 'all schools', 'records', 'sessions']);
  const sheets = [sum, all];
  if (schools.length > 1) per.forEach(blk => {
    let base = ((blk.tag ? blk.tag + ' - ' : '') + blk.name).replace(/[\\\/\?\*\[\]:]/g, ' ').trim().slice(0, 28) || 'School', nm = base, i = 2;
    while (used.has(nm.toLowerCase())) nm = base.slice(0, 27) + ' ' + i++;
    used.add(nm.toLowerCase()); sheets.push(Object.assign({}, blk, { name: nm }));
  });
  sheets.push(rec, ses);
  return sheets;
}
function buildYearSummary(year, links) {
  const W = 18, sh = newSheet('Summary ' + year, { freeze: 1, text: [[3, 14]] });
  addRow(sh, ['School', 'Class', 'Student', ...MON3, 'Absent', 'Public holidays', 'Attendance %'], { bold: true });
  for (const sc of sortedSchools()) {
    const studs = sortedStudents(sc.id);
    const yr = sessionsOfSchool(sc.id).filter(x => x.date.startsWith(year + '-'));
    if (!studs.length || !yr.length) continue;
    const color = schoolColor(sc), r0 = sh.rows.length, hol = yr.filter(x => x.holiday).length;
    const inMonth = m => yr.filter(x => +x.date.slice(5, 7) === m);
    studs.forEach((st, i) => {
      const sl = studentLabel(st, links), cells = [[1, labelColor(sl)]], months = [];
      let att = 0, tot = 0;
      for (let m = 1; m <= 12; m++) {
        const x = studentStats(st, inMonth(m)); att += x.att; tot += x.tot;
        months.push(x.tot ? x.att + '/' + x.tot : '');
        if (x.tot) cells.push([2 + m, x.att > 0 ? 'C6EFCE' : 'D9D9D9']);
      }
      addRow(sh, [i === 0 ? sc.name : '', sl, st.name, ...months, tot - att, hol, tot ? Math.round(att * 100 / tot) : ''], { fill: color, cells });
    });
    const held = [], hols = [];
    for (let m = 1; m <= 12; m++) { const n = inMonth(m); const h = n.filter(x => !x.holiday).length, o = n.filter(x => x.holiday).length; held.push(h ? String(h) : ''); hols.push(o ? String(o) : ''); }
    addRow(sh, ['', '', 'Classes held', ...held, '', '', ''], { fill: 'F2F2F2' });
    addRow(sh, ['', '', 'Public holidays', ...hols, '', hol ? String(hol) : '', ''], { fill: 'F2F2F2' });
    sh.outline.push({ r: r0, c: 0, h: sh.rows.length - r0, w: W });
  }
  if (sh.rows.length === 1) addRow(sh, padRow(['No attendance recorded for ' + year + ' yet.'], W));
  sh.grid.push({ r: 0, c: 0, h: sh.rows.length, w: W });
  return sh;
}
function buildSyncSheets() {
  const links = classLinks(), years = [...new Set(data.sessions.map(x => x.date.slice(0, 4)))].sort().reverse();
  if (!years.length) years.push(nowKL().date.slice(0, 4));
  const out = years.map(y => buildYearSummary(y, links));
  const base = buildSheets({ schoolId: 'all', studentId: 'all', period: { type: 'all' } });
  out.push(base.find(x => x.name === 'Records'), base.find(x => x.name === 'Sessions'));
  return out;
}
function comboGroups() {
  const g = new Map();
  data.students.forEach(st => {
    const sc = getSchool(st.schoolId); if (!sc) return;
    const k = norm(st.name), e = g.get(k) || { name: st.name, entries: [], b: false, d: false };
    e.entries.push(st); if (isDev(sc)) e.d = true; else e.b = true; g.set(k, e);
  });
  return [...g.values()].filter(e => e.b && e.d).sort((a, b) => collator.compare(a.name, b.name));
}
function buildCombinedSheets(period) {
  const groups = comboGroups(), links = classLinks();
  if (!groups.length) return [
    newSheet('Basic + Development', { rows: [['No student is listed in both a Basic school and a Development school yet.'], ['Tip: use “Copy from another school” when adding students to the Development class, so the names match.']] }),
    newSheet('Combined Summary', { rows: [['No data']] }), newSheet('Records', { rows: [['No data']] })];
  const schoolIds = new Set(); groups.forEach(g => g.entries.forEach(x => schoolIds.add(x.schoolId)));
  const cols = data.sessions.filter(x => schoolIds.has(x.schoolId) && !x.holiday && inPeriod(x.date, period) &&
    groups.some(g => g.entries.some(st => st.schoolId === x.schoolId && x.marks[st.id] !== undefined))).sort(cmpSession);
  const tails = ['Basic attended', 'Basic classes', 'Dev attended', 'Dev classes', 'Total attended', 'Total classes', '%'];
  const blank = tails.map(() => '');
  const colSchool = cols.map(x => getSchool(x.schoolId));
  const colCells = colSchool.map((sc, j) => [2 + j, schoolColor(sc)]);
  const classCells = colSchool.map((sc, j) => [2 + j, labelColor(schoolLabel(sc))]);
  const W = 2 + cols.length + tails.length;
  const M = newSheet('Basic + Development'), S = newSheet('Combined Summary', { freeze: 1 }), R = newSheet('Records', { freeze: 1 });
  addRow(M, padRow(['Basic + Development'], W), { bold: true });
  addRow(M, ['Student', 'Class', ...cols.map(x => fmtDateShort(x.date)), ...tails], { bold: true, cells: colCells });
  addRow(M, ['Time', '', ...cols.map(x => fmtTime(x.time)), ...blank], { cells: colCells });
  addRow(M, ['Class', '', ...colSchool.map(sc => schoolLabel(sc)), ...blank], { cells: classCells });
  addRow(M, ['School', '', ...colSchool.map(sc => sc.name), ...blank], { cells: colCells });
  addRow(S, ['Student', 'Class', 'Basic school(s)', 'Development school(s)', ...tails], { bold: true });
  addRow(R, ['Student', 'School', 'Class', 'Date', 'Day', 'Time', 'Status', 'Description', 'Coach'], { bold: true });
  for (const g of groups) {
    let ba = 0, bt = 0, da = 0, dt = 0;
    g.entries.forEach(st => { const x = studentStats(st, sessionsFor(st.schoolId, period)); if (isDev(getSchool(st.schoolId))) { da += x.att; dt += x.tot; } else { ba += x.att; bt += x.tot; } });
    const ta = ba + da, tt = bt + dt, pct = tt ? Math.round(ta * 100 / tt) : '', sl = studentLabel(g.entries[0], links);
    addRow(M, [g.name, sl, ...cols.map(x => { const en = g.entries.find(st => st.schoolId === x.schoolId); const v = en ? x.marks[en.id] : undefined; return v === true ? '✓' : v === false ? '✗' : ''; }), ba, bt, da, dt, ta, tt, pct],
      { cells: [[1, labelColor(sl)], ...colCells] });
    const names = d => g.entries.filter(st => isDev(getSchool(st.schoolId)) === d).map(st => getSchool(st.schoolId).name).join(', ');
    addRow(S, [g.name, sl, names(false), names(true), ba, bt, da, dt, ta, tt, pct], { cells: [[1, labelColor(sl)]] });
    g.entries.forEach(st => { const sc = getSchool(st.schoolId), lab = schoolLabel(sc);
      sessionsFor(st.schoolId, period).forEach(x => { if (x.holiday || x.marks[st.id] === undefined) return;
        addRow(R, [g.name, sc.name, lab, x.date, DOWS[dowOf(x.date)], fmtTime(x.time), x.marks[st.id] ? 'Present' : 'Absent', x.note || '', x.coach || ''], { fill: schoolColor(sc), cells: [[2, labelColor(lab)]] }); }); });
  }
  M.grid.push({ r: 0, c: 0, h: M.rows.length, w: W });
  S.grid.push({ r: 0, c: 0, h: S.rows.length, w: 11 });
  R.grid.push({ r: 0, c: 0, h: R.rows.length, w: 9 });
  return [M, S, R];
}
function getExportSheets() {
  const e = ui.exp;
  return buildSheets({ schoolId: e.schoolId, studentId: e.studentId, period: e.period, cls: e.cls });
}
function styledSheet(spec) {
  const rows = spec.rows, n = rows.length, w = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = autoWidth(rows);
  const bd = {}, bg = {}, bold = new Set(spec.bold || []);
  const side = (r, c, k, style, rgb) => { const key = r + ',' + c; (bd[key] = bd[key] || {})[k] = { style, color: { rgb } }; };
  (spec.grid || []).forEach(g => { for (let r = g.r; r < g.r + g.h; r++) for (let c = g.c; c < g.c + g.w; c++) ['top', 'bottom', 'left', 'right'].forEach(k => side(r, c, k, 'thin', '9E9E9E')); });
  (spec.outline || []).forEach(g => {
    for (let c = g.c; c < g.c + g.w; c++) { side(g.r, c, 'top', 'medium', '000000'); side(g.r + g.h - 1, c, 'bottom', 'medium', '000000'); }
    for (let r = g.r; r < g.r + g.h; r++) { side(r, g.c, 'left', 'medium', '000000'); side(r, g.c + g.w - 1, 'right', 'medium', '000000'); }
  });
  (spec.fills || []).forEach(f => { for (let c = f.c0; c <= f.c1; c++) bg[f.r + ',' + c] = f.color; });
  for (let r = 0; r < n; r++) for (let c = 0; c < w; c++) {
    const key = r + ',' + c;
    if (!bd[key] && !bg[key] && !bold.has(r)) continue;
    const addr = XLSX.utils.encode_cell({ r, c });
    const cell = ws[addr] || (ws[addr] = { t: 's', v: '' });
    const st = { font: { name: 'Calibri', sz: 11, bold: bold.has(r) }, alignment: { vertical: 'center' } };
    if (bg[key]) st.fill = { patternType: 'solid', fgColor: { rgb: bg[key] } };
    if (bd[key]) st.border = bd[key];
    if (typeof cell.v === 'string' && cell.v && cell.v.length <= 2) st.alignment.horizontal = 'center';
    cell.s = st;
  }
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(n - 1, 0), c: Math.max(w - 1, 0) } });
  return ws;
}
function download(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
}
function exportName(ext) {
  const e = ui.exp, sc = e.schoolId === 'all' ? (e.cls === 'all' ? 'All-Schools' : classNameOf(e.cls)) : e.schoolId === '__combo' ? 'Basic-and-Development' : (getSchool(e.schoolId) || { name: 'School' }).name;
  return `Modern-Taekwondo_${sc}_${periodLabel(e.period)}`.replace(/[^\w\-]+/g, '-').replace(/-+/g, '-') + '.' + ext;
}
function exportXlsx() {
  if (!data.schools.length) return toast('Nothing to export yet.');
  if (typeof XLSX === 'undefined') return toast('Excel library missing. Check xlsx.style.min.js.');
  const sheets = getExportSheets();
  const wb = XLSX.utils.book_new();
  sheets.forEach(s => { XLSX.utils.book_append_sheet(wb, styledSheet(s), s.name); });
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  download(exportName('xlsx'), new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  toast('Excel file saved to Downloads');
}
function exportCsv() {
  if (!data.schools.length) return toast('Nothing to export yet.');
  const rows = getExportSheets().find(s => s.name === 'Records').rows;
  const q = v => { v = String(v ?? ''); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  const csv = '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n');
  download(exportName('csv'), new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  toast('CSV file saved to Downloads');
}

/* ============ backup / restore ============ */
function backupNow() {
  const stamp = nowKL().date.replace(/-/g, '');
  const blob = new Blob([JSON.stringify({ app: 'mt-attendance', v: 1, exportedAt: new Date().toISOString(), data: dataForShare(), settings: data.settings }, null, 1)], { type: 'application/json' });
  download(`MT-Attendance-backup-${stamp}.json`, blob);
  data.settings.lastBackup = Date.now(); save(); toast('Backup saved to Downloads'); render();
}
function restoreFromFile(file) {
  const r = new FileReader();
  r.onload = () => {
    try {
      const obj = JSON.parse(r.result); const d = normalize(obj.data || obj);
      if (!obj.data && !Array.isArray(obj.schools)) throw new Error('bad');
      ui.pendingRestore = { d, settings: obj.settings };
      showModal(`<h3>Restore backup</h3><div class="card" style="padding:8px 12px">
        <div class="kv"><span>Schools</span><b>${d.schools.length}</b></div><div class="kv"><span>Students</span><b>${d.students.length}</b></div><div class="kv"><span>Attendance records</span><b>${d.sessions.length}</b></div></div>
        <div class="hint" style="margin-top:10px"><b>Merge</b> keeps what is on this phone and adds/updates from the backup (best for two coaches). <b>Replace</b> erases this phone’s data first.</div>
        <div class="actions"><button class="btn primary" data-act="restoreMerge">Merge</button><button class="btn danger" data-act="restoreReplace">Replace</button></div>
        <div class="actions" style="margin-top:8px"><button class="btn" data-act="closeModal">Cancel</button></div>`);
    } catch (e) { toast('That file is not a valid backup.'); }
  };
  r.readAsText(file);
}

/* ============ Google Sheets sync ============ */
async function callScript(method, payload) {
  const { sheetsUrl, sheetsKey } = data.settings;
  if (!sheetsUrl) throw new Error('Add the Web App URL first.');
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 150000);
  try {
    let res;
    if (method === 'GET') res = await fetch(sheetsUrl + (sheetsUrl.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(sheetsKey || '') + (payload || ''), { signal: ctl.signal });
    else res = await fetch(sheetsUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ key: sheetsKey || '' }, payload)), signal: ctl.signal });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || 'The script returned an error.');
    return j;
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? 'Google did not answer in time. Check your internet and try again.' : e.message);
  } finally { clearTimeout(timer); }
}
const OLD_SCRIPT_MSG = 'Your Google script is the old version. Paste the new Code.gs into Apps Script and deploy a New version (Settings → How to set this up).';
async function testSync() {
  try { toast('Testing…'); const j = await callScript('GET', '&ping=1'); toast(j.v >= 2 ? 'Connected to Google Sheets ✓' : 'Connected, but the script is old. Paste the new Code.gs.'); }
  catch (e) { toast('Could not connect: ' + e.message); }
}
const anim = { shown: 0, target: 0, raf: 0 };
function paintProg() {
  const b = $('#syncBar'), p = $('#syncPct');
  if (b) b.style.width = anim.shown.toFixed(2) + '%';
  if (p) p.textContent = Math.round(anim.shown) + '%';
}
function stepProg() {
  const d = anim.target - anim.shown;
  if (d <= 0.05) { anim.shown = anim.target; paintProg(); anim.raf = 0; return; }
  anim.shown += Math.max(0.12, d * 0.04); if (anim.shown > anim.target) anim.shown = anim.target;
  paintProg(); anim.raf = requestAnimationFrame(stepProg);
}
function syncProgressHTML() {
  const y = ui.sync; if (!y) return '';
  if (y.err) return `<div class="banner" style="border-color:rgba(229,89,79,.5);background:rgba(229,89,79,.12)"><b>Sync stopped at ${Math.round(anim.shown)}%.</b> ${esc(y.err)}<br>Nothing is lost. Tap Sync now to try again.</div>`;
  return `<div class="stack" style="margin-top:2px"><div class="row"><b id="syncPct">${Math.round(anim.shown)}%</b><span class="grow hint" id="syncMsg">${esc(y.msg)}</span></div>
    <div class="prog"><i id="syncBar" style="width:${anim.shown.toFixed(2)}%"></i></div>
    ${y.running ? '<div class="hint"><b>Keep this screen open</b> until it says Done.</div>' : ''}</div>`;
}
function setSync(pct, msg) {
  ui.sync = Object.assign(ui.sync || {}, { pct, msg, err: '' });
  anim.target = Math.max(anim.target, pct);
  const m = $('#syncMsg'); if (m) m.textContent = msg;
  if (!anim.raf) anim.raf = requestAnimationFrame(stepProg);
}
async function syncNow() {
  if (ui.sync && ui.sync.running) return;
  const me = getCoach(data.settings.coachId);
  if (!me) return toast('Choose “I am” in Coaches first.');
  const prev = data.syncLog[me.id];
  anim.shown = 0; anim.target = 0; ui.sync = { running: true, pct: 0, msg: 'Starting…', err: '' }; render();
  let lock = null; try { if (navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); } catch (e) { /* ignore */ }
  try {
    setSync(3, 'Step 1: getting the other coach’s data…');
    const j = await callScript('GET');
    if (!(j.v >= 2)) throw new Error(OLD_SCRIPT_MSG);
    setSync(12, 'Step 2: merging with this phone…');
    if (j.data) applyMerged(mergeData(dataForShare(), normalize(j.data)));
    data.syncLog[me.id] = Date.now();
    await flush();
    setSync(18, 'Step 3: saving the shared data…');
    await callScript('POST', { data: dataForShare() });
    const sheets = buildSyncSheets();
    for (let i = 0; i < sheets.length; i++) {
      setSync(25 + Math.round(70 * i / sheets.length), `Step 4: writing sheet ${i + 1} of ${sheets.length} (${sheets[i].name})…`);
      await callScript('POST', { sheet: sheets[i] });
    }
    setSync(97, 'Step 5: finishing…');
    await callScript('POST', { finish: sheets.map(x => x.name) });
    data.settings.lastSync = Date.now(); save();
    setSync(100, 'Done ✓ Synced with Google Sheets');
    ui.sync.running = false; render(); toast('Synced with Google Sheets ✓');
    await updateFees();
  } catch (e) {
    if (prev === undefined) delete data.syncLog[me.id]; else data.syncLog[me.id] = prev;
    save(); ui.sync = { running: false, pct: (ui.sync && ui.sync.pct) || 0, msg: '', err: e.message }; render(); toast('Sync failed');
  } finally { try { if (lock) lock.release(); } catch (e) { /* ignore */ } }
}

/* what the fees page needs from attendance, one line per student name */
function feeSummary() {
  const out = new Map(), low = (+nowKL().date.slice(0, 4) - 2) + '-01';
  const marked = new Map(); data.sessions.forEach(x => { if (x.date.slice(0, 7) < low) return; if (!marked.has(x.schoolId)) marked.set(x.schoolId, []); marked.get(x.schoolId).push(x); });
  data.students.forEach(st => {
    const sc = getSchool(st.schoolId); if (!sc) return;
    const k = norm(st.name), e = out.get(k) || { name: st.name, b: false, s: '', m: {} }; out.set(k, e);
    if (isLive(st)) { if (isBasic(sc)) e.b = true; if (isDev(sc)) e.s = sc.session === 'A' ? 'A' : 'M'; }
    const side = isBasic(sc) ? 'b' : (isDev(sc) || isBakat(sc) ? 'd' : ''); if (!side) return;
    const month = ym => e.m[ym] || (e.m[ym] = {});
    (marked.get(sc.id) || []).forEach(x => {          // p = attended, a = missed, du = missed without telling, h = whole month holiday, i = informed
      const ym = x.date.slice(0, 7);
      if (x.holiday) { if (x.whole && isLive(st)) month(ym)[side + 'h'] = 1; return; }
      const v = x.marks && x.marks[st.id];
      if (v === true) month(ym)[side + 'p'] = 1;
      else if (v === false) { const r = month(ym); r[side + 'a'] = 1; if (side === 'd') { if (x.inf && x.inf[st.id]) { r.i = (r.i || 0) + 1; (r.id || (r.id = [])).push(x.date); r.id.sort(); } else r.du = 1; } }
    });
  });
  return [...out.values()];
}
async function updateFees() {
  if (!BR().pushFees) return;
  try {
    const r = await BR().pushFees(feeSummary());
    if (r.same.length) alert('Fees not updated for these names, because two students in Members Info have the same name: ' + r.same.join(', '));
    else toast(r.n ? 'Fees updated for ' + r.n + (r.n === 1 ? ' student' : ' students') : 'Synced. Fees are already up to date ✓');
  } catch (e) { alert('Synced with Google Sheets, but Fees could not be updated. Check your internet and tap Sync now again.'); }
}

/* ============ actions ============ */
function openTake(schoolId, sessionId, date) {
  if (ui.draft && ui.draft.schoolId === schoolId) ui.draft = null;
  const s = sessionId && getSession(sessionId), n = nowKL();
  ui.take = s ? { id: s.id, schoolId: s.schoolId, date: s.date, time: s.time, note: s.note || '', marks: Object.assign({}, s.marks), inf: Object.assign({}, s.inf), dirty: false }
              : { id: null, schoolId, date: date || n.date, time: n.time, note: '', marks: {}, inf: {}, dirty: false };
}
function saveTake() {
  const t = ui.take, studs = sortedStudents(t.schoolId);
  if (!studs.length) return toast('Add students first.');
  if (!t.date || !t.time) return toast('Please set the date and time.');
  const dup = data.sessions.find(s => s.schoolId === t.schoolId && s.date === t.date && s.time === t.time && !s.holiday && s.id !== t.id);
  if (dup && !confirm('There is already attendance for this date and time. Save as another record?')) return;
  const unmarked = studs.filter(s => t.marks[s.id] === undefined);
  if (!t.id && unmarked.length) {
    if (!confirm(`${unmarked.length} student${unmarked.length > 1 ? 's are' : ' is'} not marked. Save as absent?`)) return;
    unmarked.forEach(s => { t.marks[s.id] = false; });
  }
  let s = t.id && getSession(t.id);
  if (!s) { s = { id: uid(), schoolId: t.schoolId, createdAt: Date.now() }; data.sessions.push(s); }
  Object.assign(s, { date: t.date, time: t.time, note: t.note.trim(), holiday: false, label: '', marks: Object.assign({}, t.marks), inf: Object.assign({}, t.inf), coach: myCoachName() || s.coach || '' });
  touch(s); save();
  ui.selDate = t.date; ui.cal = { y: +t.date.slice(0, 4), m: +t.date.slice(5, 7) };
  ui.take = null; ui.tab = 'schools'; ui.schoolId = t.schoolId; ui.sub = 'attendance';
  leaveTake(); toast('Attendance saved ✓');
}

function addNames(sc, names, moveMap) {
  const have = new Set(sortedStudents(sc.id).map(s => norm(s.name))); let added = 0, skipped = 0, moved = 0;
  for (const n of names) {
    const k = norm(n); if (have.has(k)) { skipped++; continue; } have.add(k);
    const mv = moveMap && moveMap[k];
    if (mv) { const old = getStudent(mv); if (old) { old.left = Date.now(); touch(old); moved++; } }
    data.students.push(touch({ id: uid(), schoolId: sc.id, name: n, createdAt: Date.now() })); added++;
  }
  save(); return { added, skipped, moved };
}
function modalBlocked(sc, blocked, added) {
  showModal(`<h3>Not added</h3><div class="hint" style="margin:-6px 0 10px">${added ? esc(added + ' added. ') : ''}These students cannot go to ${esc(sc.name)} (${esc(classNameOf(typeOf(sc)))}), because of their class type in Members Info. Change it in Members Info if it is wrong, then sync again.</div>
    <div class="list">${blocked.map(b => `<div class="item"><div class="grow"><div class="t">${esc(b.name)}</div><div class="s">Class type in Members Info: ${esc(b.cls)}</div></div></div>`).join('')}</div>
    <div class="actions"><button class="btn primary" data-act="closeModal">OK</button></div>`);
}
function tryAdd(sc, names) {
  const seen = new Set(), all = names.filter(n => { const k = norm(n); if (seen.has(k)) return false; seen.add(k); return true; });
  const blocked = [], list = all.filter(n => { const c = blockedClass(n, sc); if (c) { blocked.push({ name: n, cls: c }); return false; } return true; });
  if (!list.length && blocked.length) { modalBlocked(sc, blocked, 0); return; }
  const have = new Set(sortedStudents(sc.id).map(s => norm(s.name))), conf = [];
  list.forEach(n => { if (have.has(norm(n))) return; const hit = otherPlaceOf(n, sc); if (hit) conf.push({ name: n, id: hit.id, where: (getSchool(hit.schoolId) || {}).name || '?' }); });
  if (conf.length) { ui.pending = { schoolId: sc.id, names: list, conf, blocked }; modalConflict(); return; }
  const r = addNames(sc, list, null); closeModal(); render();
  if (blocked.length) return modalBlocked(sc, blocked, r.added);
  toast(`${r.added} added${r.skipped ? ', ' + r.skipped + ' duplicate skipped' : ''}`);
}
/* bring the students of Members Info into attendance (merge only: nothing is replaced or deleted) */
async function syncMembers() {
  if (!BR().members) return toast('Members Info is not available here.');
  toast('Reading Members Info…');
  let list; try { list = await BR().members(); } catch (e) { return toast('Could not read Members Info: ' + (e && e.message || e)); }
  data.members = list.map(m => ({ name: m.name, school: m.school || '', classId: m.classId || '' }));
  const bid = basicId(), did = devId(), r = { added: 0, missing: new Set(), other: 0, noClass: 0 };
  list.forEach(m => {
    if (!m.name || !m.classId || !clsById(m.classId)) { r.noClass++; return; }
    // Basic and Development students go to their school's Basic list, but only to a school you already added
    if (m.classId !== bid && m.classId !== did) return;
    if (!m.school) { if (m.classId === bid) r.noClass++; return; }
    const sc = data.schools.find(x => typeOf(x) === bid && norm(x.name) === norm(m.school));
    if (!sc) { if (m.classId === bid) r.missing.add(m.school); return; }
    const k = norm(m.name);
    if (data.students.some(x => isLive(x) && x.schoolId === sc.id && norm(x.name) === k)) return;
    if (!canRepeat(bid) && data.students.some(x => isLive(x) && norm(x.name) === k && typeOf(getSchool(x.schoolId)) === bid)) { r.other++; return; }
    data.students.push(touch({ id: uid(), schoolId: sc.id, name: m.name, createdAt: Date.now() })); r.added++;
  });
  data.settings.lastMembers = Date.now(); save(); render(); modalMembersResult(r);
}

const actions = {
  tab(el) { go(() => { ui.tab = el.dataset.tab; if (ui.tab === 'schools') ui.schoolId = null; }); },
  openSchool(el) {
    go(() => { ui.tab = 'schools'; ui.schoolId = el.dataset.id; ui.sub = el.dataset.sub || 'students'; ui.sq = ''; ui.selDate = nowKL().date; ui.cal = { y: +ui.selDate.slice(0, 4), m: +ui.selDate.slice(5, 7) }; });
    if (el.dataset.open) modalStudent(el.dataset.open);
  },
  resumeDraft() { ui.take = ui.draft; ui.draft = null; render(false); },
  dropDraft() { ui.draft = null; render(); },
  backToSchools() { go(() => { ui.schoolId = null; }); },
  sub(el) { go(() => { ui.sub = el.dataset.sub; }); },

  clsTab(el) { ui.cls = el.dataset.id; render(); },
  poolOpen(el) { modalPool(el.dataset.id); },
  poolAdd() {
    const names = [...ROOT.querySelectorAll('#modal-root .cp:checked')].map(b => b.value), sc = getSchool(mval('m-venue'));
    if (!names.length) return toast('Tick at least one student.');
    if (sc) tryAdd(sc, names);
  },
  conflictMove() {
    const p = ui.pending, sc = getSchool(p.schoolId), mm = {}; p.conf.forEach(c => { mm[norm(c.name)] = c.id; });
    const r = addNames(sc, p.names, mm); ui.pending = null; closeModal(); render(); if (p.blocked && p.blocked.length) return modalBlocked(sc, p.blocked, r.added + ' (' + r.moved + ' moved)'); toast(`${r.added} added, ${r.moved} moved`);
  },
  conflictSkip() {
    const p = ui.pending, sc = getSchool(p.schoolId), skip = new Set(p.conf.map(c => norm(c.name)));
    const r = addNames(sc, p.names.filter(n => !skip.has(norm(n))), null); ui.pending = null; closeModal(); render(); if (p.blocked && p.blocked.length) return modalBlocked(sc, p.blocked, r.added); toast(`${r.added} added, ${skip.size} skipped`);
  },
  setupModal: modalSetup,
  setupGo() {
    const url = mval('m-url').trim(), key = mval('m-key').trim(), name = mval('m-coach').replace(/\s+/g, ' ').trim();
    if (!url) return toast('Please paste the Web App URL.');
    if (!name) return toast('Please type your coach name.');
    data.settings.sheetsUrl = url; data.settings.sheetsKey = key;
    let c = data.coaches.find(x => norm(x.name) === norm(name));
    if (!c) { c = touch({ id: uid(), name, createdAt: Date.now() }); data.coaches.push(c); }
    data.settings.coachId = c.id; save(); closeModal(); syncNow();
  },
  syncMembers,

  addSchool: modalAddSchool,
  saveAddSchool() {
    const n = mval('m-name').trim(); if (!n) return toast('Please type a name.');
    const t = mval('m-type') || basicId();
    if (data.schools.some(s => norm(s.name) === norm(n) && typeOf(s) === t)) return toast('That place already exists in this class type.');
    data.schools.push(touch({ id: uid(), name: n, type: t, session: t === devId() && mval('m-sess') === 'A' ? 'A' : 'M', ci: nextColorIdx(), createdAt: Date.now() })); ui.cls = t; save(); closeModal(); render(); toast('School added');
  },
  editSchool: modalEditSchool,
  saveSchool() {
    const n = mval('m-name').trim(); if (!n) return toast('Please type a name.');
    const sc = getSchool(ui.schoolId); sc.name = n; sc.type = mval('m-type') || typeOf(sc); sc.session = mval('m-sess') === 'A' ? 'A' : 'M'; touch(sc); save(); closeModal(); render();
  },
  delSchool() {
    const sc = getSchool(ui.schoolId);
    if (!confirm(`Delete “${sc.name}” with ALL its students and attendance records? This cannot be undone.`)) return;
    deleteSchool(sc.id); save(); closeModal(); ui.schoolId = null; render(false); toast('School deleted');
  },

  addStudents: modalAddStudents,
  saveStudents() {
    const names = mval('m-names').split(/\r?\n/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (!names.length) return toast('Please type at least one name.');
    tryAdd(getSchool(ui.schoolId), names);
  },
  openStudent(el) { modalStudent(el.dataset.id); },
  saveStudentName(el) {
    const n = mval('m-name').replace(/\s+/g, ' ').trim(); if (!n) return toast('Please type a name.');
    const st = getStudent(el.dataset.id); st.name = n; touch(st); save(); closeModal(); render();
  },
  delStudent(el) {
    const st = getStudent(el.dataset.id);
    if (!confirm(`Delete ${st.name} and all of their attendance records? This cannot be undone.`)) return;
    deleteStudent(st.id); save(); closeModal(); render(); toast('Student deleted');
  },

  calPrev() { go(() => { ui.cal.m--; if (ui.cal.m < 1) { ui.cal.m = 12; ui.cal.y--; } calSel(); }); },
  calNext() { go(() => { ui.cal.m++; if (ui.cal.m > 12) { ui.cal.m = 1; ui.cal.y++; } calSel(); }); },
  calToday() { go(() => { const n = nowKL().date; ui.cal = { y: +n.slice(0, 4), m: +n.slice(5, 7) }; ui.selDate = n; }); },
  selDate(el) { ui.selDate = el.dataset.date; render(); },

  take(el) { go(() => openTake(ui.schoolId, null, el.dataset.date)); },
  editSession(el) { const s = getSession(el.dataset.id); go(() => openTake(s.schoolId, s.id)); },
  mark(el) {
    const t = ui.take, id = el.dataset.id, kind = el.dataset.v, v = kind === '1'; if (!t.inf) t.inf = {};
    const same = t.marks[id] === v && !!t.inf[id] === (kind === 'i');      // informed is an absence with a note, so older records stay correct
    delete t.inf[id];
    if (same) delete t.marks[id]; else { t.marks[id] = v; if (kind === 'i') t.inf[id] = true; }
    t.dirty = true; render();
  },
  markAll(el) {
    const t = ui.take; t.dirty = true; t.inf = {};
    sortedStudents(t.schoolId).forEach(s => { if (el.dataset.v === '') delete t.marks[s.id]; else t.marks[s.id] = el.dataset.v === '1'; });
    render();
  },
  saveTake,
  cancelTake() { if (ui.take.dirty && !confirm('Leave without saving?')) return; ui.take = null; leaveTake(); },
  delSession() {
    if (!confirm('Delete this attendance record? This cannot be undone.')) return;
    deleteSession(ui.take.id); save(); ui.take = null; leaveTake(); toast('Deleted');
  },

  holidayModal(el) { modalHoliday(el.dataset.date, el.dataset.id || ''); },
  saveHoliday(el) {
    const label = mval('m-label').trim() || 'Holiday', all = $('#m-all') && $('#m-all').checked, date = el.dataset.date;
    if (el.dataset.id) { const s = getSession(el.dataset.id); s.label = label; touch(s); }
    else {
      const targets = all ? data.schools.map(s => s.id) : [ui.schoolId];
      targets.forEach(sid => {
        if (data.sessions.some(s => s.schoolId === sid && s.date === date && s.holiday)) return;
        data.sessions.push(touch({ id: uid(), schoolId: sid, date, time: '', note: '', holiday: true, label, marks: {}, coach: myCoachName(), createdAt: Date.now() }));
      });
    }
    save(); closeModal(); render(); toast('Holiday saved');
  },
  delHoliday(el) { deleteSession(el.dataset.id); save(); closeModal(); render(); toast('Holiday removed'); },
  monthModal: modalMonth,
  saveMonth() {
    const label = mval('m-label').trim() || 'Holiday', all = $('#m-all') && $('#m-all').checked, date = `${ui.cal.y}-${pad(ui.cal.m)}-01`, t = typeOf(getSchool(ui.schoolId));
    const targets = all ? data.schools.filter(s => typeOf(s) === t).map(s => s.id) : [ui.schoolId];
    targets.forEach(sid => {
      if (data.sessions.some(s => s.schoolId === sid && s.whole && s.date === date)) return;
      data.sessions.push(touch({ id: uid(), schoolId: sid, date, time: '', note: '', holiday: true, whole: true, label, marks: {}, coach: myCoachName(), createdAt: Date.now() }));
    });
    save(); closeModal(); render(); toast('Month marked as holiday. Sync to update Fees.');
  },
  delMonth() {
    if (!confirm('Remove the holiday for this month?')) return;
    const pre = `${ui.cal.y}-${pad(ui.cal.m)}-`;
    data.sessions.filter(s => s.schoolId === ui.schoolId && s.whole && s.date.startsWith(pre)).forEach(s => deleteSession(s.id));
    save(); render(); toast('Removed. Sync to update Fees.');
  },

  exportXlsx, exportCsv, backup: backupNow,
  restorePick() { const f = $('#restoreFile'); f.value = ''; f.click(); },
  restoreMerge() {
    const p = ui.pendingRestore; applyMerged(mergeData(dataForShare(), p.d));
    save(); closeModal(); render(); toast('Backup merged ✓');
  },
  restoreReplace() {
    const p = ui.pendingRestore;
    if (!confirm('Replace ALL data on this phone with the backup?')) return;
    const keep = Object.assign({}, data.settings);
    data = normalize(p.d); data.settings = Object.assign(keep, {}); ui.schoolId = null;
    save(); closeModal(); render(false); toast('Backup restored ✓');
  },
  syncNow, testSync, sheetsHelp: modalSheetsHelp,
  coachModal(el) { modalCoach(el.dataset.id || ''); },
  saveCoach(el) {
    const n = mval('m-name').replace(/\s+/g, ' ').trim(); if (!n) return toast('Please type a name.');
    if (data.coaches.some(c => c.id !== el.dataset.id && norm(c.name) === norm(n))) return toast('That coach already exists.');
    if (el.dataset.id) { const c = getCoach(el.dataset.id); c.name = n; touch(c); }
    else { const c = touch({ id: uid(), name: n, createdAt: Date.now() }); data.coaches.push(c); if (!data.settings.coachId) data.settings.coachId = c.id; }
    save(); closeModal(); render();
  },
  delCoach(el) {
    const c = getCoach(el.dataset.id); if (!c || !confirm(`Remove coach “${c.name}”? Attendance already taken keeps the name.`)) return;
    data.coaches = data.coaches.filter(x => x.id !== c.id); tomb(c.id); delete data.syncLog[c.id];
    if (data.settings.coachId === c.id) data.settings.coachId = '';
    save(); closeModal(); render();
  },
  copyModal() { modalCopy(); },
  copyAll() { const boxes = [...ROOT.querySelectorAll('#modal-root .cp:not(:disabled)')]; const all = boxes.every(b => b.checked); boxes.forEach(b => { b.checked = !all; }); },
  saveCopy() {
    const ids = [...ROOT.querySelectorAll('#modal-root .cp:checked')].map(b => b.value);
    if (!ids.length) return toast('Tick at least one student.');
    tryAdd(getSchool(ui.schoolId), ids.map(id => (getStudent(id) || {}).name).filter(Boolean));
  },
  eraseAll() {
    if (!confirm('Erase ALL schools, students and attendance on this phone?')) return;
    if (!confirm('Really erase everything? Make sure you have a backup.')) return;
    const keep = data.settings; data = emptyData(); data.settings = keep; ui.schoolId = null; save(); render(false); toast('All data erased');
  },
  closeModal,
  overlay(el, e) { if (e.target === el) closeModal(); }
};
function calSel() { const n = nowKL().date, pre = `${ui.cal.y}-${pad(ui.cal.m)}-`; ui.selDate = n.startsWith(pre) ? n : null; }

/* ============ events ============ */
const pendingEv = [], ev = (n, f) => pendingEv.push([n, f]);
const live = { schoolsList: () => schoolsListHTML(), studentList: () => studentListHTML(getSchool(ui.schoolId)) };
ev('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = actions[el.dataset.act]; if (!fn) return;
  if (el.tagName === 'A') e.preventDefault();
  fn(el, e);
});
function refreshSyncButtons() {
  const off = !data.settings.sheetsUrl || !!(ui.sync && ui.sync.running);
  ROOT.querySelectorAll('[data-act=syncNow],[data-act=testSync]').forEach(b => { b.disabled = off; });
}
function setPath(obj, path, val) { const k = path.split('.'); let o = obj; for (let i = 0; i < k.length - 1; i++) o = o[k[i]]; o[k[k.length - 1]] = val; }
function onBind(e) {
  const el = e.target.closest('[data-bind]'); if (!el) return;
  if (e.type === 'change' && !el.dataset.rerender && el.tagName !== 'SELECT' && el.type !== 'date' && el.type !== 'time') return;
  const path = el.dataset.bind; let val = el.value; if (el.dataset.num) val = Number(val);
  if (path === 'settings.sheetsUrl' || path === 'settings.sheetsKey') val = val.trim();
  if (path.startsWith('settings.')) { setPath(data, path, val); }
  else setPath(ui, path, val);
  if (path.startsWith('take.')) { ui.take.dirty = true; return; }
  if (path === 'exp.schoolId') ui.exp.studentId = 'all';
  if (path === 'exp.cls') { ui.exp.schoolId = 'all'; ui.exp.studentId = 'all'; }
  if (path === 'settings.sheetsUrl' || path === 'settings.sheetsKey') refreshSyncButtons();
  if (path.startsWith('cal.')) calSel();
  if (el.dataset.save) save();
  if (el.dataset.live) { const t = $('#' + el.dataset.live); if (t) t.innerHTML = live[el.dataset.live](); return; }
  if (el.dataset.rerender && e.type === 'change') render();
}
ev('input', onBind);
ev('change', e => {
  if (e.target.id === 'restoreFile' && e.target.files[0]) { restoreFromFile(e.target.files[0]); return; }
  if (e.target.dataset && e.target.dataset.pc) {
    const p = e.target.dataset.pc.split('.').reduce((o, k) => o[k], ui), v = e.target.value;
    if (e.target.dataset.pk === 'y') { if (v === 'all') p.type = 'all'; else { p.y = +v; if (p.type === 'all') p.type = 'year'; } }
    else if (+v === 0) p.type = 'year'; else { p.type = 'month'; p.m = +v; }
    render(); return;
  }
  if (e.target.id === 'm-src') { modalCopy(e.target.value); return; }
  if (e.target.id === 'm-type') { const r = $('#m-sess-row'); if (r) r.style.display = e.target.value === devId() ? '' : 'none'; return; }
  onBind(e);
});
ev('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('.modal input[data-enter]')) { e.preventDefault(); const b = $('.modal .btn.primary'); if (b) b.click(); }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
window.addEventListener('pagehide', flush);

/* ============ start ============ */
function migrate() {
  if (!data.coaches.length && data.settings.coach) {
    const c = touch({ id: uid(), name: data.settings.coach, createdAt: Date.now() });
    data.coaches.push(c); data.settings.coachId = c.id; save();
  }
  let changed = false;
  sortedSchools().forEach(sc => { if (sc.ci === undefined) { sc.ci = nextColorIdx(); changed = true; } });
  if (changed) save();
}
let mounted = false, pendingRoute = null;
async function mount(rootEl) {
  if (mounted) return; mounted = true; ROOT = rootEl;
  data = await loadData(); migrate();
  setClasses(BR().classes ? BR().classes() : null);
  pendingEv.forEach(([n, f]) => ROOT.addEventListener(n, f));
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) { /* ignore */ }
  if (pendingRoute) { applyRoute(pendingRoute); pendingRoute = null; } else { applyingRoute = true; render(false); applyingRoute = false; }
  window.__mt = { get data() { return data; }, ui, buildSheets, buildCombinedSheets, buildSyncSheets, buildYearSummary, classLinks, mergeData, studentStats, actions, nowKL, APP_VERSION };
}
window.MTAttendance = {
  mount,
  apply(parts) { if (mounted && data && ROOT !== document) applyRoute(parts); else pendingRoute = parts || []; },
  closeModal() { if (mounted) closeModal(); },
  setClasses(list) { setClasses(list); if (mounted && data) render(); },
  schoolName(id) { const sc = data && data.schools.find(x => x.id === id); return sc ? sc.name : ''; },
  version: APP_VERSION
};
})();
