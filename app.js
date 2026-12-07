const runtimeCfg = window.METEO_CONFIG || {};

const CONFIG = {
  dataUrl: runtimeCfg.dataUrl || "",
  pollIntervalSec: Number(runtimeCfg.pollIntervalSec) || 60,
  limits: {
    airMin: 10.0,
    airMax: 50.0,
    waterMin: 25.0,
    waterMax: 85.0,
  },
};

const els = {
  statusPill: document.getElementById("statusPill"),
  refreshBtn: document.getElementById("refreshBtn"),
  levelBanner: document.getElementById("levelBanner"),
  levelBadge: document.getElementById("levelBadge"),
  levelText: document.getElementById("levelText"),
  lastUpdate: document.getElementById("lastUpdate"),
  countdown: document.getElementById("countdown"),
  airTemp: document.getElementById("airTemp"),
  humidity: document.getElementById("humidity"),
  waterTemp: document.getElementById("waterTemp"),
  pressureMmhg: document.getElementById("pressureMmhg"),
  pressureHpa: document.getElementById("pressureHpa"),
  sourceState: document.getElementById("sourceState"),
  visitors: document.getElementById("visitors"),
};

let secondsLeft = CONFIG.pollIntervalSec;
let lastCachedData = null;

function toValidNum(val) {
  if (val === null || val === undefined || val === "") return NaN;
  const n = Number(val);
  return Number.isFinite(n) ? n : NaN;
}

function hasAnyMetric(data) {
  if (!data || typeof data !== "object") return false;
  return [
    data.airTemp,
    data.humidity,
    data.waterTemp,
    data.pressureHpa,
    data.pressureMmhg,
    data.visitors,
  ].some((v) => v !== null && v !== undefined && v !== "");
}

function setBanner(type, badge, text) {
  els.levelBanner.className = `banner ${type}`;
  els.levelBadge.textContent = badge;
  els.levelText.textContent = text;
}

function renderMetrics(data) {
  const air = toValidNum(data.airTemp);
  const hum = toValidNum(data.humidity);
  const water = toValidNum(data.waterTemp);
  const hpa = toValidNum(data.pressureHpa);
  const rawMmhg = toValidNum(data.pressureMmhg);
  const mmhg = Number.isFinite(rawMmhg)
    ? rawMmhg
    : Number.isFinite(hpa)
    ? Math.round(hpa * 0.75006)
    : NaN;
  const vis = toValidNum(data.visitors);

  els.airTemp.innerHTML = `${Number.isFinite(air) ? air.toFixed(1) : "--.-"}<span class="unit">°C</span>`;
  els.humidity.textContent = Number.isFinite(hum) ? hum : "--";
  els.waterTemp.innerHTML = `${Number.isFinite(water) ? water.toFixed(1) : "--.-"}<span class="unit">°C</span>`;
  els.pressureMmhg.innerHTML = `${Number.isFinite(mmhg) ? mmhg : "---"}<span class="unit">mmHg</span>`;
  els.pressureHpa.textContent = Number.isFinite(hpa) ? hpa : "----";
  els.visitors.textContent = Number.isFinite(vis) ? vis : "--";
}

function renderData(data, fromFetchError = false) {
  if (hasAnyMetric(data)) {
    lastCachedData = { ...lastCachedData, ...data };
    renderMetrics(lastCachedData);
  } else if (lastCachedData) {
    renderMetrics(lastCachedData);
  }

  const isOnline = Boolean(data && data.online === true && !fromFetchError);
  const savedTime =
    (data && (data.lastSuccessAt || data.updatedAt)) ||
    (lastCachedData && (lastCachedData.lastSuccessAt || lastCachedData.updatedAt)) ||
    "--:--:--";

  els.lastUpdate.textContent = savedTime;

  if (isOnline) {
    els.sourceState.textContent = "Онлайн";
    els.statusPill.className = "status-pill";
    els.statusPill.textContent = `АВТО: ${CONFIG.pollIntervalSec}с`;

    const air = toValidNum(data.airTemp);
    const water = toValidNum(data.waterTemp);

    if ((Number.isFinite(water) && water > CONFIG.limits.waterMax) || (Number.isFinite(air) && air > CONFIG.limits.airMax)) {
      setBanner("level-bad", "ПЕРЕГРЕВ", "Превышен верхний порог температуры!");
    } else if ((Number.isFinite(water) && water < CONFIG.limits.waterMin) || (Number.isFinite(air) && air < CONFIG.limits.airMin)) {
      setBanner("level-cold", "НИЗКИЙ УРОВЕНЬ", "Температура ниже рабочего минимума.");
    } else {
      setBanner("level-normal", "НОРМА", "Все параметры в рабочем диапазоне");
    }
    return;
  }

  els.sourceState.textContent = "Нет связи (архив)";
  els.statusPill.className = "status-pill error";
  els.statusPill.textContent = "СТАРЫЕ ДАННЫЕ";

  const reason = fromFetchError
    ? "Ошибка загрузки данных с сервера"
    : "Датчик не отвечает (возможно, нет света). Показаны последние сохранённые данные.";

  setBanner("level-warn", "ВНИМАНИЕ: СТАРЫЕ ДАННЫЕ", `${reason} Актуально на: ${savedTime}`);
}

async function pollNow() {
  secondsLeft = CONFIG.pollIntervalSec;
  els.countdown.textContent = secondsLeft;

  if (!CONFIG.dataUrl) {
    els.statusPill.className = "status-pill error";
    els.statusPill.textContent = "НЕТ URL";
    els.sourceState.textContent = "Настройка";
    setBanner(
      "level-warn",
      "НЕ ЗАДАНА ПЕРЕМЕННАЯ",
      "Добавь FIREBASE_JSON_URL в Vercel Environment Variables и сделай Redeploy."
    );
    return;
  }

  try {
    const res = await fetch(CONFIG.dataUrl, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    renderData(data, false);
  } catch (err) {
    renderData(lastCachedData, true);
  }
}

els.refreshBtn.addEventListener("click", pollNow);

pollNow();

setInterval(() => {
  secondsLeft -= 1;
  if (secondsLeft <= 0) {
    pollNow();
  } else {
    els.countdown.textContent = secondsLeft;
  }
}, 1000);
  
