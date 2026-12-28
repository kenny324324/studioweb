#!/usr/bin/env python3
"""
交通部觀光署「全台露營場資料」（政府資料開放平臺 dataset/132066）抓取、正規化與靜態 JSON 產出腳本。

資料來源（官方開放資料，每 3 個月更新，免 API Key）：
  CSV：https://media.taiwan.net.tw/od/04_TD/%E5%85%A8%E5%8F%B0%E9%9C%B2%E7%87%9F%E5%A0%B4%E8%B3%87%E6%96%99.csv

常用指令：
  # 線上抓取最新 CSV 並產出精簡靜態 JSON
  python3 scripts/fetch-camping.py --write

  # 離線讀取已下載 CSV
  python3 scripts/fetch-camping.py --csv-file /path/to/camping.csv --write
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import re
import ssl
import sys
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Any

CAMPING_CSV_URL = (
    "https://media.taiwan.net.tw/od/04_TD/"
    "%E5%85%A8%E5%8F%B0%E9%9C%B2%E7%87%9F%E5%A0%B4%E8%B3%87%E6%96%99.csv"
)
DATASET_PAGE_URL = "https://data.gov.tw/dataset/132066"
DEFAULT_DATA_DATE = "2026-09-15"

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_NEXT_JSON = os.path.join(REPO_ROOT, "next", "src", "data", "camping.json")
OUT_ASSETS_JSON = os.path.join(REPO_ROOT, "assets", "camping", "camping.json")

LEGAL_COL = "符合相關法規露營場／違反相關法規露營場"


def _open_url(url: str, timeout: int, bypass_proxy: bool = False) -> bytes:
    headers = {
        "User-Agent": "Kennicraft-Camping-Sync/1.0 (+https://kennicraft.com/camping/)",
        "Accept": "text/csv, */*",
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


def fetch_csv_bytes(url: str, timeout: int = 45) -> bytes:
    try:
        return _open_url(url, timeout=timeout, bypass_proxy=False)
    except urllib.error.URLError as exc:
        if "Connection refused" in str(exc):
            return _open_url(url, timeout=timeout, bypass_proxy=True)
        raise


def normalize_phone(raw: str, is_mobile: bool = False) -> str:
    s = raw.strip()
    if not s:
        return ""
    # 政府 CSV 常因 Excel 匯出吃掉台灣電話或手機前導 0（如 921099666 → 0921099666）
    digits = re.sub(r"[^0-9]", "", s)
    if is_mobile and re.fullmatch(r"9\d{8}", digits):
        return f"0{digits[:3]}-{digits[3:6]}-{digits[6:]}"
    if is_mobile and re.fullmatch(r"09\d{8}", digits):
        return f"{digits[:4]}-{digits[4:7]}-{digits[7:]}"
    if not is_mobile and re.fullmatch(r"[2-8]\d{7,8}", digits):
        return f"0{digits}"
    return s


def normalize_url(raw: str) -> str:
    s = raw.strip()
    if not s:
        return ""
    if s.startswith(("http://", "https://")):
        return s
    if s.startswith("www."):
        return "https://" + s
    return ""


def parse_coord(lat_raw: str, lng_raw: str) -> tuple[float, float] | None:
    try:
        lat = float(lat_raw.strip())
        lng = float(lng_raw.strip())
    except (ValueError, TypeError):
        return None
    if 21.5 <= lat <= 26.5 and 118.0 <= lng <= 123.5:
        return round(lat, 6), round(lng, 6)
    # 少數資料可能經緯度寫反
    if 21.5 <= lng <= 26.5 and 118.0 <= lat <= 123.5:
        return round(lng, 6), round(lat, 6)
    return None


def fix_mojibake(text: str) -> str:
    """修正政府 CSV 常見 UTF-8 被誤當 Latin-1 存檔產生的引號亂碼（如 Oâ€™GLAMPING → O'GLAMPING）。"""
    return (
        text.replace("â\x80\x99", "'")
        .replace("â\x80\x98", "'")
        .replace("â\x80\x9c", '"')
        .replace("â\x80\x9d", '"')
        .replace("â€™", "'")
        .replace("â€˜", "'")
        .replace("â€œ", '"')
        .replace("â€“", "-")
        .replace("â€”", "—")
    )


