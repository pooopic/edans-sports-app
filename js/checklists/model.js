"use strict";
/* רשימות (צ'קליסטים) — מודל נתונים. חלק מעץ 3 (פרויקטים).

   למה שני סוגים:
   - תבנית (template): הרשימה הקבועה, למשל "מילואים". עורכים אותה מדי פעם.
   - יציאה (run): עותק של התבנית לפעם אחת, עם תאריך ושעה. בה מסמנים ✓.
     עריכה ביציאה לא משנה את התבנית — אלא אם בוחרים במפורש "לשמור גם בתבנית".
     כך "רק הפעם צריך גם מעיל" לא נשאר לנצח ברשימה.

   state.checklists = {
     templates: [{ id, name, icon, cats: [{ id, name, phase }], items: [{ id, catId, text, note }] }],
     runs:      [{ id, templateId, name, icon, date, time, taskId, status, createdAt,
                   cats: [...], items: [{ id, catId, text, note, checked }] }]
   }
   phase: "pack" (לארוז, בערב שלפני) | "morning" (בבוקר, לפני היציאה).

   יציאה עם תאריך יוצרת מטלה רגילה (task.checklistId) — כך היא מופיעה בשבוע, בגאנט וביומן גוגל,
   עם התראות, בלי מנגנון מקביל. מקור אמת אחד: הרשימה כאן, המטלה רק "מצביעה" אליה.

   ⚠️ הריפו ציבורי: אין כאן רשימות אישיות. הכל נכנס בהדבקה ונשמר ב-state (ובגיבוי הפרטי ב-Gist). */
import { addDays, todayIso } from "../core/dates.js";
import { newId } from "../core/model.js";
import { save, state } from "../core/state.js";
import { ROUTINE_ID, saveTask } from "../projects/model.js";

export const PHASES = {
  pack: { label: "לארוז", icon: "🌙", hint: "בערב שלפני" },
  morning: { label: "בבוקר", icon: "☀️", hint: "לפני היציאה" },
};
/* מבטיח שהמבנה קיים — נקרא מהמיגרציות בטעינה. לא דורס כלום */
export function ensureChecklists() {
  if (state.checklists && Array.isArray(state.checklists.templates) && Array.isArray(state.checklists.runs)) { pruneOrphanRuns(); return; }
  state.checklists = {
    templates: (state.checklists && state.checklists.templates) || [],
    runs: (state.checklists && state.checklists.runs) || [],
  };
  save();
}

export const templates = () => state.checklists.templates;
export const runs = () => state.checklists.runs;
export const templateById = (id) => templates().find((t) => t.id === id);
export const runById = (id) => runs().find((r) => r.id === id);
const whenKey = (r) => { const w = runWhen(r); return (w.date || "9999") + (w.time || ""); };
export const activeRuns = () => runs().filter((r) => r.status === "active")
  .sort((a, b) => whenKey(a).localeCompare(whenKey(b)));

/* ---------- טקסט ↔ רשימה ----------
   הפורמט נבחר כך שאפשר להעתיק ל-Claude, לבקש שינוי, ולהדביק חזרה:
     # צבא
     - נשק
     - מחסנית | הערה קטנה
     # לפני היציאה @בוקר
     - קפה
   "# שם" = קטגוריה. "@בוקר" בסוף = שלב הבוקר (אחרת: לארוז). "- פריט | הערה" = פריט.
   שורה בלי "-" גם נחשבת פריט (כדי שהדבקה "מלוכלכת" לא תיכשל). */

/**
 * מפרק טקסט לקטגוריות ופריטים.
 * @example parseListText("# צבא\n- נשק\n# בוקר @בוקר\n- קפה | שחור")
 *   → { cats: [{name:"צבא",phase:"pack"}, {name:"בוקר",phase:"morning"}],
 *       items: [{cat:0,text:"נשק",note:""}, {cat:1,text:"קפה",note:"שחור"}] }
 */
