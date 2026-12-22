#!/usr/bin/env python3
"""
林業及自然保育署「台灣山林悠遊網」自然步道開放資料抓取、去重合併與靜態 JSON 轉換腳本。

2026 官方即時資料來源（免費開放資料，免 API Key）：
1. 步道基本資料 JSON：https://recreation.forest.gov.tw/mis/api/BasicInfo/Trail
   步道基本資料 CSV ：https://recreation.forest.gov.tw/mis/api/BasicInfo/TrailNoEntranceArray?format=csv
2. 步道路況資訊 JSON：https://recreation.forest.gov.tw/mis/api/OpenStatus/Trail
   步道路況資訊 CSV ：https://recreation.forest.gov.tw/mis/api/OpenStatus/Trail?format=csv
   （官方規則：僅回傳目前有封閉／施工／注意狀況的步道；未列於路況中代表正常開放）

常用指令：
  # 直接抓官方最新資料並輸出到 next/src/data/trails.json 與 assets/trails/trails.json
  python3 scripts/fetch-trails.py --write

  # 離線讀取已下載的 CSV 或 JSON
  python3 scripts/fetch-trails.py --basic-file TrailNoEntranceArray.csv --open-file Trail.csv --write
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
import os
import re
import ssl
import sys
import urllib.error
import urllib.request
from collections import Counter
from datetime import datetime, timezone
from typing import Any

BASIC_JSON_URL = "https://recreation.forest.gov.tw/mis/api/BasicInfo/Trail"
BASIC_CSV_URL = "https://recreation.forest.gov.tw/mis/api/BasicInfo/TrailNoEntranceArray?format=csv"
OPEN_JSON_URL = "https://recreation.forest.gov.tw/mis/api/OpenStatus/Trail"
OPEN_CSV_URL = "https://recreation.forest.gov.tw/mis/api/OpenStatus/Trail?format=csv"

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
CACHE_DIR = os.path.join(os.path.dirname(__file__), ".cache")
OUT_NEXT_JSON = os.path.join(REPO_ROOT, "next", "src", "data", "trails.json")
OUT_ASSETS_JSON = os.path.join(REPO_ROOT, "assets", "trails", "trails.json")

TW_COUNTIES = [
    "台北市", "新北市", "基隆市", "桃園市", "新竹市", "新竹縣", "苗栗縣",
    "台中市", "彰化縣", "南投縣", "雲林縣", "嘉義市", "嘉義縣", "台南市",
    "高雄市", "屏東縣", "宜蘭縣", "花蓮縣", "台東縣", "澎湖縣", "金門縣", "連江縣",
]


def twd97_to_wgs84(tm_x: float, tm_y: float) -> tuple[float, float]:
    """將 TWD97 / TM2 121°E (EPSG:3826) 轉換為 WGS84 (lat, lng)。"""
    a = 6378137.0
    b = 6356752.314245
    lon0 = math.radians(121.0)
    k0 = 0.9999
    dx = 250000.0
    dy = 0.0

    e = math.sqrt(1.0 - (b * b) / (a * a))
    e2 = (e * e) / (1.0 - e * e)

    x = tm_x - dx
    y = tm_y - dy

    m_val = y / k0
    mu = m_val / (
        a * (1.0 - (e ** 2) / 4.0 - 3.0 * (e ** 4) / 64.0 - 5.0 * (e ** 6) / 256.0)
    )
    e1 = (1.0 - math.sqrt(1.0 - e * e)) / (1.0 + math.sqrt(1.0 - e * e))

    j1 = 3.0 * e1 / 2.0 - 27.0 * (e1 ** 3) / 32.0
    j2 = 21.0 * (e1 ** 2) / 16.0 - 55.0 * (e1 ** 4) / 32.0
    j3 = 151.0 * (e1 ** 3) / 96.0
    j4 = 1097.0 * (e1 ** 4) / 512.0

    fp = (
        mu
        + j1 * math.sin(2.0 * mu)
        + j2 * math.sin(4.0 * mu)
        + j3 * math.sin(6.0 * mu)
        + j4 * math.sin(8.0 * mu)
    )

    sin_fp = math.sin(fp)
    cos_fp = math.cos(fp)
    tan_fp = math.tan(fp)

    c1 = e2 * (cos_fp ** 2)
    t1 = tan_fp ** 2
    r1 = a * (1.0 - e * e) / ((1.0 - e * e * (sin_fp ** 2)) ** 1.5)
    n1 = a / math.sqrt(1.0 - e * e * (sin_fp ** 2))
    d = x / (n1 * k0)

    q1 = n1 * tan_fp / r1
    q2 = (d ** 2) / 2.0
    q3 = (5.0 + 3.0 * t1 + 10.0 * c1 - 4.0 * (c1 ** 2) - 9.0 * e2) * (d ** 4) / 24.0
    q4 = (
        61.0
        + 90.0 * t1
        + 298.0 * c1
        + 45.0 * (t1 ** 2)
        - 3.0 * (c1 ** 2)
        - 252.0 * e2
    ) * (d ** 6) / 720.0
    lat = fp - q1 * (q2 - q3 + q4)

    q5 = d
    q6 = (1.0 + 2.0 * t1 + c1) * (d ** 3) / 6.0
    q7 = (
        5.0
        - 2.0 * c1
        + 28.0 * t1
        - 3.0 * (c1 ** 2)
        + 8.0 * e2
        + 24.0 * (t1 ** 2)
    ) * (d ** 5) / 120.0
    lon = lon0 + (q5 - q6 + q7) / cos_fp

    return math.degrees(lat), math.degrees(lon)


def normalize_coord(x_val: Any, y_val: Any) -> tuple[float, float, str] | None:
    try:
        x = float(str(x_val).strip())
        y = float(str(y_val).strip())
    except (ValueError, TypeError):
        return None

    if 118.0 <= x <= 123.5 and 21.5 <= y <= 26.5:
        return round(y, 6), round(x, 6), "WGS84"
    if 21.5 <= x <= 26.5 and 118.0 <= y <= 123.5:
        return round(x, 6), round(y, 6), "WGS84_SWAPPED"
    if 100000.0 <= x <= 450000.0 and 2350000.0 <= y <= 2950000.0:
        lat, lng = twd97_to_wgs84(x, y)
        if 21.5 <= lat <= 26.5 and 118.0 <= lng <= 123.5:
            return round(lat, 6), round(lng, 6), "TWD97"
    return None


def _open_url(url: str, timeout: int, bypass_proxy: bool = False) -> bytes:
    headers = {
        "User-Agent": "Kennicraft-Trails-Sync/1.0 (+https://kennicraft.com/trails/)",
        "Accept": "application/json, text/csv, */*",
    }
    req = urllib.request.Request(url, headers=headers)
    handlers: list[urllib.request.BaseHandler] = []
    if bypass_proxy:
        handlers.append(urllib.request.ProxyHandler({}))
    opener = urllib.request.build_opener(*handlers)
    try:
        with opener.open(req, timeout=timeout) as resp:
            return resp.read()
    except urllib.error.URLError as exc:
        if isinstance(exc.reason, ssl.SSLError):
            ctx = ssl.create_default_context()
            ctx.check_hostname = False
            ctx.verify_mode = ssl.CERT_NONE
            ssl_handlers = list(handlers) + [urllib.request.HTTPSHandler(context=ctx)]
            with urllib.request.build_opener(*ssl_handlers).open(req, timeout=timeout) as resp:
                return resp.read()
        raise


def fetch_bytes(url: str, timeout: int = 30) -> bytes:
    try:
        return _open_url(url, timeout=timeout, bypass_proxy=False)
    except urllib.error.URLError as exc:
        if "Connection refused" in str(exc):
            return _open_url(url, timeout=timeout, bypass_proxy=True)
        raise


def parse_records(raw_bytes: bytes, hint: str = "") -> list[dict[str, Any]]:
    text = raw_bytes.decode("utf-8-sig", errors="replace").strip()
    if not text:
        return []
    if text[0] in ("[", "{") or hint.lower().endswith(".json"):
        parsed = json.loads(text)
        if isinstance(parsed, list):
            return parsed
        if isinstance(parsed, dict):
            for key in ("records", "data", "Data", "result"):
                if isinstance(parsed.get(key), list):
                    return parsed[key]
        raise ValueError(f"無法識別的 JSON 格式：{type(parsed).__name__}")
    reader = csv.DictReader(io.StringIO(text))
    return [dict(row) for row in reader]


def load_source(file_path: str | None, primary_url: str, fallback_url: str, cache_name: str) -> list[dict[str, Any]]:
    if file_path:
        with open(file_path, "rb") as f:
            return parse_records(f.read(), file_path)
    last_err: Exception | None = None
    for url in (primary_url, fallback_url):
        try:
            print(f"正在抓取：{url}")
            raw = fetch_bytes(url)
            os.makedirs(CACHE_DIR, exist_ok=True)
            ext = ".csv" if "csv" in url.lower() else ".json"
            with open(os.path.join(CACHE_DIR, cache_name + ext), "wb") as f:
                f.write(raw)
            return parse_records(raw, url)
        except Exception as exc:
            last_err = exc
            print(f"⚠️ 來源失敗（{url}）：{exc}", file=sys.stderr)
    raise RuntimeError(f"所有來源皆抓取失敗：{last_err}")


def get_ci(record: dict[str, Any], *keys: str, default: Any = "") -> Any:
    for k in keys:
        if k in record and record[k] is not None and str(record[k]).strip() != "":
            return record[k]
    lower_map = {k.lower(): v for k, v in record.items()}
    for k in keys:
        val = lower_map.get(k.lower())
        if val is not None and str(val).strip() != "":
            return val
    return default


def parse_number(val: Any) -> float | None:
    if val is None:
        return None
    s = str(val).strip().replace(",", "")
    if not s:
        return None
    m = re.search(r"-?\d+(?:\.\d+)?", s)
    if not m:
        return None
    try:
        return float(m.group(0))
    except ValueError:
        return None


def format_yyyymmdd(val: str) -> str:
    s = val.strip()
    if re.fullmatch(r"\d{8}", s):
        return f"{s[:4]}-{s[4:6]}-{s[6:8]}"
    return s


def extract_county(position: str) -> str:
    norm = position.replace("臺", "台")
    for county in TW_COUNTIES:
        if county in norm:
            return county
    return "其他"


def classify_tour_bucket(tour: str) -> str:
    t = tour.strip()
    if not t:
        return "半天"
    if any(k in t for k in ("一天以上", "二天", "兩天", "2天", "三天", "多日", "2日")):
        return "多日"
    if any(k in t for k in ("一天", "1天", "全日", "1日")):
        return "一日"
    if any(k in t for k in ("半天", "小時", "分鐘")):
        return "半天"
    return "一日"


def classify_status(typ: str, title: str, content: str) -> str:
    joined = f"{typ} {title}"
    if "全線開放" in typ:
        return "open"
    if "部分封閉" in typ or "部分封閉" in title or "局部封閉" in joined:
        return "partial"
    if any(k in typ for k in ("暫停開放", "全線封閉", "封閉")):
        return "closed"
    if "注意" in typ or any(k in title for k in ("施工", "注意", "改道", "積水", "落石", "管制")):
        return "notice"
    if any(k in joined for k in ("封閉", "暫停開放", "休園")):
        return "closed"
    return "notice" if joined.strip() else "open"


def extract_entrances_from_row(row: dict[str, Any]) -> list[dict[str, Any]]:
    entrances: list[dict[str, Any]] = []
    # 1. JSON 版 TR_ENTRANCE 陣列或字串
    raw_ent = get_ci(row, "TR_ENTRANCE", default=None)
    if raw_ent:
        parsed = raw_ent
        if isinstance(raw_ent, str):
            try:
                parsed = json.loads(raw_ent)
            except json.JSONDecodeError:
                parsed = []
        if isinstance(parsed, dict):
            parsed = [parsed]
        if isinstance(parsed, list):
            for ent in parsed:
                if not isinstance(ent, dict):
                    continue
                coord = normalize_coord(get_ci(ent, "x", "lng", default=None), get_ci(ent, "y", "lat", default=None))
                if coord:
                    h = parse_number(get_ci(ent, "height", default=None))
                    entrances.append({
                        "lt": coord[0],
                        "lg": coord[1],
                        "h": int(round(h)) if h is not None else None,
                        "memo": str(get_ci(ent, "memo", default="")).strip(),
                        "_crs": coord[2],
                    })
    # 2. CSV 展平版頂層 x / y / height / memo
    if not entrances:
        coord = normalize_coord(get_ci(row, "x", "lng", "TWD97_X", default=None), get_ci(row, "y", "lat", "TWD97_Y", default=None))
        if coord:
            h = parse_number(get_ci(row, "height", default=None))
            entrances.append({
                "lt": coord[0],
                "lg": coord[1],
                "h": int(round(h)) if h is not None else None,
                "memo": str(get_ci(row, "memo", default="")).strip(),
                "_crs": coord[2],
            })
    return entrances


def normalize_trails(
    basic_rows: list[dict[str, Any]],
    open_rows: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    notices_by_id: dict[str, list[dict[str, Any]]] = {}
    for row in open_rows:
        tid = str(get_ci(row, "TRAILID", "TR_ID", default="")).strip()
        if not tid:
            continue
        typ = str(get_ci(row, "TR_TYP", "STATUS", default="")).strip()
        title = str(get_ci(row, "TITLE", "TR_TITLE", default="")).strip()
        content = str(get_ci(row, "CONTENT", "TR_CONTENT", default="")).strip()
        notices_by_id.setdefault(tid, []).append({
            "typ": typ,
            "status": classify_status(typ, title, content),
            "title": title,
            "content": content if content != title else "",
            "scope": str(get_ci(row, "TR_SUB", default="")).strip(),
            "date": format_yyyymmdd(str(get_ci(row, "ANN_DATE", default=""))),
            "closedDate": format_yyyymmdd(str(get_ci(row, "closedate", default=""))),
            "openDate": format_yyyymmdd(str(get_ci(row, "opendate", default=""))),
            "dep": str(get_ci(row, "DEP_NAME", default="")).strip(),
        })

    # 按 TRAILID 分組（CSV 版多入口會展開為多列，這裡合併為 1 條步道＋多入口陣列）
    grouped: dict[str, list[dict[str, Any]]] = {}
    for row in basic_rows:
        tid = str(get_ci(row, "TRAILID", "TR_ID", default="")).strip()
        if not tid:
            continue
        grouped.setdefault(tid, []).append(row)

    crs_counter: Counter[str] = Counter()
    county_counter: Counter[str] = Counter()
    diff_counter: Counter[str] = Counter()
    status_counter: Counter[str] = Counter()
    tour_counter: Counter[str] = Counter()

    trails: list[dict[str, Any]] = []
    for tid, rows in grouped.items():
        first = rows[0]
        name = str(get_ci(first, "TR_CNAME", "TR_NAME", default="")).strip()
        position = str(get_ci(first, "TR_POSITION", default="")).strip()
        county = extract_county(position)
        county_counter[county] += 1

        # 蒐集所有入口並去重（相同座標去重）
        entrances: list[dict[str, Any]] = []
        seen_coords: set[tuple[float, float]] = set()
        for r in rows:
            for ent in extract_entrances_from_row(r):
                crs_counter[ent.pop("_crs", "UNKNOWN")] += 1
                key = (round(ent["lt"], 5), round(ent["lg"], 5))
                if key not in seen_coords:
                    seen_coords.add(key)
                    entrances.append(ent)

        if not entrances:
            continue

        lat, lng = entrances[0]["lt"], entrances[0]["lg"]
        diff_raw = parse_number(get_ci(first, "TR_DIF_CLASS", default=None))
        # 官方難度分級為 1~5；少數舊資料標為 6 歸併為 5（專家／高難度）
        diff = min(5, max(1, int(round(diff_raw)))) if diff_raw is not None else 1
        diff_counter[str(diff)] += 1

        length_km = parse_number(get_ci(first, "TR_LENGTH_NUM", "TR_LENGTH", default=None))
        length_text = str(get_ci(first, "TR_LENGTH", default="")).strip()
        if not length_text and length_km is not None:
            length_text = f"{length_km:.1f} 公里" if length_km % 1 else f"{int(length_km)} 公里"

        alt_high = parse_number(get_ci(first, "TR_ALT", default=None))
        alt_low = parse_number(get_ci(first, "TR_ALT_LOW", default=None))

        tour_raw = str(get_ci(first, "TR_TOUR", default="")).strip()
        tour_bucket = classify_tour_bucket(tour_raw)
        tour_counter[tour_bucket] += 1

        trail_notices = notices_by_id.get(tid, [])
        priority = {"closed": 3, "partial": 2, "notice": 1, "open": 0}
        status = "open"
        for n in trail_notices:
            if priority.get(n["status"], 0) > priority.get(status, 0):
                status = n["status"]
        status_counter[status] += 1

        def as_flag(key: str) -> bool:
            return str(get_ci(first, key, default="0")).strip() in ("1", "Y", "y", "true", "True")

        guide_text = re.sub(r"\s+", " ", str(get_ci(first, "GUIDE_CONTENT", default=""))).strip()

        trail: dict[str, Any] = {
            "id": tid,
            "name": name,
            "county": county,
            "position": position,
            "mainSys": str(get_ci(first, "TR_MAIN_SYS", default="")).strip(),
            "admin": str(get_ci(first, "TR_ADMIN", default="")).strip(),
            "phone": str(get_ci(first, "TR_ADMIN_PHONE", default="")).strip(),
            "lt": lat,
            "lg": lng,
            "diff": diff,
            "lengthKm": round(length_km, 2) if length_km is not None else None,
            "lengthText": length_text,
            "altHigh": int(round(alt_high)) if alt_high is not None else None,
            "altLow": int(round(alt_low)) if alt_low is not None else None,
            "tour": tour_raw,
            "tourBucket": tour_bucket,
            "pave": str(get_ci(first, "TR_PAVE", default="")).strip(),
            "bestSeason": str(get_ci(first, "TR_BEST_SEASON", default="")).strip(),
            "special": str(get_ci(first, "TR_SPECIAL", default="")).strip(),
            "permit": str(get_ci(first, "TR_permit", "TR_PERMIT", default="無")).strip(),
            "car": as_flag("CAR"),
            "mBus": as_flag("M_BUS"),
            "lBus": as_flag("L_BUS"),
            "url": str(get_ci(first, "URL", default=f"https://recreation.forest.gov.tw/Trail/RT?tr_id={tid}")).strip(),
            "guide": guide_text,
            "status": status,
            "notices": trail_notices,
            "entrances": entrances,
        }
        trails.append(trail)

    trails.sort(key=lambda t: (t["id"], t["name"]))

    stats = {
        "totalTrails": len(trails),
        "rawRows": len(basic_rows),
        "openNotices": len(open_rows),
        "coordSystems": dict(crs_counter),
        "byStatus": dict(status_counter),
        "byDifficulty": dict(sorted(diff_counter.items())),
        "byTour": dict(tour_counter),
        "byCounty": dict(county_counter.most_common()),
    }
    return trails, stats


def main() -> int:
    parser = argparse.ArgumentParser(description="抓取與轉換林業保育署自然步道與即時路況資料")
    parser.add_argument("--write", action="store_true", help="寫出靜態 JSON 到網站專案")
    parser.add_argument("--basic-file", help="離線讀取本機步道基本資料 CSV/JSON")
    parser.add_argument("--open-file", help="離線讀取本機步道路況資訊 CSV/JSON")
    parser.add_argument("--min-trails", type=int, default=80, help="安全門檻：少於此步道數拒絕覆寫")
    args = parser.parse_args()

    try:
        basic_rows = load_source(args.basic_file, BASIC_JSON_URL, BASIC_CSV_URL, "trails_basic")
        open_rows = load_source(args.open_file, OPEN_JSON_URL, OPEN_CSV_URL, "trails_open")
    except Exception as exc:
        print(f"❌ 資料讀取失敗：{exc}", file=sys.stderr)
        return 1

    trails, stats = normalize_trails(basic_rows, open_rows)
    print("=" * 68)
    print(f"🌲 台灣自然步道整合報告：{stats['totalTrails']} 條唯一步道（原始 {stats['rawRows']} 筆入口）")
    print(f"   座標轉換：{stats['coordSystems']}")
    print(f"   今日路況：{stats['byStatus']}（官方警示共 {stats['openNotices']} 則）")
    print(f"   難度分布：{stats['byDifficulty']} | 路程時間：{stats['byTour']}")
    print(f"   縣市前 8 名：{dict(list(stats['byCounty'].items())[:8])}")
    print("=" * 68)

    if args.write:
        if len(trails) < args.min_trails:
            print(f"❌ 步道數 {len(trails)} 低於安全門檻 {args.min_trails}，取消寫入。", file=sys.stderr)
            return 2

        payload = {
            "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "authority": "農業部林業及自然保育署（台灣山林悠遊網開放資料）",
            "stats": {
                "total": stats["totalTrails"],
                "byStatus": stats["byStatus"],
                "byDifficulty": stats["byDifficulty"],
                "byCounty": stats["byCounty"],
            },
            "trails": trails,
        }

        serialized = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        for out_path in (OUT_NEXT_JSON, OUT_ASSETS_JSON):
            os.makedirs(os.path.dirname(out_path), exist_ok=True)
            with open(out_path, "w", encoding="utf-8") as f:
                f.write(serialized)
            print(f"✅ 已寫出：{out_path} ({os.path.getsize(out_path) / 1024:.1f} KB)")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
