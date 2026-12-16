"use strict";
/* עץ 3 — מסך "רשימות" (צ'קליסטים): תבניות שחוזרות (למשל ציוד למילואים) ויציאות שמסמנים בהן ✓.
   שני מצבים באותו מסך:
   - רשימת הכל: יציאות פעילות למעלה (מה שצריך עכשיו), תבניות מתחת, ארכיון מקופל.
   - יציאה פתוחה: סימון מהיר. עריכה (הוספה/מחיקה) רק אחרי "✏️", כדי שהקשה בטעות לא תמחק פריט.
   הנתונים והלוגיקה ב-model.js; כאן רק תצוגה. */
import { registerScreen, showScreen } from "../core/nav.js";
import { $, escapeHtml } from "../core/ui.js";
import { state } from "../core/state.js";
import { shortDate, todayIso } from "../core/dates.js";
import { isRoutine } from "../projects/model.js";
import {
  PHASES, activeRuns, addItem, currentPhase, deleteRun, deleteTemplate, diffText, finishRun,
  listToText, progress, removeItem, replaceRunFromText, resetRun, runById, runToTemplate, runWhen, runs,
  saveTemplateFromText, startRun, templateById, templates, toggleItem, updateRunWhen,
} from "./model.js";

let openRunId = null;   // יציאה פתוחה כרגע (null = רשימת הכל)
let phase = null;       // "pack" | "morning" | "all"
let editMode = false;   // מצב עריכה בתוך יציאה

/* פתיחת יציאה מבחוץ (מהשבוע, משורת מטלה) */
export function openRun(id) {
  openRunId = id;
  phase = null;
  editMode = false;
  showScreen("checklists");
}

export function whenText(r) {
  const { date, time } = runWhen(r);
  return !date ? "בלי תאריך" : `${date === todayIso() ? "היום" : shortDate(date)}${time ? " · " + time : ""}`;
}

function bar(done, total) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return `<div class="cl-bar"><i style="width:${pct}%"></i></div>`;
}

function render() {
  const run = openRunId && runById(openRunId);
  if (!run) { openRunId = null; renderHome(); } else renderRun(run);
}

/* ---------- רשימת הכל ---------- */
function renderHome() {
  $("#cl-title").textContent = "רשימות";
  const act = activeRuns();
  $("#cl-subtitle").textContent = `${templates().length} תבניות · ${act.length} פעילות`;
  const body = $("#cl-body");
  body.innerHTML = "";

  if (act.length) {
    body.insertAdjacentHTML("beforeend", '<div class="shop-cat">🎒 פעילות עכשיו</div>');
    for (const r of act) {
      const p = progress(r);
      const card = document.createElement("button");
      card.className = "card cl-run-card";
      card.innerHTML = `<div class="cl-run-head"><span class="cl-run-name">${escapeHtml(r.icon || "🎒")} ${escapeHtml(r.name)}</span>
        <span class="cl-when">${whenText(r)}</span><span class="cl-count">${p.done}/${p.total}</span></div>${bar(p.done, p.total)}`;
      card.addEventListener("click", () => openRun(r.id));
      body.appendChild(card);
    }
  }

  const head = document.createElement("div");
  head.className = "card-head cl-tpl-head";
  head.innerHTML = '<div class="shop-cat" style="margin:0">📋 תבניות — רשימות שחוזרות</div>';
  const add = document.createElement("button");
  add.className = "btn small";
  add.textContent = "+ רשימה חדשה";
  add.addEventListener("click", () => openTextModal({ kind: "template" }));
  head.appendChild(add);
  body.appendChild(head);

  if (!templates().length) {
    body.insertAdjacentHTML("beforeend", `<div class="card hint">עוד אין רשימות. "+ רשימה חדשה" ← מדביקים טקסט בפורמט:
      <pre class="cl-example"># צבא\n- נשק\n- מחסנית | הערה\n# לפני היציאה @בוקר\n- קפה</pre>
      אפשר לבקש מ-Claude לסדר רשימה בדיוק בפורמט הזה ולהדביק.</div>`);
  }
  for (const t of templates()) {
    const card = document.createElement("div");
    card.className = "card cl-tpl-card";
    card.innerHTML = `<div class="cl-run-head"><span class="cl-run-name">${escapeHtml(t.icon || "🎒")} ${escapeHtml(t.name)}</span>
      <span class="cl-when">${t.items.length} פריטים · ${t.cats.length} קטגוריות</span></div>`;
    const row = document.createElement("div");
    row.className = "row gap cl-tpl-actions";
    const go = document.createElement("button");
    go.className = "btn small primary";
    go.textContent = "▶ יציאה חדשה";
    go.addEventListener("click", () => openStartModal({ templateId: t.id }));
    const ed = document.createElement("button");
    ed.className = "btn small ghost";
    ed.textContent = "✏️ עריכה";
    ed.addEventListener("click", () => openTextModal({ kind: "template", id: t.id }));
    row.append(go, ed);
    card.appendChild(row);
    body.appendChild(card);
  }

  const old = runs().filter((r) => r.status !== "active").reverse();
  if (old.length) {
    const d = document.createElement("details");
    d.className = "proj-section";
    d.innerHTML = `<summary class="shop-cat">🗄️ ארכיון (${old.length})</summary>`;
    for (const r of old.slice(0, 30)) {
      const p = progress(r);
      const b = document.createElement("button");
      b.className = "card cl-run-card done";
      b.innerHTML = `<div class="cl-run-head"><span class="cl-run-name">${escapeHtml(r.icon || "🎒")} ${escapeHtml(r.name)}</span>
        <span class="cl-when">${whenText(r)}</span><span class="cl-count">${p.done}/${p.total}</span></div>`;
      b.addEventListener("click", () => openRun(r.id));
      d.appendChild(b);
    }
    body.appendChild(d);
  }
}