export function parseListText(text) {
  const cats = [];
  const items = [];
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      let name = line.replace(/^#+\s*/, "");
      let phase = "pack";
      if (/@\s*(בוקר|morning)\s*$/i.test(name)) { phase = "morning"; name = name.replace(/@\s*(בוקר|morning)\s*$/i, "").trim(); }
      name = name.replace(/@\s*(לארוז|pack)\s*$/i, "").trim();
      cats.push({ name: name || "כללי", phase });
      continue;
    }
    // מורידים תבליטים ותיבות סימון של markdown: "- ", "* ", "1. ", "[ ]", "[x]"
    const body = line.replace(/^([-•*]|\d+[.)])\s*/, "").replace(/^\[[ xX✓]?\]\s*/, "").trim();
    if (!body) continue;
    if (!cats.length) cats.push({ name: "כללי", phase: "pack" });
    const [t, ...rest] = body.split("|");
    items.push({ cat: cats.length - 1, text: t.trim(), note: rest.join("|").trim() });
  }
  return { cats, items };
}

/**
 * הפך של parseListText: רשימה (תבנית או יציאה) → טקסט להעתקה.
 * @example listToText({cats:[{id:"c1",name:"צבא",phase:"pack"}], items:[{catId:"c1",text:"נשק",note:""}]})
 *   → "# צבא\n- נשק"
 */
export function listToText(list) {
  const out = [];
  for (const c of list.cats) {
    out.push(`# ${c.name}${c.phase === "morning" ? " @בוקר" : ""}`);
    for (const it of list.items.filter((i) => i.catId === c.id)) out.push(`- ${it.text}${it.note ? " | " + it.note : ""}`);
    out.push("");
  }
  return out.join("\n").trim();
}

/* ממיר פירוק טקסט לקטגוריות/פריטים עם מזהים.
   keepFrom = הרשימה הקודמת: מזהים וסימוני ✓ נשמרים לפי התאמת טקסט, כדי שהדבקה חוזרת לא תאפס את מה שכבר ארזת */
function materialize(parsed, keepFrom, withChecked) {
  const oldCat = new Map((keepFrom ? keepFrom.cats : []).map((c) => [c.name, c]));
  const usedCats = new Set();
  const cats = parsed.cats.map((c) => {
    const prev = oldCat.get(c.name);
    // שתי קטגוריות באותו שם — רק הראשונה מקבלת את המזהה הישן, כדי שפריטים לא יופיעו פעמיים
    const id = prev && !usedCats.has(prev.id) ? prev.id : newId("cc");
    usedCats.add(id);
    return { id, name: c.name, phase: c.phase };
  });
  const oldItems = keepFrom ? keepFrom.items : [];
  const used = new Set();
  const items = parsed.items.map((p) => {
    const prev = oldItems.find((o) => !used.has(o.id) && o.text === p.text);
    if (prev) used.add(prev.id);
    const it = { id: prev ? prev.id : newId("ci"), catId: cats[p.cat].id, text: p.text, note: p.note || "" };
    if (withChecked) it.checked = !!(prev && prev.checked);
    return it;
  });
  return { cats, items };
}

/**
 * כמה יתווספו / יוסרו אם מדביקים טקסט מעל רשימה קיימת — לתצוגה מקדימה לפני שמירה.
 * @example diffText(list, "# א\n- חדש") → { added: 1, removed: 3 }
 */
export function diffText(list, text) {
  const next = parseListText(text).items.map((i) => i.text);
  const prev = list ? list.items.map((i) => i.text) : [];
  const count = (arr) => arr.reduce((m, t) => m.set(t, (m.get(t) || 0) + 1), new Map());
  const a = count(prev), b = count(next);
  let added = 0, removed = 0;
  for (const [t, n] of b) added += Math.max(0, n - (a.get(t) || 0));
  for (const [t, n] of a) removed += Math.max(0, n - (b.get(t) || 0));
  return { added, removed };
}

/* ---------- תבניות ---------- */
export function saveTemplateFromText(id, name, icon, text) {
  const existing = id && templateById(id);
  const body = materialize(parseListText(text), existing, false);
  if (existing) Object.assign(existing, { name, icon }, body);
  else templates().push({ id: newId("cl"), name, icon, ...body });
  save();
  return existing ? existing.id : templates()[templates().length - 1].id;
}
export function deleteTemplate(id) {
  state.checklists.templates = templates().filter((t) => t.id !== id);
  save();
}

