'use strict';
/* FitStreak: free, offline diet + workout + calorie tracker.
   All data lives in this device's localStorage. No accounts, no servers. */

const STORE_KEY = 'fitstreak.v1';
const MEALS = ['Breakfast', 'Lunch', 'Snacks', 'Dinner'];
const MEAL_EMOJI = { Breakfast: '🌅', Lunch: '🍛', Snacks: '🍎', Dinner: '🌙' };
const AVATARS = ['🙂', '😎', '🦁', '🐯', '💪', '🏃', '🧘', '🌸', '⚡', '🔥', '🦸', '👩', '👨', '👧', '👦', '👵', '👴'];
const ACTIVITY_LEVELS = [
  [1.2, 'Sedentary (desk job, little exercise)'],
  [1.375, 'Lightly active (1–3 workouts/week)'],
  [1.55, 'Moderately active (3–5 workouts/week)'],
  [1.725, 'Very active (6–7 workouts/week)'],
  [1.9, 'Athlete / physical job'],
];
const GOALS = { lose: 'Lose fat', maintain: 'Stay fit / maintain', gain: 'Build muscle / gain weight' };

/* ---------- helpers ---------- */
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r0 = (n) => Math.round(n);
const r1 = (n) => Math.round(n * 10) / 10;
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const pick = (arr, seed) => arr[seed == null ? Math.floor(Math.random() * arr.length) : Math.abs(seed) % arr.length];
const fill = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => o[k] ?? '');
const hash = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
function dstr(d) { const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; }
const todayStr = () => dstr(new Date());
function addDays(s, n) { const [y, m, d] = s.split('-').map(Number); return dstr(new Date(y, m - 1, d + n)); }
function prettyDate(s, long) {
  if (s === todayStr()) return 'Today';
  if (s === addDays(todayStr(), -1)) return 'Yesterday';
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, long ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' });
}
const num = (v, def = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : def; };

/* ---------- storage ---------- */
let db = load();
function load() {
  try { const d = JSON.parse(localStorage.getItem(STORE_KEY)); if (d && d.profiles) return d; } catch (e) { /* ignore */ }
  return { profiles: {}, activeId: null };
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(db)); }
const P = () => db.profiles[db.activeId];

const ui = { tab: 'today', date: todayStr(), foodCat: 'All', foodQuery: '', pickMeal: 'Breakfast' };

/* ---------- profile & targets ---------- */
function newProfile(f) {
  return {
    id: uid(), name: f.name || 'Me', avatar: f.avatar || '🙂', sex: f.sex || 'male', age: f.age || 25,
    heightCm: f.heightCm || 170, weightKg: f.weightKg || 70, startWeight: f.weightKg || 70,
    activity: f.activity || 1.375, goal: f.goal || 'lose', targetWeight: f.targetWeight || 0,
    waterGoal: f.waterGoal || 8, customKcal: 0, planId: null, planDayIdx: 0,
    customFoods: [], recentFoods: [], days: {}, xp: 0, badges: {}, awarded: {}, bestStreak: 0, created: todayStr(),
  };
}
function weightLog(p) { return Object.keys(p.days).filter((k) => p.days[k].weight).sort().map((k) => [k, p.days[k].weight]); }
function curWeight(p, upto) { const l = weightLog(p).filter(([k]) => !upto || k <= upto); return l.length ? l[l.length - 1][1] : p.weightKg; }
function targets(p) {
  const w = curWeight(p);
  const bmr = 10 * w + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161);
  const tdee = bmr * p.activity;
  let kcal = tdee + (p.goal === 'lose' ? -500 : p.goal === 'gain' ? 300 : 0);
  kcal = Math.max(kcal, p.sex === 'male' ? 1500 : 1200);
  if (p.customKcal > 0) kcal = p.customKcal;
  kcal = Math.round(kcal / 10) * 10;
  const protein = Math.round(w * (p.goal === 'maintain' ? 1.6 : 1.8));
  const fat = Math.round((kcal * 0.25) / 9);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { bmr: r0(bmr), tdee: r0(tdee), kcal, protein, fat, carbs };
}
const emptyDay = () => ({ food: [], water: 0, workouts: [], activities: [] });
function day(p, date, create) {
  let d = p.days[date];
  if (!d && create) d = p.days[date] = emptyDay();
  if (d) { d.food ||= []; d.workouts ||= []; d.activities ||= []; d.water ||= 0; }
  return d || emptyDay();
}
function totals(p, date) {
  const d = day(p, date);
  const t = { kcal: 0, p: 0, c: 0, f: 0, burn: 0 };
  for (const x of d.food) { t.kcal += x.kcal; t.p += x.p; t.c += x.c; t.f += x.f; }
  for (const a of d.activities) t.burn += a.kcal;
  for (const w of d.workouts) if (w.finished) t.burn += w.kcal || 0;
  return t;
}
const hasLog = (d) => d.food.length > 0 || d.activities.length > 0 || d.workouts.some((w) => w.finished);
function streak(p) {
  let s = 0, dt = todayStr();
  if (!hasLog(day(p, dt))) dt = addDays(dt, -1);
  while (hasLog(day(p, dt))) { s++; dt = addDays(dt, -1); }
  return s;
}

/* ---------- rewards ---------- */
const levelOf = (xp) => { let n = 1; while (xp >= 50 * n * (n + 1)) n++; return n; };
const levelRange = (n) => [50 * n * (n - 1), 50 * n * (n + 1)];

const toastQueue = [];
let toastBusy = false;
function toast(html, party) { toastQueue.push([html, party]); if (!toastBusy) nextToast(); }
function nextToast() {
  const m = toastQueue.shift();
  const el = $('#toast');
  if (!m) { toastBusy = false; return; }
  toastBusy = true;
  el.innerHTML = m[0];
  el.classList.remove('hidden');
  el.style.animation = 'none'; void el.offsetHeight; el.style.animation = '';
  if (m[1]) confetti();
  setTimeout(() => { el.classList.add('hidden'); setTimeout(nextToast, 200); }, m[1] ? 3200 : 2500);
}

function award(p, date, key, xp, msg, party) {
  p.awarded[date] ||= {};
  if (p.awarded[date][key]) return false;
  p.awarded[date][key] = xp || 1;
  const before = levelOf(p.xp);
  p.xp += xp;
  if (msg) toast(`${msg}${xp ? ` <span class="pill">+${xp} XP</span>` : ''}`, party);
  const after = levelOf(p.xp);
  if (after > before) toast(fill(pick(MESSAGES.levelUp), { n: after }), true);
  return true;
}

function evaluate(p, date) {
  const d = day(p, date);
  const t = totals(p, date);
  const tg = targets(p);
  if (d.food.length) award(p, date, 'food', 10, pick(MESSAGES.food));
  if (d.water >= p.waterGoal) award(p, date, 'water', 15, pick(MESSAGES.water), true);
  if (t.p >= tg.protein) award(p, date, 'protein', 15, pick(MESSAGES.protein), true);
  d.workouts.filter((w) => w.finished).forEach((w) => award(p, date, 'wo-' + w.id, 30, pick(MESSAGES.workout), true));
  if (d.activities.length) award(p, date, 'activity', 10, 'Active minutes logged! Keep moving! 🏃');
  if (date === todayStr() && hasLog(d)) {
    const s = streak(p);
    if (s >= 2) award(p, date, 'streak', 5 + Math.min(s, 25), fill(pick(MESSAGES.streak), { n: s }), s % 7 === 0);
  }
  checkBadges(p);
}

