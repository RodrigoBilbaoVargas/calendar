import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, doc, getDoc, getDocs, setDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { auth, db } from "./firebase-config.js";

const DEFAULT_CONFIG = {
  title: "31 Días Contigo",
  subtitle: "Nuestro Calendario de Adviento • Diciembre",
  whatsapp: "59100000000",
  year: 2026
};

const SCENE_LABELS = {
  carta: "Carta con Sobre 3D",
  raspa: "Raspa y Gana",
  revelado: "Fotografía Revelada",
  puzzle: "Rompecabezas",
  memoria: "Memoria",
  candado: "Candado / Trivia",
  audio: "Audio / Canción",
  timeline: "Línea de Tiempo",
  vale: "Vale WhatsApp",
  custom: "Código Libre HTML/CSS/JS"
};

const PREVIEW_PAYLOAD_KEY = "calendario_admin_preview_payload";
const MAX_IMAGE_BYTES = 200 * 1024;
const MAX_AUDIO_BYTES = 600 * 1024;
const MAX_RECORD_SECONDS = 40;

const adminState = {
  user: null,
  config: { ...DEFAULT_CONFIG },
  daysMap: {},
  selectedDay: 1,
  draftDay: createEmptyDay(1),
  activeRecorder: null,
  confirmResolve: null
};

// =========================================================
// Helpers Generales
// =========================================================
function createEmptyDay(day) {
  return {
    day,
    status: "draft",
    themeTitle: "",
    scenes: []
  };
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function createEl(tag, className, textContent) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (textContent !== undefined && textContent !== null) {
    el.textContent = textContent;
  }
  return el;
}

function showAdminToast(message, isError = false) {
  const container = document.getElementById("adminToastContainer");
  if (!container) return;
  const toast = createEl("div", `toast${isError ? " toast-error" : ""}`, message);
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transition = "opacity 0.25s ease";
    setTimeout(() => toast.remove(), 260);
  }, 3500);
}

function askConfirm(title, text) {
  return new Promise((resolve) => {
    const modal = document.getElementById("confirmModal");
    const titleEl = document.getElementById("confirmModalTitle");
    const textEl = document.getElementById("confirmModalText");
    if (titleEl) titleEl.textContent = title;
    if (textEl) textEl.textContent = text;
    adminState.confirmResolve = resolve;
    modal?.classList.remove("hidden");
  });
}

function closeConfirm(result) {
  document.getElementById("confirmModal")?.classList.add("hidden");
  if (adminState.confirmResolve) {
    const fn = adminState.confirmResolve;
    adminState.confirmResolve = null;
    fn(result);
  }
}

function estimateBytes(data) {
  return new Blob([JSON.stringify(data)]).size;
}

function updatePayloadSizeMeter() {
  const meter = document.getElementById("dayPayloadSize");
  if (!meter) return;
  const kb = Math.ceil(estimateBytes(adminState.draftDay) / 1024);
  meter.textContent = `${kb} KB / 950 KB`;
  meter.classList.toggle("is-warning", kb > 850);
}

// =========================================================
// Compresión de Imágenes en <canvas> (< 200 KB, máx 700px)
// =========================================================
async function compressImageToBase64(file) {
  const imageUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("No se pudo leer la imagen."));
      el.src = imageUrl;
    });

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    const testWebp = document.createElement("canvas");
    testWebp.width = 2;
    testWebp.height = 2;
    const mime = testWebp.toDataURL("image/webp", 0.72).startsWith("data:image/webp")
      ? "image/webp"
      : "image/jpeg";

    const maxWidths = [700, 560, 440];
    const qualities = [0.72, 0.58, 0.44, 0.34];

    for (const maxW of maxWidths) {
      const scale = img.width > maxW ? maxW / img.width : 1;
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.clearRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      for (const q of qualities) {
        const dataUrl = canvas.toDataURL(mime, q);
        if (dataUrl.length < MAX_IMAGE_BYTES) {
          return dataUrl;
        }
      }
    }

    return canvas.toDataURL(mime, 0.3);
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