/* ---------- יציאה פתוחה ---------- */
function renderRun(run) {
  const hasMorning = run.cats.some((c) => c.phase === "morning");
  if (!phase || (!hasMorning && phase !== "all")) phase = hasMorning ? currentPhase(run) : "all";
  const all = progress(run);
  $("#cl-title").textContent = `${run.icon || "🎒"} ${run.name}`;
  $("#cl-subtitle").textContent = `${whenText(run)} · ${all.done}/${all.total}` + (run.status !== "active" ? " · בארכיון" : "");
  const body = $("#cl-body");
  body.innerHTML = "";

  const top = document.createElement("div");
  top.className = "toolbar cl-toolbar";
  const back = document.createElement("button");
  back.className = "btn small ghost";
  back.textContent = "→ כל הרשימות";
  back.addEventListener("click", () => { openRunId = null; render(); });
  const when = document.createElement("button");
  when.className = "btn small ghost";
  when.textContent = "📅 " + whenText(run);
  when.title = "שינוי תאריך ושעה";
  when.addEventListener("click", () => openStartModal({ runId: run.id }));
  const edit = document.createElement("button");
  edit.className = "btn small" + (editMode ? " primary" : " ghost");
  edit.textContent = editMode ? "✓ סיום עריכה" : "✏️ עריכה";
  edit.addEventListener("click", () => { editMode = !editMode; render(); });
  top.append(back, when, edit);
  body.appendChild(top);
  body.insertAdjacentHTML("beforeend", bar(all.done, all.total));

  // לשוניות שלב — רק כשיש קטגוריות בוקר
  if (hasMorning) {
    const tabs = document.createElement("div");
    tabs.className = "cl-phases";
    for (const [id, label] of [["pack", `${PHASES.pack.icon} ${PHASES.pack.label}`], ["morning", `${PHASES.morning.icon} ${PHASES.morning.label}`], ["all", "הכל"]]) {
      const p = id === "all" ? all : progress(run, id);
      const b = document.createElement("button");
      b.className = "subtab" + (phase === id ? " active" : "");
      b.textContent = `${label} ${p.done}/${p.total}`;
      b.addEventListener("click", () => { phase = id; render(); });
      tabs.appendChild(b);
    }
    body.appendChild(tabs);
  }

  const cats = run.cats.filter((c) => phase === "all" || c.phase === phase);
  if (!cats.length) body.insertAdjacentHTML("beforeend", '<p class="hint">אין קטגוריות בשלב הזה.</p>');
  for (const c of cats) {
    const items = run.items.filter((i) => i.catId === c.id);
    const done = items.filter((i) => i.checked).length;
    const complete = items.length && done === items.length && !editMode;
    const sec = document.createElement(complete ? "details" : "div");
    sec.className = "cl-cat";
    const h = document.createElement(complete ? "summary" : "div");
    h.className = "shop-cat";
    h.textContent = `${complete ? "✓ " : ""}${c.name} ${done}/${items.length}`;
    sec.appendChild(h);
    const ul = document.createElement("div");
    ul.className = "cl-items";
    // מה שלא סומן — למעלה. מה שכבר ארוז יורד למטה
    for (const it of [...items.filter((i) => !i.checked), ...items.filter((i) => i.checked)]) {
      const row = document.createElement("label");
      row.className = "cl-item" + (it.checked ? " checked" : "");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = !!it.checked;
      cb.addEventListener("change", () => { toggleItem(run, it.id); render(); });
      const txt = document.createElement("span");
      txt.className = "cl-txt";
      txt.innerHTML = escapeHtml(it.text) + (it.note ? ` <span class="cl-note">${escapeHtml(it.note)}</span>` : "");
      row.append(cb, txt);
      if (editMode) {
        const del = document.createElement("button");
        del.className = "del-set";
        del.type = "button";
        del.textContent = "✕";
        del.title = "הסרה מהיציאה הזו";
        del.addEventListener("click", (e) => { e.preventDefault(); removeItem(run, it.id); render(); });
        row.appendChild(del);
      }
      ul.appendChild(row);
    }
    if (editMode) ul.appendChild(addRow(run, c.id));
    sec.appendChild(ul);
    body.appendChild(sec);
  }

  // פעולות בתחתית
  const foot = document.createElement("div");
  foot.className = "cl-foot";
  const btn = (label, cls, fn, title) => {
    const b = document.createElement("button");
    b.className = "btn small " + cls;
    b.textContent = label;
    if (title) b.title = title;
    b.addEventListener("click", fn);
    foot.appendChild(b);
  };
  btn("📋 טקסט (העתקה / הדבקה)", "ghost", () => openTextModal({ kind: "run", id: run.id }), "להעתיק ל-Claude, או להדביק גרסה מעודכנת");
  if (templateById(run.templateId)) {
    btn("💾 שמור לתבנית", "ghost", () => {
      if (!confirm("להחליף את התבנית ברשימה של היציאה הזו? (בלי הסימונים)")) return;
      runToTemplate(run);
      alert("התבנית עודכנה.");
    });
  }
  btn("↺ איפוס סימונים", "ghost", () => { if (confirm("לבטל את כל הסימונים?")) { resetRun(run); render(); } });
  if (run.status === "active") btn("✅ סיימתי", "primary", () => { finishRun(run); openRunId = null; render(); }, "לארכיון. המטלה שלה מסומנת בוצע");
  btn("🗑️", "ghost danger", () => {
    if (!confirm(`למחוק את "${run.name}" (${whenText(run)})?${run.taskId && !run.ownTask ? " המטלה עצמה נשארת." : ""}`)) return;
    deleteRun(run); openRunId = null; render();
  }, "מחיקת היציאה");
  body.appendChild(foot);
}

