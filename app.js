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

function setBanner(type, badge, text) {
  els.levelBanner.className = `banner ${type}`;
  els.levelBadge.textContent = badge;
  els.levelText.textContent = text;
}

function renderData(data) {
  if (!data || data.online === false) {
    els.statusPill.className = "status-pill error";
    els.statusPill.textContent = "ОФЛАЙН";
    els.sourceState.textContent = "Нет связи";
    setBanner("level-warn", "НЕТ СВЯЗИ", data?.error || "Датчик не отвечает");
    return;
  }

  const air = Number(data.airTemp);
  const hum = Number(data.humidity);
  const water = Number(data.waterTemp);
  const hpa = Number(data.pressureHpa);
  const mmhg = data.pressureMmhg !== undefined && data.pressureMmhg !== null
    ? Number(data.pressureMmhg)
    : (Number.isFinite(hpa) ? Math.round(hpa * 0.75006) : NaN);

  els.airTemp.innerHTML = `${Number.isFinite(air) ? air.toFixed(1) : "--.-"}<span class="unit">°C</span>`;
  els.humidity.textContent = Number.isFinite(hum) ? hum : "--";
  els.waterTemp.innerHTML = `${Number.isFinite(water) ? water.toFixed(1) : "--.-"}<span class="unit">°C</span>`;
  els.pressureMmhg.innerHTML = `${Number.isFinite(mmhg) ? mmhg : "---"}<span class="unit">mmHg</span>`;
  els.pressureHpa.textContent = Number.isFinite(hpa) ? hpa : "----";
  els.visitors.textContent = data.visitors ?? "--";
  els.sourceState.textContent = "Онлайн";
  els.lastUpdate.textContent = data.updatedAt || new Date().toLocaleTimeString("ru-RU");

  els.statusPill.className = "status-pill";
  els.statusPill.textContent = `АВТО: ${CONFIG.pollIntervalSec}с`;

  if (water > CONFIG.limits.waterMax || air > CONFIG.limits.airMax) {
    setBanner("level-bad", "ПЕРЕГРЕВ", "Превышен верхний порог температуры!");
  } else if (water < CONFIG.limits.waterMin || air < CONFIG.limits.airMin) {
    setBanner("level-cold", "НИЗКИЙ УРОВЕНЬ", "Температура ниже рабочего минимума.");
  } else {
    setBanner("level-normal", "НОРМА", "Все параметры в рабочем диапазоне");
  }
}

async function pollNow() {
  secondsLeft = CONFIG.pollIntervalSec;
  els.countdown.textContent = secondsLeft;

  if (!CONFIG.dataUrl) {
    els.statusPill.className = "status-pill error";
    els.statusPill.textContent = "НЕТ URL";
    els.sourceState.textContent = "Настройка";
    setBanner("level-warn", "НЕ ЗАДАНА ПЕРЕМЕННАЯ", "Добавь FIREBASE_JSON_URL в Vercel Environment Variables и сделай Redeploy.");
    return;
  }

  try {
    const res = await fetch(CONFIG.dataUrl, { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    renderData(data);
  } catch (err) {
    els.statusPill.className = "status-pill error";
    els.statusPill.textContent = "ОШИБКА";
    els.sourceState.textContent = "Нет связи";
    setBanner("level-warn", "ОШИБКА ЗАПРОСА", err.message);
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