function closeDay(p, date, quiet) {
  const d = day(p, date);
  if (!d.food.length) { if (!quiet) toast('Log some food first, then finish your day. 🍽️'); return; }
  p.awarded[date] ||= {};
  if (p.awarded[date].closed) { if (!quiet) toast('This day is already wrapped up. ✅'); return; }
  p.awarded[date].closed = 1;
  const t = totals(p, date);
  const goal = targets(p).kcal + t.burn;
  const ratio = t.kcal / goal;
  if (ratio >= 0.85 && ratio <= 1.1) award(p, date, 'target', 25, quiet ? null : pick(MESSAGES.target), !quiet);
  else if (!quiet) {
    if (ratio > 1.1) toast(pick(MESSAGES.over));
    else toast('You ate well under target today. Under-eating can slow progress, so fuel your body! 🍽️');
  }
  checkBadges(p);
}

function checkBadges(p) {
  const days = Object.values(p.days);
  const finished = days.reduce((a, d) => a + (d.workouts || []).filter((w) => w.finished).length, 0);
  p.bestStreak = Math.max(p.bestStreak || 0, streak(p));
  const bs = p.bestStreak;
  const waterDays = days.filter((d) => d.water >= p.waterGoal).length;
  const aw = Object.values(p.awarded);
  const onTarget = aw.filter((a) => a.target).length;
  const wl = weightLog(p);
  const latest = curWeight(p);
  const prog = p.goal === 'gain' ? latest - p.startWeight : p.startWeight - latest;
  const lv = levelOf(p.xp);
  const cond = {
    'first-log': days.some((d) => d.food && d.food.length),
    'first-workout': finished >= 1,
    'workouts-10': finished >= 10,
    'workouts-50': finished >= 50,
    'streak-3': bs >= 3, 'streak-7': bs >= 7, 'streak-14': bs >= 14, 'streak-30': bs >= 30,
    'water-goal': waterDays >= 1, 'water-7': waterDays >= 7,
    'protein-goal': aw.some((a) => a.protein),
    'on-target': onTarget >= 1, 'on-target-7': onTarget >= 7,
    'weigh-in': wl.length > 0,
    'kg-1': p.goal !== 'maintain' && prog >= 1,
    'kg-5': p.goal !== 'maintain' && prog >= 5,
    'goal-reached': p.goal !== 'maintain' && p.targetWeight > 0 && wl.length > 0 &&
      (p.goal === 'lose' ? latest <= p.targetWeight : latest >= p.targetWeight),
    'level-5': lv >= 5, 'level-10': lv >= 10,
  };
  for (const b of BADGES) {
    if (cond[b.id] && !p.badges[b.id]) {
      p.badges[b.id] = todayStr();
      toast(`🏅 Badge unlocked: <b>${b.emoji} ${esc(b.name)}</b><br><span class="small muted">${esc(b.desc)}</span>`, true);
    }
  }
}

function commit() { const p = P(); if (p) evaluate(p, ui.date); save(); render(); }

/* ---------- foods ---------- */
function allFoods(p) {
  const built = FOODS.map((f, i) => ({ key: 'b' + i, name: f[0], serving: f[1], kcal: f[2], p: f[3], c: f[4], f: f[5], cat: f[6] }));
  const mine = (p.customFoods || []).map((f) => ({ ...f, key: 'c' + f.id, cat: 'My foods' }));
  return [...mine, ...built];
}
const findFood = (p, key) => allFoods(p).find((f) => f.key === key);