/* שורת הוספה בתוך קטגוריה: Enter מוסיף ונשאר בשדה — כדי להוסיף כמה ברצף */
function addRow(list, catId) {
  const row = document.createElement("div");
  row.className = "cl-add";
  const inp = document.createElement("input");
  inp.type = "text";
  inp.placeholder = "+ פריט (Enter)";
  inp.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || !inp.value.trim()) return;
    const [t, ...rest] = inp.value.split("|");
    if (!t.trim()) return;
    addItem(list, catId, t, rest.join("|").trim());
    render();
    const again = document.querySelector(`.cl-add input[data-cat="${catId}"]`);
    if (again) again.focus();
  });
  inp.dataset.cat = catId;
  row.appendChild(inp);
  return row;
}

/* ---------- מודאל טקסט: תבנית חדשה / עריכת תבנית / העתקה-הדבקה ביציאה ---------- */
let textCtx = null;
function openTextModal(ctx) {
  textCtx = ctx;
  const list = ctx.kind === "template" ? (ctx.id ? templateById(ctx.id) : null) : runById(ctx.id);
  const isRun = ctx.kind === "run";
  $("#cl-text-title").textContent = isRun ? "📋 הרשימה כטקסט" : list ? "עריכת רשימה" : "רשימה חדשה";
  $("#cl-name-row").classList.toggle("hidden", isRun);
  $("#cl-name").value = list && !isRun ? list.name : "";
  $("#cl-icon").value = list && !isRun ? list.icon || "🎒" : "🎒";
  $("#cl-text").value = list ? listToText(list) : "";
  $("#cl-also-tpl-row").classList.toggle("hidden", !isRun || !templateById(list.templateId));
  $("#cl-also-tpl").checked = false;
  $("#cl-text-delete").classList.toggle("hidden", isRun || !list);
  updateDiff();
  $("#cl-text-modal").classList.remove("hidden");
}
function currentTextList() {
  if (!textCtx) return null;
  return textCtx.kind === "template" ? (textCtx.id ? templateById(textCtx.id) : null) : runById(textCtx.id);
}
function updateDiff() {
  const list = currentTextList();
  const d = diffText(list, $("#cl-text").value);
  $("#cl-diff").textContent = !list ? "" : d.added || d.removed
    ? `בשמירה: ${d.added ? `יתווספו ${d.added}` : ""}${d.added && d.removed ? " · " : ""}${d.removed ? `יוסרו ${d.removed}` : ""}. סימוני ✓ נשמרים.`
    : "אין שינוי בפריטים.";
}
$("#cl-text").addEventListener("input", updateDiff);
$("#cl-copy").addEventListener("click", async () => {
  const text = $("#cl-text").value;
  try { await navigator.clipboard.writeText(text); $("#cl-copy").textContent = "✓ הועתק"; }
  catch (e) { $("#cl-text").select(); document.execCommand && document.execCommand("copy"); $("#cl-copy").textContent = "✓ הועתק"; }
  setTimeout(() => { $("#cl-copy").textContent = "📋 העתק"; }, 1500);
});
$("#cl-text-cancel").addEventListener("click", () => $("#cl-text-modal").classList.add("hidden"));
$("#cl-text-delete").addEventListener("click", () => {
  const t = currentTextList();
  if (!t || !confirm(`למחוק את התבנית "${t.name}"? (יציאות קיימות נשארות)`)) return;
  deleteTemplate(t.id);
  $("#cl-text-modal").classList.add("hidden");
  render();
});
$("#cl-text-save").addEventListener("click", () => {
  const text = $("#cl-text").value;
  if (!text.trim()) { alert("הרשימה ריקה."); return; }
  if (textCtx.kind === "run") {
    replaceRunFromText(runById(textCtx.id), text, $("#cl-also-tpl").checked);
  } else {
    const name = $("#cl-name").value.trim();
    if (!name) { alert("חסר שם לרשימה."); return; }
    saveTemplateFromText(textCtx.id, name, $("#cl-icon").value.trim() || "🎒", text);
  }
  $("#cl-text-modal").classList.add("hidden");
  render();
});