def normalize_campsites(rows: list[dict[str, str]]) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    camps: list[dict[str, Any]] = []
    county_total: Counter[str] = Counter()
    county_legal: Counter[str] = Counter()
    violation_counter: Counter[str] = Counter()
    ind_count = 0
    geocoded_count = 0

    for idx, row in enumerate(rows, start=1):
        name = fix_mojibake((row.get("露營場名稱") or "").strip())
        if not name:
            continue

        county = (row.get("縣市別") or "").replace("臺", "台").strip() or "其他"
        district = (row.get("鄉/鎮/市/區") or "").strip()
        address = (row.get("地址") or "").strip()
        legal_raw = (row.get(LEGAL_COL) or "").strip()
        is_legal = "符合" in legal_raw and "違反" not in legal_raw
        violation = (row.get("違反相關法規") or "").strip()
        is_ind = (row.get("是否有在原民區") or "").strip() == "是"
        phone = normalize_phone(row.get("電話") or "", is_mobile=False)
        mobile = normalize_phone(row.get("手機") or "", is_mobile=True)
        website = normalize_url(row.get("網站") or "")
        est = (row.get("露營場設置時間") or "").strip()
        op_status = (row.get("營業狀態") or "營業中").strip()

        coord = parse_coord(row.get("緯度") or "", row.get("經度") or "")
        if coord:
            geocoded_count += 1

        county_total[county] += 1
        if is_legal:
            county_legal[county] += 1
        else:
            if violation:
                violation_counter[violation] += 1
        if is_ind:
            ind_count += 1

        entry: dict[str, Any] = {
            "id": f"C{idx:04d}",
            "n": name,
            "c": county,
            "d": district,
            "ok": is_legal,
            "ind": is_ind,
        }
        if coord:
            entry["lt"] = coord[0]
            entry["lg"] = coord[1]
        if address:
            entry["a"] = address
        if phone:
            entry["t"] = phone
        if mobile:
            entry["m"] = mobile
        if website:
            entry["w"] = website
        if violation and not is_legal:
            entry["v"] = violation
        if est:
            entry["est"] = est
        if op_status and op_status != "營業中":
            entry["op"] = op_status

        camps.append(entry)

    # 穩定排序：縣市 → 合法優先 → 名稱，確保每次同步 diff 乾淨
    camps.sort(key=lambda x: (x["c"], 0 if x["ok"] else 1, x["d"], x["n"]))
    # 重新編號讓 ID 穩定
    for i, item in enumerate(camps, start=1):
        item["id"] = f"C{i:04d}"

    by_county = []
    for county, total in county_total.most_common():
        legal = county_legal[county]
        by_county.append({
            "county": county,
            "total": total,
            "legal": legal,
            "illegal": total - legal,
            "legalRate": round(legal * 100.0 / total, 1) if total else 0.0,
        })

    legal_total = sum(county_legal.values())
    stats = {
        "total": len(camps),
        "legal": legal_total,
        "illegal": len(camps) - legal_total,
        "legalRate": round(legal_total * 100.0 / len(camps), 1) if camps else 0.0,
        "indigenous": ind_count,
        "geocoded": geocoded_count,
        "byCounty": by_county,
        "topViolations": [
            {"reason": k, "count": v} for k, v in violation_counter.most_common(10)
        ],
    }
    return camps, stats


def main() -> int:
    parser = argparse.ArgumentParser(description="抓取與轉換交通部觀光署全台露營場資料")
    parser.add_argument("--csv-file", help="離線讀取已下載的 CSV 檔案")
    parser.add_argument("--data-date", default=DEFAULT_DATA_DATE, help="資料集官方基準日（YYYY-MM-DD）")
    parser.add_argument("--min-camps", type=int, default=1000, help="安全門檻：少於此筆數拒絕覆寫")
    parser.add_argument("--write", action="store_true", help="寫出靜態 JSON 到網站專案")
    args = parser.parse_args()

    try:
        if args.csv_file:
            with open(args.csv_file, "rb") as f:
                raw_bytes = f.read()
        else:
            print(f"正在抓取觀光署全台露營場 CSV：{CAMPING_CSV_URL}")
            raw_bytes = fetch_csv_bytes(CAMPING_CSV_URL)
    except Exception as exc:
        print(f"❌ 抓取失敗：{exc}", file=sys.stderr)
        return 1

    text = raw_bytes.decode("utf-8-sig", errors="replace")
    rows = list(csv.DictReader(io.StringIO(text)))
    camps, stats = normalize_campsites(rows)

    print("=" * 68)
    print(f"⛺ 全台露營場整合報告：共 {stats['total']} 家（合法 {stats['legal']} 家 / {stats['legalRate']}%｜違反法規 {stats['illegal']} 家）")
    print(f"   含經緯度座標：{stats['geocoded']}/{stats['total']}｜原民區：{stats['indigenous']} 家")
    print("   前 10 大縣市合法率：")
    for c in stats["byCounty"][:10]:
        print(f"     {c['county']}: {c['total']} 家（合法 {c['legal']} / {c['legalRate']}%）")
    print("=" * 68)

    if args.write:
        if len(camps) < args.min_camps:
            print(f"❌ 筆數 {len(camps)} 低於門檻 {args.min_camps}，取消寫入。", file=sys.stderr)
            return 2

        payload = {
            "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "dataDate": args.data_date,
            "datasetId": "132066",
            "datasetUrl": DATASET_PAGE_URL,
            "authority": "交通部觀光署（政府資料開放平臺：全台露營場資料）",
            "stats": stats,
            "camps": camps,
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