// =========================================================
// Generador de Arte Ligero para Días de Ejemplo (1 al 9)
// =========================================================
function createSampleSceneImage(title, subtitle, accentHex = "#E6C27A", bgTop = "#1B2E5E") {
  const canvas = document.createElement("canvas");
  canvas.width = 560;
  canvas.height = 400;
  const ctx = canvas.getContext("2d");

  const grad = ctx.createLinearGradient(0, 0, 0, 400);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(1, "#0B132B");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 560, 400);

  ctx.strokeStyle = "rgba(230, 194, 122, 0.55)";
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, 524, 364);

  for (let i = 0; i < 42; i++) {
    const x = ((i * 73) % 500) + 30;
    const y = ((i * 47) % 240) + 28;
    const r = (i % 3) + 0.8;
    ctx.fillStyle = i % 3 === 0 ? accentHex : "rgba(255,255,255,0.75)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.arc(280, 145, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = bgTop;
  ctx.beginPath();
  ctx.arc(294, 136, 30, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#FAF6EE";
  ctx.font = "bold 32px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText(title, 280, 265);

  ctx.fillStyle = accentHex;
  ctx.font = "18px sans-serif";
  ctx.fillText(subtitle, 280, 304);

  const mime = canvas.toDataURL("image/webp", 0.72).startsWith("data:image/webp") ? "image/webp" : "image/jpeg";
  return canvas.toDataURL(mime, 0.72);
}

// =========================================================
// Creación por Defecto de Escenas (10 tipos)
// =========================================================
function createDefaultScene(type) {
  switch (type) {
    case "carta":
      return {
        type: "carta",
        heading: "Para ti, mi persona favorita",
        body: "Escribe aquí un mensaje lleno de cariño...",
        signature: "Con todo mi amor ♥",
        photoBase64: "",
        buttonText: "Continuar sorpresa →"
      };
    case "raspa":
      return {
        type: "raspa",
        instruction: "Desliza tu dedo sobre el dorado para descubrir la sorpresa",
        secretText: "¡Tienes una sorpresa secreta!",
        photoBase64: "",
        revealMessage: "Cada día contigo es mi regalo favorito."
      };
    case "revelado":
      return {
        type: "revelado",
        photoBase64: "",
        dateLabel: "Diciembre",
        caption: "Un instante que guardo para siempre"
      };
    case "puzzle":
      return {
        type: "puzzle",
        photoBase64: "",
        gridSize: 3,
        winMessage: "¡Armaste nuestro recuerdo perfecto!"
      };
    case "memoria":
      return {
        type: "memoria",
        pairs: [
          { contentA: "Nuestro primer café", contentB: "Risas infinitas", isImage: false },
          { contentA: "Noche de estrellas", contentB: "Tu mano en la mía", isImage: false },
          { contentA: "Diciembre", contentB: "Contigo", isImage: false }
        ],
        winMessage: "¡Tienes la mejor memoria del mundo!"
      };
    case "candado":
      return {
        type: "candado",
        mode: "trivia",
        question: "¿Qué es lo que más amo hacer contigo?",
        answer: "Abrazarte bajo las estrellas",
        options: [
          "Ver lluvia sin hablar",
          "Abrazarte bajo las estrellas",
          "Dormir sin despedirnos"
        ],
        hint1: "Pasa siempre cuando cae la noche.",
        hint2: "Incluye un abrazo largo y el cielo nocturno.",
        winMessage: "¡Acertaste! Siempre sabes llegar a mi corazón."
      };
    case "audio":
      return {
        type: "audio",
        mode: "song",
        audioBase64: "",
        transcript: "",
        songTitle: "Nuestra Canción",
        songUrl: "https://open.spotify.com/",
        note: "Escúchala cerrando los ojos y pensando en nosotros."
      };
    case "timeline":
      return {
        type: "timeline",
        items: [
          {
            date: "El comienzo",
            title: "Cuando todo empezó",
            note: "El día en que nuestras miradas cambiaron todo.",
            photoBase64: ""
          },
          {
            date: "Hoy",
            title: "Nuestro presente",
            note: "Cada aventura pequeña contigo se vuelve inolvidable.",
            photoBase64: ""
          }
        ]
      };
    case "vale":
      return {
        type: "vale",
        title: "Vale por una cita romántica",
        description: "Incluye cena especial, postres y abrazos ilimitados.",
        terms: "Válido cualquier día que tú elijas ✨"
      };
    case "custom":
      return {
        type: "custom",
        title: "Pide un deseo invernal",
        html: `<div class="wish-box">
  <h2>✨ Toca las 3 estrellas para pedir un deseo ✨</h2>
  <div class="stars">
    <button class="star" onclick="encender(this)">☆</button>
    <button class="star" onclick="encender(this)">☆</button>
    <button class="star" onclick="encender(this)">☆</button>
  </div>
  <p id="msg">Faltan 3 estrellas por encender</p>
</div>`,
        css: `.wish-box {
  text-align: center;
  padding: 28px 16px;
  border-radius: 16px;
  border: 1px solid rgba(230,194,122,0.4);
  background: radial-gradient(circle at top, #1A2B59, #0B132B);
}
h2 { color: #E6C27A; font-family: Georgia, serif; font-size: 1.35rem; }
.stars { display: flex; justify-content: center; gap: 18px; margin: 26px 0; }
.star {
  width: 64px; height: 64px; border-radius: 50%;
  border: 1px solid #E6C27A; background: rgba(230,194,122,0.12);
  color: #E6C27A; font-size: 2rem; cursor: pointer; transition: 0.25s;
}
.star.on { background: #E6C27A; color: #141E30; transform: scale(1.12); }
#msg { color: #FAF6EE; font-size: 0.92rem; }`,
        js: `let count = 0;
function encender(btn) {
  if (btn.classList.contains('on')) return;
  btn.classList.add('on');
  btn.textContent = '★';
  count++;
  const msg = document.getElementById('msg');
  if (count >= 3) {
    msg.textContent = '¡Deseos enviados al cielo! Ya puedes continuar ✨';
    window.parent.postMessage('scene-complete', '*');
  } else {
    msg.textContent = 'Faltan ' + (3 - count) + ' estrellas por encender';
  }
}`
      };
    default:
      return { type: "carta", heading: "", body: "", signature: "", photoBase64: "", buttonText: "" };
  }
}

// =========================================================
// Carga y Guardado en Firestore
// =========================================================
async function loadAdminData() {
  try {
    const cfgSnap = await getDoc(doc(db, "config", "general"));
    if (cfgSnap.exists()) {
      adminState.config = { ...DEFAULT_CONFIG, ...cfgSnap.data() };
    }
  } catch (err) {
    showAdminToast("Error al leer config/general: " + err.message, true);
  }

  populateConfigForm();

  try {
    const diasSnap = await getDocs(collection(db, "dias"));
    const map = {};
    diasSnap.forEach((d) => {
      const data = d.data();
      const dayNum = Number(data?.day) || Number(d.id.replace("dia_", ""));
      if (dayNum >= 1 && dayNum <= 31) {
        map[dayNum] = {
          day: dayNum,
          status: data?.status || "draft",
          themeTitle: data?.themeTitle || "",
          scenes: Array.isArray(data?.scenes) ? data.scenes : []
        };
      }
    });
    adminState.daysMap = map;
  } catch (err) {
    showAdminToast("Error al leer colección dias: " + err.message, true);
  }

  renderDaysOverview();
  selectDayForEditing(adminState.selectedDay);
}

function populateConfigForm() {
  document.getElementById("cfgTitle").value = adminState.config.title || "";
  document.getElementById("cfgSubtitle").value = adminState.config.subtitle || "";
  document.getElementById("cfgWhatsapp").value = adminState.config.whatsapp || "";
  document.getElementById("cfgYear").value = adminState.config.year || 2026;
}

async function saveConfigToFirebase(e) {
  e.preventDefault();
  const btn = document.getElementById("saveConfigBtn");
  btn.disabled = true;
  try {
    const payload = {
      title: document.getElementById("cfgTitle").value.trim() || DEFAULT_CONFIG.title,
      subtitle: document.getElementById("cfgSubtitle").value.trim() || DEFAULT_CONFIG.subtitle,
      whatsapp: document.getElementById("cfgWhatsapp").value.replace(/\D/g, "") || DEFAULT_CONFIG.whatsapp,
      year: Number(document.getElementById("cfgYear").value) || 2026
    };
    await setDoc(doc(db, "config", "general"), payload);
    adminState.config = payload;
    showAdminToast("Configuración guardada en Firebase ✨");
  } catch (err) {
    showAdminToast("Error guardando configuración: " + err.message, true);
  } finally {
    btn.disabled = false;
  }
}

async function saveCurrentDayToFirebase() {
  const day = adminState.selectedDay;
  const payload = deepClone(adminState.draftDay);
  payload.day = day;

  const bytes = estimateBytes(payload);
  if (bytes > 1000 * 1024) {
    showAdminToast("Este día supera 1 MB. Reduce el tamaño o número de imágenes/audio antes de guardar.", true);
    return;
  }

  const btn = document.getElementById("saveDayBtn");
  btn.disabled = true;
  try {
    await setDoc(doc(db, "dias", `dia_${day}`), payload);
    adminState.daysMap[day] = deepClone(payload);
    renderDaysOverview();
    showAdminToast(`Día ${day} guardado correctamente en Firebase ✨`);
  } catch (err) {
    showAdminToast(`Error al guardar el Día ${day}: ${err.message}`, true);
  } finally {
    btn.disabled = false;
  }
}

// =========================================================
// Vista General de los 31 Días & Duplicación
// =========================================================
function renderDaysOverview() {
  const grid = document.getElementById("adminDaysGrid");
  const stats = document.getElementById("overviewStats");
  if (!grid) return;
  grid.innerHTML = "";

  let publishedCount = 0;
  let draftCount = 0;

  for (let day = 1; day <= 31; day++) {
    const d = adminState.daysMap[day];
    const sceneCount = d && Array.isArray(d.scenes) ? d.scenes.length : 0;
    let badgeClass = "badge-empty";
    let badgeText = "Vacío";

    if (d && sceneCount > 0) {
      if (d.status === "published") {
        badgeClass = "badge-published";
        badgeText = "Publicado";
        publishedCount += 1;
      } else {
        badgeClass = "badge-draft";
        badgeText = "Borrador";
        draftCount += 1;
      }
    } else if (d && d.status === "published") {
      badgeClass = "badge-draft";
      badgeText = "Sin escenas";
    }

    const tile = createEl("div", `admin-day-tile${adminState.selectedDay === day ? " is-selected" : ""}`);
    tile.setAttribute("role", "button");
    tile.setAttribute("tabindex", "0");

    const top = createEl("div", "tile-top");
    top.append(
      createEl("span", "tile-num", String(day)),
      createEl("span", `status-badge ${badgeClass}`, badgeText)
    );

    const title = createEl("div", "tile-title", d?.themeTitle || "Sin título");
    const count = createEl("div", "tile-scenes-count", `${sceneCount} ${sceneCount === 1 ? "escena" : "escenas"}`);

    const dupBtn = createEl("button", "tile-dup-btn", "Duplicar");
    dupBtn.type = "button";
    dupBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openDuplicateModal(day);
    });

    tile.append(top, title, count, dupBtn);
    tile.addEventListener("click", () => selectDayForEditing(day));
    tile.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectDayForEditing(day);
      }
    });
    grid.appendChild(tile);
  }

  if (stats) {
    stats.textContent = `${publishedCount} publicados • ${draftCount} borradores`;
  }
}

