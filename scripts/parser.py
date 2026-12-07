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

    now_dt = datetime.now(timezone.utc)
    return {
        "online": air_temp is not None or water_temp is not None,
        "airTemp": air_temp,
        "humidity": humidity,
        "waterTemp": water_temp,
        "pressureHpa": pressure_hpa,
        "pressureMmhg": pressure_mmhg,
        "visitors": visitors,
        "updatedAt": now_dt.strftime("%Y-%m-%d %H:%M:%S UTC"),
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

    try:
        html = fetch_html(source_url)
        payload = parse_meteo(html)
        if not payload["online"]:
            payload["error"] = "Не удалось распознать показатели на странице"
        push_json(firebase_url, payload)
        print("Saved:", json.dumps(payload, ensure_ascii=False))
    except Exception as exc:
        offline_payload = {
            "online": False,
            "error": str(exc),
            "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC"),
            "unixTs": int(time.time()),
        }
        push_json(firebase_url, offline_payload)
        print("Error:", exc)


if __name__ == "__main__":
    main()
          
