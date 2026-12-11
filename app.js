import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, doc, getDoc, getDocs } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { auth, db } from "./firebase-config.js";

const DEFAULT_CONFIG = {
  title: "31 Días Contigo",
  subtitle: "Nuestro Calendario de Adviento • Diciembre",
  whatsapp: "59100000000",
  year: 2026
};

const MODULE_NAMES = {
  carta: "Carta Secreta",
  raspa: "Raspa y Gana",
  revelado: "Cuarto Oscuro",
  puzzle: "Rompecabezas",
  memoria: "Memoria",
  candado: "Candado Secreto",
  audio: "Audio Especial",
  timeline: "Línea de Tiempo",
  vale: "Vale Especial",
  custom: "Sorpresa Interactiva"
};

const STORAGE_KEYS = {
  openedDays: "openedDays",
  completedDays: "completedDays",
  savedVouchers: "savedVouchers",
  gardenItems: "gardenItems"
};

const PREVIEW_PAYLOAD_KEY = "calendario_admin_preview_payload";

const params = new URLSearchParams(window.location.search);
const previewRequested = params.get("preview") === "1";
const isEmbedPreview = params.get("embed") === "1";
const embedDayParam = Number(params.get("day")) || null;

const appState = {
  config: { ...DEFAULT_CONFIG },
  daysMap: {},
  isPreviewMode: false,
  isEmbedPreview,
  openedDays: [],
  completedDays: [],
  savedVouchers: [],
  gardenItems: [],
  activeTab: "calendar",
  activeDay: null,
  activeDayData: null,
  activeSceneIdx: 0,
  maxReachedSceneIdx: 0,
  dockedSceneKey: null,
  dockAudioRef: null,
  sceneUnlocked: false,
  sceneCleanup: null,
  lastDateKey: "",
  countdownInterval: null,
  embedOpened: false
};

// =========================================================
// Utilidades seguras
// =========================================================
function safeReadArray(key) {
  if (appState.isEmbedPreview) return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function safeWriteArray(key, arr) {
  if (appState.isEmbedPreview) return;
  try {
    localStorage.setItem(key, JSON.stringify(arr));
  } catch (err) {
    console.warn("No se pudo guardar en localStorage:", err);
  }
}

function loadLocalProgress() {
  appState.openedDays = safeReadArray(STORAGE_KEYS.openedDays);
  appState.completedDays = safeReadArray(STORAGE_KEYS.completedDays);
  appState.savedVouchers = safeReadArray(STORAGE_KEYS.savedVouchers);
  appState.gardenItems = safeReadArray(STORAGE_KEYS.gardenItems);
}

function pad2(n) {
  return String(Math.max(0, Math.floor(n))).padStart(2, "0");
}

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) {
    return `${days} ${days === 1 ? "día" : "días"}, ${pad2(hours)}:${pad2(mins)}:${pad2(secs)}`;
  }
  return `${pad2(hours)}:${pad2(mins)}:${pad2(secs)}`;
}

function formatAudioTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${pad2(s)}`;
}

function createEl(tag, className, textContent) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (textContent !== undefined && textContent !== null) {
    el.textContent = textContent;
  }
  return el;
}

function showToast(title, subtitle = "") {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const toast = createEl("div", "toast");
  toast.appendChild(createEl("span", "", title));
  if (subtitle) {
    toast.appendChild(createEl("strong", "", subtitle));
  }
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transition = "opacity 0.25s ease";
    setTimeout(() => toast.remove(), 260);
  }, 3400);
}

function spawnGoldParticles(originX = window.innerWidth / 2, originY = window.innerHeight / 2, count = 24) {
  const layer = document.getElementById("celebrationLayer");
  if (!layer) return;
  for (let i = 0; i < count; i++) {
    const p = createEl("span", "gold-particle");
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const distance = 60 + Math.random() * 140;
    const tx = Math.cos(angle) * distance;
    const ty = Math.sin(angle) * distance - 20;
    p.style.left = `${originX}px`;
    p.style.top = `${originY}px`;
    p.style.setProperty("--tx", `${tx.toFixed(1)}px`);
    p.style.setProperty("--ty", `${ty.toFixed(1)}px`);
    layer.appendChild(p);
    setTimeout(() => p.remove(), 1200);
  }
}

function generateFallbackArtworkDataUrl(label = "31 Días Contigo") {
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 480;
  const ctx = canvas.getContext("2d");
  const grad = ctx.createRadialGradient(240, 180, 20, 240, 240, 320);
  grad.addColorStop(0, "#1D3162");
  grad.addColorStop(0.65, "#101B3C");
  grad.addColorStop(1, "#090F24");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 480, 480);

  ctx.strokeStyle = "rgba(230, 194, 122, 0.55)";
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, 444, 444);

  for (let i = 0; i < 36; i++) {
    const x = (Math.sin(i * 19.3) * 0.5 + 0.5) * 420 + 30;
    const y = (Math.cos(i * 11.7) * 0.5 + 0.5) * 420 + 30;
    const r = (i % 3) + 1;
    ctx.fillStyle = i % 2 === 0 ? "#E6C27A" : "#FFF6DA";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#E6C27A";
  ctx.beginPath();
  ctx.arc(240, 185, 42, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#101B3C";
  ctx.beginPath();
  ctx.arc(256, 175, 36, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#FAF6EE";
  ctx.font = "600 28px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText(label, 240, 300);
  return canvas.toDataURL("image/png");
}

// =========================================================
// Lógica de Fechas y Anti-Spoilers
// =========================================================
function getDateContext(now = new Date()) {
  const targetYear = Number(appState.config.year) || now.getFullYear();
  const nowYear = now.getFullYear();
  const nowMonth = now.getMonth(); // 11 = Diciembre
  const nowDay = now.getDate();

  if (nowYear < targetYear || (nowYear === targetYear && nowMonth < 11)) {
    return {
      targetYear,
      phase: "before",
      maxUnlockedDay: 0,
      todayDay: null,
      nextTarget: new Date(targetYear, 11, 1, 0, 0, 0, 0)
    };
  }

  if (nowYear === targetYear && nowMonth === 11) {
    const maxDay = Math.min(31, nowDay);
    return {
      targetYear,
      phase: "december",
      maxUnlockedDay: maxDay,
      todayDay: maxDay,
      nextTarget: maxDay < 31 ? new Date(targetYear, 11, maxDay + 1, 0, 0, 0, 0) : null
    };
  }

  return {
    targetYear,
    phase: "after",
    maxUnlockedDay: 31,
    todayDay: null,
    nextTarget: null
  };
}

function isDayUnlockedByDate(day) {
  if (appState.isPreviewMode) return true;
  const ctx = getDateContext();
  return day <= ctx.maxUnlockedDay;
}

function updateCountdownUI() {
  const now = new Date();
  const ctx = getDateContext(now);
  const labelEl = document.getElementById("countdownLabel");
  const timerEl = document.getElementById("countdownTimer");
  const preDecEl = document.getElementById("preDecNotice");
  const dateKey = `${ctx.phase}-${ctx.maxUnlockedDay}-${ctx.todayDay}`;

  if (preDecEl) {
    if (!appState.isPreviewMode && ctx.phase === "before") {
      preDecEl.textContent = `✨ La magia comienza el 1 de diciembre de ${ctx.targetYear}. ¡Vuelve cuando empiece la cuenta regresiva!`;
      preDecEl.classList.remove("hidden");
    } else {
      preDecEl.classList.add("hidden");
    }
  }

  if (labelEl && timerEl) {
    if (ctx.phase === "before" && ctx.nextTarget) {
      labelEl.textContent = "El 1 de diciembre empieza en";
      timerEl.textContent = formatDuration(ctx.nextTarget.getTime() - now.getTime());
    } else if (ctx.phase === "december" && ctx.nextTarget) {
      labelEl.textContent = "Próxima sorpresa en";
      timerEl.textContent = formatDuration(ctx.nextTarget.getTime() - now.getTime());
    } else if (ctx.phase === "december" && ctx.todayDay === 31) {
      labelEl.textContent = "Hoy es el gran cierre de año";
      timerEl.textContent = "¡Feliz Fin de Año! ✨";
    } else {
      labelEl.textContent = "Calendario completado";
      timerEl.textContent = "31 recuerdos abiertos ✨";
    }
  }

  if (appState.lastDateKey && appState.lastDateKey !== dateKey) {
    renderCalendar();
  }
  appState.lastDateKey = dateKey;
}

// =========================================================
// Carga de Firebase
// =========================================================
async function loadFirestoreData() {
  try {
    const configSnap = await getDoc(doc(db, "config", "general"));
    if (configSnap.exists()) {
      appState.config = { ...DEFAULT_CONFIG, ...configSnap.data() };
    }
  } catch (err) {
    console.warn("Usando configuración por defecto:", err.message);
  }

  try {
    const diasSnap = await getDocs(collection(db, "dias"));
    const map = {};
    diasSnap.forEach((docSnap) => {
      const data = docSnap.data();
      const dayNum = Number(data?.day) || Number(docSnap.id.replace("dia_", ""));
      if (dayNum >= 1 && dayNum <= 31) {
        map[dayNum] = {
          day: dayNum,
          status: data?.status || "draft",
          themeTitle: data?.themeTitle || "",
          scenes: Array.isArray(data?.scenes) ? data.scenes : []
        };
      }
    });
    appState.daysMap = map;
  } catch (err) {
    console.warn("No se pudieron cargar los días desde Firestore:", err.message);
  }
}

// =========================================================
// Renderizado Principal: Header, Calendario, Vales, Jardín
// =========================================================
function renderHeaderAndProgress() {
  const titleEl = document.getElementById("calTitle");
  const subtitleEl = document.getElementById("calSubtitle");
  const progressTextEl = document.getElementById("progressText");
  const progressPctEl = document.getElementById("progressPercent");
  const progressFillEl = document.getElementById("progressFill");
  const progressBarEl = document.getElementById("progressBar");

  const title = appState.config.title || DEFAULT_CONFIG.title;
  const subtitle = appState.config.subtitle || DEFAULT_CONFIG.subtitle;
  if (titleEl) titleEl.textContent = title;
  if (subtitleEl) subtitleEl.textContent = subtitle;
  document.title = `${title} • Calendario de Adviento`;

  const completedCount = appState.completedDays.filter((d) => d >= 1 && d <= 31).length;
  const pct = Math.round((completedCount / 31) * 100);
  if (progressTextEl) progressTextEl.textContent = `${completedCount} de 31 días completados`;
  if (progressPctEl) progressPctEl.textContent = `${pct}%`;
  if (progressFillEl) progressFillEl.style.width = `${pct}%`;
  if (progressBarEl) progressBarEl.setAttribute("aria-valuenow", String(completedCount));

  updateVoucherBadge();
}

function updateVoucherBadge() {
  const badge = document.getElementById("voucherBadge");
  if (!badge) return;
  const unredeemed = appState.savedVouchers.filter((v) => !v.redeemed).length;
  if (unredeemed > 0) {
    badge.textContent = String(unredeemed);
    badge.classList.remove("hidden");
  } else {
    badge.classList.add("hidden");
  }
}

function getSvgIcon(type) {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "16");
  svg.setAttribute("height", "16");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("aria-hidden", "true");

  if (type === "check") {
    const path = document.createElementNS(svgNS, "polyline");
    path.setAttribute("points", "20 6 9 17 4 12");
    svg.appendChild(path);
  } else if (type === "lock") {
    const rect = document.createElementNS(svgNS, "rect");
    rect.setAttribute("x", "5");
    rect.setAttribute("y", "11");
    rect.setAttribute("width", "14");
    rect.setAttribute("height", "10");
    rect.setAttribute("rx", "2");
    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", "M8 11V7a4 4 0 0 1 8 0v4");
    svg.append(rect, path);
  } else if (type === "today") {
    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", "M12 2l2.2 6.2L20.5 10l-6.3 1.8L12 18l-2.2-6.2L3.5 10l6.3-1.8L12 2z");
    path.setAttribute("fill", "currentColor");
    svg.appendChild(path);
  } else {
    const rect = document.createElementNS(svgNS, "rect");
    rect.setAttribute("x", "3");
    rect.setAttribute("y", "6");
    rect.setAttribute("width", "18");
    rect.setAttribute("height", "12");
    rect.setAttribute("rx", "2");
    const path = document.createElementNS(svgNS, "polyline");
    path.setAttribute("points", "3 7 12 13 21 7");
    svg.append(rect, path);
  }
  return svg;
}

function renderCalendar() {
  const grid = document.getElementById("calendarGrid");
  if (!grid) return;
  grid.innerHTML = "";
  const ctx = getDateContext();

  for (let day = 1; day <= 31; day++) {
    const unlocked = isDayUnlockedByDate(day);
    const isCompleted = appState.completedDays.includes(day);
    const isToday = ctx.phase === "december" && ctx.todayDay === day;
    const dayDoc = appState.daysMap[day];

    let stateClass = "state-locked";
    let pillClass = "pill-locked";
    let pillText = "Cerrado";
    let iconType = "lock";

    if (unlocked) {
      if (isCompleted) {
        stateClass = "state-completed";
        pillClass = "pill-completed";
        pillText = "Listo";
        iconType = "check";
      } else if (isToday) {
        stateClass = "state-today";
        pillClass = "pill-today";
        pillText = "Hoy ✨";
        iconType = "today";
      } else {
        stateClass = "state-available";
        pillClass = "pill-available";
        pillText = appState.openedDays.includes(day) ? "Abierto" : "Disponible";
        iconType = "available";
      }
    }

    const card = createEl("button", `day-card ${stateClass}${day === 31 ? " day-finale" : ""}`);
    card.type = "button";
    card.setAttribute("aria-label", `Día ${day} de diciembre, ${pillText}`);

    const badge = createEl("span", `day-badge-pill ${pillClass}`, pillText);
    const numEl = createEl("span", "day-number", String(day));
    const meta = createEl("div", "day-meta");

    let themeLabel = "";
    if (unlocked && dayDoc && dayDoc.status === "published" && dayDoc.themeTitle) {
      themeLabel = dayDoc.themeTitle;
    } else if (unlocked && appState.isPreviewMode && dayDoc?.themeTitle) {
      themeLabel = `${dayDoc.themeTitle} (Borrador)`;
    } else if (day === 31 && !unlocked) {
      themeLabel = "Gran Final de Año";
    } else if (!unlocked) {
      themeLabel = "Dic " + day;
    }

    const themeEl = createEl("span", "day-theme", themeLabel);
    const iconWrap = createEl("span", "day-status-icon");
    iconWrap.appendChild(getSvgIcon(iconType));

    if (day === 31) {
      meta.append(badge, themeEl);
      card.append(numEl, meta, iconWrap);
    } else {
      meta.append(badge, numEl, themeEl);
      card.append(meta, iconWrap);
    }

    card.addEventListener("click", () => handleDayCardClick(day, card));
    grid.appendChild(card);
  }
}

function handleDayCardClick(day, cardEl) {
  if (!isDayUnlockedByDate(day)) {
    cardEl.classList.remove("shake");
    void cardEl.offsetWidth;
    cardEl.classList.add("shake");

    const now = new Date();
    const targetYear = getDateContext(now).targetYear;
    const unlockAt = new Date(targetYear, 11, day, 0, 0, 0, 0);
    const remaining = unlockAt.getTime() - now.getTime();
    const timeStr = remaining > 0 ? `Faltan ${formatDuration(remaining)}` : "¡Muy pronto!";
    showToast(`¡Sin hacer trampa! Esta sorpresa se abre el ${day} de diciembre`, timeStr);
    return;
  }

  const dayDoc = appState.daysMap[day];
  const hasScenes = dayDoc && Array.isArray(dayDoc.scenes) && dayDoc.scenes.length > 0;
  const isPublished = dayDoc && dayDoc.status === "published";

  if (!appState.isPreviewMode && (!isPublished || !hasScenes)) {
    openNoticeModal(
      "Sorpresa en camino",
      "Preparando tu sorpresa de hoy con mucho amor... Vuelve en un ratito ✨"
    );
    return;
  }

  if (appState.isPreviewMode && !hasScenes) {
    openNoticeModal(
      `Día ${day} vacío`,
      "Este día aún no tiene escenas configuradas en el editor."
    );
    return;
  }

  openDayExperience(day, dayDoc);
}

function openNoticeModal(title, text) {
  const modal = document.getElementById("noticeModal");
  const titleEl = document.getElementById("noticeTitle");
  const textEl = document.getElementById("noticeText");
  if (titleEl) titleEl.textContent = title;
  if (textEl) textEl.textContent = text;
  if (modal) modal.classList.remove("hidden");
}

// =========================================================
// Mis Vales (Cartera WhatsApp)
// =========================================================
function buildWhatsAppUrl(voucher) {
  const cleanPhone = String(appState.config.whatsapp || DEFAULT_CONFIG.whatsapp).replace(/\D/g, "");
  const message = `¡Hola amor! Quiero canjear mi vale del Día ${voucher.day} de "${appState.config.title || "31 Días Contigo"}": ✨ ${voucher.title} ✨ (${voucher.description || "Sorpresa especial"})`;
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}

function upsertVoucher(day, sceneIdx, scene) {
  const id = `vale_d${day}_s${sceneIdx}`;
  const existingIdx = appState.savedVouchers.findIndex((v) => v.id === id);
  const voucherData = {
    id,
    day,
    title: scene.title || `Vale del Día ${day}`,
    description: scene.description || "",
    terms: scene.terms || "",
    redeemed: existingIdx >= 0 ? Boolean(appState.savedVouchers[existingIdx].redeemed) : false,
    unlockedAt: existingIdx >= 0 ? appState.savedVouchers[existingIdx].unlockedAt : new Date().toISOString()
  };

  if (existingIdx >= 0) {
    appState.savedVouchers[existingIdx] = voucherData;
  } else {
    appState.savedVouchers.push(voucherData);
  }
  safeWriteArray(STORAGE_KEYS.savedVouchers, appState.savedVouchers);
  updateVoucherBadge();
  renderVouchers();
  return voucherData;
}

function markVoucherRedeemed(voucherId) {
  const target = appState.savedVouchers.find((v) => v.id === voucherId);
  if (target) {
    target.redeemed = true;
    target.redeemedAt = new Date().toISOString();
    safeWriteArray(STORAGE_KEYS.savedVouchers, appState.savedVouchers);
    updateVoucherBadge();
    renderVouchers();
  }
}

function renderVouchers() {
  const list = document.getElementById("vouchersList");
  if (!list) return;
  list.innerHTML = "";

  if (appState.savedVouchers.length === 0) {
    const empty = createEl("div", "empty-state");
    empty.appendChild(createEl("div", "empty-state-icon", "🎟️"));
    empty.appendChild(createEl("p", "", "Aún no has desbloqueado vales. Abre las sorpresas de cada día para coleccionarlos aquí."));
    list.appendChild(empty);
    return;
  }

  const sorted = [...appState.savedVouchers].sort((a, b) => a.day - b.day);
  sorted.forEach((v) => {
    const ticket = createEl("article", "voucher-ticket");

    const top = createEl("div", "voucher-top");
    const hRow = createEl("div", "voucher-header-row");
    hRow.appendChild(createEl("span", "voucher-day-tag", `Día ${v.day} • Vale Especial`));
    if (v.redeemed) {
      hRow.appendChild(createEl("span", "voucher-redeemed-tag", "Canjeado ✓"));
    }

    top.append(
      hRow,
      createEl("h3", "voucher-title", v.title),
      createEl("p", "voucher-desc", v.description)
    );

    const bottom = createEl("div", "voucher-bottom");
    if (v.terms) {
      bottom.appendChild(createEl("p", "voucher-terms", `Condiciones: ${v.terms}`));
    }

    const waBtn = createEl("button", `btn-whatsapp${v.redeemed ? " is-redeemed" : ""}`);
    waBtn.type = "button";
    waBtn.textContent = v.redeemed ? "Volver a enviar por WhatsApp" : "Canjear por WhatsApp";
    waBtn.addEventListener("click", () => {
      markVoucherRedeemed(v.id);
      window.open(buildWhatsAppUrl(v), "_blank", "noopener,noreferrer");
    });

    bottom.appendChild(waBtn);
    ticket.append(top, bottom);
    list.appendChild(ticket);
  });
}

// =========================================================
// Nuestro Jardín (Flores luminosas y estrellas 1..31)
// =========================================================
function createGardenSvg(day) {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 64 64");
  svg.setAttribute("width", "48");
  svg.setAttribute("height", "48");
  svg.setAttribute("aria-hidden", "true");

  const palettes = [
    ["#F9E6B3", "#E6C27A", "#68C3A3"],
    ["#FFD6E0", "#F09CB4", "#5AA897"],
    ["#DCEBFF", "#9CC2F8", "#6EBFA9"],
    ["#FFF1C1", "#D4AF37", "#72C4A8"],
    ["#EAD7FF", "#C39BF5", "#65B8A6"]
  ];
  const [petalLight, petalDeep, stem] = palettes[(day - 1) % palettes.length];
  const variant = day % 4;

  if (variant === 0) {
    // Estrella celestial luminosa
    const glow = document.createElementNS(svgNS, "circle");
    glow.setAttribute("cx", "32");
    glow.setAttribute("cy", "28");
    glow.setAttribute("r", "18");
    glow.setAttribute("fill", petalDeep);
    glow.setAttribute("opacity", "0.22");

    const star = document.createElementNS(svgNS, "path");
    star.setAttribute("d", "M32 8l4.5 14 14.5 4.5-14.5 4.5L32 45l-4.5-14L13 26.5 27.5 22z");
    star.setAttribute("fill", petalLight);
    star.setAttribute("stroke", petalDeep);
    star.setAttribute("stroke-width", "1.5");

    const trail = document.createElementNS(svgNS, "path");
    trail.setAttribute("d", "M32 45v12");
    trail.setAttribute("stroke", petalDeep);
    trail.setAttribute("stroke-width", "1.5");
    trail.setAttribute("stroke-dasharray", "2 3");

    svg.append(glow, star, trail);
  } else {
    // Flor invernal única
    const stalk = document.createElementNS(svgNS, "path");
    stalk.setAttribute("d", "M32 58V30");
    stalk.setAttribute("stroke", stem);
    stalk.setAttribute("stroke-width", "2.4");
    stalk.setAttribute("stroke-linecap", "round");

    const leafL = document.createElementNS(svgNS, "path");
    leafL.setAttribute("d", "M32 46c-8 0-12-4-12-9 5 0 10 3 12 9z");
    leafL.setAttribute("fill", stem);

    const leafR = document.createElementNS(svgNS, "path");
    leafR.setAttribute("d", "M32 42c8 0 12-4 12-9-5 0-10 3-12 9z");
    leafR.setAttribute("fill", stem);

    svg.append(stalk, leafL, leafR);

    const petalCount = variant === 1 ? 6 : variant === 2 ? 8 : 5;
    for (let i = 0; i < petalCount; i++) {
      const angle = (360 / petalCount) * i;
      const petal = document.createElementNS(svgNS, "ellipse");
      petal.setAttribute("cx", "32");
      petal.setAttribute("cy", "16");
      petal.setAttribute("rx", variant === 2 ? "4.5" : "5.5");
      petal.setAttribute("ry", "10");
      petal.setAttribute("fill", i % 2 === 0 ? petalLight : petalDeep);
      petal.setAttribute("opacity", "0.9");
      petal.setAttribute("transform", `rotate(${angle} 32 26)`);
      svg.appendChild(petal);
    }

    const core = document.createElementNS(svgNS, "circle");
    core.setAttribute("cx", "32");
    core.setAttribute("cy", "26");
    core.setAttribute("r", "5.2");
    core.setAttribute("fill", "#FFF8DC");
    core.setAttribute("stroke", "#D4AF37");
    core.setAttribute("stroke-width", "1.4");
    svg.appendChild(core);
  }

  return svg;
}

function addGardenItem(day, title) {
  const existing = appState.gardenItems.find((item) => item.day === day);
  if (!existing) {
    appState.gardenItems.push({
      day,
      title: title || `Día ${day}`,
      type: day % 4 === 0 ? "star" : "flower",
      variant: day % 5,
      earnedAt: new Date().toISOString()
    });
  } else {
    existing.title = title || existing.title;
  }
  safeWriteArray(STORAGE_KEYS.gardenItems, appState.gardenItems);
}

function renderGarden() {
  const grid = document.getElementById("gardenGrid");
  const countEl = document.getElementById("gardenSkyCount");
  if (!grid) return;
  grid.innerHTML = "";

  const sorted = [...appState.gardenItems].sort((a, b) => a.day - b.day);
  if (countEl) {
    countEl.textContent = `${sorted.length} / 31 luces encendidas`;
  }

  if (sorted.length === 0) {
    const empty = createEl("div", "empty-state");
    empty.style.gridColumn = "1 / -1";
    empty.appendChild(createEl("div", "empty-state-icon", "🌸"));
    empty.appendChild(createEl("p", "", "Completa las sorpresas de cada día para ver florecer nuestro jardín nocturno."));
    grid.appendChild(empty);
    return;
  }

  sorted.forEach((item) => {
    const card = createEl("button", "garden-item");
    card.type = "button";
    const bloom = createEl("div", "garden-bloom");
    bloom.style.animationDelay = `${(item.day % 5) * 0.4}s`;
    bloom.appendChild(createGardenSvg(item.day));

    card.append(
      bloom,
      createEl("span", "garden-day", `Día ${item.day}`),
      createEl("span", "garden-label", item.title || `Recuerdo ${item.day}`)
    );

    card.addEventListener("click", () => {
      const docData = appState.daysMap[item.day];
      if (docData && (appState.isPreviewMode || (docData.status === "published" && docData.scenes.length > 0))) {
        openDayExperience(item.day, docData);
      } else {
        showToast(`Día ${item.day}`, item.title || "Recuerdo guardado en tu jardín");
      }
    });
    grid.appendChild(card);
  });
}

// =========================================================
// Visor de Experiencias Combinadas por Escenas
// =========================================================
function clearAudioDock() {
  if (appState.dockAudioRef) {
    appState.dockAudioRef.pause();
    appState.dockAudioRef.src = "";
    appState.dockAudioRef = null;
  }
  const dock = document.getElementById("day-audio-dock");
  const slot = document.getElementById("dockPlayerSlot");
  if (slot) slot.innerHTML = "";
  if (dock) {
    dock.classList.add("hidden");
    dock.classList.remove("expanded", "minimized");
  }
  appState.dockedSceneKey = null;
}

function setAudioDockMode(mode) {
  const dock = document.getElementById("day-audio-dock");
  const slot = document.getElementById("dockPlayerSlot");
  if (!dock || !slot) return;

  if (mode === "hidden" || !slot.hasChildNodes()) {
    dock.classList.add("hidden");
    dock.classList.remove("expanded", "minimized");
    return;
  }

  dock.classList.remove("hidden");
  if (mode === "expanded") {
    dock.classList.remove("minimized");
    dock.classList.add("expanded");
  } else if (mode === "minimized") {
    dock.classList.remove("expanded");
    dock.classList.add("minimized");
  }
}

function openDayExperience(day, dayDoc) {
  clearAudioDock();
  appState.activeDay = day;
  appState.activeDayData = dayDoc;
  appState.activeSceneIdx = 0;
  appState.maxReachedSceneIdx = 0;

  if (!appState.openedDays.includes(day)) {
    appState.openedDays.push(day);
    safeWriteArray(STORAGE_KEYS.openedDays, appState.openedDays);
    renderCalendar();
  }

  const modal = document.getElementById("experienceModal");
  const badgeEl = document.getElementById("modalDayBadge");
  const titleEl = document.getElementById("modalDayTitle");

  if (badgeEl) badgeEl.textContent = `Día ${day}`;
  if (titleEl) titleEl.textContent = dayDoc.themeTitle || `Sorpresa del ${day} de diciembre`;
  if (modal) modal.classList.remove("hidden");
  document.body.style.overflow = "hidden";

  renderActiveScene();
}

function closeExperienceModal() {
  if (typeof appState.sceneCleanup === "function") {
    appState.sceneCleanup();
    appState.sceneCleanup = null;
  }
  clearAudioDock();
  const modal = document.getElementById("experienceModal");
  const stage = document.getElementById("sceneStage");
  if (modal) modal.classList.add("hidden");
  if (stage) stage.innerHTML = "";
  document.body.style.overflow = "";
}

function setSceneUnlocked(unlocked, hintText = "") {
  appState.sceneUnlocked = unlocked;
  const nextBtn = document.getElementById("sceneNextBtn");
  const hintEl = document.getElementById("sceneActionHint");
  if (nextBtn) {
    nextBtn.disabled = !unlocked;
  }
  if (hintEl) {
    hintEl.textContent = hintText;
  }
}

function renderActiveScene() {
  if (typeof appState.sceneCleanup === "function") {
    appState.sceneCleanup();
    appState.sceneCleanup = null;
  }

  const scenes = appState.activeDayData?.scenes || [];
  const idx = appState.activeSceneIdx;
  const scene = scenes[idx];
  const stage = document.getElementById("sceneStage");
  const segmentsEl = document.getElementById("sceneSegments");
  const labelEl = document.getElementById("sceneStepLabel");
  const nextBtn = document.getElementById("sceneNextBtn");

  if (!scene || !stage) return;

  stage.innerHTML = "";
  stage.scrollTop = 0;
  appState.maxReachedSceneIdx = Math.max(appState.maxReachedSceneIdx, idx);

  if (segmentsEl) {
    segmentsEl.innerHTML = "";
    scenes.forEach((_, sIdx) => {
      const segClass = sIdx < idx ? " done" : sIdx === idx ? " current" : sIdx <= appState.maxReachedSceneIdx ? " done" : "";
      const seg = createEl("div", `scene-segment${segClass}`);
      if (sIdx <= appState.maxReachedSceneIdx && sIdx !== idx) {
        seg.title = `Ir a la escena ${sIdx + 1}`;
        seg.addEventListener("click", () => {
          appState.activeSceneIdx = sIdx;
          renderActiveScene();
        });
      }
      segmentsEl.appendChild(seg);
    });
  }

  if (scene.type !== "audio") {
    const slot = document.getElementById("dockPlayerSlot");
    if (slot && slot.hasChildNodes()) {
      setAudioDockMode("minimized");
    } else {
      setAudioDockMode("hidden");
    }
  }

  const moduleName = MODULE_NAMES[scene.type] || "Sorpresa";
  if (labelEl) {
    labelEl.textContent = `Escena ${idx + 1} de ${scenes.length} • ${moduleName}`;
  }

  const isLast = idx >= scenes.length - 1;
  if (nextBtn) {
    if (isLast) {
      nextBtn.textContent = "Completar día ✨";
    } else if (scene.type === "carta" && scene.buttonText) {
      nextBtn.textContent = scene.buttonText;
    } else {
      nextBtn.textContent = "Continuar sorpresa →";
    }
  }

  setSceneUnlocked(false, "");

  switch (scene.type) {
    case "carta":
      renderSceneCarta(stage, scene);
      break;
    case "raspa":
      renderSceneRaspa(stage, scene);
      break;
    case "revelado":
      renderSceneRevelado(stage, scene);
      break;
    case "puzzle":
      renderScenePuzzle(stage, scene);
      break;
    case "memoria":
      renderSceneMemoria(stage, scene);
      break;
    case "candado":
      renderSceneCandado(stage, scene);
      break;
    case "audio":
      renderSceneAudio(stage, scene, idx);
      break;
    case "timeline":
      renderSceneTimeline(stage, scene);
      break;
    case "vale":
      renderSceneVale(stage, scene, idx);
      break;
    case "custom":
      renderSceneCustom(stage, scene);
      break;
    default:
      stage.appendChild(createEl("p", "scene-instruction", "Escena completada."));
      setSceneUnlocked(true, "");
  }
}

function advanceSceneOrComplete() {
  if (!appState.sceneUnlocked) return;
  const scenes = appState.activeDayData?.scenes || [];
  if (appState.activeSceneIdx < scenes.length - 1) {
    appState.activeSceneIdx += 1;
    renderActiveScene();
  } else {
    completeCurrentDay();
  }
}

function completeCurrentDay() {
  const day = appState.activeDay;
  const title = appState.activeDayData?.themeTitle || `Día ${day}`;
  if (day && !appState.completedDays.includes(day)) {
    appState.completedDays.push(day);
    safeWriteArray(STORAGE_KEYS.completedDays, appState.completedDays);
  }
  if (day) {
    addGardenItem(day, title);
  }

  closeExperienceModal();
  renderHeaderAndProgress();
  renderCalendar();
  renderGarden();
  spawnGoldParticles(window.innerWidth / 2, window.innerHeight * 0.45, 30);
  showToast(`¡Día ${day} completado! ✨`, "Una nueva luz acaba de florecer en Nuestro Jardín");
}

// =========================================================
// 1. CARTA
// =========================================================
function renderSceneCarta(stage, scene) {
  const wrapper = createEl("div", "envelope-wrapper");
  const env = createEl("div", "envelope-3d");
  env.setAttribute("role", "button");
  env.setAttribute("tabindex", "0");
  env.setAttribute("aria-label", "Abrir sobre con sello de lacre dorado");

  const body = createEl("div", "envelope-body");
  body.append(createEl("div", "envelope-flap"), createEl("div", "envelope-pocket"));
  const seal = createEl("div", "wax-seal", "♥");
  env.append(body, seal);

  const hint = createEl("p", "envelope-tap-hint", "Toca el sello dorado para abrir tu carta");
  wrapper.append(env, hint);
  stage.appendChild(wrapper);

  setSceneUnlocked(false, "Abre el sobre para leer tu carta");

  let opened = false;
  const openEnvelope = () => {
    if (opened) return;
    opened = true;
    env.classList.add("is-open");
    setTimeout(() => {
      stage.innerHTML = "";
      const sheet = createEl("article", "letter-sheet");
      if (scene.heading) {
        sheet.appendChild(createEl("h3", "letter-heading", scene.heading));
      }
      if (scene.photoBase64) {
        const polaroid = createEl("div", "polaroid-frame");
        const img = createEl("img");
        img.src = scene.photoBase64;
        img.alt = scene.heading || "Recuerdo especial";
        polaroid.appendChild(img);
        sheet.appendChild(polaroid);
      }
      if (scene.body) {
        sheet.appendChild(createEl("p", "letter-body", scene.body));
      }
      if (scene.signature) {
        sheet.appendChild(createEl("p", "letter-signature", scene.signature));
      }
      stage.appendChild(sheet);
      setSceneUnlocked(true, "Carta abierta con amor ♥");
    }, 520);
  };

  env.addEventListener("click", openEnvelope);
  env.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openEnvelope();
    }
  });
}

// =========================================================
// 2. RASPA Y GANA
// =========================================================
function renderSceneRaspa(stage, scene) {
  const wrap = createEl("div", "scratch-container");
  wrap.appendChild(createEl("p", "scene-instruction", scene.instruction || "Desliza tu dedo sobre el dorado para descubrir la sorpresa"));

  const box = createEl("div", "scratch-card-box");
  const under = createEl("div", "scratch-underneath");
  if (scene.photoBase64) {
    const img = createEl("img");
    img.src = scene.photoBase64;
    img.alt = "Sorpresa oculta";
    under.appendChild(img);
  }
  under.appendChild(createEl("p", "scratch-secret-text", scene.secretText || "¡Sorpresa descubierta!"));

  const canvas = createEl("canvas", "scratch-canvas");
  canvas.width = 340;
  canvas.height = 260;
  box.append(under, canvas);
  wrap.appendChild(box);
  stage.appendChild(wrap);

  setSceneUnlocked(false, "Raspa al menos la mitad de la tarjeta dorada");

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const foilGrad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  foilGrad.addColorStop(0, "#B88A2D");
  foilGrad.addColorStop(0.35, "#E6C27A");
  foilGrad.addColorStop(0.65, "#F5DFA6");
  foilGrad.addColorStop(1, "#C59835");
  ctx.fillStyle = foilGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
  ctx.lineWidth = 2;
  for (let i = -260; i < 420; i += 24) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 160, canvas.height);
    ctx.stroke();
  }

  ctx.fillStyle = "#473207";
  ctx.font = "600 22px 'Cormorant Garamond', Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText("✨ Raspa aquí ✨", canvas.width / 2, canvas.height / 2 + 6);

  let drawing = false;
  let lastPoint = null;
  let revealed = false;
  let strokesSinceCheck = 0;

  function getPoint(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height
    };
  }

  function scratchAt(pt) {
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 42;
    ctx.beginPath();
    if (lastPoint) {
      ctx.moveTo(lastPoint.x, lastPoint.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
    } else {
      ctx.arc(pt.x, pt.y, 21, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    lastPoint = pt;

    strokesSinceCheck += 1;
    if (strokesSinceCheck >= 5 && !revealed) {
      strokesSinceCheck = 0;
      checkRevealThreshold();
    }
  }

  function checkRevealThreshold() {
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let cleared = 0;
    let sampled = 0;
    for (let i = 3; i < data.length; i += 16) {
      sampled += 1;
      if (data[i] < 40) cleared += 1;
    }
    if (sampled > 0 && cleared / sampled >= 0.55) {
      revealed = true;
      canvas.style.opacity = "0";
      canvas.style.pointerEvents = "none";
      const rect = box.getBoundingClientRect();
      spawnGoldParticles(rect.left + rect.width / 2, rect.top + rect.height / 2, 26);

      if (scene.revealMessage) {
        const msgBox = createEl("div", "scratch-reveal-msg", scene.revealMessage);
        wrap.appendChild(msgBox);
      }
      setSceneUnlocked(true, "¡Sorpresa revelada! ✨");
    }
  }

  const onDown = (e) => {
    if (revealed) return;
    drawing = true;
    lastPoint = null;
    scratchAt(getPoint(e));
  };
  const onMove = (e) => {
    if (!drawing || revealed) return;
    e.preventDefault();
    scratchAt(getPoint(e));
  };
  const onUp = () => {
    drawing = false;
    lastPoint = null;
    if (!revealed) checkRevealThreshold();
  };

  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);

  appState.sceneCleanup = () => {
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
  };
}

// =========================================================
// 3. REVELADO FOTOGRÁFICO (Cuarto Oscuro)
// =========================================================
function renderSceneRevelado(stage, scene) {
  const wrap = createEl("div", "darkroom-wrap");
  wrap.appendChild(createEl("p", "scene-instruction", "Cuarto oscuro: mantén presionado para revelar la fotografía"));

  const tray = createEl("div", "darkroom-tray");
  const photoBox = createEl("div", "darkroom-photo-box");
  const img = createEl("img");
  img.src = scene.photoBase64 || generateFallbackArtworkDataUrl("Nuestro Recuerdo");
  img.alt = scene.caption || "Fotografía en revelado";
  img.style.filter = "blur(22px) brightness(0.2)";

  const safelight = createEl("div", "darkroom-safelight");
  photoBox.append(img, safelight);

  const meta = createEl("div", "darkroom-meta");
  meta.style.opacity = "0.2";
  if (scene.dateLabel) meta.appendChild(createEl("span", "darkroom-date", scene.dateLabel));
  if (scene.caption) meta.appendChild(createEl("p", "darkroom-caption", scene.caption));

  tray.append(photoBox, meta);

  const bar = createEl("div", "darkroom-progress-bar");
  const fill = createEl("div", "darkroom-progress-fill");
  bar.appendChild(fill);

  const statusText = createEl("span", "scene-step-label", "Revelado: 0%");
  const holdBtn = createEl("button", "darkroom-hold-btn", "Mantén presionado aquí");
  holdBtn.type = "button";

  wrap.append(tray, bar, statusText, holdBtn);
  stage.appendChild(wrap);
  setSceneUnlocked(false, "Mantén presionada la foto o el botón hasta el 100%");

  let progress = 0;
  let holding = false;
  let rafId = null;
  let lastTs = null;
  let done = false;

  function applyVisual() {
    const t = progress / 100;
    const blur = (22 * (1 - t)).toFixed(2);
    const bright = (0.2 + 0.8 * t).toFixed(2);
    img.style.filter = `blur(${blur}px) brightness(${bright})`;
    fill.style.width = `${progress.toFixed(1)}%`;
    safelight.style.opacity = String((1 - t).toFixed(2));
    meta.style.opacity = String((0.2 + 0.8 * t).toFixed(2));
    statusText.textContent = `Revelado: ${Math.round(progress)}%`;
  }

  function step(ts) {
    if (!holding || done) return;
    if (lastTs === null) lastTs = ts;
    const dt = (ts - lastTs) / 1000;
    lastTs = ts;
    progress = Math.min(100, progress + dt * 42);
    applyVisual();

    if (progress >= 100) {
      done = true;
      holding = false;
      holdBtn.classList.remove("holding");
      holdBtn.textContent = "Fotografía revelada ✨";
      const rect = tray.getBoundingClientRect();
      spawnGoldParticles(rect.left + rect.width / 2, rect.top + rect.height / 2, 22);
      setSceneUnlocked(true, "¡Recuerdo revelado por completo!");
      return;
    }
    rafId = requestAnimationFrame(step);
  }

  const startHold = (e) => {
    if (done) return;
    e.preventDefault();
    holding = true;
    lastTs = null;
    holdBtn.classList.add("holding");
    rafId = requestAnimationFrame(step);
  };

  const stopHold = () => {
    holding = false;
    lastTs = null;
    holdBtn.classList.remove("holding");
    if (rafId) cancelAnimationFrame(rafId);
  };

  holdBtn.addEventListener("pointerdown", startHold);
  tray.addEventListener("pointerdown", startHold);
  holdBtn.addEventListener("keydown", (e) => {
    if ((e.key === " " || e.key === "Enter") && !holding) startHold(e);
  });
  holdBtn.addEventListener("keyup", stopHold);
  window.addEventListener("pointerup", stopHold);
  window.addEventListener("pointercancel", stopHold);

  appState.sceneCleanup = () => {
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener("pointerup", stopHold);
    window.removeEventListener("pointercancel", stopHold);
  };
}

// =========================================================
// 4. PUZZLE (Rompecabezas táctil 3x3 o 4x4 por intercambio)
// =========================================================
function createSquareCroppedUrl(src, onReady) {
  const fallback = () => onReady(generateFallbackArtworkDataUrl("Puzzle de Amor"));
  if (!src) {
    fallback();
    return;
  }
  const img = new Image();
  img.onload = () => {
    const size = Math.min(img.width, img.height, 640) || 400;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    const minSide = Math.min(img.width, img.height);
    const sx = (img.width - minSide) / 2;
    const sy = (img.height - minSide) / 2;
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
    onReady(canvas.toDataURL("image/jpeg", 0.85));
  };
  img.onerror = fallback;
  img.src = src;
}

function renderScenePuzzle(stage, scene) {
  const N = Number(scene.gridSize) === 4 ? 4 : 3;
  const total = N * N;

  const wrap = createEl("div", "puzzle-wrap");
  wrap.appendChild(createEl("p", "scene-instruction", "Toca dos piezas para intercambiarlas hasta armar la imagen"));

  const statusRow = createEl("div", "puzzle-status-row");
  const countEl = createEl("span", "", `0 / ${total} en su lugar`);
  const hintBtn = createEl("button", "btn-secondary-ghost", "Resolver pista");
  hintBtn.type = "button";
  statusRow.append(countEl, hintBtn);

  const board = createEl("div", "puzzle-board");
  board.style.gridTemplateColumns = `repeat(${N}, 1fr)`;
  board.style.gridTemplateRows = `repeat(${N}, 1fr)`;

  wrap.append(statusRow, board);
  stage.appendChild(wrap);
  setSceneUnlocked(false, "Arma el rompecabezas para continuar");

  const order = Array.from({ length: total }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  if (order.every((v, i) => v === i)) {
    [order[0], order[1]] = [order[1], order[0]];
  }

  let selectedPos = null;
  let solved = false;
  let squareDataUrl = "";

  function renderTiles() {
    board.innerHTML = "";
    let correctCount = 0;

    order.forEach((pieceIdx, pos) => {
      if (pieceIdx === pos) correctCount += 1;
      const tile = createEl("button", "puzzle-tile");
      tile.type = "button";
      tile.setAttribute("aria-label", `Pieza ${pos + 1}`);
      if (selectedPos === pos) tile.classList.add("selected");
      if (pieceIdx === pos) tile.classList.add("correct-spot");

      const row = Math.floor(pieceIdx / N);
      const col = pieceIdx % N;
      const xPct = (col / (N - 1)) * 100;
      const yPct = (row / (N - 1)) * 100;

      tile.style.backgroundImage = `url("${squareDataUrl}")`;
      tile.style.backgroundSize = `${N * 100}% ${N * 100}%`;
      tile.style.backgroundPosition = `${xPct}% ${yPct}%`;

      tile.addEventListener("click", () => {
        if (solved) return;
        if (selectedPos === null) {
          selectedPos = pos;
          renderTiles();
        } else if (selectedPos === pos) {
          selectedPos = null;
          renderTiles();
        } else {
          [order[selectedPos], order[pos]] = [order[pos], order[selectedPos]];
          selectedPos = null;
          renderTiles();
        }
      });

      board.appendChild(tile);
    });

    countEl.textContent = `${correctCount} / ${total} en su lugar`;

    if (correctCount === total && !solved) {
      solved = true;
      board.classList.add("solved");
      hintBtn.disabled = true;
      const rect = board.getBoundingClientRect();
      spawnGoldParticles(rect.left + rect.width / 2, rect.top + rect.height / 2, 24);
      if (scene.winMessage) {
        wrap.appendChild(createEl("div", "win-banner", scene.winMessage));
      }
      setSceneUnlocked(true, "¡Rompecabezas completado! ✨");
    }
  }

  hintBtn.addEventListener("click", () => {
    if (solved) return;
    const wrongIdx = order.findIndex((val, idx) => val !== idx);
    if (wrongIdx === -1) return;
    const rightSourceIdx = order.indexOf(wrongIdx);
    [order[wrongIdx], order[rightSourceIdx]] = [order[rightSourceIdx], order[wrongIdx]];
    selectedPos = null;
    renderTiles();
  });

  createSquareCroppedUrl(scene.photoBase64, (url) => {
    squareDataUrl = url;
    renderTiles();
  });
}

// =========================================================
// 5. MEMORIA
// =========================================================
function renderSceneMemoria(stage, scene) {
  const rawPairs = Array.isArray(scene.pairs) && scene.pairs.length > 0
    ? scene.pairs
    : [
        { contentA: "Amor", contentB: "Amor", isImage: false },
        { contentA: "Estrella", contentB: "Estrella", isImage: false },
        { contentA: "Invierno", contentB: "Invierno", isImage: false }
      ];

  const deck = [];
  rawPairs.forEach((pair, idx) => {
    const a = pair.contentA || `Par ${idx + 1}`;
    const b = pair.contentB || a;
    deck.push({ pairId: idx, content: a, isImage: Boolean(pair.isImage) });
    deck.push({ pairId: idx, content: b, isImage: Boolean(pair.isImage) });
  });

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  const wrap = createEl("div", "memory-wrap");
  wrap.appendChild(createEl("p", "scene-instruction", "Encuentra todas las parejas escondidas"));

  const grid = createEl("div", `memory-grid${deck.length >= 8 && deck.length % 4 === 0 ? " cols-4" : ""}`);
  wrap.appendChild(grid);
  stage.appendChild(wrap);
  setSceneUnlocked(false, `0 / ${rawPairs.length} parejas encontradas`);

  let flippedIndices = [];
  const matchedPairIds = new Set();
  let lockBoard = false;
  const cardEls = [];

  deck.forEach((cardData, idx) => {
    const btn = createEl("button", "memory-card");
    btn.type = "button";
    btn.setAttribute("aria-label", `Carta ${idx + 1}`);

    const inner = createEl("div", "memory-card-inner");
    const back = createEl("div", "memory-face memory-back", "✦");
    const front = createEl("div", "memory-face memory-front");

    if (cardData.isImage && cardData.content) {
      const img = createEl("img");
      img.src = cardData.content;
      img.alt = "Pareja";
      front.appendChild(img);
    } else {
      front.textContent = cardData.content;
    }

    inner.append(back, front);
    btn.appendChild(inner);
    cardEls.push(btn);

    btn.addEventListener("click", () => {
      if (lockBoard) return;
      if (flippedIndices.includes(idx) || matchedPairIds.has(cardData.pairId)) return;

      btn.classList.add("flipped");
      flippedIndices.push(idx);

      if (flippedIndices.length === 2) {
        const [firstIdx, secondIdx] = flippedIndices;
        const firstCard = deck[firstIdx];
        const secondCard = deck[secondIdx];

        if (firstCard.pairId === secondCard.pairId) {
          matchedPairIds.add(firstCard.pairId);
          cardEls[firstIdx].classList.add("matched");
          cardEls[secondIdx].classList.add("matched");
          flippedIndices = [];

          if (matchedPairIds.size === rawPairs.length) {
            const rect = grid.getBoundingClientRect();
            spawnGoldParticles(rect.left + rect.width / 2, rect.top + rect.height / 2, 24);
            if (scene.winMessage) {
              wrap.appendChild(createEl("div", "win-banner", scene.winMessage));
            }
            setSceneUnlocked(true, "¡Todas las parejas encontradas! ✨");
          } else {
            setSceneUnlocked(false, `${matchedPairIds.size} / ${rawPairs.length} parejas encontradas`);
          }
        } else {
          lockBoard = true;
          setTimeout(() => {
            cardEls[firstIdx].classList.remove("flipped");
            cardEls[secondIdx].classList.remove("flipped");
            flippedIndices = [];
            lockBoard = false;
          }, 760);
        }
      }
    });

    grid.appendChild(btn);
  });
}

// =========================================================
// 6. CANDADO / TRIVIA
// =========================================================
function renderSceneCandado(stage, scene) {
  const card = createEl("div", "lock-card");
  const iconCircle = createEl("div", "lock-icon-circle");
  iconCircle.appendChild(getSvgIcon("lock"));

  const questionEl = createEl("h3", "lock-question", scene.question || "Descifra el secreto para abrir el candado");
  card.append(iconCircle, questionEl);

  let unlocked = false;
  setSceneUnlocked(false, "Resuelve el acertijo para abrir el candado");

  function unlockSuccess() {
    if (unlocked) return;
    unlocked = true;
    iconCircle.classList.add("unlocked");
    iconCircle.innerHTML = "";
    iconCircle.appendChild(getSvgIcon("check"));
    const rect = card.getBoundingClientRect();
    spawnGoldParticles(rect.left + rect.width / 2, rect.top + 80, 22);
    if (scene.winMessage) {
      card.appendChild(createEl("div", "win-banner", scene.winMessage));
    }
    setSceneUnlocked(true, "¡Candado desbloqueado! 🔓");
  }

  if (scene.mode === "pin") {
    const digits = [0, 0, 0, 0];
    const row = createEl("div", "pin-digits-row");
    const valEls = [];

    for (let i = 0; i < 4; i++) {
      const dial = createEl("div", "pin-dial");
      const upBtn = createEl("button", "pin-step-btn", "+");
      upBtn.type = "button";
      const valBox = createEl("div", "pin-value", "0");
      const downBtn = createEl("button", "pin-step-btn", "−");
      downBtn.type = "button";

      upBtn.addEventListener("click", () => {
        if (unlocked) return;
        digits[i] = (digits[i] + 1) % 10;
        valBox.textContent = String(digits[i]);
      });
      downBtn.addEventListener("click", () => {
        if (unlocked) return;
        digits[i] = (digits[i] + 9) % 10;
        valBox.textContent = String(digits[i]);
      });

      valEls.push(valBox);
      dial.append(upBtn, valBox, downBtn);
      row.appendChild(dial);
    }

    const checkBtn = createEl("button", "btn-primary-gold", "Abrir candado");
    checkBtn.type = "button";
    const expected = String(scene.answer || "0000").replace(/\D/g, "").padStart(4, "0").slice(0, 4);

    checkBtn.addEventListener("click", () => {
      if (unlocked) return;
      if (digits.join("") === expected) {
        checkBtn.disabled = true;
        unlockSuccess();
      } else {
        row.classList.remove("shake");
        void row.offsetWidth;
        row.classList.add("shake");
        showToast("Combinación incorrecta", "Intenta otra combinación o mira una pista ✨");
      }
    });

    card.append(row, checkBtn);
  } else {
    const rawOptions = Array.isArray(scene.options)
      ? scene.options
      : String(scene.options || "").split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean);
    const optionsWrap = createEl("div", "trivia-options");
    const expectedNorm = String(scene.answer || "").trim().toLowerCase();

    rawOptions.forEach((opt) => {
      const btn = createEl("button", "trivia-option-btn", opt);
      btn.type = "button";
      btn.addEventListener("click", () => {
        if (unlocked) return;
        if (opt.trim().toLowerCase() === expectedNorm) {
          btn.classList.add("is-correct");
          unlockSuccess();
        } else {
          btn.classList.add("is-wrong");
          btn.classList.remove("shake");
          void btn.offsetWidth;
          btn.classList.add("shake");
          showToast("Casi... prueba otra respuesta 💫");
        }
      });
      optionsWrap.appendChild(btn);
    });
    card.appendChild(optionsWrap);
  }

  // Pistas opcionales
  if (scene.hint1 || scene.hint2) {
    const hintsRow = createEl("div", "hints-row");
    const hintDisplay = createEl("div", "hint-box hidden");
    const shownHints = { h1: false, h2: false };

    const updateHintBox = () => {
      const parts = [];
      if (shownHints.h1 && scene.hint1) parts.push(`Pista 1: ${scene.hint1}`);
      if (shownHints.h2 && scene.hint2) parts.push(`Pista 2: ${scene.hint2}`);
      hintDisplay.textContent = parts.join(" • ");
      hintDisplay.classList.toggle("hidden", parts.length === 0);
    };

    if (scene.hint1) {
      const h1Btn = createEl("button", "btn-secondary-ghost", "Ver pista 1");
      h1Btn.type = "button";
      h1Btn.addEventListener("click", () => {
        shownHints.h1 = true;
        updateHintBox();
      });
      hintsRow.appendChild(h1Btn);
    }

    if (scene.hint2) {
      const h2Btn = createEl("button", "btn-secondary-ghost", "Ver pista 2");
      h2Btn.type = "button";
      h2Btn.addEventListener("click", () => {
        shownHints.h2 = true;
        updateHintBox();
      });
      hintsRow.appendChild(h2Btn);
    }

    card.append(hintsRow, hintDisplay);
  }

  stage.appendChild(card);
}

// =========================================================
// 7. AUDIO / CANCIÓN
// =========================================================
function parseSongEmbed(rawUrl) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return null;
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let urlObj;
  try {
    urlObj = new URL(normalized);
  } catch {
    return null;
  }

  const host = urlObj.hostname.toLowerCase();

  if (host === "open.spotify.com" || host === "play.spotify.com") {
    const spotifyMatch = urlObj.pathname.match(/^(?:\/intl-[a-z-]+)?\/(?:embed\/)?(track|album|playlist)\/([A-Za-z0-9]+)/i);
    if (spotifyMatch) {
      const type = spotifyMatch[1].toLowerCase();
      const id = spotifyMatch[2];
      return {
        provider: "spotify",
        embedUrl: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator&theme=0`,
        originalUrl: normalized
      };
    }
  }

  if (host === "youtu.be") {
    const idMatch = urlObj.pathname.match(/^\/([A-Za-z0-9_-]{6,})/);
    if (idMatch) {
      return {
        provider: "youtube",
        embedUrl: `https://www.youtube.com/embed/${idMatch[1]}`,
        originalUrl: normalized
      };
    }
  }

  if (host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    let videoId = urlObj.searchParams.get("v");
    if (!videoId) {
      const pathMatch = urlObj.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{6,})/);
      if (pathMatch) videoId = pathMatch[1];
    }
    if (videoId && /^[A-Za-z0-9_-]{6,}$/.test(videoId)) {
      return {
        provider: "youtube",
        embedUrl: `https://www.youtube.com/embed/${videoId}?playsinline=1`,
        originalUrl: normalized
      };
    }
  }

  return null;
}