let duplicateSourceDay = 1;

function openDuplicateModal(sourceDay) {
  duplicateSourceDay = sourceDay;
  const select = document.getElementById("duplicateTargetDay");
  const desc = document.getElementById("duplicateModalDesc");
  if (desc) {
    desc.textContent = `Copiando el contenido del Día ${sourceDay}. Elige el día destino:`;
  }
  if (select) {
    select.innerHTML = "";
    for (let d = 1; d <= 31; d++) {
      if (d === sourceDay) continue;
      const opt = createEl("option", "", `Día ${d}`);
      opt.value = String(d);
      select.appendChild(opt);
    }
  }
  document.getElementById("duplicateModal")?.classList.remove("hidden");
}

async function confirmDuplicateDay() {
  const targetDay = Number(document.getElementById("duplicateTargetDay").value);
  if (!targetDay) return;

  const sourceData = adminState.selectedDay === duplicateSourceDay
    ? deepClone(adminState.draftDay)
    : deepClone(adminState.daysMap[duplicateSourceDay] || createEmptyDay(duplicateSourceDay));

  sourceData.day = targetDay;
  try {
    await setDoc(doc(db, "dias", `dia_${targetDay}`), sourceData);
    adminState.daysMap[targetDay] = sourceData;
    document.getElementById("duplicateModal")?.classList.add("hidden");
    renderDaysOverview();
    selectDayForEditing(targetDay);
    showAdminToast(`Día ${duplicateSourceDay} duplicado al Día ${targetDay} ✨`);
  } catch (err) {
    showAdminToast("No se pudo duplicar: " + err.message, true);
  }
}

// =========================================================
// Editor del Día Seleccionado
// =========================================================
function stopActiveRecorder() {
  if (adminState.activeRecorder) {
    try {
      adminState.activeRecorder.stop();
    } catch {
      // ignorar si ya detuvo
    }
    adminState.activeRecorder = null;
  }
}

function selectDayForEditing(day) {
  stopActiveRecorder();
  adminState.selectedDay = day;
  const existing = adminState.daysMap[day];
  adminState.draftDay = existing ? deepClone(existing) : createEmptyDay(day);

  document.getElementById("editorDayBadge").textContent = `Día ${day}`;
  document.getElementById("dayThemeTitle").value = adminState.draftDay.themeTitle || "";
  document.getElementById("dayStatusSelect").value = adminState.draftDay.status || "draft";

  renderDaysOverview();
  renderScenesEditor();
  updatePayloadSizeMeter();
}

function createField(labelText, inputEl) {
  const wrap = createEl("div", "field-group");
  const label = createEl("label", "", labelText);
  wrap.append(label, inputEl);
  return wrap;
}

function createImageField(labelText, currentValue, onChange) {
  const wrap = createEl("div", "field-group");
  wrap.appendChild(createEl("label", "", labelText));

  const box = createEl("div", "image-upload-box");
  const controls = createEl("div", "image-upload-controls");

  const fileInput = createEl("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";

  const previewRow = createEl("div", `image-preview-row${currentValue ? "" : " hidden"}`);
  const thumb = createEl("img", "image-thumb");
  if (currentValue) thumb.src = currentValue;

  const info = createEl("span", "image-meta-info", currentValue ? `${Math.round(currentValue.length / 1024)} KB` : "");
  const removeBtn = createEl("button", "btn-danger-sm", "Quitar imagen");
  removeBtn.type = "button";

  removeBtn.addEventListener("click", () => {
    fileInput.value = "";
    thumb.src = "";
    info.textContent = "";
    previewRow.classList.add("hidden");
    onChange("");
    updatePayloadSizeMeter();
  });

  fileInput.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      info.textContent = "Comprimiendo...";
      previewRow.classList.remove("hidden");
      const base64 = await compressImageToBase64(file);
      thumb.src = base64;
      info.textContent = `Comprimida: ${Math.round(base64.length / 1024)} KB`;
      onChange(base64);
      updatePayloadSizeMeter();
    } catch (err) {
      showAdminToast("Error al comprimir la imagen: " + err.message, true);
      previewRow.classList.add("hidden");
    }
  });

  previewRow.append(thumb, info, removeBtn);
  controls.appendChild(fileInput);
  box.append(controls, previewRow);
  wrap.appendChild(box);
  return wrap;
}

function renderScenesEditor() {
  const list = document.getElementById("scenesList");
  if (!list) return;
  list.innerHTML = "";

  const scenes = adminState.draftDay.scenes;
  if (!scenes.length) {
    list.appendChild(createEl("div", "empty-scenes-hint", "Este día aún no tiene escenas. Elige un módulo abajo y pulsa '+ Agregar Escena'."));
    updatePayloadSizeMeter();
    return;
  }

  scenes.forEach((scene, idx) => {
    const card = createEl("article", "scene-card");

    const head = createEl("div", "scene-card-head");
    const titleBox = createEl("div", "scene-card-title");
    titleBox.append(
      createEl("span", "scene-order-pill", `#${idx + 1}`),
      createEl("span", "", SCENE_LABELS[scene.type] || scene.type)
    );

    const actions = createEl("div", "scene-card-actions");
    const upBtn = createEl("button", "btn-icon-sm", "↑");
    upBtn.type = "button";
    upBtn.title = "Subir";
    upBtn.disabled = idx === 0;
    upBtn.addEventListener("click", () => {
      [scenes[idx - 1], scenes[idx]] = [scenes[idx], scenes[idx - 1]];
      renderScenesEditor();
    });

    const downBtn = createEl("button", "btn-icon-sm", "↓");
    downBtn.type = "button";
    downBtn.title = "Bajar";
    downBtn.disabled = idx === scenes.length - 1;
    downBtn.addEventListener("click", () => {
      [scenes[idx], scenes[idx + 1]] = [scenes[idx + 1], scenes[idx]];
      renderScenesEditor();
    });

    const delBtn = createEl("button", "btn-danger-sm", "Eliminar");
    delBtn.type = "button";
    delBtn.addEventListener("click", () => {
      scenes.splice(idx, 1);
      renderScenesEditor();
    });

    actions.append(upBtn, downBtn, delBtn);
    head.append(titleBox, actions);

    const body = createEl("div", "scene-card-body");
    populateSceneForm(body, scene);

    card.append(head, body);
    list.appendChild(card);
  });

  updatePayloadSizeMeter();
}

