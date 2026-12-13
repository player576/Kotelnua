import json
import os
import re
import time
import urllib.request
from datetime import datetime, timezone
from html import unescape
from urllib.parse import urlsplit, urlunsplit


FIELDS = ("airTemp", "humidity", "waterTemp", "pressureHpa", "pressureMmhg")
HEADERS = {
    "User-Agent": "SmallMeteoBot/1.1",
    "Cache-Control": "no-cache, no-store",
    "Pragma": "no-cache",
}


def utc_now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def fetch_html(url):
    parts = urlsplit(url)
    if parts.path in ("", "/"):
        url = urlunsplit(parts._replace(path="/index.htm"))

    request = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(request, timeout=15) as response:
        raw = response.read()
        charset = response.headers.get_content_charset()

    if not charset:
        match = re.search(
            br"""charset\s*=\s*["']?([\w-]+)""",
            raw[:4096],
            re.I,
        )
        charset = match.group(1).decode("ascii") if match else None

    if charset:
        return raw.decode(charset)

    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("cp1251")


def parse_meteo(html):
    cleaned = re.sub(
        r"<!--.*?-->|<(script|style)\b[^>]*>.*?</\1\s*>",
        " ",
        html,
        flags=re.S | re.I,
    )
    text = unescape(re.sub(r"<[^>]+>", " ", cleaned))
    text = re.sub(r"\s+", " ", text).replace("−", "-")

    # Каждый показатель ищется только внутри своего раздела.
    headings = re.compile(
        r"(?P<air>ТЕМП\s*/\s*ВЛАЖ\.?)|"
        r"(?P<water>ТЕМП\.?\s*ВОДЫ)|"
        r"(?P<pressure>АТМ\.?\s*ДАВЛ\.?)|"
        r"(?P<visitors>Visitor\s*counter\s*[:\-]?)",
        re.I,
    )
    matches = list(headings.finditer(text))
    sections = {}
    for index, match in enumerate(matches):
        end = (
            matches[index + 1].start()
            if index + 1 < len(matches)
            else len(text)
        )
        sections[match.lastgroup] = text[match.end():end]

    def number(section, unit):
        pattern = r"(?<![\w.,+\-])([+\-]?\d+(?:[.,]\d+)?)\s*" + unit
        match = re.search(pattern, sections.get(section, ""), re.I)
        return float(match.group(1).replace(",", ".")) if match else None

    values = {
        "airTemp": number("air", r"°?\s*[CС]\b"),
        "humidity": number("air", r"%"),
        "waterTemp": number("water", r"°?\s*[CС]\b"),
        "pressureHpa": number("pressure", r"hPa\b"),
        "pressureMmhg": number("pressure", r"mmHg\b"),
    }

    humidity = values["humidity"]
    if humidity is not None and not 0 <= humidity <= 100:
        values["humidity"] = None

    for field in ("pressureHpa", "pressureMmhg"):
        if values[field] is not None and values[field] <= 0:
            values[field] = None

    visitor = re.match(r"\s*(\d+)\b", sections.get("visitors", ""))
    complete = all(values[field] is not None for field in FIELDS)
    now = utc_now()

    return dict(
        values,
        online=complete,
        visitors=int(visitor.group(1)) if visitor else None,
        updatedAt=now,
        lastSuccessAt=now if complete else None,
        unixTs=int(time.time()),
    )


def push_json(firebase_url, payload):
    body = json.dumps(
        payload, ensure_ascii=False, allow_nan=False
    ).encode("utf-8")

    # Обновляем указанные поля, сохраняя остальные данные узла.
    request = urllib.request.Request(
        firebase_url,
        data=body,
        headers={"Content-Type": "application/json; charset=utf-8"},
        method="PATCH",
    )
    with urllib.request.urlopen(request, timeout=15) as response:
        response.read()


def main():
    source_url = os.environ.get(
        "METEO_SOURCE_URL",
        "http://91.218.193.119:41035/index.htm",
    )
    firebase_url = os.environ["FIREBASE_JSON_URL"]

    if not urlsplit(firebase_url).path.endswith(".json"):
        raise ValueError(
            "FIREBASE_JSON_URL должен указывать на узел Firebase "
            "с окончанием .json"
        )

    try:
        fresh = parse_meteo(fetch_html(source_url))
        missing = [field for field in FIELDS if fresh[field] is None]
        if missing:
            raise ValueError("Неполные показания: " + ", ".join(missing))
    except Exception as exc:
        # Последние успешные показания остаются в Firebase.
        # Обновляется только статус попытки получения данных.
        payload = {
            "online": False,
            "error": str(exc),
            "updatedAt": utc_now(),
            "unixTs": int(time.time()),
        }
    else:
        payload = dict(fresh, error=None)
        if payload["visitors"] is None:
            del payload["visitors"]

    # Ошибка записи в Firebase не меняет статус исправного датчика.
    push_json(firebase_url, payload)
    print(json.dumps(payload, ensure_ascii=False))


if __name__ == "__main__":
    main()