function renderSceneAudio(stage, scene, sceneIdx) {
  const card = createEl("div", "audio-card");
  const sceneKey = `${appState.activeDay}_${sceneIdx}`;
  const slot = document.getElementById("dockPlayerSlot");

  if (scene.mode === "song") {
    const rawUrl = String(scene.songUrl || "").trim();
    const embedInfo = parseSongEmbed(rawUrl);

    if (embedInfo) {
      if (appState.dockedSceneKey !== sceneKey && slot) {
        clearAudioDock();
        const iframe = document.createElement("iframe");
        iframe.src = embedInfo.embedUrl;
        iframe.title = scene.songTitle || "Reproductor musical";
        iframe.width = "100%";
        iframe.height = "100%";
        iframe.setAttribute("frameborder", "0");
        iframe.className = "dock-embed-iframe";
        iframe.style.borderRadius = "14px";

        if (embedInfo.provider === "spotify") {
          iframe.loading = "lazy";
          iframe.setAttribute("allow", "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture");
        } else {
          iframe.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture");
          iframe.allowFullscreen = true;
        }

        slot.appendChild(iframe);
        appState.dockedSceneKey = sceneKey;
      }

      setAudioDockMode("expanded");

      card.appendChild(createEl("h3", "song-title", scene.songTitle || "Nuestra Canción"));
      if (scene.note) {
        card.appendChild(createEl("p", "song-note song-note-embedded", scene.note));
      }

      const linkLabel = embedInfo.provider === "spotify" ? "Abrir en Spotify ↗" : "Abrir en YouTube ↗";
      const externalLink = createEl("a", "song-external-link", linkLabel);
      externalLink.href = embedInfo.originalUrl;
      externalLink.target = "_blank";
      externalLink.rel = "noopener noreferrer";
      card.appendChild(externalLink);

      setSceneUnlocked(true, "La música seguirá sonando mientras avanzas ♫");
      stage.appendChild(card);
      return;
    }

    clearAudioDock();
    const vinyl = createEl("div", "vinyl-disc", "♫");
    const title = createEl("h3", "song-title", scene.songTitle || "Nuestra Canción");
    const note = createEl("p", "song-note", scene.note || "Escucha esta canción pensando en nosotros.");
    card.append(vinyl, title, note);

    if (rawUrl) {
      const safeHref = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
      const externalLink = createEl("a", "song-external-link", "Abrir en la app completa ↗");
      externalLink.href = safeHref;
      externalLink.target = "_blank";
      externalLink.rel = "noopener noreferrer";
      card.appendChild(externalLink);
    }

    setSceneUnlocked(true, "Disfruta la música y continúa cuando quieras ♫");
    stage.appendChild(card);
    return;
  }

  // Modo voz con reproductor persistente en #day-audio-dock
  card.appendChild(createEl("h3", "song-title", "Nota de voz"));
  if (scene.note) {
    card.appendChild(createEl("p", "song-note", scene.note));
  }

  if (scene.transcript) {
    const trBox = createEl("div", "transcript-box");
    trBox.appendChild(createEl("strong", "", "Transcripción: "));
    trBox.appendChild(document.createTextNode(scene.transcript));
    card.appendChild(trBox);
  }

  stage.appendChild(card);

  if (!scene.audioBase64) {
    clearAudioDock();
    setSceneUnlocked(true, "Lee el mensaje de voz");
    return;
  }

  if (appState.dockedSceneKey === sceneKey && slot && slot.hasChildNodes()) {
    setAudioDockMode("expanded");
    setSceneUnlocked(true, "La nota seguirá sonando aunque continúes ♥");
    return;
  }

  clearAudioDock();
  if (!slot) {
    setSceneUnlocked(true, "");
    return;
  }

  const audio = document.createElement("audio");
  audio.src = scene.audioBase64;
  audio.preload = "metadata";
  appState.dockAudioRef = audio;
  appState.dockedSceneKey = sceneKey;

  const voiceDock = createEl("div", "dock-voice-player");
  const topRow = createEl("div", "dock-voice-top");

  const playBtn = createEl("button", "play-circle-btn dock-play-btn", "▶");
  playBtn.type = "button";
  playBtn.setAttribute("aria-label", "Reproducir nota de voz");

  const wave = createEl("div", "waveform-bars");
  for (let i = 0; i < 14; i++) {
    wave.appendChild(createEl("span", "wave-bar"));
  }

  topRow.append(playBtn, wave);

  const timeRow = createEl("div", "audio-time-row");
  const curTimeEl = createEl("span", "", "0:00");
  const scrubber = createEl("input", "audio-range");
  scrubber.type = "range";
  scrubber.min = "0";
  scrubber.max = "100";
  scrubber.value = "0";
  const durTimeEl = createEl("span", "", "0:00");
  timeRow.append(curTimeEl, scrubber, durTimeEl);

  voiceDock.append(audio, topRow, timeRow);
  slot.appendChild(voiceDock);
  setAudioDockMode("expanded");

  setSceneUnlocked(false, "Reproduce la nota de voz para continuar");

  audio.addEventListener("loadedmetadata", () => {
    durTimeEl.textContent = formatAudioTime(audio.duration);
  });
  audio.addEventListener("timeupdate", () => {
    curTimeEl.textContent = formatAudioTime(audio.currentTime);
    if (audio.duration > 0) {
      scrubber.value = String((audio.currentTime / audio.duration) * 100);
    }
  });
  audio.addEventListener("ended", () => {
    playBtn.textContent = "▶";
    wave.classList.remove("playing");
    setSceneUnlocked(true, "¡Nota de voz escuchada! ♥");
  });

  scrubber.addEventListener("input", () => {
    if (audio.duration > 0) {
      audio.currentTime = (Number(scrubber.value) / 100) * audio.duration;
    }
  });

  playBtn.addEventListener("click", () => {
    if (audio.paused) {
      audio.play().then(() => {
        playBtn.textContent = "❚❚";
        wave.classList.add("playing");
        setSceneUnlocked(true, "La nota seguirá sonando aunque continúes ♥");
      }).catch(() => {
        showToast("No se pudo reproducir el audio");
        setSceneUnlocked(true, "");
      });
    } else {
      audio.pause();
      playBtn.textContent = "▶";
      wave.classList.remove("playing");
    }
  });
}

