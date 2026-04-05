// ============================================================
//  WorkLog — app.js  (Firebase v9 modular SDK)
// ============================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
  getFirestore, collection, addDoc, getDocs, doc,
  updateDoc, deleteDoc, query, orderBy, Timestamp
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import {
  getStorage, ref as storageRef, uploadString, getDownloadURL
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js";

// ── FIREBASE CONFIG ─────────────────────────────────────────
// 🔧 REEMPLAZA ESTOS VALORES CON TU PROYECTO DE FIREBASE
const firebaseConfig = {
  apiKey: "TU_API_KEY",
  authDomain: "TU_PROJECT.firebaseapp.com",
  projectId: "TU_PROJECT_ID",
  storageBucket: "TU_PROJECT.appspot.com",
  messagingSenderId: "TU_SENDER_ID",
  appId: "TU_APP_ID"
};

const app = initializeApp(firebaseConfig);
const db  = getFirestore(app);
const storage = getStorage(app);
const COL = "worklog";

// ── ESTADO GLOBAL ────────────────────────────────────────────
let takeBreak  = true;
let photoEntry = null;
let photoExit  = null;
let photoEv1   = null;
let photoEv2   = null;
let allRecords = [];
let editingId  = null;

// ── RELOJ EN TIEMPO REAL ─────────────────────────────────────
function tickClock() {
  const now = new Date();
  const timeEl = document.getElementById("heroTime");
  const dateEl = document.getElementById("heroDate");
  if (timeEl) timeEl.textContent = now.toLocaleTimeString("es-PE", {
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false
  });
  if (dateEl) dateEl.textContent = now.toLocaleDateString("es-PE", {
    weekday: "long", year: "numeric", month: "long", day: "numeric"
  });
}
setInterval(tickClock, 1000);
tickClock();

// ── VALORES AUTOMÁTICOS AL CARGAR ────────────────────────────
function setDefaults() {
  const now   = new Date();
  const today = now.toISOString().split("T")[0];
  const pad   = n => String(n).padStart(2, "0");
  const hh    = pad(now.getHours());
  const mm    = pad(now.getMinutes());

  document.getElementById("entryDate").value  = today;
  document.getElementById("entryTime").value  = `${hh}:${mm}`;
  document.getElementById("exitDate").value   = today;
  document.getElementById("exitTime").value   = "";
  document.getElementById("breakStart").value = "20:00";
  document.getElementById("breakEnd").value   = "21:00";
}
setDefaults();

// ── TABS ─────────────────────────────────────────────────────
document.querySelectorAll(".tab").forEach(btn => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll(".tab").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach(c => c.classList.add("hidden"));
    btn.classList.add("active");
    document.getElementById("tab-" + tab).classList.remove("hidden");
    if (tab === "historial") loadHistory();
  });
});

// ── TOGGLE BREAK ─────────────────────────────────────────────
window.setBreak = function(val) {
  takeBreak = val;
  document.getElementById("breakYes").classList.toggle("active", val);
  document.getElementById("breakNo").classList.toggle("active", !val);
  document.getElementById("breakSection").classList.toggle("hidden", !val);
  document.getElementById("noBreakSection").classList.toggle("hidden", val);
  recalc();
};

// ── CÁLCULO EN VIVO ──────────────────────────────────────────
["entryDate","entryTime","exitDate","exitTime","breakStart","breakEnd"].forEach(id => {
  const el = document.getElementById(id);
  if (el) { el.addEventListener("change", recalc); el.addEventListener("input", recalc); }
});

function calcMinutes() {
  const eDate = document.getElementById("entryDate").value;
  const eTime = document.getElementById("entryTime").value;
  const xDate = document.getElementById("exitDate").value;
  const xTime = document.getElementById("exitTime").value;
  if (!eDate || !eTime || !xDate || !xTime) return null;

  const entry = new Date(`${eDate}T${eTime}:00`);
  const exit  = new Date(`${xDate}T${xTime}:00`);
  if (exit <= entry) return null;

  let worked = (exit - entry) / 60000;

  if (takeBreak) {
    const bS = document.getElementById("breakStart").value;
    const bE = document.getElementById("breakEnd").value;
    if (bS && bE) {
      const bs  = new Date(`${eDate}T${bS}:00`);
      const be  = new Date(`${eDate}T${bE}:00`);
      const dur = (be - bs) / 60000;
      if (dur > 0) worked -= dur;
    }
  }
  const extra = Math.round(worked) - 480;
  return { worked: Math.round(worked), extra };
}