/* ---------- render ---------- */
function render() {
  const p = P();
  const nav = document.querySelector('.bottom-nav');
  document.querySelectorAll('.bottom-nav button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
  if (!p) {
    nav.style.display = 'none';
    $('.topbar').style.display = 'none';
    $('#view').innerHTML = welcomeView();
    return;
  }
  nav.style.display = '';
  $('.topbar').style.display = '';
  $('#chipAvatar').textContent = p.avatar;
  $('#chipName').textContent = p.name;
  $('#levelChip').textContent = `⭐ Lv ${levelOf(p.xp)}`;
  $('#dateLabel').textContent = prettyDate(ui.date, true);
  $('#nextDay').disabled = ui.date >= todayStr();
  const views = { today: todayView, food: foodView, workout: workoutView, progress: progressView, profile: profileView };
  $('#view').innerHTML = views[ui.tab](p);
  if (ui.tab === 'progress') { const box = $('#weightChart'); if (box) box.innerHTML = weightChart(p); }
}

function ring(pct, color) {
  const r = 60, c = 2 * Math.PI * r, v = Math.max(0, Math.min(pct, 1));
  return `<svg width="140" height="140" viewBox="0 0 140 140"><circle cx="70" cy="70" r="${r}" stroke="#2a2f3a" stroke-width="12" fill="none"/>
  <circle cx="70" cy="70" r="${r}" stroke="${color}" stroke-width="12" fill="none" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - v)}" style="transition:stroke-dashoffset .6s"/></svg>`;
}
function macroBar(label, val, goal, color) {
  const pct = goal ? Math.min(100, (val / goal) * 100) : 0;
  return `<div class="macro"><div class="row"><span>${label}</span><span class="muted">${r0(val)} / ${goal} g</span></div><div class="bar"><i style="width:${pct}%;background:${color}"></i></div></div>`;
}

function greeting(p) {
  const h = new Date().getHours();
  const pool = h < 12 ? MESSAGES.morning : h < 17 ? MESSAGES.afternoon : MESSAGES.evening;
  return fill(pick(pool, hash(todayStr() + p.id + (h < 12 ? 'm' : h < 17 ? 'a' : 'e'))), { name: esc(p.name) });
}

function todayView(p) {
  const d = day(p, ui.date);
  const t = totals(p, ui.date);
  const tg = targets(p);
  const goal = tg.kcal + t.burn;
  const remaining = goal - t.kcal;
  const pct = goal ? t.kcal / goal : 0;
  const color = pct > 1.1 ? 'var(--red)' : pct >= 0.85 ? 'var(--green)' : 'var(--accent)';
  const lv = levelOf(p.xp);
  const [lo, hi] = levelRange(lv);
  const s = streak(p);
  const weekWorkouts = [...Array(7)].reduce((a, _, i) => a + day(p, addDays(todayStr(), -i)).workouts.filter((w) => w.finished).length, 0);
  const isToday = ui.date === todayStr();

  const glasses = Math.max(p.waterGoal, d.water);
  let glassHtml = '';
  for (let i = 1; i <= glasses; i++) glassHtml += `<button class="glass ${i <= d.water ? 'full' : ''}" data-act="water-set" data-n="${i}" aria-label="${i} glasses"></button>`;

  let next = '';
  const open = d.workouts.find((w) => !w.finished);
  const plan = PLANS.find((x) => x.id === p.planId);
  if (open) next = `<div class="row between"><div><b>${esc(open.dayName)}</b><div class="small muted">In progress</div></div><button class="btn primary sm" data-act="goto" data-tab="workout">Continue ▶</button></div>`;
  else if (plan) {
    const di = p.planDayIdx % plan.days.length;
    next = `<div class="row between"><div><b>${plan.emoji} ${esc(plan.days[di].name)}</b><div class="small muted">${esc(plan.name)} · ${plan.days[di].exercises.length} exercises</div></div><button class="btn primary sm" data-act="start-day" data-plan="${plan.id}" data-day="${di}">Start ▶</button></div>`;
  } else next = `<div class="row between"><span class="muted small">Pick a workout plan to get daily workouts.</span><button class="btn sm" data-act="goto" data-tab="workout">Choose</button></div>`;

  return `
  <section class="card hero">
    <p class="greeting">${isToday ? greeting(p) : `Looking back at <b>${prettyDate(ui.date, true)}</b>`}</p>
    <div class="ring-wrap">
      <div class="ring">${ring(pct, color)}<div class="center"><div class="big">${r0(Math.abs(remaining))}</div><div class="small muted">${remaining >= 0 ? 'kcal left' : 'kcal over'}</div></div></div>
      <div class="ring-stats">
        <div><span class="muted">🎯 Goal</span><b>${tg.kcal}</b></div>
        <div><span class="muted">🍽️ Food</span><b>${r0(t.kcal)}</b></div>
        <div><span class="muted">🔥 Exercise</span><b>+${r0(t.burn)}</b></div>
        <div><span class="muted">${remaining >= 0 ? '✅ Left' : '⚠️ Over'}</span><b style="color:${color}">${r0(remaining)}</b></div>
      </div>
    </div>
    ${macroBar('Protein', t.p, tg.protein, 'var(--pink)')}
    ${macroBar('Carbs', t.c, tg.carbs, 'var(--blue)')}
    ${macroBar('Fat', t.f, tg.fat, 'var(--accent2)')}
  </section>

  <section class="card">
    <div class="stat-tiles">
      <div class="tile"><div class="v">🔥 ${s}</div><div class="l">day streak</div></div>
      <div class="tile"><div class="v">⭐ ${lv}</div><div class="l">level</div></div>
      <div class="tile"><div class="v">🏋️ ${weekWorkouts}</div><div class="l">workouts / 7d</div></div>
    </div>
    <div class="row between small muted" style="margin-top:10px"><span>${p.xp - lo} / ${hi - lo} XP to level ${lv + 1}</span><span>${Object.keys(p.badges).length} 🏅</span></div>
    <div class="xpbar"><i style="width:${((p.xp - lo) / (hi - lo)) * 100}%"></i></div>
  </section>

  <section class="card">
    <h2><span>💧 Water</span><span class="small muted">${d.water} / ${p.waterGoal} glasses (250 ml)</span></h2>
    <div class="glasses">${glassHtml}</div>
    <div class="row"><button class="btn sm" data-act="water-add" data-n="-1">− 1</button><button class="btn sm primary" data-act="water-add" data-n="1">+ 1 glass</button></div>
  </section>

  <section class="card">
    <h2>🏋️ ${isToday ? "Today's workout" : 'Workout'}</h2>
    ${next}
  </section>

  <section class="card">
    <div class="grid3">
      <button class="btn" data-act="add-food" data-meal="${defaultMeal()}">🍽️<br><span class="small">Add food</span></button>
      <button class="btn" data-act="open-activity">🏃<br><span class="small">Cardio</span></button>
      <button class="btn" data-act="goto" data-tab="progress">⚖️<br><span class="small">Weight</span></button>
    </div>
  </section>

  <section class="card tip"><h3>💡 Tip of the day</h3><div class="small">${esc(pick(TIPS, hash(ui.date)))}</div></section>

  <button class="btn green block" data-act="close-day">✅ Finish my day</button>
  `;
}
function defaultMeal() { const h = new Date().getHours(); return h < 11 ? 'Breakfast' : h < 16 ? 'Lunch' : h < 19 ? 'Snacks' : 'Dinner'; }

/* ----- Food view ----- */
function foodView(p) {
  const d = day(p, ui.date);
  const t = totals(p, ui.date);
  const tg = targets(p);
  const meals = MEALS.map((m) => {
    const items = d.food.filter((x) => x.meal === m);
    const kc = items.reduce((a, x) => a + x.kcal, 0);
    return `<section class="card">
      <div class="meal-head"><h3>${MEAL_EMOJI[m]} ${m}</h3><span class="kcal">${r0(kc)} kcal</span></div>
      ${items.length ? `<ul class="list">${items.map((x) => `
        <li><div class="grow"><div class="name">${esc(x.name)}</div><div class="sub">${r1(x.qty)} × ${esc(x.serving)} · P ${r0(x.p)} · C ${r0(x.c)} · F ${r0(x.f)}</div></div>
        <span class="kcal">${r0(x.kcal)}</span><button class="icon-btn" data-act="del-food" data-id="${x.id}" aria-label="Remove">✕</button></li>`).join('')}</ul>` : ''}
      <button class="btn sm block" data-act="add-food" data-meal="${m}" style="margin-top:8px">+ Add to ${m.toLowerCase()}</button>
    </section>`;
  }).join('');
  return `
  <section class="card">
    <h2><span>🍽️ Food diary</span><span class="kcal">${r0(t.kcal)} / ${tg.kcal} kcal</span></h2>
    <div class="grid3 small">
      <div class="tile"><div class="v" style="font-size:18px;color:var(--pink)">${r0(t.p)}g</div><div class="l">protein / ${tg.protein}</div></div>
      <div class="tile"><div class="v" style="font-size:18px;color:var(--blue)">${r0(t.c)}g</div><div class="l">carbs / ${tg.carbs}</div></div>
      <div class="tile"><div class="v" style="font-size:18px;color:var(--accent2)">${r0(t.f)}g</div><div class="l">fat / ${tg.fat}</div></div>
    </div>
  </section>
  ${meals}
  <button class="btn block" data-act="custom-food">➕ Create my own food</button>`;
}

function openFoodPicker(meal) {
  ui.pickMeal = meal || defaultMeal();
  ui.foodQuery = '';
  const cats = ['Recent', ...FOOD_CATEGORIES];
  openModal(`
    <div class="row between"><h2 style="margin:0">Add food</h2><button class="icon-btn" data-act="close">✕</button></div>
    <div class="seg" style="margin:12px 0">${MEALS.map((m) => `<button data-act="pick-meal" data-meal="${m}" class="${m === ui.pickMeal ? 'active' : ''}">${m}</button>`).join('')}</div>
    <div class="search"><input id="foodSearch" placeholder="Search: idli, dal, chicken, banana…" autocomplete="off" /></div>
    <div class="chips" id="catChips">${cats.map((c) => `<button class="chip ${c === ui.foodCat ? 'active' : ''}" data-act="food-cat" data-cat="${c}">${c}</button>`).join('')}</div>
    <ul class="list" id="pickList"></ul>
    <hr><div class="grid2"><button class="btn sm" data-act="custom-food">➕ Create food</button><button class="btn sm" data-act="quick-kcal">⚡ Quick calories</button></div>
  `);
  renderPickList();
  $('#foodSearch').addEventListener('input', (e) => { ui.foodQuery = e.target.value; renderPickList(); });
}
function renderPickList() {
  const p = P();
  let foods = allFoods(p);
  const q = ui.foodQuery.trim().toLowerCase();
  if (q) foods = foods.filter((f) => f.name.toLowerCase().includes(q));
  else if (ui.foodCat === 'Recent') {
    const map = new Map(foods.map((f) => [f.key, f]));
    foods = (p.recentFoods || []).map((k) => map.get(k)).filter(Boolean);
  } else if (ui.foodCat !== 'All') foods = foods.filter((f) => f.cat === ui.foodCat);
  const el = $('#pickList');
  if (!el) return;
  el.innerHTML = foods.length ? foods.slice(0, 80).map((f) => `
    <li data-act="pick-food" data-key="${f.key}" style="cursor:pointer"><div class="grow"><div class="name">${esc(f.name)}</div><div class="sub">${esc(f.serving)} · P ${r1(f.p)} · C ${r1(f.c)} · F ${r1(f.f)}</div></div><span class="kcal">${r0(f.kcal)}</span><span class="muted">›</span></li>`).join('')
    : `<li class="empty">${ui.foodCat === 'Recent' && !q ? 'No recent foods yet. Pick from “All”.' : 'No match. Create your own food below.'}</li>`;
}

function openQty(key) {
  const p = P();
  const f = findFood(p, key);
  if (!f) return;
  openModal(`
    <div class="row between"><h2 style="margin:0">${esc(f.name)}</h2><button class="icon-btn" data-act="back-picker">←</button></div>
    <p class="muted small">1 serving = ${esc(f.serving)} · ${r0(f.kcal)} kcal</p>
    <label>Servings</label>
    <div class="qty"><button data-act="qty-step" data-n="-0.5">−</button><input id="qtyInput" type="number" inputmode="decimal" step="0.25" min="0.25" value="1"><button data-act="qty-step" data-n="0.5">+</button></div>
    <label>Meal</label>
    <div class="seg">${MEALS.map((m) => `<button data-act="pick-meal" data-meal="${m}" class="${m === ui.pickMeal ? 'active' : ''}">${m}</button>`).join('')}</div>
    <div class="card" id="qtyPreview" style="margin:14px 0 12px"></div>
    <button class="btn primary block" data-act="confirm-food" data-key="${key}">Add to diary</button>
  `);
  const upd = () => {
    const q = num($('#qtyInput').value, 0);
    $('#qtyPreview').innerHTML = `<div class="row between"><b>${r0(f.kcal * q)} kcal</b><span class="small muted">P ${r1(f.p * q)}g · C ${r1(f.c * q)}g · F ${r1(f.f * q)}g</span></div>`;
  };
  $('#qtyInput').addEventListener('input', upd);
  upd();
}
function addFoodToDay(p, f, qty, meal) {
  const d = day(p, ui.date, true);
  d.food.push({ id: uid(), key: f.key, name: f.name, serving: f.serving, qty, meal, kcal: f.kcal * qty, p: f.p * qty, c: f.c * qty, f: f.f * qty });
  p.recentFoods = [f.key, ...(p.recentFoods || []).filter((k) => k !== f.key)].slice(0, 30);
}

function openCustomFood() {
  openModal(`
    <div class="row between"><h2 style="margin:0">Create my own food</h2><button class="icon-btn" data-act="close">✕</button></div>
    <form id="cfForm" class="stack">
      <label>Name</label><input name="name" required placeholder="e.g. Mom's chicken curry">
      <label>Serving size</label><input name="serving" placeholder="e.g. 1 bowl" value="1 serving">
      <div class="grid2"><div><label>Calories (kcal)</label><input name="kcal" type="number" inputmode="decimal" required></div>
      <div><label>Protein (g)</label><input name="p" type="number" inputmode="decimal" value="0"></div></div>
      <div class="grid2"><div><label>Carbs (g)</label><input name="c" type="number" inputmode="decimal" value="0"></div>
      <div><label>Fat (g)</label><input name="f" type="number" inputmode="decimal" value="0"></div></div>
      <label><input type="checkbox" name="addnow" checked style="width:auto"> Also add 1 serving to ${ui.pickMeal || defaultMeal()}</label>
      <button class="btn primary block" type="submit">Save food</button>
    </form>`);
  $('#cfForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const name = String(fd.get('name')).trim();
    if (!name) return;
    const p = P();
    const food = { id: uid(), name, serving: String(fd.get('serving') || '1 serving').trim(), kcal: num(fd.get('kcal')), p: num(fd.get('p')), c: num(fd.get('c')), f: num(fd.get('f')) };
    p.customFoods.push(food);
    if (fd.get('addnow')) addFoodToDay(p, { ...food, key: 'c' + food.id }, 1, ui.pickMeal || defaultMeal());
    closeModal();
    toast(`Saved “${esc(name)}” to My foods 📒`);
    commit();
  });
}
function openQuickKcal() {
  openModal(`
    <div class="row between"><h2 style="margin:0">⚡ Quick calories</h2><button class="icon-btn" data-act="close">✕</button></div>
    <p class="small muted">Don't know the exact food? Just log the calories.</p>
    <form id="qkForm">
      <label>Description</label><input name="name" value="Quick add">
      <div class="grid2"><div><label>Calories</label><input name="kcal" type="number" inputmode="decimal" required></div><div><label>Protein (g, optional)</label><input name="p" type="number" inputmode="decimal" value="0"></div></div>
      <button class="btn primary block" type="submit" style="margin-top:14px">Add to ${ui.pickMeal}</button>
    </form>`);
  $('#qkForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const d = day(P(), ui.date, true);
    d.food.push({ id: uid(), key: null, name: String(fd.get('name') || 'Quick add'), serving: 'entry', qty: 1, meal: ui.pickMeal, kcal: num(fd.get('kcal')), p: num(fd.get('p')), c: 0, f: 0 });
    closeModal();
    commit();
  });
}