// =========================================================
// 8. TIMELINE (Carrusel táctil Polaroid)
// =========================================================
function renderSceneTimeline(stage, scene) {
  const items = Array.isArray(scene.items) && scene.items.length > 0
    ? scene.items
    : [{ date: "Recuerdo", title: "Nuestro momento", note: "Un instante inolvidable juntos.", photoBase64: "" }];

  const wrap = createEl("div", "timeline-wrap");
  const track = createEl("div", "timeline-track");

  const slides = [];
  items.forEach((item) => {
    const slide = createEl("article", "timeline-slide");
    if (item.date) slide.appendChild(createEl("span", "timeline-date", item.date));
    if (item.photoBase64) {
      const img = createEl("img", "timeline-photo");
      img.src = item.photoBase64;
      img.alt = item.title || "Recuerdo";
      slide.appendChild(img);
    }
    if (item.title) slide.appendChild(createEl("h3", "timeline-title", item.title));
    if (item.note) slide.appendChild(createEl("p", "timeline-note", item.note));
    slides.push(slide);
    track.appendChild(slide);
  });

  const controls = createEl("div", "timeline-controls");
  const prevBtn = createEl("button", "btn-secondary-ghost", "← Anterior");
  prevBtn.type = "button";
  const dotsWrap = createEl("div", "timeline-dots");
  const nextBtn = createEl("button", "btn-secondary-ghost", "Siguiente →");
  nextBtn.type = "button";

  const dots = items.map((_, i) => {
    const dot = createEl("button", `timeline-dot${i === 0 ? " active" : ""}`);
    dot.type = "button";
    dot.setAttribute("aria-label", `Tarjeta ${i + 1}`);
    dot.addEventListener("click", () => goToSlide(i));
    dotsWrap.appendChild(dot);
    return dot;
  });

  controls.append(prevBtn, dotsWrap, nextBtn);
  wrap.append(track, controls);
  stage.appendChild(wrap);

  let currentIdx = 0;

  function syncState(idx) {
    currentIdx = Math.max(0, Math.min(items.length - 1, idx));
    dots.forEach((d, i) => d.classList.toggle("active", i === currentIdx));
    prevBtn.disabled = currentIdx === 0;
    nextBtn.disabled = currentIdx === items.length - 1;
    if (currentIdx >= items.length - 1) {
      setSceneUnlocked(true, "Llegaste al final de los recuerdos ✨");
    } else {
      setSceneUnlocked(false, `Desliza hasta la última tarjeta (${currentIdx + 1} / ${items.length})`);
    }
  }

  function goToSlide(idx) {
    const clamped = Math.max(0, Math.min(items.length - 1, idx));
    const targetSlide = slides[clamped];
    if (targetSlide) {
      track.scrollTo({ left: targetSlide.offsetLeft - track.offsetLeft, behavior: "smooth" });
    }
    syncState(clamped);
  }

  prevBtn.addEventListener("click", () => goToSlide(currentIdx - 1));
  nextBtn.addEventListener("click", () => goToSlide(currentIdx + 1));

  let scrollTimer = null;
  track.addEventListener("scroll", () => {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      let bestIdx = 0;
      let bestDist = Infinity;
      const baseLeft = track.scrollLeft + track.offsetLeft;
      slides.forEach((sl, i) => {
        const dist = Math.abs(sl.offsetLeft - baseLeft);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      });
      syncState(bestIdx);
    }, 60);
  });

  syncState(0);
}