function fmtMin(m) {
  const abs = Math.abs(m);
  const h = Math.floor(abs / 60), mn = abs % 60;
  return mn > 0 ? `${h}h ${mn}m` : `${h}h`;
}

function recalc() {
  const r      = calcMinutes();
  const totEl  = document.getElementById("calcTotal");
  const extEl  = document.getElementById("calcExtra");
  const ovSec  = document.getElementById("overtimeSection");

  if (!r) {
    totEl.textContent = "— h";
    extEl.textContent = "— h";
    totEl.className = extEl.className = "calc-val";
    ovSec.classList.add("hidden");
    return;
  }
  totEl.textContent = fmtMin(r.worked);
  totEl.className   = "calc-val";

  if (r.extra > 0) {
    extEl.textContent = `+${fmtMin(r.extra)}`;
    extEl.className   = "calc-val positive";
    ovSec.classList.remove("hidden");
  } else if (r.extra < 0) {
    extEl.textContent = `-${fmtMin(r.extra)}`;
    extEl.className   = "calc-val negative";
    ovSec.classList.add("hidden");
  } else {
    extEl.textContent = "0 h";
    extEl.className   = "calc-val zero";
    ovSec.classList.add("hidden");
  }
}

// ── MANEJO DE FOTOS ──────────────────────────────────────────
window.triggerUpload = function(slot) {
  document.getElementById("fileInput_" + slot).click();
};

window.handlePhoto = function(slot, event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const data = e.target.result;
    if      (slot === "entry") photoEntry = data;
    else if (slot === "exit")  photoExit  = data;
    else if (slot === "ev1")   photoEv1   = data;
    else if (slot === "ev2")   photoEv2   = data;

    const prev = document.getElementById("preview_" + slot);
    const plac = document.getElementById("placeholder_" + slot);
    prev.src = data;
    prev.classList.remove("hidden");
    plac.classList.add("hidden");
  };
  reader.readAsDataURL(file);
};

// ── GUARDAR REGISTRO ─────────────────────────────────────────
window.saveRecord = async function() {
  const eDate = document.getElementById("entryDate").value;
  const eTime = document.getElementById("entryTime").value;
  const xDate = document.getElementById("exitDate").value;
  const xTime = document.getElementById("exitTime").value;

  if (!eDate || !eTime) { showToast("Ingresa la fecha y hora de ingreso", "error"); return; }
  if (!xDate || !xTime) { showToast("Ingresa la fecha y hora de salida",  "error"); return; }

  const r = calcMinutes();
  if (!r) { showToast("La hora de salida debe ser posterior al ingreso", "error"); return; }

  if (!takeBreak && !document.getElementById("noBreakReason").value.trim()) {
    showToast("Escribe por qué no tomaste break", "error"); return;
  }
  if (r.extra > 0 && !document.getElementById("overtimeReason").value.trim()) {
    showToast("Escribe por qué hiciste horas extras", "error"); return;
  }

  const btn = document.getElementById("btnSave");
  btn.textContent = "Guardando...";
  btn.disabled    = true;

  try {
    const ts = Date.now();
    async function up(data, name) {
      if (!data) return null;
      const rf = storageRef(storage, `worklog/${ts}_${name}.jpg`);
      await uploadString(rf, data, "data_url");
      return await getDownloadURL(rf);
    }

    const [urlEntry, urlExit, urlEv1, urlEv2] = await Promise.all([
      up(photoEntry, "entry"),
      up(photoExit,  "exit"),
      r.extra > 0 ? up(photoEv1, "ev1") : null,
      r.extra > 0 ? up(photoEv2, "ev2") : null,
    ]);

    const record = {
      entryDate:      eDate,
      entryTime:      eTime,
      exitDate:       xDate,
      exitTime:       xTime,
      takeBreak,
      breakStart:     takeBreak ? document.getElementById("breakStart").value : null,
      breakEnd:       takeBreak ? document.getElementById("breakEnd").value   : null,
      noBreakReason:  !takeBreak ? document.getElementById("noBreakReason").value.trim() : null,
      workedMinutes:  r.worked,
      extraMinutes:   r.extra,
      hasExtra:       r.extra > 0,
      overtimeReason: r.extra > 0 ? document.getElementById("overtimeReason").value.trim() : null,
      photoEntry:     urlEntry,
      photoExit:      urlExit,
      photoEv1:       urlEv1,
      photoEv2:       urlEv2,
      createdAt:      Timestamp.now()
    };

    await addDoc(collection(db, COL), record);
    showToast("✓ Registro guardado correctamente", "success");
    updateStatusCard(record);
    resetForm();
  } catch (err) {
    console.error(err);
    showToast("Error al guardar: " + err.message, "error");
  } finally {
    btn.innerHTML = `<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/>
      <polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Guardar Registro`;
    btn.disabled = false;
  }
};