/* ----- Workout view ----- */
function lastPerformance(p, exName, beforeDate) {
  const dates = Object.keys(p.days).filter((k) => k < beforeDate).sort().reverse();
  for (const k of dates) {
    for (const w of p.days[k].workouts || []) {
      if (!w.finished) continue;
      const ex = w.exercises.find((e) => e.name === exName);
      if (ex) {
        const done = ex.sets.filter((s) => s.done);
        if (done.length) return done.map((s) => `${s.reps || '–'}${s.kg ? '×' + s.kg + 'kg' : ''}`).join(', ');
      }
    }
  }
  return '';
}
function sessionCard(p, w) {
  const exHtml = w.exercises.map((ex, ei) => {
    const last = lastPerformance(p, ex.name, ui.date);
    return `<div class="ex">
      <div class="title"><span>${esc(ex.name)}</span><span class="small muted">${esc(ex.target || '')}</span></div>
      ${ex.tip ? `<div class="small muted">💡 ${esc(ex.tip)}</div>` : ''}
      ${last ? `<div class="small" style="color:var(--purple)">Last time: ${esc(last)}</div>` : ''}
      <div class="sets">${ex.sets.map((s, si) => `
        <div class="set ${s.done ? 'done' : ''}"><span class="n">S${si + 1}</span>
          <input data-act="set-field" data-w="${w.id}" data-e="${ei}" data-s="${si}" data-f="reps" value="${esc(s.reps)}" placeholder="reps" inputmode="numeric">
          <input data-act="set-field" data-w="${w.id}" data-e="${ei}" data-s="${si}" data-f="kg" value="${esc(s.kg)}" placeholder="kg" inputmode="decimal">
          <button data-act="set-done" data-w="${w.id}" data-e="${ei}" data-s="${si}" aria-label="Mark set done">${s.done ? '✅' : '⭕'}</button>
        </div>`).join('')}
        <button class="btn sm" data-act="add-set" data-w="${w.id}" data-e="${ei}">+ set</button>
      </div></div>`;
  }).join('');
  const doneSets = w.exercises.reduce((a, e) => a + e.sets.filter((s) => s.done).length, 0);
  const allSets = w.exercises.reduce((a, e) => a + e.sets.length, 0);
  return `<section class="card" style="border-color:var(--accent)">
    <h2><span>▶ ${esc(w.dayName)}</span><button class="icon-btn" data-act="del-workout" data-id="${w.id}" aria-label="Discard workout">🗑️</button></h2>
    <div class="small muted">${esc(w.planName)} · ${doneSets}/${allSets} sets done</div>
    <div class="bar" style="margin:8px 0 4px"><i style="width:${allSets ? (doneSets / allSets) * 100 : 0}%;background:var(--green)"></i></div>
    ${exHtml}
    <div class="grid2" style="margin-top:12px"><button class="btn" data-act="add-exercise" data-w="${w.id}">+ Exercise</button><button class="btn green" data-act="finish-workout" data-w="${w.id}">🏁 Finish</button></div>
  </section>`;
}
function workoutView(p) {
  const d = day(p, ui.date);
  const open = d.workouts.filter((w) => !w.finished);
  const plan = PLANS.find((x) => x.id === p.planId);
  const doneList = [
    ...d.workouts.filter((w) => w.finished).map((w) => `<li><span style="font-size:22px">🏋️</span><div class="grow"><div class="name">${esc(w.dayName)}</div><div class="sub">${w.minutes} min · ${w.exercises.reduce((a, e) => a + e.sets.filter((s) => s.done).length, 0)} sets</div></div><span class="kcal">${r0(w.kcal)} kcal</span><button class="icon-btn" data-act="del-workout" data-id="${w.id}">✕</button></li>`),
    ...d.activities.map((a) => `<li><span style="font-size:22px">${a.emoji}</span><div class="grow"><div class="name">${esc(a.name)}</div><div class="sub">${a.min} min</div></div><span class="kcal">${r0(a.kcal)} kcal</span><button class="icon-btn" data-act="del-activity" data-id="${a.id}">✕</button></li>`),
  ];
  let planHtml;
  if (plan && !ui.choosePlan) {
    const nextIdx = p.planDayIdx % plan.days.length;
    planHtml = `<section class="card">
      <h2><span>${plan.emoji} ${esc(plan.name)}</span><button class="btn sm" data-act="change-plan">Change</button></h2>
      <div><span class="tag">${plan.level}</span><span class="tag">${plan.goal}</span><span class="tag">${plan.where}</span></div>
      <ul class="list" style="margin-top:8px">${plan.days.map((dd, i) => `<li><div class="grow"><div class="name">${i === nextIdx ? '👉 ' : ''}${esc(dd.name)}</div><div class="sub">${dd.exercises.map((e) => esc(e[0])).slice(0, 3).join(', ')}${dd.exercises.length > 3 ? '…' : ''}</div></div><button class="btn sm ${i === nextIdx ? 'primary' : ''}" data-act="start-day" data-plan="${plan.id}" data-day="${i}">Start</button></li>`).join('')}</ul>
    </section>`;
  } else {
    planHtml = `<section class="card"><h2>📋 Choose a workout plan</h2>
      ${PLANS.map((pl) => `<button class="plan-card ${pl.id === p.planId ? 'active' : ''}" data-act="choose-plan" data-plan="${pl.id}"><span class="emoji">${pl.emoji}</span><span class="grow"><b>${esc(pl.name)}</b><br><span class="tag">${pl.level}</span><span class="tag">${pl.goal}</span><span class="tag">${pl.where}</span><br><span class="small muted">${pl.days.length} day${pl.days.length > 1 ? 's' : ''} in rotation</span></span></button>`).join('')}
    </section>`;
  }
  return `
    ${open.map((w) => sessionCard(p, w)).join('')}
    ${planHtml}
    <section class="card">
      <h2>⚡ Quick log</h2>
      <div class="grid2"><button class="btn" data-act="open-activity">🏃 Cardio / sport</button><button class="btn" data-act="start-empty">🏋️ Custom workout</button></div>
    </section>
    <section class="card"><h2>✅ Done ${ui.date === todayStr() ? 'today' : 'this day'}</h2>
      ${doneList.length ? `<ul class="list">${doneList.join('')}</ul>` : '<div class="empty">Nothing yet. Every rep counts! 💪</div>'}
    </section>`;
}
function startSession(p, planId, dayIdx) {
  const d = day(p, ui.date, true);
  if (d.workouts.some((w) => !w.finished)) { toast('Finish or discard your current workout first.'); ui.tab = 'workout'; render(); return; }
  const plan = PLANS.find((x) => x.id === planId);
  const w = { id: uid(), planId, dayIdx, started: Date.now(), finished: false, kcal: 0, minutes: 0 };
  if (plan) {
    const dd = plan.days[dayIdx];
    w.planName = plan.name; w.dayName = dd.name;
    w.exercises = dd.exercises.map(([name, sets, reps, tip]) => ({
      name, target: `${sets} × ${reps}`, tip,
      sets: Array.from({ length: sets }, () => ({ reps: /^\d+$/.test(String(reps)) ? String(reps) : '', kg: '', done: false })),
    }));
  } else {
    w.planName = 'Custom'; w.dayName = 'Custom workout'; w.exercises = [];
  }
  d.workouts.push(w);
  ui.tab = 'workout';
  save(); render();
  toast("Let's go! 💪 You've got this.");
  if (!plan) promptExercise(w.id);
}
function findWorkout(id) { const d = day(P(), ui.date); return d.workouts.find((w) => w.id === id); }
function promptExercise(wid) {
  openModal(`<div class="row between"><h2 style="margin:0">Add exercise</h2><button class="icon-btn" data-act="close">✕</button></div>
    <form id="exForm"><label>Exercise name</label><input name="name" list="exList" required placeholder="e.g. Bench press">
    <datalist id="exList">${[...new Set(PLANS.flatMap((pl) => pl.days.flatMap((d) => d.exercises.map((e) => e[0]))))].map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="grid2"><div><label>Sets</label><input name="sets" type="number" value="3" min="1" max="10"></div><div><label>Reps</label><input name="reps" value="10"></div></div>
    <button class="btn primary block" style="margin-top:14px">Add</button></form>`);
  $('#exForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const w = findWorkout(wid);
    const sets = Math.min(10, Math.max(1, num(fd.get('sets'), 3)));
    const reps = String(fd.get('reps') || '');
    w.exercises.push({ name: String(fd.get('name')).trim(), target: `${sets} × ${reps}`, tip: '', sets: Array.from({ length: sets }, () => ({ reps, kg: '', done: false })) });
    closeModal(); save(); render();
  });
}
function finishWorkout(wid) {
  const p = P();
  const w = findWorkout(wid);
  const elapsed = Math.round((Date.now() - w.started) / 60000);
  const guess = elapsed >= 10 && elapsed <= 150 ? elapsed : 45;
  const met = w.planId === 'yoga-mobility' ? 2.8 : w.planId === 'home-fatloss' ? 7 : 5;
  openModal(`<div class="row between"><h2 style="margin:0">🏁 Finish workout</h2><button class="icon-btn" data-act="close">✕</button></div>
    <form id="fwForm"><label>How many minutes did you train?</label><input name="min" type="number" inputmode="numeric" value="${guess}" min="1">
    <p class="small muted" id="fwKcal"></p>
    <button class="btn green block">Done! 🎉</button></form>`);
  const upd = () => { $('#fwKcal').textContent = `≈ ${r0((met * curWeight(p) * num($('#fwForm').min.value)) / 60)} kcal burned`; };
  $('#fwForm').min.addEventListener('input', upd); upd();
  $('#fwForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const min = Math.max(1, num(e.target.min.value, guess));
    w.minutes = min;
    w.kcal = (met * curWeight(p) * min) / 60;
    w.finished = true;
    const plan = PLANS.find((x) => x.id === w.planId);
    if (plan && w.planId === p.planId) p.planDayIdx = (w.dayIdx + 1) % plan.days.length;
    closeModal();
    commit();
  });
}
function openActivity() {
  const p = P();
  openModal(`<div class="row between"><h2 style="margin:0">🏃 Log cardio / sport</h2><button class="icon-btn" data-act="close">✕</button></div>
    <form id="actForm"><label>Activity</label><select name="act">${ACTIVITIES.map((a, i) => `<option value="${i}">${a[2]} ${esc(a[0])}</option>`).join('')}</select>
    <label>Minutes</label><input name="min" type="number" inputmode="numeric" value="30" min="1">
    <p class="small muted" id="actKcal"></p><button class="btn primary block">Log it</button></form>`);
  const f = $('#actForm');
  const calc = () => (ACTIVITIES[f.act.value][1] * curWeight(p) * num(f.min.value)) / 60;
  const upd = () => { $('#actKcal').textContent = `≈ ${r0(calc())} kcal burned`; };
  f.addEventListener('input', upd); upd();
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const a = ACTIVITIES[f.act.value];
    day(p, ui.date, true).activities.push({ id: uid(), name: a[0], emoji: a[2], min: num(f.min.value), kcal: calc() });
    closeModal(); commit();
  });
}