// =========================================================
// 9. VALE WHATSAPP
// =========================================================
function renderSceneVale(stage, scene, sceneIdx) {
  const voucher = upsertVoucher(appState.activeDay, sceneIdx, scene);

  const ticket = createEl("article", "voucher-ticket");
  const top = createEl("div", "voucher-top");
  const hRow = createEl("div", "voucher-header-row");
  hRow.appendChild(createEl("span", "voucher-day-tag", `Día ${voucher.day} • Ticket Romántico`));
  hRow.appendChild(createEl("span", "voucher-redeemed-tag", "Guardado en Mis Vales ✓"));

  top.append(
    hRow,
    createEl("h3", "voucher-title", voucher.title),
    createEl("p", "voucher-desc", voucher.description)
  );

  const bottom = createEl("div", "voucher-bottom");
  if (voucher.terms) {
    bottom.appendChild(createEl("p", "voucher-terms", `Condiciones: ${voucher.terms}`));
  }

  const waBtn = createEl("button", `btn-whatsapp${voucher.redeemed ? " is-redeemed" : ""}`);
  waBtn.type = "button";
  waBtn.textContent = voucher.redeemed ? "Canjeado • Enviar otra vez por WhatsApp" : "Canjear ahora por WhatsApp";
  waBtn.addEventListener("click", () => {
    markVoucherRedeemed(voucher.id);
    waBtn.classList.add("is-redeemed");
    waBtn.textContent = "Canjeado • Enviar otra vez por WhatsApp";
    window.open(buildWhatsAppUrl(voucher), "_blank", "noopener,noreferrer");
  });

  bottom.appendChild(waBtn);
  ticket.append(top, bottom);
  stage.appendChild(ticket);

  setSceneUnlocked(true, "Este vale quedó guardado en tu cartera 'Mis Vales'");
}