/* ---------- יציאות ---------- */

/* יוצר/מעדכן את המטלה שמייצגת את היציאה. בלי תאריך — בלי מטלה (רשימה "פתוחה") */
function syncRunTask(run, projectId) {
  const existing = run.taskId && state.tasks.find((t) => t.id === run.taskId);
  // מטלה קיימת שרק צירפו אליה רשימה: משנים רק תאריך ושעה, לא את השם או הפרויקט שלה, ולא מוחקים אותה
  if (existing && !run.ownTask) {
    // בלי תאריך = מנתקים את הרשימה מהמטלה. לא מוחקים את התאריך של המטלה של עידן מתוך מסך הרשימות
    if (!run.date) { delete existing.checklistId; run.taskId = undefined; return; }
    Object.assign(existing, { date: run.date, time: run.time || undefined });
    return;
  }
  if (!run.date) {
    if (existing) state.tasks = state.tasks.filter((t) => t.id !== existing.id);
    run.taskId = undefined;
    run.ownTask = undefined;
    return;
  }
  const data = {
    projectId: projectId || (existing && existing.projectId) || ROUTINE_ID,
    title: `${run.icon || "🎒"} ${run.name}`,
    date: run.date,
    time: run.time || undefined,
    duration: run.time ? 15 : undefined,
    checklistId: run.id,
    // התראות: כמו כל מטלה (ברירת המחדל מההגדרות, או מה שנקבע ידנית בעורך המטלה). אין מנגנון נפרד לרשימות
    reminders: existing ? existing.reminders : null,
  };
  if (existing) Object.assign(existing, data);
  else {
    saveTask(data); // saveTask שומר ומוסיף id
    run.taskId = state.tasks[state.tasks.length - 1].id;
    run.ownTask = true; // המטלה נוצרה בשביל הרשימה — תימחק איתה
  }
}

/**
 * יציאה חדשה מתבנית. date/time לא חובה. projectId = לאיזה פרויקט המטלה שייכת (ברירת מחדל: שוטף).
 * taskId = לחבר למטלה קיימת במקום ליצור חדשה (צירוף רשימה למטלה).
 */
export function startRun(templateId, { date, time, projectId, taskId } = {}) {
  const tpl = templateById(templateId);
  if (!tpl) return null;
  const copy = JSON.parse(JSON.stringify({ cats: tpl.cats, items: tpl.items }));
  const run = {
    id: newId("run"), templateId, name: tpl.name, icon: tpl.icon || "🎒",
    date: date || undefined, time: time || undefined, status: "active", createdAt: todayIso(),
    cats: copy.cats, items: copy.items.map((i) => ({ ...i, checked: false })),
  };
  runs().push(run);
  if (taskId) {
    const t = state.tasks.find((x) => x.id === taskId);
    if (t) {
      t.checklistId = run.id;
      run.taskId = t.id;
      run.date = t.date; run.time = t.time; // המטלה הקיימת קובעת את התאריך
      run.name = tpl.name;
    }
  } else syncRunTask(run, projectId);
  save();
  return run;
}

export function updateRunWhen(run, date, time) {
  run.date = date || undefined;
  run.time = date && time ? time : undefined;
  syncRunTask(run);
  save();
}

export function toggleItem(run, itemId) {
  const it = run.items.find((i) => i.id === itemId);
  if (it) it.checked = !it.checked;
  save();
}
export function addItem(list, catId, text, note = "") {
  if (!String(text || "").trim()) return null;
  const it = { id: newId("ci"), catId, text: text.trim(), note };
  if (list.status) it.checked = false; // יציאה
  list.items.push(it);
  save();
  return it;
}
export function removeItem(list, itemId) {
  list.items = list.items.filter((i) => i.id !== itemId);
  save();
}
export function resetRun(run) {
  for (const i of run.items) i.checked = false;
  save();
}