/* ----- Progress view ----- */
function weightChart(p) {
  const log = weightLog(p).slice(-30);
  if (log.length < 2) return '<div class="empty">Log your weight on 2 or more days to see your chart 📈</div>';
  const W = 520, H = 220, L = 40, R = 14, T = 14, B = 28;
  const vals = log.map((x) => x[1]);
  if (p.targetWeight > 0) vals.push(p.targetWeight);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi - lo < 2) { lo -= 1; hi += 1; }
  const x = (i) => L + (i * (W - L - R)) / (log.length - 1);
  const y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo);
  const path = log.map((pt, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(pt[1]).toFixed(1)}`).join(' ');
  const area = `${path} L${x(log.length - 1)},${H - B} L${x(0)},${H - B} Z`;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weight chart">
    <defs><linearGradient id="wg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#ff7a1a" stop-opacity=".35"/><stop offset="1" stop-color="#ff7a1a" stop-opacity="0"/></linearGradient></defs>
    ${[hi, (hi + lo) / 2, lo].map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#2a2f3a"/><text x="${L - 6}" y="${y(v) + 4}" fill="#9aa3b2" font-size="11" text-anchor="end">${r1(v)}</text>`).join('')}
    ${p.targetWeight > 0 ? `<line x1="${L}" x2="${W - R}" y1="${y(p.targetWeight)}" y2="${y(p.targetWeight)}" stroke="#34d399" stroke-dasharray="6 5"/><text x="${W - R}" y="${y(p.targetWeight) - 5}" fill="#34d399" font-size="11" text-anchor="end">goal ${p.targetWeight}</text>` : ''}
    <path d="${area}" fill="url(#wg)"/><path d="${path}" fill="none" stroke="#ff7a1a" stroke-width="3" stroke-linejoin="round"/>
    ${log.map((pt, i) => `<circle cx="${x(i)}" cy="${y(pt[1])}" r="3.5" fill="#ffb347"/>`).join('')}
    <text x="${L}" y="${H - 8}" fill="#9aa3b2" font-size="11">${prettyDate(log[0][0])}</text>
    <text x="${W - R}" y="${H - 8}" fill="#9aa3b2" font-size="11" text-anchor="end">${prettyDate(log[log.length - 1][0])}</text>
  </svg>`;
}
function calorieBars(p) {
  const tg = targets(p).kcal;
  const days = [...Array(7)].map((_, i) => addDays(ui.date, i - 6));
  const vals = days.map((d) => totals(p, d).kcal);
  const max = Math.max(tg * 1.3, ...vals);
  const W = 520, H = 180, B = 24, bw = (W - 20) / 7;
  const y = (v) => 10 + (H - B - 10) * (1 - v / max);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Calories last 7 days">
    ${days.map((d, i) => {
      const v = vals[i];
      const c = v === 0 ? '#2a2f3a' : v > tg * 1.1 ? '#f87171' : v >= tg * 0.85 ? '#34d399' : '#ff7a1a';
      const [, , dd] = d.split('-');
      return `<rect x="${10 + i * bw + 8}" y="${y(Math.max(v, max * 0.01))}" width="${bw - 16}" height="${H - B - y(Math.max(v, max * 0.01))}" rx="6" fill="${c}"/>
      <text x="${10 + i * bw + bw / 2}" y="${H - 7}" fill="#9aa3b2" font-size="11" text-anchor="middle">${d === todayStr() ? 'Today' : Number(dd)}</text>
      ${v ? `<text x="${10 + i * bw + bw / 2}" y="${y(v) - 5}" fill="#eef1f6" font-size="10" text-anchor="middle">${r0(v)}</text>` : ''}`;
    }).join('')}
    <line x1="10" x2="${W - 10}" y1="${y(tg)}" y2="${y(tg)}" stroke="#ffb347" stroke-dasharray="6 5"/>
  </svg>`;
}
function progressView(p) {
  const d = day(p, ui.date);
  const cw = curWeight(p);
  const bmi = cw / Math.pow(p.heightCm / 100, 2);
  const bmiLabel = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy' : bmi < 30 ? 'Overweight' : 'Obese';
  const change = cw - p.startWeight;
  const toGo = p.targetWeight > 0 ? Math.abs(cw - p.targetWeight) : null;
  const allDays = Object.values(p.days);
  const totalWorkouts = allDays.reduce((a, x) => a + (x.workouts || []).filter((w) => w.finished).length, 0);
  const daysLogged = allDays.filter((x) => (x.food || []).length).length;
  const totalBurn = allDays.reduce((a, x) => a + (x.activities || []).reduce((b, y) => b + y.kcal, 0) + (x.workouts || []).filter((w) => w.finished).reduce((b, w) => b + (w.kcal || 0), 0), 0);
  return `
  <section class="card">
    <h2>⚖️ Weight</h2>
    <form id="wForm" class="row"><input name="w" type="number" inputmode="decimal" step="0.1" placeholder="Weight in kg for ${prettyDate(ui.date)}" value="${d.weight || ''}"><button class="btn primary">Log</button></form>
    <div class="grid3" style="margin-top:12px">
      <div class="tile"><div class="v" style="font-size:18px">${r1(cw)}</div><div class="l">current kg</div></div>
      <div class="tile"><div class="v" style="font-size:18px;color:${(p.goal === 'gain' ? change >= 0 : change <= 0) ? 'var(--green)' : 'var(--red)'}">${change > 0 ? '+' : ''}${r1(change)}</div><div class="l">since start</div></div>
      <div class="tile"><div class="v" style="font-size:18px">${toGo == null ? '–' : r1(toGo)}</div><div class="l">kg to goal</div></div>
    </div>
    <div id="weightChart" style="margin-top:12px"></div>
    <div class="small muted" style="margin-top:6px">BMI ${r1(bmi)} · ${bmiLabel}</div>
  </section>
  <section class="card"><h2><span>🍽️ Calories, last 7 days</span><span class="small muted">dashed = goal</span></h2>${calorieBars(p)}</section>
  <section class="card"><h2>🏅 Badges <span class="small muted">${Object.keys(p.badges).length}/${BADGES.length}</span></h2>
    <div class="badges">${BADGES.map((b) => `<div class="badge ${p.badges[b.id] ? '' : 'locked'}"><div class="e">${b.emoji}</div><div class="n">${esc(b.name)}</div><div class="d">${esc(b.desc)}</div></div>`).join('')}</div>
  </section>
  <section class="card"><h2>📊 All-time</h2>
    <div class="grid2">
      <div class="tile"><div class="v">${totalWorkouts}</div><div class="l">workouts</div></div>
      <div class="tile"><div class="v">${daysLogged}</div><div class="l">days of food logged</div></div>
      <div class="tile"><div class="v">${p.bestStreak || 0}</div><div class="l">best streak</div></div>
      <div class="tile"><div class="v">${r0(totalBurn).toLocaleString()}</div><div class="l">kcal burned</div></div>
    </div>
  </section>`;
}