// =========================================================
// 10. CUSTOM HTML/CSS/JS SANDBOX IFRAME
// =========================================================
function renderSceneCustom(stage, scene) {
  const wrap = createEl("div", "custom-scene-wrap");
  if (scene.title) {
    wrap.appendChild(createEl("h3", "custom-scene-title", scene.title));
  }

  const iframe = createEl("iframe", "custom-iframe");
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.style.width = "100%";
  iframe.style.height = "420px";
  iframe.style.border = "none";
  iframe.style.borderRadius = "14px";

  const safeJs = String(scene.js || "").replace(/<\/script/gi, "<\\/script");
  const safeCss = String(scene.css || "").replace(/<\/style/gi, "<\\/style");

  iframe.srcdoc = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
  *, *::before, *::after { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 16px;
    min-height: 100vh;
    font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
    background: #0B132B;
    color: #FAF6EE;
  }
  ${safeCss}
</style>
</head>
<body>
${scene.html || ""}
<script>
${safeJs}
<\/script>
</body>
</html>`;

  const fallbackBtn = createEl("button", "btn-secondary-ghost", "Continuar manualmente si ya terminaste");
  fallbackBtn.type = "button";
  fallbackBtn.style.alignSelf = "center";
  fallbackBtn.addEventListener("click", () => {
    setSceneUnlocked(true, "Escena marcada como completada ✓");
  });

  wrap.append(iframe, fallbackBtn);
  stage.appendChild(wrap);
  setSceneUnlocked(false, "Interactúa con la escena para continuar");

  const onMessage = (e) => {
    if (e.source === iframe.contentWindow && e.data === "scene-complete") {
      setSceneUnlocked(true, "¡Escena completada! ✨");
      fallbackBtn.classList.add("hidden");
    }
  };
  window.addEventListener("message", onMessage);

  appState.sceneCleanup = () => {
    window.removeEventListener("message", onMessage);
  };
}

// =========================================================
// Navegación Inferior y Eventos Globales
// =========================================================
function switchTab(tabName) {
  appState.activeTab = tabName;
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });
  document.getElementById("viewCalendar")?.classList.toggle("hidden", tabName !== "calendar");
  document.getElementById("viewCalendar")?.classList.toggle("active", tabName === "calendar");
  document.getElementById("viewVouchers")?.classList.toggle("hidden", tabName !== "vouchers");
  document.getElementById("viewVouchers")?.classList.toggle("active", tabName === "vouchers");
  document.getElementById("viewGarden")?.classList.toggle("hidden", tabName !== "garden");
  document.getElementById("viewGarden")?.classList.toggle("active", tabName === "garden");
}

function setupUiListeners() {
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.getElementById("closeModalBtn")?.addEventListener("click", closeExperienceModal);
  document.getElementById("sceneNextBtn")?.addEventListener("click", advanceSceneOrComplete);
  document.getElementById("closeNoticeBtn")?.addEventListener("click", () => {
    document.getElementById("noticeModal")?.classList.add("hidden");
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.getElementById("noticeModal")?.classList.add("hidden");
      if (!document.getElementById("experienceModal")?.classList.contains("hidden")) {
        closeExperienceModal();
      }
    }
  });
}

function tryOpenEmbedPreview(payload) {
  if (!appState.isEmbedPreview || !appState.isPreviewMode || appState.embedOpened) return;
  if (!payload || !payload.dayData) return;

  if (payload.config) {
    appState.config = { ...DEFAULT_CONFIG, ...payload.config };
    renderHeaderAndProgress();
  }

  const day = Number(payload.dayData.day) || embedDayParam || 1;
  appState.daysMap[day] = payload.dayData;
  appState.embedOpened = true;
  renderCalendar();

  if (Array.isArray(payload.dayData.scenes) && payload.dayData.scenes.length > 0) {
    openDayExperience(day, payload.dayData);
  } else {
    openNoticeModal(`Día ${day} sin escenas`, "Agrega al menos una escena en el constructor para previsualizarla.");
  }
}

function listenForEmbedPreview() {
  if (!appState.isEmbedPreview) return;
  window.addEventListener("message", (event) => {
    if (event.origin !== window.location.origin) return;
    if (event.data?.type === "ADMIN_PREVIEW_DAY") {
      appState.embedOpened = false;
      tryOpenEmbedPreview(event.data);
    }
  });

  try {
    const stored = localStorage.getItem(PREVIEW_PAYLOAD_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      tryOpenEmbedPreview(parsed);
    }
  } catch {
    // Ignorar error de lectura de vista previa
  }

  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: "PREVIEW_IFRAME_READY" }, window.location.origin);
  }
}

// =========================================================
// Arranque
// =========================================================
async function bootstrap() {
  loadLocalProgress();
  setupUiListeners();
  renderHeaderAndProgress();
  renderCalendar();
  renderVouchers();
  renderGarden();

  await new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, (user) => {
      unsub();
      if (previewRequested && user) {
        appState.isPreviewMode = true;
        if (!isEmbedPreview) {
          document.getElementById("previewBanner")?.classList.remove("hidden");
        }
      }
      resolve();
    }, () => resolve());
  });

  await loadFirestoreData();
  renderHeaderAndProgress();
  renderCalendar();
  renderVouchers();
  renderGarden();
  updateCountdownUI();

  if (appState.countdownInterval) clearInterval(appState.countdownInterval);
  appState.countdownInterval = setInterval(updateCountdownUI, 1000);

  if (appState.isEmbedPreview && appState.isPreviewMode) {
    listenForEmbedPreview();
  }
}

bootstrap();
