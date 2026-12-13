const runtimeCfg = window.METEO_CONFIG || {};

const configuredInterval = Number(runtimeCfg.pollIntervalSec);
const CONFIG = {
  dataUrl: runtimeCfg.dataUrl || "",
  pollIntervalSec:
    Number.isFinite(configuredInterval) && configuredInterval >= 1
      ? Math.ceil(configuredInterval)
      : 60,
  limits: {
    airMin: 10,
    airMax: 50,
    waterMin: 25,
    waterMax: 85,
  },
};

const els = Object.fromEntries(
  [
    "statusPill", "refreshBtn", "levelBanner", "levelBadge",
    "levelText", "lastUpdate", "countdown", "airTemp",
    "humidity", "waterTemp", "pressureMmhg", "pressureHpa",
    "sourceState", "visitors",
  ].map((id) => [id, document.getElementById(id)])
);

let secondsLeft = CONFIG.pollIntervalSec;
let lastCachedData = null;
let fetchInProgress = false;

function toValidNum(value) {
  if (typeof value === "string") {
    value = value.trim().replace(/−/g, "-").replace(",", ".");
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) {
      return NaN;
    }
  } else if (typeof value !== "number") {
    return NaN;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : NaN;
}

function hasAnyMetric(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return false;
  }

  return [
    "airTemp", "humidity", "waterTemp", "pressureHpa", "pressureMmhg",
  ].some((key) => Number.isFinite(toValidNum(data[key])));
}

function setBanner(type, badge, text) {
  els.levelBanner.className = `banner ${type}`;
  els.levelBadge.textContent = badge;
  els.levelText.textContent = text;
}

function renderMetrics(data) {
  const air = toValidNum(data.airTemp);
  const humidity = toValidNum(data.humidity);
  const water = toValidNum(data.waterTemp);
  const hpa = toValidNum(data.pressureHpa);
  const rawMmhg = toValidNum(data.pressureMmhg);
  const visitors = toValidNum(data.visitors);

  const mmhg = Number.isFinite(rawMmhg)
    ? rawMmhg
    : Number.isFinite(hpa)
      ? Math.round(hpa * 0.75006)
      : NaN;

  els.airTemp.innerHTML =
    `${Number.isFinite(air) ? air.toFixed(1) : "--.-"}` +
    '<span class="unit">°C</span>';

  els.waterTemp.innerHTML =
    `${Number.isFinite(water) ? water.toFixed(1) : "--.-"}` +
    '<span class="unit">°C</span>';

  els.humidity.textContent =
    Number.isFinite(humidity) ? humidity : "--";

  els.pressureMmhg.innerHTML =
    `${Number.isFinite(mmhg) ? mmhg : "---"}` +
    '<span class="unit">mmHg</span>';

  els.pressureHpa.textContent = Number.isFinite(hpa) ? hpa : "----";
  els.visitors.textContent = Number.isFinite(visitors) ? visitors : "--";
}

function renderData(data, fromFetchError = false) {
  const hasMetrics = hasAnyMetric(data);

  if (!fromFetchError && hasMetrics) {
    // Сохраняем один ответ целиком, не смешивая разные измерения.
    lastCachedData = { ...data };
  }

  const displayed = lastCachedData;
  renderMetrics(displayed || {});

  const savedTime =
    (displayed &&
      (displayed.lastSuccessAt ||
        (displayed.online === true ? displayed.updatedAt : null))) ||
    "время неизвестно";

  els.lastUpdate.textContent = savedTime;

  const isOnline =
    hasMetrics && data.online === true && !fromFetchError;

  if (isOnline) {
    els.sourceState.textContent = "Онлайн";
    els.statusPill.className = "status-pill";
    els.statusPill.textContent = `АВТО: ${CONFIG.pollIntervalSec}с`;

    const air = toValidNum(displayed.airTemp);
    const water = toValidNum(displayed.waterTemp);

    const tooHot =
      (Number.isFinite(air) && air > CONFIG.limits.airMax) ||
      (Number.isFinite(water) && water > CONFIG.limits.waterMax);

    const tooCold =
      (Number.isFinite(air) && air < CONFIG.limits.airMin) ||
      (Number.isFinite(water) && water < CONFIG.limits.waterMin);

    if (tooHot) {
      setBanner(
        "level-bad",
        "ПЕРЕГРЕВ",
        "Превышен верхний порог температуры!"
      );
    } else if (tooCold) {
      setBanner(
        "level-cold",
        "НИЗКИЙ УРОВЕНЬ",
        "Температура ниже рабочего минимума."
      );
    } else if (!Number.isFinite(air) || !Number.isFinite(water)) {
      setBanner(
        "level-warn",
        "НЕПОЛНЫЕ ДАННЫЕ",
        "Не удалось получить обе температуры."
      );
    } else {
      setBanner(
        "level-normal",
        "НОРМА",
        "Температуры в рабочем диапазоне"
      );
    }
    return;
  }

  els.sourceState.textContent = displayed
    ? "Нет актуальных данных (архив)"
    : "Нет данных";

  els.statusPill.className = "status-pill error";
  els.statusPill.textContent = displayed ? "СТАРЫЕ ДАННЫЕ" : "НЕТ ДАННЫХ";

  const reason = fromFetchError
    ? "Ошибка загрузки данных с сервера."
    : "Сервер не подтвердил наличие актуальных показаний.";

  setBanner(
    "level-warn",
    displayed ? "ВНИМАНИЕ: СТАРЫЕ ДАННЫЕ" : "НЕТ ДАННЫХ",
    displayed
      ? `${reason} Последние показания: ${savedTime}`
      : reason
  );
}

async function pollNow() {
  if (fetchInProgress) return;

  secondsLeft = CONFIG.pollIntervalSec;
  els.countdown.textContent = secondsLeft;

  if (!CONFIG.dataUrl) {
    els.statusPill.className = "status-pill error";
    els.statusPill.textContent = "НЕТ URL";
    els.sourceState.textContent = "Настройка";
    setBanner(
      "level-warn",
      "НЕ ЗАДАН АДРЕС ДАННЫХ",
      "Укажите URL Firebase JSON в window.METEO_CONFIG.dataUrl."
    );
    return;
  }

  fetchInProgress = true;
  els.refreshBtn.disabled = true;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(CONFIG.dataUrl, {
      cache: "no-store",
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("Ожидался объект с показаниями датчика");
    }

    renderData(data);
  } catch (error) {
    renderData(lastCachedData, true);
  } finally {
    clearTimeout(timeout);
    fetchInProgress = false;
    els.refreshBtn.disabled = false;
    secondsLeft = CONFIG.pollIntervalSec;
    els.countdown.textContent = secondsLeft;
  }
}

els.refreshBtn.addEventListener("click", pollNow);

pollNow();

setInterval(() => {
  if (fetchInProgress) return;

  secondsLeft -= 1;
  if (secondsLeft <= 0) {
    pollNow();
  } else {
    els.countdown.textContent = secondsLeft;
  }
}, 1000);