/* החלפת תוכן יציאה מהדבקה. alsoTemplate = לשמור את אותו תוכן גם בתבנית */
export function replaceRunFromText(run, text, alsoTemplate) {
  Object.assign(run, materialize(parseListText(text), run, true));
  if (alsoTemplate) {
    const tpl = templateById(run.templateId);
    if (tpl) Object.assign(tpl, materialize(parseListText(text), tpl, false));
  }
  save();
}
/* שמירת היציאה הנוכחית חזרה לתבנית (בלי הסימונים) */
export function runToTemplate(run) {
  const tpl = templateById(run.templateId);
  if (!tpl) return false;
  Object.assign(tpl, materialize(parseListText(listToText(run)), tpl, false));
  save();
  return true;
}

/* סיום: היציאה עוברת לארכיון, והמטלה שלה מסומנת בוצע (כדי שתרד מהשבוע ומהיומן) */
export function finishRun(run) {
  run.status = "done";
  const t = run.taskId && state.tasks.find((x) => x.id === run.taskId);
  // רק מטלה שנוצרה בשביל הרשימה. מטלה של עידן שרק צירפו אליה רשימה — הוא מסמן בעצמו
  if (t && run.ownTask && !t.done) { t.done = true; t.doneAt = todayIso(); }
  save();
}
export function deleteRun(run) {
  state.checklists.runs = runs().filter((r) => r.id !== run.id);
  const t = run.taskId && state.tasks.find((x) => x.id === run.taskId);
  // מטלה שנוצרה בשביל הרשימה נמחקת איתה; מטלה קיימת שרק צירפו אליה — נשארת, בלי הקישור
  if (t) {
    if (run.ownTask) state.tasks = state.tasks.filter((x) => x.id !== t.id);
    else delete t.checklistId;
  }
  save();
}

/**
 * התקדמות. phase אופציונלי (רק "לארוז" / רק "בבוקר").
 * @example progress(run) → { done: 14, total: 22 }
 */
export function progress(run, phase) {
  const cats = new Set(run.cats.filter((c) => !phase || c.phase === phase).map((c) => c.id));
  const items = run.items.filter((i) => cats.has(i.catId));
  return { done: items.filter((i) => i.checked).length, total: items.length };
}

/* השלב שכדאי להציג עכשיו: ביום היציאה עד שעת היציאה — "בבוקר", אחרת "לארוז" */
export function currentPhase(run, now = new Date()) {
  const { date } = runWhen(run);
  if (!date || !run.cats.some((c) => c.phase === "morning")) return "pack";
  return date === todayIso() ? "morning" : "pack";
}

/* יציאות שמופיעות ככרטיס מוצמד ב"השבוע": פעילות, עם תאריך מהיום ועד 14 יום קדימה (או בלי תאריך) */
export function upcomingRuns() {
  const today = todayIso(), until = addDays(today, 14);
  return activeRuns().filter((r) => { const { date } = runWhen(r); return !date || (date >= today && date <= until); });
}
/* מתי היציאה. כשהרשימה מחוברת למטלה — המטלה קובעת (אם הזיזו אותה בגאנט, הרשימה זזה איתה) */
export function runWhen(run) {
  const t = run.taskId && state.tasks.find((x) => x.id === run.taskId);
  return t ? { date: t.date, time: t.time } : { date: run.date, time: run.time };
}
/* רשימות שהמטלה שלהן נמחקה (מחיקת מטלה או פרויקט). נקרא אחרי מחיקה ובטעינה.
   מטלה שנוצרה בשביל הרשימה ונמחקה ← הרשימה לארכיון (לא נמחקת: אולי עוד צריך אותה).
   מטלה מצורפת שנמחקה ← הרשימה נשארת פעילה, בלי תאריך. */
export function pruneOrphanRuns() {
  let changed = false;
  for (const r of runs()) {
    if (!r.taskId || state.tasks.some((t) => t.id === r.taskId)) continue;
    if (r.ownTask && r.status === "active") r.status = "done";
    r.taskId = undefined; r.ownTask = undefined; r.date = undefined; r.time = undefined;
    changed = true;
  }
  if (changed) save();
}
export const runOfTask = (task) => task && task.checklistId ? runById(task.checklistId) : null;