/* ----- Profile view ----- */
function profileForm(p, mode) {
  const v = p || { name: '', avatar: '🙂', sex: 'male', age: '', heightCm: '', weightKg: '', goal: 'lose', targetWeight: '', activity: 1.375, waterGoal: 8, customKcal: 0 };
  const cw = p ? curWeight(p) : '';
  return `<form id="pForm" data-mode="${mode}">
    <label>Name</label><input name="name" required value="${esc(v.name)}" placeholder="Your name">
    <label>Avatar</label><div class="avatar-pick">${AVATARS.map((a) => `<button type="button" data-act="pick-avatar" data-a="${a}" class="${a === v.avatar ? 'active' : ''}">${a}</button>`).join('')}</div>
    <input type="hidden" name="avatar" value="${esc(v.avatar)}">
    <div class="grid2">
      <div><label>Sex</label><select name="sex"><option value="male" ${v.sex === 'male' ? 'selected' : ''}>Male</option><option value="female" ${v.sex === 'female' ? 'selected' : ''}>Female</option></select></div>
      <div><label>Age</label><input name="age" type="number" inputmode="numeric" min="10" max="100" required value="${v.age}"></div>
    </div>
    <div class="grid2">
      <div><label>Height (cm)</label><input name="heightCm" type="number" inputmode="decimal" min="100" max="250" required value="${v.heightCm}"></div>
      <div><label>${mode === 'edit' ? 'Current weight (kg)' : 'Weight (kg)'}</label><input name="weightKg" type="number" inputmode="decimal" step="0.1" min="25" max="300" required value="${mode === 'edit' ? r1(cw) : v.weightKg}"></div>
    </div>
    <label>Goal</label><select name="goal">${Object.entries(GOALS).map(([k, t]) => `<option value="${k}" ${v.goal === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <div class="grid2">
      <div><label>Target weight (kg)</label><input name="targetWeight" type="number" inputmode="decimal" step="0.1" value="${v.targetWeight || ''}" placeholder="optional"></div>
      <div><label>Water goal (glasses)</label><input name="waterGoal" type="number" inputmode="numeric" min="1" max="20" value="${v.waterGoal}"></div>
    </div>
    <label>Activity level</label><select name="activity">${ACTIVITY_LEVELS.map(([f, t]) => `<option value="${f}" ${Number(v.activity) === f ? 'selected' : ''}>${t}</option>`).join('')}</select>
    ${mode === 'edit' ? `<div class="grid2"><div><label>Starting weight (kg)</label><input name="startWeight" type="number" step="0.1" value="${v.startWeight}"></div>
      <div><label>Custom calorie goal</label><input name="customKcal" type="number" inputmode="numeric" value="${v.customKcal || ''}" placeholder="auto"></div></div>` : ''}
    <button class="btn primary block" style="margin-top:16px">${mode === 'edit' ? 'Save changes' : mode === 'new' ? 'Add profile' : "Let's start! 🚀"}</button>
  </form>`;
}
function readProfileForm(form) {
  const fd = new FormData(form);
  return {
    name: String(fd.get('name') || '').trim().slice(0, 30) || 'Me',
    avatar: String(fd.get('avatar') || '🙂'),
    sex: fd.get('sex') === 'female' ? 'female' : 'male',
    age: Math.round(num(fd.get('age'), 25)),
    heightCm: num(fd.get('heightCm'), 170),
    weightKg: num(fd.get('weightKg'), 70),
    goal: GOALS[fd.get('goal')] ? String(fd.get('goal')) : 'lose',
    targetWeight: num(fd.get('targetWeight'), 0),
    waterGoal: Math.max(1, Math.round(num(fd.get('waterGoal'), 8))),
    activity: num(fd.get('activity'), 1.375),
    startWeight: fd.has('startWeight') ? num(fd.get('startWeight'), 0) : null,
    customKcal: fd.has('customKcal') ? Math.round(num(fd.get('customKcal'), 0)) : 0,
  };
}
function submitProfileForm(form) {
  const v = readProfileForm(form);
  const mode = form.dataset.mode;
  if (mode === 'edit') {
    const p = P();
    const oldW = curWeight(p);
    Object.assign(p, { name: v.name, avatar: v.avatar, sex: v.sex, age: v.age, heightCm: v.heightCm, goal: v.goal, targetWeight: v.targetWeight, waterGoal: v.waterGoal, activity: v.activity, customKcal: v.customKcal });
    if (v.startWeight > 0) p.startWeight = v.startWeight;
    if (Math.abs(v.weightKg - oldW) > 0.01) day(p, todayStr(), true).weight = v.weightKg;
    toast('Profile saved ✅');
    commit();
  } else {
    const p = newProfile(v);
    db.profiles[p.id] = p;
    db.activeId = p.id;
    closeModal();
    ui.tab = 'today'; ui.date = todayStr();
    save(); render();
    toast(`Welcome, ${esc(p.name)}! 🎉 Your daily goal is ${targets(p).kcal} kcal.`, true);
  }
}
function profileView(p) {
  const tg = targets(p);
  const others = Object.values(db.profiles);
  return `
  <section class="card"><h2>🎯 Your daily targets</h2>
    <div class="grid2 small">
      <div class="tile"><div class="v" style="font-size:18px">${tg.kcal}</div><div class="l">kcal goal</div></div>
      <div class="tile"><div class="v" style="font-size:18px">${tg.tdee}</div><div class="l">maintenance kcal</div></div>
      <div class="tile"><div class="v" style="font-size:18px;color:var(--pink)">${tg.protein} g</div><div class="l">protein</div></div>
      <div class="tile"><div class="v" style="font-size:18px">${tg.carbs} / ${tg.fat} g</div><div class="l">carbs / fat</div></div>
    </div>
    <p class="small muted">Calculated with the Mifflin-St Jeor formula from your stats and goal. ${p.goal === 'lose' ? '500 kcal/day deficit ≈ 0.5 kg/week.' : p.goal === 'gain' ? '300 kcal/day surplus for lean gains.' : ''}</p>
  </section>
  <section class="card"><h2>✏️ My details</h2>${profileForm(p, 'edit')}</section>
  <section class="card"><h2>👨‍👩‍👧 Family profiles</h2>
    <ul class="list">${others.map((o) => `<li><span style="font-size:24px">${o.avatar}</span><div class="grow"><div class="name">${esc(o.name)}${o.id === p.id ? ' <span class="pill">active</span>' : ''}</div><div class="sub">Level ${levelOf(o.xp)} · ${Object.keys(o.badges).length} badges</div></div>
      ${o.id !== p.id ? `<button class="btn sm" data-act="switch-profile" data-id="${o.id}">Switch</button>` : ''}
      <button class="icon-btn" data-act="del-profile" data-id="${o.id}" aria-label="Delete profile">🗑️</button></li>`).join('')}</ul>
    <button class="btn block" data-act="new-profile" style="margin-top:8px">+ Add family member</button>
  </section>
  <section class="card"><h2>💾 Backup & move data</h2>
    <p class="small muted">Your data stays only on this device. Use backup to move it between your phone and PC or to keep a safe copy.</p>
    <div class="grid2"><button class="btn" data-act="export">⬇️ Export backup</button><label class="btn" style="margin:0;text-align:center;color:var(--text);font-size:inherit">⬆️ Import backup<input type="file" id="importFile" accept="application/json,.json" hidden></label></div>
  </section>
  <p class="small muted" style="text-align:center">FitStreak · free forever · no ads · no account · works offline</p>`;
}

function welcomeView() {
  return `<div class="welcome"><div class="logo">🔥</div><h1>FitStreak</h1>
    <p class="muted">Track your diet, workouts and calories. Earn streaks, XP and badges.<br>Free, private, and works offline.</p></div>
    <section class="card"><h2>Create your profile</h2>${profileForm(null, 'first')}</section>`;
}

/* ---------- modal ---------- */
function openModal(html) { $('#modalCard').innerHTML = html; $('#modal').classList.remove('hidden'); document.body.style.overflow = 'hidden'; }
function closeModal() { $('#modal').classList.add('hidden'); $('#modalCard').innerHTML = ''; document.body.style.overflow = ''; }
function openProfileSwitcher() {
  const p = P();
  openModal(`<div class="row between"><h2 style="margin:0">Who's tracking?</h2><button class="icon-btn" data-act="close">✕</button></div>
    <ul class="list" style="margin-top:10px">${Object.values(db.profiles).map((o) => `<li data-act="switch-profile" data-id="${o.id}" style="cursor:pointer"><span style="font-size:28px">${o.avatar}</span><div class="grow"><div class="name">${esc(o.name)}</div><div class="sub">Level ${levelOf(o.xp)} · 🔥 ${streak(o)} day streak</div></div>${o.id === p.id ? '✅' : '›'}</li>`).join('')}</ul>
    <button class="btn block primary" data-act="new-profile" style="margin-top:10px">+ Add family member</button>`);
}

/* ---------- confetti ---------- */
function confetti() {
  const cv = $('#confetti');
  const ctx = cv.getContext('2d');
  cv.width = innerWidth; cv.height = innerHeight;
  const colors = ['#ff7a1a', '#ffb347', '#34d399', '#38bdf8', '#f472b6', '#a78bfa'];
  const parts = Array.from({ length: 110 }, () => ({ x: cv.width / 2 + (Math.random() - 0.5) * 120, y: cv.height * 0.3, vx: (Math.random() - 0.5) * 12, vy: -Math.random() * 12 - 3, s: Math.random() * 6 + 4, c: pick(colors), r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3 }));
  let frame = 0;
  (function step() {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const q of parts) {
      q.vy += 0.35; q.x += q.vx; q.y += q.vy; q.r += q.vr;
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(q.r); ctx.fillStyle = q.c; ctx.fillRect(-q.s / 2, -q.s / 4, q.s, q.s / 2); ctx.restore();
    }
    if (++frame < 110) requestAnimationFrame(step); else ctx.clearRect(0, 0, cv.width, cv.height);
  })();
}

/* ---------- backup ---------- */
function exportData() {
  const blob = new Blob([JSON.stringify({ app: 'FitStreak', version: 1, exported: new Date().toISOString(), ...db }, null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `fitstreak-backup-${todayStr()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Backup downloaded 💾');
}
function importData(file) {
  const rd = new FileReader();
  rd.onload = () => {
    try {
      const d = JSON.parse(rd.result);
      if (!d || typeof d.profiles !== 'object') throw new Error('bad');
      const n = Object.keys(d.profiles).length;
      if (!confirm(`Import ${n} profile(s)? Profiles with the same ID on this device will be replaced by the backup.`)) return;
      for (const [id, p] of Object.entries(d.profiles)) {
        if (!p || typeof p !== 'object' || !p.days) continue;
        db.profiles[id] = Object.assign(newProfile({}), p, { id });
      }
      if (!db.activeId || !db.profiles[db.activeId]) db.activeId = Object.keys(db.profiles)[0] || null;
      save(); render();
      toast('Backup imported ✅');
    } catch (e) { alert('That file is not a valid FitStreak backup.'); }
  };
  rd.readAsText(file);
}

/* ---------- events ---------- */
document.addEventListener('click', (e) => {
  if (e.target.id === 'modal') { closeModal(); return; }
  const navBtn = e.target.closest('.bottom-nav button');
  if (navBtn) { ui.tab = navBtn.dataset.tab; ui.choosePlan = false; render(); scrollTo(0, 0); return; }
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const a = el.dataset.act;
  const p = P();
  const ds = el.dataset;
  switch (a) {
    case 'close': closeModal(); break;
    case 'goto': ui.tab = ds.tab; render(); scrollTo(0, 0); break;
    case 'water-add': { const d = day(p, ui.date, true); d.water = Math.max(0, d.water + Number(ds.n)); commit(); break; }
    case 'water-set': { const d = day(p, ui.date, true); const n = Number(ds.n); d.water = d.water === n ? n - 1 : n; commit(); break; }
    case 'add-food': openFoodPicker(ds.meal); break;
    case 'pick-meal': ui.pickMeal = ds.meal; el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === el)); break;
    case 'food-cat': ui.foodCat = ds.cat; ui.foodQuery = ''; $('#foodSearch').value = ''; document.querySelectorAll('#catChips .chip').forEach((b) => b.classList.toggle('active', b === el)); renderPickList(); break;
    case 'pick-food': openQty(ds.key); break;
    case 'back-picker': openFoodPicker(ui.pickMeal); break;
    case 'qty-step': { const i = $('#qtyInput'); i.value = Math.max(0.25, num(i.value, 1) + Number(ds.n)); i.dispatchEvent(new Event('input')); break; }
    case 'confirm-food': {
      const f = findFood(p, ds.key); const q = num($('#qtyInput').value, 0);
      if (!f || q <= 0) return;
      addFoodToDay(p, f, q, ui.pickMeal); closeModal(); commit(); break;
    }
    case 'del-food': { const d = day(p, ui.date); d.food = d.food.filter((x) => x.id !== ds.id); save(); render(); break; }
    case 'custom-food': openCustomFood(); break;
    case 'quick-kcal': openQuickKcal(); break;
    case 'close-day': closeDay(p, ui.date, false); save(); render(); break;
    case 'choose-plan': p.planId = ds.plan; p.planDayIdx = 0; ui.choosePlan = false; toast(`Plan set: ${esc(PLANS.find((x) => x.id === ds.plan).name)} 💪`); save(); render(); break;
    case 'change-plan': ui.choosePlan = true; render(); break;
    case 'start-day': startSession(p, ds.plan, Number(ds.day)); break;
    case 'start-empty': startSession(p, null, 0); break;
    case 'set-done': { const w = findWorkout(ds.w); const s = w.exercises[ds.e].sets[ds.s]; s.done = !s.done; save(); render(); break; }
    case 'add-set': { const w = findWorkout(ds.w); const ex = w.exercises[ds.e]; const last = ex.sets[ex.sets.length - 1] || { reps: '', kg: '' }; ex.sets.push({ reps: last.reps, kg: last.kg, done: false }); save(); render(); break; }
    case 'add-exercise': promptExercise(ds.w); break;
    case 'finish-workout': finishWorkout(ds.w); break;
    case 'del-workout': { if (!confirm('Delete this workout?')) return; const d = day(p, ui.date); d.workouts = d.workouts.filter((w) => w.id !== ds.id); save(); render(); break; }
    case 'open-activity': openActivity(); break;
    case 'del-activity': { const d = day(p, ui.date); d.activities = d.activities.filter((x) => x.id !== ds.id); save(); render(); break; }
    case 'pick-avatar': { const f = el.closest('form'); f.avatar.value = ds.a; f.querySelectorAll('.avatar-pick button').forEach((b) => b.classList.toggle('active', b === el)); break; }
    case 'switch-profile': db.activeId = ds.id; closeModal(); ui.date = todayStr(); ui.tab = 'today'; autoCloseDays(P()); save(); render(); toast(`Hi ${esc(P().name)}! ${P().avatar}`); break;
    case 'new-profile': openModal(`<div class="row between"><h2 style="margin:0">New family member</h2><button class="icon-btn" data-act="close">✕</button></div>${profileForm(null, 'new')}`); break;
    case 'del-profile': {
      const o = db.profiles[ds.id];
      if (!confirm(`Delete ${o.name}'s profile and ALL their data? This cannot be undone.`)) return;
      delete db.profiles[ds.id];
      if (db.activeId === ds.id) db.activeId = Object.keys(db.profiles)[0] || null;
      save(); render(); break;
    }
    case 'export': exportData(); break;
  }
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.act === 'set-field') {
    const w = findWorkout(el.dataset.w);
    w.exercises[el.dataset.e].sets[el.dataset.s][el.dataset.f] = el.value;
    save();
  }
});
document.addEventListener('change', (e) => { if (e.target.id === 'importFile' && e.target.files[0]) importData(e.target.files[0]); });
document.addEventListener('submit', (e) => {
  const f = e.target;
  if (f.id === 'pForm') { e.preventDefault(); submitProfileForm(f); }
  if (f.id === 'wForm') {
    e.preventDefault();
    const p = P();
    const v = num(f.w.value, 0);
    if (v < 25 || v > 300) { toast('Please enter a weight in kg (25–300).'); return; }
    day(p, ui.date, true).weight = r1(v);
    const prog = p.goal === 'gain' ? v - p.startWeight : p.startWeight - v;
    const msg = p.goal !== 'maintain' && prog >= 0.1 ? fill(pick(MESSAGES.weightDown), { delta: r1(prog) }) : pick(MESSAGES.weight);
    if (!award(p, ui.date, 'weight', 5, msg, prog >= 0.1)) toast('Weight updated ⚖️');
    commit();
  }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });
$('#profileChip').addEventListener('click', openProfileSwitcher);
$('#prevDay').addEventListener('click', () => { ui.date = addDays(ui.date, -1); render(); });
$('#nextDay').addEventListener('click', () => { if (ui.date < todayStr()) { ui.date = addDays(ui.date, 1); render(); } });

/* Past days with food that were never "finished": evaluate them quietly so calorie-target XP isn't lost. */
function autoCloseDays(p) {
  if (!p) return;
  const t = todayStr();
  for (const k of Object.keys(p.days)) if (k < t && day(p, k).food.length && !(p.awarded[k] || {}).closed) closeDay(p, k, true);
}

/* ---------- boot ---------- */
autoCloseDays(P());
save();
render();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