function populateSceneForm(body, scene) {
  const bindText = (prop, placeholder = "", isTextarea = false, isCode = false) => {
    const el = createEl(isTextarea ? "textarea" : "input", isCode ? "code-input" : "");
    if (!isTextarea) el.type = "text";
    el.placeholder = placeholder;
    el.value = scene[prop] || "";
    el.addEventListener("input", () => {
      scene[prop] = el.value;
      updatePayloadSizeMeter();
    });
    return el;
  };

  if (scene.type === "carta") {
    body.append(
      createField("Encabezado de la carta", bindText("heading", "Mi amor...")),
      createField("Cuerpo del mensaje", bindText("body", "Escribe tu carta romántica...", true)),
      createField("Firma", bindText("signature", "Tuyo por siempre ♥")),
      createImageField("Foto Polaroid opcional (< 200 KB)", scene.photoBase64, (val) => { scene.photoBase64 = val; }),
      createField("Texto del botón al continuar", bindText("buttonText", "Continuar sorpresa →"))
    );
    return;
  }

  if (scene.type === "raspa") {
    body.append(
      createField("Instrucción", bindText("instruction", "Raspa el dorado con tu dedo...")),
      createField("Texto secreto oculto", bindText("secretText", "¡Vale por un abrazo infinito!")),
      createImageField("Imagen oculta opcional (< 200 KB)", scene.photoBase64, (val) => { scene.photoBase64 = val; }),
      createField("Mensaje al revelar (>= 55%)", bindText("revealMessage", "¡Lo lograste! ✨"))
    );
    return;
  }

  if (scene.type === "revelado") {
    body.append(
      createImageField("Fotografía a revelar en cuarto oscuro", scene.photoBase64, (val) => { scene.photoBase64 = val; }),
      createField("Etiqueta de fecha", bindText("dateLabel", "14 de Febrero")),
      createField("Descripción / Pie de foto", bindText("caption", "Un momento mágico juntos"))
    );
    return;
  }

  if (scene.type === "puzzle") {
    const sizeSelect = createEl("select");
    const opt3 = createEl("option", "", "3 × 3 (9 piezas)");
    opt3.value = "3";
    const opt4 = createEl("option", "", "4 × 4 (16 piezas)");
    opt4.value = "4";
    sizeSelect.append(opt3, opt4);
    sizeSelect.value = String(Number(scene.gridSize) === 4 ? 4 : 3);
    sizeSelect.addEventListener("change", () => {
      scene.gridSize = Number(sizeSelect.value);
    });

    body.append(
      createImageField("Fotografía para el rompecabezas", scene.photoBase64, (val) => { scene.photoBase64 = val; }),
      createField("Tamaño de cuadrícula", sizeSelect),
      createField("Mensaje al completar", bindText("winMessage", "¡Armaste nuestro recuerdo!"))
    );
    return;
  }

  if (scene.type === "memoria") {
    if (!Array.isArray(scene.pairs)) scene.pairs = [];
    const pairsWrap = createEl("div", "subitems-wrap");

    const redrawPairs = () => {
      pairsWrap.innerHTML = "";
      scene.pairs.forEach((pair, pIdx) => {
        const sub = createEl("div", "subitem-card");
        const subHead = createEl("div", "subitem-head");
        subHead.appendChild(createEl("span", "", `Pareja ${pIdx + 1}`));
        const rmBtn = createEl("button", "btn-danger-sm", "Quitar");
        rmBtn.type = "button";
        rmBtn.addEventListener("click", () => {
          scene.pairs.splice(pIdx, 1);
          redrawPairs();
          updatePayloadSizeMeter();
        });
        subHead.appendChild(rmBtn);
        sub.appendChild(subHead);

        const toggleLabel = createEl("label");
        toggleLabel.style.display = "flex";
        toggleLabel.style.alignItems = "center";
        toggleLabel.style.gap = "8px";
        toggleLabel.style.fontSize = "0.78rem";
        const chk = createEl("input");
        chk.type = "checkbox";
        chk.style.width = "auto";
        chk.checked = Boolean(pair.isImage);
        chk.addEventListener("change", () => {
          pair.isImage = chk.checked;
          pair.contentA = "";
          pair.contentB = "";
          redrawPairs();
          updatePayloadSizeMeter();
        });
        toggleLabel.append(chk, document.createTextNode("Usar imágenes en esta pareja"));
        sub.appendChild(toggleLabel);

        if (pair.isImage) {
          sub.append(
            createImageField("Imagen A", pair.contentA, (val) => { pair.contentA = val; }),
            createImageField("Imagen B (opcional, si se deja vacía repite Imagen A)", pair.contentB, (val) => { pair.contentB = val; })
          );
        } else {
          const row2 = createEl("div", "form-row-2");
          const inA = createEl("input");
          inA.type = "text";
          inA.placeholder = "Carta A (ej: Primer beso)";
          inA.value = pair.contentA || "";
          inA.addEventListener("input", () => { pair.contentA = inA.value; updatePayloadSizeMeter(); });

          const inB = createEl("input");
          inB.type = "text";
          inB.placeholder = "Carta B (ej: Bajo la lluvia)";
          inB.value = pair.contentB || "";
          inB.addEventListener("input", () => { pair.contentB = inB.value; updatePayloadSizeMeter(); });

          row2.append(createField("Texto A", inA), createField("Texto B", inB));
          sub.appendChild(row2);
        }
        pairsWrap.appendChild(sub);
      });

      const addPairBtn = createEl("button", "btn-outline-gold", "+ Agregar par");
      addPairBtn.type = "button";
      addPairBtn.addEventListener("click", () => {
        scene.pairs.push({ contentA: "", contentB: "", isImage: false });
        redrawPairs();
        updatePayloadSizeMeter();
      });
      pairsWrap.appendChild(addPairBtn);
    };

    redrawPairs();
    body.append(pairsWrap, createField("Mensaje al ganar", bindText("winMessage", "¡Excelente memoria!")));
    return;
  }

  if (scene.type === "candado") {
    const modeSelect = createEl("select");
    const optTrivia = createEl("option", "", "Trivia (Opciones clicables)");
    optTrivia.value = "trivia";
    const optPin = createEl("option", "", "Candado numérico (PIN 4 dígitos)");
    optPin.value = "pin";
    modeSelect.append(optTrivia, optPin);
    modeSelect.value = scene.mode === "pin" ? "pin" : "trivia";

    const dynamicBox = createEl("div", "scene-card-body");
    dynamicBox.style.padding = "0";

    const renderModeFields = () => {
      dynamicBox.innerHTML = "";
      if (scene.mode === "pin") {
        scene.answer = String(scene.answer || "").replace(/\D/g, "").slice(0, 4);
        const pinIn = createEl("input");
        pinIn.type = "text";
        pinIn.maxLength = 4;
        pinIn.placeholder = "Ej: 1402";
        pinIn.value = scene.answer;
        pinIn.addEventListener("input", () => {
          scene.answer = pinIn.value.replace(/\D/g, "").slice(0, 4);
          pinIn.value = scene.answer;
        });
        dynamicBox.appendChild(createField("PIN de 4 dígitos", pinIn));
      } else {
        const optsArea = createEl("textarea");
        optsArea.placeholder = "Una opción por línea...";
        optsArea.value = Array.isArray(scene.options) ? scene.options.join("\n") : (scene.options || "");
        optsArea.addEventListener("input", () => {
          scene.options = optsArea.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
        });
        dynamicBox.append(
          createField("Opciones (una por línea)", optsArea),
          createField("Respuesta correcta exacta", bindText("answer", "Debe coincidir con una opción"))
        );
      }
    };

    modeSelect.addEventListener("change", () => {
      scene.mode = modeSelect.value;
      renderModeFields();
    });

    renderModeFields();
    body.append(
      createField("Modo de candado", modeSelect),
      createField("Pregunta o acertijo", bindText("question", "¿Cuál es nuestra fecha especial?")),
      dynamicBox,
      createField("Pista 1 (opcional)", bindText("hint1", "Primera ayuda...")),
      createField("Pista 2 (opcional)", bindText("hint2", "Segunda ayuda...")),
      createField("Mensaje al desbloquear", bindText("winMessage", "¡Candado abierto! 🔓"))
    );
    return;
  }

  if (scene.type === "audio") {
    const modeSelect = createEl("select");
    const optVoice = createEl("option", "", "Nota de voz (Grabar o subir audio)");
    optVoice.value = "voice";
    const optSong = createEl("option", "", "Canción (Enlace Spotify / YouTube)");
    optSong.value = "song";
    modeSelect.append(optVoice, optSong);
    modeSelect.value = scene.mode === "voice" ? "voice" : "song";

    const dynamicBox = createEl("div", "scene-card-body");
    dynamicBox.style.padding = "0";

    const renderAudioMode = () => {
      stopActiveRecorder();
      dynamicBox.innerHTML = "";
      if (scene.mode === "voice") {
        const recBox = createEl("div", "voice-recorder-box");
        const recControls = createEl("div", "recorder-controls");
        const recBtn = createEl("button", "btn-accent-champagne", "🎙️ Grabar nota de voz");
        recBtn.type = "button";
        const timerEl = createEl("span", "rec-timer hidden", "00:00 / 00:40");
        const uploadInput = createEl("input");
        uploadInput.type = "file";
        uploadInput.accept = "audio/*,.mp3,.m4a,.ogg";

        const audioErrorEl = createEl("p", "form-error hidden");
        audioErrorEl.setAttribute("role", "alert");

        const audioSizeInfo = createEl(
          "span",
          `image-meta-info${scene.audioBase64 ? "" : " hidden"}`,
          scene.audioBase64 ? `Audio guardado (~${Math.round(scene.audioBase64.length / 1024)} KB en Base64)` : ""
        );

        const audioPreview = createEl("audio", `audio-preview-el${scene.audioBase64 ? "" : " hidden"}`);
        audioPreview.controls = true;
        if (scene.audioBase64) audioPreview.src = scene.audioBase64;

        const clearAudioBtn = createEl("button", `btn-danger-sm${scene.audioBase64 ? "" : " hidden"}`, "Quitar audio");
        clearAudioBtn.type = "button";
        clearAudioBtn.addEventListener("click", () => {
          scene.audioBase64 = "";
          uploadInput.value = "";
          audioPreview.src = "";
          audioPreview.classList.add("hidden");
          audioSizeInfo.textContent = "";
          audioSizeInfo.classList.add("hidden");
          audioErrorEl.classList.add("hidden");
          clearAudioBtn.classList.add("hidden");
          updatePayloadSizeMeter();
        });

        let mediaRecorder = null;
        let streamRef = null;
        let recInterval = null;
        let seconds = 0;

        const finishRec = () => {
          clearInterval(recInterval);
          timerEl.classList.add("hidden");
          recBtn.textContent = "🎙️ Grabar nota de voz";
          if (streamRef) {
            streamRef.getTracks().forEach((t) => t.stop());
            streamRef = null;
          }
          adminState.activeRecorder = null;
        };

        recBtn.addEventListener("click", async () => {
          if (mediaRecorder && mediaRecorder.state === "recording") {
            mediaRecorder.stop();
            return;
          }
          if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
            showAdminToast("Tu navegador no soporta grabación de voz directa. Puedes subir un archivo de audio corto.", true);
            return;
          }
          try {
            streamRef = await navigator.mediaDevices.getUserMedia({ audio: true });
            const options = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
              ? { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 24000 }
              : { audioBitsPerSecond: 24000 };
            mediaRecorder = new MediaRecorder(streamRef, options);
            adminState.activeRecorder = mediaRecorder;
            const chunks = [];

            mediaRecorder.ondataavailable = (ev) => {
              if (ev.data.size > 0) chunks.push(ev.data);
            };
            mediaRecorder.onstop = () => {
              const blob = new Blob(chunks, { type: mediaRecorder.mimeType || "audio/webm" });
              if (blob.size >= MAX_AUDIO_BYTES) {
                const msg = `La grabación (${Math.round(blob.size / 1024)} KB) supera el límite de 600 KB para proteger el máximo de 1 MB de Firestore.`;
                audioErrorEl.textContent = msg;
                audioErrorEl.classList.remove("hidden");
                showAdminToast(msg, true);
                finishRec();
                return;
              }
              audioErrorEl.classList.add("hidden");
              const reader = new FileReader();
              reader.onloadend = () => {
                scene.audioBase64 = String(reader.result || "");
                audioPreview.src = scene.audioBase64;
                audioPreview.classList.remove("hidden");
                audioSizeInfo.textContent = `Audio listo: ${Math.round(blob.size / 1024)} KB (Base64: ${Math.round(scene.audioBase64.length / 1024)} KB)`;
                audioSizeInfo.classList.remove("hidden");
                clearAudioBtn.classList.remove("hidden");
                updatePayloadSizeMeter();
              };
              reader.readAsDataURL(blob);
              finishRec();
            };

            seconds = 0;
            timerEl.textContent = `00:00 / 00:${MAX_RECORD_SECONDS}`;
            timerEl.classList.remove("hidden");
            recBtn.textContent = "⏹ Detener grabación";
            mediaRecorder.start();

            recInterval = setInterval(() => {
              seconds += 1;
              timerEl.textContent = `00:${String(seconds).padStart(2, "0")} / 00:${MAX_RECORD_SECONDS}`;
              if (seconds >= MAX_RECORD_SECONDS && mediaRecorder.state === "recording") {
                mediaRecorder.stop();
              }
            }, 1000);
          } catch (err) {
            showAdminToast("Permiso de micrófono denegado o no disponible: " + err.message, true);
            finishRec();
          }
        });

        uploadInput.addEventListener("change", (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          audioErrorEl.classList.add("hidden");

          const isAudioMime = file.type && file.type.startsWith("audio/");
          const isAllowedExt = /\.(mp3|m4a|ogg|wav|webm|aac)$/i.test(file.name);
          if (!isAudioMime && !isAllowedExt) {
            const msg = "Formato no compatible. Sube un archivo de audio (.mp3, .m4a u .ogg).";
            audioErrorEl.textContent = msg;
            audioErrorEl.classList.remove("hidden");
            showAdminToast(msg, true);
            uploadInput.value = "";
            return;
          }

          if (file.size >= MAX_AUDIO_BYTES) {
            const fileKb = Math.ceil(file.size / 1024);
            const msg = `El archivo "${file.name}" pesa ${fileKb} KB y supera el límite de 600 KB. Usa un audio más corto o comprimido para proteger el límite de 1 MB de Firestore.`;
            audioErrorEl.textContent = msg;
            audioErrorEl.classList.remove("hidden");
            showAdminToast(msg, true);
            uploadInput.value = "";
            return;
          }

          const reader = new FileReader();
          reader.onloadend = () => {
            scene.audioBase64 = String(reader.result || "");
            audioPreview.src = scene.audioBase64;
            audioPreview.classList.remove("hidden");
            audioSizeInfo.textContent = `Archivo cargado: ${Math.ceil(file.size / 1024)} KB (Base64: ${Math.round(scene.audioBase64.length / 1024)} KB)`;
            audioSizeInfo.classList.remove("hidden");
            clearAudioBtn.classList.remove("hidden");
            updatePayloadSizeMeter();
          };
          reader.readAsDataURL(file);
        });

        recControls.append(recBtn, timerEl);
        recBox.append(
          recControls,
          createField("O subir archivo de audio (.mp3, .m4a, .ogg • menos de 600 KB)", uploadInput),
          audioErrorEl,
          audioPreview,
          audioSizeInfo,
          clearAudioBtn
        );

        dynamicBox.append(
          recBox,
          createField("Nota introductoria", bindText("note", "Escucha este mensajito...")),
          createField("Transcripción del audio", bindText("transcript", "Texto del audio por si no puede escucharlo...", true))
        );
      } else {
        dynamicBox.append(
          createField("Título de la canción", bindText("songTitle", "Ej: Perfect - Ed Sheeran")),
          createField("Enlace (Spotify / YouTube)", bindText("songUrl", "https://open.spotify.com/...")),
          createField("Dedicatoria / Nota", bindText("note", "Cada vez que suena me acuerdo de ti..."))
        );
      }
    };

    modeSelect.addEventListener("change", () => {
      scene.mode = modeSelect.value;
      renderAudioMode();
    });
    renderAudioMode();
    body.append(createField("Tipo de audio", modeSelect), dynamicBox);
    return;
  }

  if (scene.type === "timeline") {
    if (!Array.isArray(scene.items)) scene.items = [];
    const itemsWrap = createEl("div", "subitems-wrap");

    const redrawItems = () => {
      itemsWrap.innerHTML = "";
      scene.items.forEach((item, iIdx) => {
        const sub = createEl("div", "subitem-card");
        const head = createEl("div", "subitem-head");
        head.appendChild(createEl("span", "", `Tarjeta ${iIdx + 1}`));

        const btns = createEl("div", "scene-card-actions");
        const rm = createEl("button", "btn-danger-sm", "Quitar");
        rm.type = "button";
        rm.addEventListener("click", () => {
          scene.items.splice(iIdx, 1);
          redrawItems();
          updatePayloadSizeMeter();
        });
        btns.appendChild(rm);
        head.appendChild(btns);

        const dateIn = createEl("input");
        dateIn.type = "text";
        dateIn.placeholder = "Fecha (ej: Julio 2025)";
        dateIn.value = item.date || "";
        dateIn.addEventListener("input", () => { item.date = dateIn.value; });

        const titleIn = createEl("input");
        titleIn.type = "text";
        titleIn.placeholder = "Título del momento";
        titleIn.value = item.title || "";
        titleIn.addEventListener("input", () => { item.title = titleIn.value; });

        const noteIn = createEl("textarea");
        noteIn.placeholder = "Describe ese recuerdo...";
        noteIn.value = item.note || "";
        noteIn.addEventListener("input", () => { item.note = noteIn.value; });

        sub.append(
          head,
          createField("Fecha", dateIn),
          createField("Título", titleIn),
          createField("Nota", noteIn),
          createImageField("Foto Polaroid (< 200 KB)", item.photoBase64, (val) => { item.photoBase64 = val; })
        );
        itemsWrap.appendChild(sub);
      });

      const addItemBtn = createEl("button", "btn-outline-gold", "+ Agregar hito cronológico");
      addItemBtn.type = "button";
      addItemBtn.addEventListener("click", () => {
        scene.items.push({ date: "", title: "", note: "", photoBase64: "" });
        redrawItems();
        updatePayloadSizeMeter();
      });
      itemsWrap.appendChild(addItemBtn);
    };

    redrawItems();
    body.appendChild(itemsWrap);
    return;
  }

  if (scene.type === "vale") {
    body.append(
      createField("Título del vale", bindText("title", "Vale por una cena romántica")),
      createField("Descripción", bindText("description", "Tú eliges el lugar y la hora...", true)),
      createField("Términos / Condiciones", bindText("terms", "Sin fecha de vencimiento ♥"))
    );
    return;
  }

  if (scene.type === "custom") {
    const infoTip = createEl("p", "panel-subtitle", "Tu código JS debe llamar a window.parent.postMessage('scene-complete', '*') para habilitar el botón de continuar.");
    body.append(
      infoTip,
      createField("Título de la escena", bindText("title", "Sorpresa interactiva")),
      createField("HTML", bindText("html", "<div>...</div>", true, true)),
      createField("CSS", bindText("css", "body { ... }", true, true)),
      createField("JavaScript", bindText("js", "window.parent.postMessage('scene-complete', '*');", true, true))
    );
  }
}

