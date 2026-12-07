import json
import os
import re
import time
import urllib.request
from datetime import datetime, timezone
from html import unescape


def fetch_html(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "SmallMeteoBot/1.0"})
    with urllib.request.urlopen(req, timeout=12) as resp:
        raw = resp.read()
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("cp1251", errors="ignore")


def get_existing_json(firebase_url: str) -> dict:
    try:
        with urllib.request.urlopen(firebase_url, timeout=10) as resp:
            raw = resp.read().decode("utf-8", errors="ignore").strip()
            if not raw or raw == "null":
                return {}
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


def parse_meteo(html: str) -> dict:
    cleaned = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html, flags=re.S | re.I)
    text = unescape(re.sub(r"<[^>]+>", "\n", cleaned))
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in text.splitlines() if ln.strip()]
    joined = "\n".join(lines)

    def find_float(pattern: str):
        m = re.search(pattern, joined, flags=re.I | re.S)
        return float(m.group(1).replace(",", ".")) if m else None

    def find_int(pattern: str):
        m = re.search(pattern, joined, flags=re.I | re.S)
        return int(m.group(1)) if m else None

    air_temp = find_float(r"ТЕМП\s*/\s*ВЛАЖ\.?\s*.*?(-?\d+(?:[.,]\d+)?)\s*°?C")
    humidity = find_int(r"ТЕМП\s*/\s*ВЛАЖ\.?\s*.*?-?\d+(?:[.,]\d+)?\s*°?C\s*(\d+)\s*%")
    water_temp = find_float(r"ТЕМП\.?\s*ВОДЫ\s*.*?(-?\d+(?:[.,]\d+)?)\s*°?C")
    pressure_hpa = find_int(r"АТМ\.?\s*ДАВЛ\.?\s*.*?(\d+)\s*hPa")
    pressure_mmhg = find_int(r"АТМ\.?\s*ДАВЛ\.?\s*.*?(\d+)\s*mmHg")
    visitors = find_int(r"Visitor\s*counter\s*[:\-]?\s*(\d+)")

    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    has_values = any(
        v is not None for v in (air_temp, humidity, water_temp, pressure_hpa, pressure_mmhg)
    )

    return {
        "online": has_values,
        "airTemp": air_temp,
        "humidity": humidity,
        "waterTemp": water_temp,
        "pressureHpa": pressure_hpa,
        "pressureMmhg": pressure_mmhg,
        "visitors": visitors,
        "updatedAt": now_str,
        "lastSuccessAt": now_str if has_values else None,
        "unixTs": int(time.time()),
    }


def push_json(firebase_url: str, payload: dict) -> None:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        firebase_url,
        data=body,
        headers={"Content-Type": "application/json"},
        method="PUT",
    )
    with urllib.request.urlopen(req, timeout=12) as resp:
        resp.read()


def main() -> None:
    source_url = os.environ.get("METEO_SOURCE_URL", "http://91.218.193.119:41035")
    firebase_url = os.environ["FIREBASE_JSON_URL"]
    previous = get_existing_json(firebase_url)
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

    try:
        html = fetch_html(source_url)
        fresh = parse_meteo(html)

        if fresh["online"]:
            if fresh["visitors"] is None and previous.get("visitors") is not None:
                fresh["visitors"] = previous.get("visitors")
            push_json(firebase_url, fresh)
            print("Saved fresh data:", json.dumps(fresh, ensure_ascii=False))
            return

        error_msg = "Страница открылась, но показатели не распознаны"
    except Exception as exc:
        error_msg = str(exc)

    fallback = {
        "online": False,
        "airTemp": previous.get("airTemp"),
        "humidity": previous.get("humidity"),
        "waterTemp": previous.get("waterTemp"),
        "pressureHpa": previous.get("pressureHpa"),
        "pressureMmhg": previous.get("pressureMmhg"),
        "visitors": previous.get("visitors"),
        "lastSuccessAt": previous.get("lastSuccessAt") or previous.get("updatedAt"),
        "updatedAt": now_str,
        "unixTs": int(time.time()),
        "error": error_msg,
    }
    push_json(firebase_url, fallback)
    print("Sensor offline, kept cached values:", json.dumps(fallback, ensure_ascii=False))


if __name__ == "__main__":
    main()
    