/* ---------- מודאל יציאה: חדשה מתבנית, או שינוי תאריך ליציאה קיימת ---------- */
let startCtx = null;
function openStartModal(ctx) {
  startCtx = ctx;
  const run = ctx.runId && runById(ctx.runId);
  const tpl = templateById(ctx.templateId || (run && run.templateId));
  $("#cl-start-title").textContent = run ? "📅 מתי?" : `▶ ${tpl ? tpl.name : ""} — יציאה חדשה`;
  const w = run ? runWhen(run) : {};
  $("#cl-start-date").value = w.date || "";
  $("#cl-start-time").value = w.time || "";
  $("#cl-start-proj-row").classList.toggle("hidden", !!run);
  const sel = $("#cl-start-proj");
  sel.innerHTML = "";
  for (const p of state.projects.filter((x) => x.status === "active")) {
    const o = document.createElement("option");
    o.value = p.id;
    o.textContent = isRoutine(p) ? "🔁 שוטף" : p.name;
    sel.appendChild(o);
  }
  $("#cl-start-modal").classList.remove("hidden");
}
$("#cl-start-cancel").addEventListener("click", () => $("#cl-start-modal").classList.add("hidden"));
$("#cl-start-save").addEventListener("click", () => {
  const date = $("#cl-start-date").value, time = $("#cl-start-time").value;
  if (startCtx.runId) updateRunWhen(runById(startCtx.runId), date, time);
  else {
    const run = startRun(startCtx.templateId, { date, time, projectId: $("#cl-start-proj").value });
    if (run) { openRunId = run.id; phase = null; editMode = false; }
  }
  $("#cl-start-modal").classList.add("hidden");
  render();
});

for (const id of ["#cl-text-modal", "#cl-start-modal"]) {
  $(id).addEventListener("click", (e) => { if (e.target === $(id)) $(id).classList.add("hidden"); });
}

registerScreen("checklists", render);