// =========================================================
// Vista Previa Móvil (375x740px)
// =========================================================
function openMobilePreview() {
  const payload = {
    dayData: deepClone(adminState.draftDay),
    config: deepClone(adminState.config)
  };
  payload.dayData.day = adminState.selectedDay;

  try {
    localStorage.setItem(PREVIEW_PAYLOAD_KEY, JSON.stringify(payload));
  } catch (err) {
    console.warn("No se pudo guardar payload en localStorage:", err);
  }

  const iframe = document.getElementById("previewPhoneIframe");
  const modal = document.getElementById("mobilePreviewModal");
  document.getElementById("previewModalTitle").textContent = `Vista Previa Móvil • Día ${adminState.selectedDay} (375×740)`;
  modal?.classList.remove("hidden");

  iframe.src = `./index.html?preview=1&embed=1&day=${adminState.selectedDay}&t=${Date.now()}`;
}

function closeMobilePreview() {
  const modal = document.getElementById("mobilePreviewModal");
  const iframe = document.getElementById("previewPhoneIframe");
  modal?.classList.add("hidden");
  if (iframe) iframe.src = "about:blank";
}

// =========================================================
// Cargar Sorpresas de Ejemplo (Días 1 al 9)
// =========================================================
function buildSampleDays1To9() {
  const imgNight = createSampleSceneImage("1 de Diciembre", "El inicio de nuestra magia", "#E6C27A", "#192C5B");
  const imgCoffee = createSampleSceneImage("Café & Risas", "Nuestras tardes favoritas", "#F4D69A", "#253059");
  const imgMoon = createSampleSceneImage("Bajo la Luna", "Tú y yo en silencio", "#E6C27A", "#121E42");
  const imgWinter = createSampleSceneImage("Noche Invernal", "Cada pieza encaja contigo", "#F7E5B7", "#1C315E");
  const imgFirstDate = createSampleSceneImage("Primer Capítulo", "Donde comenzó todo", "#E6C27A", "#1C2952");
  const imgTravel = createSampleSceneImage("Aventura Juntos", "Kilómetros de abrazos", "#F3D399", "#172A4D");

  return {
    1: {
      day: 1,
      status: "published",
      themeTitle: "Comienza nuestra cuenta",
      scenes: [
        {
          type: "carta",
          heading: "Bienvenida a nuestros 31 días",
          body: "Hoy empieza diciembre, y quise crear este pequeño refugio nocturno solo para ti.\n\nCada día hasta fin de año se abrirá una nueva sorpresa pensada con todo mi corazón.",
          signature: "Siempre tuyo ♥",
          photoBase64: imgNight,
          buttonText: "Ver tu primer regalo →"
        },
        {
          type: "vale",
          title: "Vale por una noche de abrazos y película",
          description: "Incluye mantita, chocolate caliente y tu película favorita sin discusiones.",
          terms: "Canjeable esta misma semana ✨"
        }
      ]
    },
    2: {
      day: 2,
      status: "published",
      themeTitle: "Tarjeta dorada secreta",
      scenes: [
        {
          type: "raspa",
          instruction: "Raspa el brillo champagne para descubrir nuestro plan secreto",
          secretText: "Tarde de café y postres juntos ☕🍰",
          photoBase64: imgCoffee,
          revealMessage: "¡Guardemos un espacio esta tarde para reír sin mirar el reloj!"
        }
      ]
    },
    3: {
      day: 3,
      status: "published",
      themeTitle: "Acertijo de nuestro cariño",
      scenes: [
        {
          type: "candado",
          mode: "trivia",
          question: "¿Cuál es mi lugar favorito en todo el mundo?",
          answer: "Donde estés tú conmigo",
          options: [
            "Una playa lejana",
            "Donde estés tú conmigo",
            "Cualquier cafetería del centro"
          ],
          hint1: "No aparece en ningún mapa geográfico.",
          hint2: "Es exactamente a tu lado.",
          winMessage: "¡Exacto! Mi hogar siempre eres tú."
        },
        {
          type: "carta",
          heading: "Un recordatorio diario",
          body: "No importa lo ocupado que esté el mundo afuera: cuando te abrazo, todo vuelve a su lugar.",
          signature: "Con todo mi cariño ♥",
          photoBase64: "",
          buttonText: "Continuar →"
        }
      ]
    },
    4: {
      day: 4,
      status: "published",
      themeTitle: "Cuarto oscuro & melodía",
      scenes: [
        {
          type: "revelado",
          photoBase64: imgMoon,
          dateLabel: "Noche de Estrellas",
          caption: "Bajo el mismo cielo siempre"
        },
        {
          type: "audio",
          mode: "song",
          audioBase64: "",
          transcript: "",
          songTitle: "La canción que me recuerda a tu sonrisa",
          songUrl: "https://open.spotify.com/",
          note: "Dale play y recuerda lo mucho que significas para mí."
        }
      ]
    },
    5: {
      day: 5,
      status: "published",
      themeTitle: "Parejas del corazón",
      scenes: [
        {
          type: "memoria",
          pairs: [
            { contentA: "Tu sonrisa", contentB: "Mi paz", isImage: false },
            { contentA: "Café caliente", contentB: "Mañana contigo", isImage: false },
            { contentA: "Estrella polar", contentB: "Nuestro rumbo", isImage: false },
            { contentA: "Manos unidas", contentB: "Invierno cálido", isImage: false }
          ],
          winMessage: "¡Encontraste cada detalle que nos une!"
        },
        {
          type: "vale",
          title: "Vale por un desayuno en la cama",
          description: "Café recién hecho, algo dulce y cero alarmas temprano.",
          terms: "Canjeable el domingo que tú elijas ☀️"
        }
      ]
    },
    6: {
      day: 6,
      status: "published",
      themeTitle: "Piezas de nosotros",
      scenes: [
        {
          type: "puzzle",
          photoBase64: imgWinter,
          gridSize: 3,
          winMessage: "¡Como en la vida real, cada pieza encaja perfecta contigo!"
        }
      ]
    },
    7: {
      day: 7,
      status: "published",
      themeTitle: "Nuestra historia en postales",
      scenes: [
        {
          type: "timeline",
          items: [
            {
              date: "Capítulo 1",
              title: "El primer encuentro",
              note: "Todavía recuerdo lo rápido que me latió el corazón.",
              photoBase64: imgFirstDate
            },
            {
              date: "Capítulo 2",
              title: "Risas que no terminan",
              note: "Cuando una conversación sencilla dura horas sin darnos cuenta.",
              photoBase64: imgTravel
            },
            {
              date: "Capítulo 3",
              title: "Este diciembre juntos",
              note: "Y todo lo hermoso que todavía nos falta vivir.",
              photoBase64: imgNight
            }
          ]
        }
      ]
    },
    8: {
      day: 8,
      status: "published",
      themeTitle: "La clave secreta",
      scenes: [
        {
          type: "candado",
          mode: "pin",
          question: "Ingresa la fecha de hoy en formato MMDD para abrir el candado",
          answer: "1208",
          options: [],
          hint1: "Mes 12 (diciembre)...",
          hint2: "...y el día 08.",
          winMessage: "¡Clave correcta! 1208 desbloqueado 🔓"
        },
        {
          type: "raspa",
          instruction: "Tu recompensa detrás del candado",
          secretText: "Un beso lento de buenas noches 🌙✨",
          photoBase64: "",
          revealMessage: "Cobrable hoy mismo apenas nos veamos."
        }
      ]
    },
    9: {
      day: 9,
      status: "published",
      themeTitle: "Tres deseos en el cielo",
      scenes: [
        {
          type: "custom",
          title: "Enciende nuestras 3 estrellas",
          html: createDefaultScene("custom").html,
          css: createDefaultScene("custom").css,
          js: createDefaultScene("custom").js
        },
        {
          type: "vale",
          title: "Vale por una cita bajo las estrellas",
          description: "Paseo nocturno, música suave y todos los deseos que quieras pedir.",
          terms: "Sin fecha de vencimiento ✨"
        }
      ]
    }
  };
}