function updateStatusCard(rec) {
  const badge   = document.getElementById("statusBadge");
  const summary = document.getElementById("statusSummary");
  badge.textContent = rec.hasExtra ? "Horas Extras" : "Turno Completo";
  badge.className   = "status-badge " + (rec.hasExtra ? "overtime" : "done");
  summary.textContent = `Trabajaste ${fmtMin(rec.workedMinutes)} · ${rec.takeBreak ? "Con break" : "Sin break"}`;
}

// ── RESET ────────────────────────────────────────────────────
window.resetForm = function() {
  setDefaults();
  setBreak(true);
  photoEntry = photoExit = photoEv1 = photoEv2 = null;

  ["entry","exit","ev1","ev2"].forEach(slot => {
    const prev = document.getElementById("preview_" + slot);
    const plac = document.getElementById("placeholder_" + slot);
    if (prev) { prev.src = ""; prev.classList.add("hidden"); }
    if (plac) plac.classList.remove("hidden");
    const inp = document.getElementById("fileInput_" + slot);
    if (inp) inp.value = "";
  });

  ["noBreakReason","overtimeReason"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });

  document.getElementById("overtimeSection").classList.add("hidden");
  document.getElementById("calcTotal").textContent = "— h";
  document.getElementById("calcExtra").textContent = "— h";
};

// ── HISTORIAL ────────────────────────────────────────────────
window.loadHistory = async function() {
  const list    = document.getElementById("historyList");
  const summary = document.getElementById("summaryGrid");
  list.innerHTML    = '<div class="loading-spinner"><div class="spinner"></div> Cargando...</div>';
  summary.innerHTML = "";

  try {
    const q    = query(collection(db, COL), orderBy("createdAt", "desc"));
    const snap = await getDocs(q);
    allRecords = [];
    snap.forEach(d => allRecords.push({ id: d.id, ...d.data() }));
    renderHistory(allRecords);
  } catch (err) {
    list.innerHTML = `<div class="empty-state"><p>Error: ${err.message}</p></div>`;
  }
};

window.filterHistory = function() {
  const month = document.getElementById("filterMonth").value;
  if (!month) return;
  renderHistory(allRecords.filter(r => r.entryDate && r.entryDate.startsWith(month)));
};