async function handleLoadSamples() {
  const confirmed = await askConfirm(
    "Cargar sorpresas de ejemplo (Días 1 al 9)",
    "Esto rellenará los días 1 al 9 en Firestore con ejemplos variados y los marcará como publicados. ¿Deseas continuar?"
  );
  if (!confirmed) return;

  const btn = document.getElementById("loadSamplesBtn");
  btn.disabled = true;
  try {
    const samples = buildSampleDays1To9();
    for (let d = 1; d <= 9; d++) {
      await setDoc(doc(db, "dias", `dia_${d}`), samples[d]);
      adminState.daysMap[d] = samples[d];
    }

    const cfgSnap = await getDoc(doc(db, "config", "general"));
    if (!cfgSnap.exists()) {
      await setDoc(doc(db, "config", "general"), adminState.config);
    }

    renderDaysOverview();
    selectDayForEditing(adminState.selectedDay);
    showAdminToast("¡Días 1 al 9 cargados con éxito en Firestore! ✨");
  } catch (err) {
    showAdminToast("Error al cargar ejemplos: " + err.message, true);
  } finally {
    btn.disabled = false;
  }
}

// =========================================================
// Exportar & Importar Respaldo JSON
// =========================================================
function handleExportJson() {
  const backup = {
    version: 1,
    exportedAt: new Date().toISOString(),
    config: adminState.config,
    dias: {}
  };

  for (let d = 1; d <= 31; d++) {
    if (adminState.daysMap[d]) {
      backup.dias[`dia_${d}`] = adminState.daysMap[d];
    }
  }

  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `respaldo-31-dias-contigo-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showAdminToast("Respaldo JSON descargado ✓");
}

async function handleImportJson(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || !data.dias) {
      throw new Error("El archivo no tiene el formato de respaldo esperado.");
    }

    const keys = Object.keys(data.dias).filter((k) => /^dia_([1-9]|[12]\d|3[01])$/.test(k));
    const ok = await askConfirm(
      "Importar respaldo JSON",
      `Se restaurará la configuración y ${keys.length} días en Firestore. Esto sobrescribirá los días incluidos en el archivo. ¿Continuar?`
    );
    if (!ok) return;

    if (data.config) {
      const mergedCfg = { ...DEFAULT_CONFIG, ...data.config };
      await setDoc(doc(db, "config", "general"), mergedCfg);
      adminState.config = mergedCfg;
      populateConfigForm();
    }

    for (const k of keys) {
      const dayNum = Number(k.replace("dia_", ""));
      const dayObj = {
        day: dayNum,
        status: data.dias[k]?.status || "draft",
        themeTitle: data.dias[k]?.themeTitle || "",
        scenes: Array.isArray(data.dias[k]?.scenes) ? data.dias[k].scenes : []
      };
      await setDoc(doc(db, "dias", k), dayObj);
      adminState.daysMap[dayNum] = dayObj;
    }

    renderDaysOverview();
    selectDayForEditing(adminState.selectedDay);
    showAdminToast(`Respaldo importado correctamente (${keys.length} días) ✨`);
  } catch (err) {
    showAdminToast("Error al importar JSON: " + err.message, true);
  }
}

// =========================================================
// Autenticación y Eventos
// =========================================================
function formatAuthError(code) {
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Correo o contraseña incorrectos.";
    case "auth/too-many-requests":
      return "Demasiados intentos. Espera unos minutos e intenta de nuevo.";
    case "auth/network-request-failed":
      return "Sin conexión a internet. Verifica tu red.";
    default:
      return "No se pudo iniciar sesión. Revisa tus credenciales.";
  }
}

function setupEventListeners() {
  document.getElementById("loginForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;
    const errEl = document.getElementById("loginError");
    const submitBtn = document.getElementById("loginSubmitBtn");

    errEl.classList.add("hidden");
    submitBtn.disabled = true;
    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (err) {
      errEl.textContent = formatAuthError(err.code);
      errEl.classList.remove("hidden");
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById("logoutBtn")?.addEventListener("click", async () => {
    stopActiveRecorder();
    await signOut(auth);
  });

  document.getElementById("configForm")?.addEventListener("submit", saveConfigToFirebase);
  document.getElementById("loadSamplesBtn")?.addEventListener("click", handleLoadSamples);
  document.getElementById("exportJsonBtn")?.addEventListener("click", handleExportJson);
  document.getElementById("importJsonInput")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    handleImportJson(file);
    e.target.value = "";
  });

  document.getElementById("dayThemeTitle")?.addEventListener("input", (e) => {
    adminState.draftDay.themeTitle = e.target.value;
    updatePayloadSizeMeter();
  });

  document.getElementById("dayStatusSelect")?.addEventListener("change", (e) => {
    adminState.draftDay.status = e.target.value;
    updatePayloadSizeMeter();
  });

  document.getElementById("addSceneBtn")?.addEventListener("click", () => {
    const type = document.getElementById("newSceneType").value;
    adminState.draftDay.scenes.push(createDefaultScene(type));
    renderScenesEditor();
  });

  document.getElementById("saveDayBtn")?.addEventListener("click", saveCurrentDayToFirebase);
  document.getElementById("mobilePreviewBtn")?.addEventListener("click", openMobilePreview);
  document.getElementById("closePreviewModalBtn")?.addEventListener("click", closeMobilePreview);

  document.getElementById("cancelDuplicateBtn")?.addEventListener("click", () => {
    document.getElementById("duplicateModal")?.classList.add("hidden");
  });
  document.getElementById("confirmDuplicateBtn")?.addEventListener("click", confirmDuplicateDay);

  document.getElementById("confirmCancelBtn")?.addEventListener("click", () => closeConfirm(false));
  document.getElementById("confirmOkBtn")?.addEventListener("click", () => closeConfirm(true));

  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    if (event.data?.type === "PREVIEW_IFRAME_READY") {
      const iframe = document.getElementById("previewPhoneIframe");
      if (iframe?.contentWindow) {
        const dayData = deepClone(adminState.draftDay);
        dayData.day = adminState.selectedDay;
        iframe.contentWindow.postMessage(
          { type: "ADMIN_PREVIEW_DAY", dayData, config: deepClone(adminState.config) },
          window.location.origin
        );
      }
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeMobilePreview();
      document.getElementById("duplicateModal")?.classList.add("hidden");
      closeConfirm(false);
    }
  });
}

function initAuthObserver() {
  onAuthStateChanged(auth, async (user) => {
    adminState.user = user;
    const loginView = document.getElementById("loginView");
    const adminApp = document.getElementById("adminApp");
    const emailEl = document.getElementById("adminUserEmail");

    if (user) {
      loginView?.classList.add("hidden");
      adminApp?.classList.remove("hidden");
      if (emailEl) emailEl.textContent = user.email || "Administrador conectado";
      await loadAdminData();
    } else {
      stopActiveRecorder();
      adminApp?.classList.add("hidden");
      loginView?.classList.remove("hidden");
    }
  });
}

setupEventListeners();
initAuthObserver();