function renderHistory(records) {
  const list    = document.getElementById("historyList");
  const summary = document.getElementById("summaryGrid");

  if (!records.length) {
    list.innerHTML = `<div class="empty-state">
      <svg width="48" height="48" fill="none" stroke="currentColor" stroke-width="1" viewBox="0 0 24 24">
        <rect x="3" y="4" width="18" height="18" rx="2"/>
        <line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/>
        <line x1="3" y1="10" x2="21" y2="10"/></svg>
      <h3>Sin registros</h3><p>Aún no tienes registros guardados</p></div>`;
    summary.innerHTML = "";
    return;
  }

  const totalExtra  = records.reduce((s, r) => s + Math.max(0, r.extraMinutes || 0), 0);
  const noBreakDays = records.filter(r => !r.takeBreak).length;
  const eh = Math.floor(totalExtra / 60), em = totalExtra % 60;

  summary.innerHTML = `
    <div class="summary-item"><div class="summary-label">Días registrados</div><div class="summary-value accent">${records.length}</div></div>
    <div class="summary-item"><div class="summary-label">Total horas extras</div><div class="summary-value warning">${eh}h ${em}m</div></div>
    <div class="summary-item"><div class="summary-label">Días sin break</div><div class="summary-value danger">${noBreakDays}</div></div>
    <div class="summary-item"><div class="summary-label">Días con break</div><div class="summary-value success">${records.length - noBreakDays}</div></div>`;

  const DAYS   = ["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"];
  const MONTHS = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];

  list.innerHTML = records.map(r => {
    const d       = new Date(`${r.entryDate}T12:00:00`);
    const dateStr = `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
    const dayName = DAYS[d.getDay()];
    const hasEx   = r.extraMinutes > 0;

    const photoRows = [
      r.photoEntry ? `<div class="photo-thumb-wrap"><span class="photo-label">Ingreso</span><img class="hi-photo" src="${r.photoEntry}" onclick="viewImage('${r.photoEntry}')" /></div>` : "",
      r.photoExit  ? `<div class="photo-thumb-wrap"><span class="photo-label">Salida</span><img class="hi-photo" src="${r.photoExit}" onclick="viewImage('${r.photoExit}')" /></div>`   : "",
      r.photoEv1   ? `<div class="photo-thumb-wrap"><span class="photo-label">Evidencia 1</span><img class="hi-photo" src="${r.photoEv1}" onclick="viewImage('${r.photoEv1}')" /></div>` : "",
      r.photoEv2   ? `<div class="photo-thumb-wrap"><span class="photo-label">Evidencia 2</span><img class="hi-photo" src="${r.photoEv2}" onclick="viewImage('${r.photoEv2}')" /></div>` : "",
    ].filter(Boolean).join("");

    return `
    <div class="history-item" data-id="${r.id}">
      <div class="hi-top">
        <div><div class="hi-date">${dateStr}</div><div class="hi-day">${dayName}</div></div>
        <div class="hi-badges">
          ${hasEx ? `<span class="badge extra">+${fmtMin(r.extraMinutes)} extra</span>` : `<span class="badge normal">Normal</span>`}
          ${r.takeBreak ? `<span class="badge break">Con break</span>` : `<span class="badge nobreak">Sin break</span>`}
        </div>
      </div>
      <div class="hi-times">
        <div class="hi-time-block"><div class="hi-time-label">Ingreso</div><div class="hi-time-val">${r.entryTime}</div></div>
        <div class="hi-time-block"><div class="hi-time-label">Salida</div><div class="hi-time-val">${r.exitTime}</div></div>
        <div class="hi-time-block"><div class="hi-time-label">Trabajado</div><div class="hi-time-val">${fmtMin(r.workedMinutes || 0)}</div></div>
        ${hasEx ? `<div class="hi-time-block"><div class="hi-time-label">Extra</div><div class="hi-time-val" style="color:var(--warning)">+${fmtMin(r.extraMinutes)}</div></div>` : ""}
      </div>
      ${r.takeBreak && r.breakStart ? `<div class="hi-details">🕐 Break: ${r.breakStart} → ${r.breakEnd}</div>` : ""}
      ${!r.takeBreak && r.noBreakReason ? `<div class="hi-details" style="color:var(--danger)">⚠ Sin break: ${r.noBreakReason}</div>` : ""}
      ${hasEx && r.overtimeReason ? `<div class="hi-details" style="color:var(--warning)">📝 Razón extras: ${r.overtimeReason}</div>` : ""}
      ${photoRows ? `<div class="hi-photos">${photoRows}</div>` : ""}
      <div class="hi-actions">
        <button class="btn-icon edit"   onclick="openEdit('${r.id}')">✏ Editar</button>
        <button class="btn-icon danger" onclick="deleteRecord('${r.id}')">🗑 Eliminar</button>
      </div>
    </div>`;
  }).join("");
}

// ── ELIMINAR ─────────────────────────────────────────────────
window.deleteRecord = async function(id) {
  if (!confirm("¿Eliminar este registro? Esta acción no se puede deshacer.")) return;
  try {
    await deleteDoc(doc(db, COL, id));
    allRecords = allRecords.filter(r => r.id !== id);
    renderHistory(allRecords);
    showToast("Registro eliminado", "success");
  } catch (err) { showToast("Error: " + err.message, "error"); }
};

// ── EDITAR ───────────────────────────────────────────────────
window.openEdit = function(id) {
  const r = allRecords.find(x => x.id === id);
  if (!r) return;
  editingId = id;

  document.getElementById("editFormContent").innerHTML = `
    <div class="field-group">
      <label class="field-label">Fecha Ingreso</label>
      <input type="date" id="e_entryDate" class="input-field" value="${r.entryDate || ''}" />
    </div>
    <div class="field-group">
      <label class="field-label">Hora Ingreso</label>
      <input type="time" id="e_entryTime" class="input-field" value="${r.entryTime || ''}" />
    </div>
    <div class="field-group">
      <label class="field-label">Fecha Salida</label>
      <input type="date" id="e_exitDate" class="input-field" value="${r.exitDate || r.entryDate || ''}" />
    </div>
    <div class="field-group">
      <label class="field-label">Hora Salida</label>
      <input type="time" id="e_exitTime" class="input-field" value="${r.exitTime || ''}" />
    </div>
    <div class="field-group">
      <label class="field-label">¿Tomaste break?</label>
      <div class="toggle-row">
        <button class="toggle-btn ${r.takeBreak ? 'active' : ''}" onclick="editToggleBreak(true)">Sí, tomé break</button>
        <button class="toggle-btn ${!r.takeBreak ? 'active' : ''}" onclick="editToggleBreak(false)">No tomé break</button>
      </div>
    </div>
    <div id="e_breakSec" class="${r.takeBreak ? '' : 'hidden'}">
      <div class="field-group">
        <label class="field-label">Horario Break</label>
        <div class="time-row">
          <input type="time" id="e_breakStart" class="input-field" value="${r.breakStart || ''}" />
          <span class="time-sep">→</span>
          <input type="time" id="e_breakEnd" class="input-field" value="${r.breakEnd || ''}" />
        </div>
      </div>
    </div>
    <div id="e_noBreakSec" class="${!r.takeBreak ? '' : 'hidden'}">
      <div class="field-group">
        <label class="field-label">¿Por qué no tomaste break?</label>
        <textarea id="e_noBreakReason" class="input-field textarea">${r.noBreakReason || ''}</textarea>
      </div>
    </div>
    <div class="field-group">
      <label class="field-label">Razón horas extras (si aplica)</label>
      <textarea id="e_overtimeReason" class="input-field textarea">${r.overtimeReason || ''}</textarea>
    </div>`;

  document.getElementById("editModal").classList.remove("hidden");
};

window.editToggleBreak = function(val) {
  document.querySelectorAll("#editFormContent .toggle-btn").forEach((b, i) => {
    b.classList.toggle("active", val ? i === 0 : i === 1);
  });
  document.getElementById("e_breakSec").classList.toggle("hidden", !val);
  document.getElementById("e_noBreakSec").classList.toggle("hidden", val);
};

window.closeEdit = function() {
  document.getElementById("editModal").classList.add("hidden");
  editingId = null;
};

window.saveEdit = async function() {
  if (!editingId) return;
  const eDate = document.getElementById("e_entryDate").value;
  const eTime = document.getElementById("e_entryTime").value;
  const xDate = document.getElementById("e_exitDate").value;
  const xTime = document.getElementById("e_exitTime").value;
  const breakActive = document.querySelectorAll("#editFormContent .toggle-btn")[0].classList.contains("active");

  const entry  = new Date(`${eDate}T${eTime}:00`);
  const exit   = new Date(`${xDate}T${xTime}:00`);
  let worked   = (exit - entry) / 60000;

  if (breakActive) {
    const bS = document.getElementById("e_breakStart")?.value;
    const bE = document.getElementById("e_breakEnd")?.value;
    if (bS && bE) worked -= (new Date(`${eDate}T${bE}:00`) - new Date(`${eDate}T${bS}:00`)) / 60000;
  }
  const extra = Math.round(worked) - 480;

  const updates = {
    entryDate:      eDate, entryTime: eTime,
    exitDate:       xDate, exitTime:  xTime,
    takeBreak:      breakActive,
    breakStart:     breakActive ? (document.getElementById("e_breakStart")?.value || null) : null,
    breakEnd:       breakActive ? (document.getElementById("e_breakEnd")?.value   || null) : null,
    noBreakReason:  !breakActive ? (document.getElementById("e_noBreakReason")?.value.trim() || null) : null,
    workedMinutes:  Math.round(worked),
    extraMinutes:   extra,
    hasExtra:       extra > 0,
    overtimeReason: document.getElementById("e_overtimeReason")?.value.trim() || null,
  };

  try {
    await updateDoc(doc(db, COL, editingId), updates);
    const idx = allRecords.findIndex(x => x.id === editingId);
    if (idx >= 0) allRecords[idx] = { ...allRecords[idx], ...updates };
    renderHistory(allRecords);
    closeEdit();
    showToast("✓ Registro actualizado", "success");
  } catch (err) { showToast("Error: " + err.message, "error"); }
};

// ── VER FOTO GRANDE ──────────────────────────────────────────
window.viewImage = function(url) {
  const ov = document.createElement("div");
  ov.className = "img-modal-overlay";
  ov.innerHTML = `<img src="${url}" />`;
  ov.onclick   = () => ov.remove();
  document.body.appendChild(ov);
};

// ── EXPORTAR EXCEL/CSV ───────────────────────────────────────
document.getElementById("btnExport").addEventListener("click", async () => {
  let records = allRecords;
  if (!records.length) {
    try {
      const q    = query(collection(db, COL), orderBy("createdAt", "desc"));
      const snap = await getDocs(q);
      records    = [];
      snap.forEach(d => records.push({ id: d.id, ...d.data() }));
    } catch { showToast("Error al cargar datos", "error"); return; }
  }
  if (!records.length) { showToast("No hay registros para exportar", "error"); return; }

  const headers = [
    "Fecha Ingreso","Hora Ingreso","Fecha Salida","Hora Salida",
    "Tomó Break","Inicio Break","Fin Break","Razón Sin Break",
    "Min. Trabajados","Horas Trabajadas","Min. Extras","Horas Extras",
    "Razón Horas Extras","Foto Ingreso","Foto Salida","Evidencia 1","Evidencia 2"
  ];
  const rows = records.map(r => [
    r.entryDate || "", r.entryTime || "",
    r.exitDate  || "", r.exitTime  || "",
    r.takeBreak ? "Sí" : "No",
    r.breakStart || "", r.breakEnd || "",
    r.noBreakReason || "",
    r.workedMinutes || 0,
    ((r.workedMinutes || 0) / 60).toFixed(2),
    r.extraMinutes || 0,
    ((r.extraMinutes || 0) / 60).toFixed(2),
    r.overtimeReason || "",
    r.photoEntry || "", r.photoExit || "",
    r.photoEv1   || "", r.photoEv2  || ""
  ]);

  let csv = headers.join(",") + "\n";
  rows.forEach(row => {
    csv += row.map(v => `"${String(v).replace(/"/g,'""')}"`).join(",") + "\n";
  });

  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const a    = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(blob),
    download: `worklog_${new Date().toISOString().split("T")[0]}.csv`
  });
  a.click();
  URL.revokeObjectURL(a.href);
  showToast("✓ Exportado correctamente", "success");
});

// ── TOAST ────────────────────────────────────────────────────
let toastTimer;
function showToast(msg, type = "") {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.className   = `toast ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 3500);
}

recalc();
