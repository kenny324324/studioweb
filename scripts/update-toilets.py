#!/usr/bin/env python3
"""
生成 FindToilets 網頁版與 Astro 地區頁共用的 toilets.json。
對齊 App 的分組邏輯：按地址分組 → 20m 座標合併 → 提取基底名稱 → 樓層分組。

支援兩種資料來源：
1. --source api   ：直接呼叫環境部 OpenData API v2 (fac_p_07)，適合 GitHub Actions 每月自動同步。
                    需透過環境變數 MOENV_API_KEY 或 --api-key 提供免費申請的環境部金鑰。
2. --source local ：讀取本機 Swift App 的 toilet.json（向下相容既有本機手動轉檔流程）。

輸出會同步寫入以下兩個路徑，避免網頁地圖與 Astro 地區頁資料不同步：
- assets/findtoilet/toilets.json
- next/src/data/toilets.json
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import ssl
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from typing import Any

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DEFAULT_LOCAL_INPUT = os.path.join(
    os.path.dirname(__file__), "..", "..", "Swift", "Toilet", "Toilet", "Models", "toilet.json"
)
OUTPUT_PATHS = [
    os.path.join(REPO_ROOT, "assets", "findtoilet", "toilets.json"),
    os.path.join(REPO_ROOT, "next", "src", "data", "toilets.json"),
]

MOENV_API_BASE = "https://data.moenv.gov.tw/api/v2/fac_p_07"
PAGE_LIMIT = 1000
MIN_RAW_RECORDS_DEFAULT = 30000
MIN_LOCATIONS_DEFAULT = 10000

CAT_MAP = {
    "宗教禮儀場所": "宗教",
    "商業營業場所": "商業",
    "交通": "交通",
    "文化育樂活動場所": "文教",
    "公園": "公園",
    "觀光地區及風景區": "景點",
    "社福機構、集會場所": "社福",
    "民眾洽公場所": "政府",
    "其他": "其他",
    "休閒娛樂場所": "休閒",
}
GRADE_MAP = {"特優級": 1, "優等級": 2, "普通級": 3, "不合格": 4}

# Toilet type suffixes to remove when extracting base name
TYPE_SUFFIXES = [
    "-女廁所", "-男廁所", "-無障礙廁所", "-親子廁所", "-性別友善廁所", "-混合廁所",
    "-女廁", "-男廁", "-無障礙", "-親子", "-性別友善", "-混合",
    "-混合廁",
]

# Unclosed parenthesized tail labels that represent complete, meaningful sub-locations
COMPLETE_PARENS_TAILS: dict[str, str] = {
    "行政大樓": "行政大樓",
    "田徑場": "田徑場",
    "北上": "北上",
    "南下": "南下",
    "前站": "前站",
    "後站": "後站",
    "110市政府站出口": "110市政府站",
    "Y": "Y 區",
}


def normalize_location_name(name: str, address: str = "") -> str:
    """
    正規化合併後場所名稱：
    1. 移除空白括號 () / （）與多餘尾碼
    2. 統一混用全形／半形括號（例如「壽山動物園（動-公-6)」）
    3. 修復 common prefix 截斷造成的不成對括號（保留完整有意義子區域，移除殘缺開括號與截斷片段）
    4. 若名稱本身為地址截斷版本，還原為完整地址交由前端以「來源僅提供地址」呈現
    """
    s = name.strip()
    addr = address.strip()
    if not s:
        return s

    # Case 0: 名稱是地址截斷版（例如「...2號(籃球場旁」對照完整地址「...2號(籃球場旁)」）
    if addr and addr.startswith(s) and len(addr) > len(s):
        open_diff = (s.count("(") + s.count("（")) - (s.count(")") + s.count("）"))
        if open_diff > 0:
            return addr

    # Remove empty parens left after floor stripping, e.g. "臺中市霧峰區公所()", "誠品生活480 ()"
    s = re.sub(r"\s*[（(]\s*[）)]", "", s)
    # Remove leftover gender suffix right after empty-paren strip, e.g. "杏豐醫院()-男"
    s = re.sub(r"-(?:男廁所|女廁所|男廁|女廁|男|女|混合廁|混合)$", "", s)

    # Fix mixed full/half-width parens when total counts match, e.g. "壽山動物園（動-公-6)"
    total_open = s.count("(") + s.count("（")
    total_close = s.count(")") + s.count("）")
    if total_open == total_close and (s.count("(") != s.count(")") or s.count("（") != s.count("）")):
        s = s.replace("(", "（").replace(")", "）")

    # Fix unclosed opening parens caused by character-level common prefix truncation
    while (s.count("(") + s.count("（")) > (s.count(")") + s.count("）")):
        last_half = s.rfind("(")
        last_full = s.rfind("（")
        idx = max(last_half, last_full)
        if idx < 0:
            break
        before = s[:idx].rstrip(" -/、")
        tail = s[idx + 1 :].strip(" /、-")
        if not tail:
            s = before
        elif tail in COMPLETE_PARENS_TAILS:
            s = f"{before}（{COMPLETE_PARENS_TAILS[tail]}）"
        else:
            # Truncated partial fragment like "(館", "(室", "(近", "(男女", "(11", "(入口", "(崇德"
            s = before
            s = re.sub(r"-(?:混合廁|混合|男廁|女廁)$", "", s).strip()

    # Final cleanup of dangling separators and extra spaces
    s = re.sub(r"[-/]+$", "", s).strip()
    s = re.sub(r"\s{2,}", " ", s)
    return s


def clean_address(address: str) -> str:
    """清理環境部原始地址前導亂碼字元（例如 '?連江縣...'）。"""
    return re.sub(r"^[?？\s]+", "", address or "").strip()


def get_ci(record: dict[str, Any], *keys: str, default: str = "") -> str:
    """大小寫不敏感讀取欄位（相容環境部 API v2 大小寫差異與 App toilet.json）。"""
    for k in keys:
        if k in record and record[k] is not None:
            return str(record[k])
    lower_map = {k.lower(): v for k, v in record.items()}
    for k in keys:
        val = lower_map.get(k.lower())
        if val is not None:
            return str(val)
    return default


def normalize_raw_record(raw: dict[str, Any]) -> dict[str, Any]:
    """將環境部 API v2 或本機 Swift JSON 統一為腳本內部欄位。"""
    return {
        "name": get_ci(raw, "name", "Name").strip(),
        "address": get_ci(raw, "address", "Address").strip(),
        "latitude": get_ci(raw, "latitude", "Latitude").strip(),
        "longitude": get_ci(raw, "longitude", "Longitude").strip(),
        "grade": get_ci(raw, "grade", "Grade").strip(),
        "type": get_ci(raw, "type", "Type").strip(),
        "type2": get_ci(raw, "type2", "Type2").strip(),
        "diaper": get_ci(raw, "diaper", "Diaper", default="0").strip(),
    }


def fetch_moenv_page(api_key: str, offset: int, limit: int, retries: int = 3) -> tuple[list[dict[str, Any]], int | None]:
    params = urllib.parse.urlencode({
        "offset": offset,
        "limit": limit,
        "format": "json",
        "api_key": api_key,
    })
    url = f"{MOENV_API_BASE}?{params}"
    headers = {
        "User-Agent": "Kennicraft-FindToilets-Sync/1.0 (+https://kennicraft.com/findtoilet/)",
        "Accept": "application/json",
    }

    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers=headers)
            try:
                with urllib.request.urlopen(req, timeout=45) as resp:
                    body = resp.read()
            except urllib.error.URLError as exc:
                if isinstance(exc.reason, ssl.SSLError):
                    ctx = ssl.create_default_context()
                    ctx.check_hostname = False
                    ctx.verify_mode = ssl.CERT_NONE
                    with urllib.request.urlopen(req, timeout=45, context=ctx) as resp:
                        body = resp.read()
                else:
                    raise

            payload = json.loads(body.decode("utf-8-sig", errors="replace"))
            if isinstance(payload, list):
                return payload, None
            if isinstance(payload, dict):
                records = payload.get("records")
                if not isinstance(records, list):
                    raise ValueError(f"API 回應缺少 records 陣列：{list(payload.keys())}")
                total_raw = payload.get("total")
                total = int(total_raw) if str(total_raw).isdigit() else None
                return records, total
            raise ValueError(f"未預期的回應型別：{type(payload).__name__}")
        except Exception as exc:
            last_err = exc
            if attempt < retries:
                wait = attempt * 3
                print(f"⚠️ offset={offset} 第 {attempt} 次抓取失敗（{exc}），{wait} 秒後重試...", file=sys.stderr)
                time.sleep(wait)

    raise RuntimeError(f"抓取 offset={offset} 連續 {retries} 次失敗：{last_err}")


def fetch_all_from_moenv(api_key: str, max_pages: int = 200) -> list[dict[str, Any]]:
    all_records: list[dict[str, Any]] = []
    offset = 0
    total_expected: int | None = None

    for page in range(1, max_pages + 1):
        records, total = fetch_moenv_page(api_key, offset, PAGE_LIMIT)
        if total is not None and total_expected is None:
            total_expected = total
            print(f"環境部 API 回報總筆數：{total_expected}")

        if not records:
            break

        all_records.extend(records)
        if page % 10 == 0 or len(records) < PAGE_LIMIT:
            print(f"已抓取 {len(all_records)} 筆（offset={offset}）")

        if len(records) < PAGE_LIMIT:
            break
        if total_expected is not None and len(all_records) >= total_expected:
            break
        offset += PAGE_LIMIT

    return all_records


def extract_floor(name: str) -> tuple[str, int]:
    """Extract floor info from toilet name. Match App logic."""
    m = re.search(r"[Bb](\d+)", name)
    if m:
        num = int(m.group(1))
        return f"B{num}", -num
    m = re.search(r"地下(\d+)", name)
    if m:
        num = int(m.group(1))
        return f"B{num}", -num
    m = re.search(r"(?<![0-9-])(\d+)F\b", name, re.IGNORECASE)
    if m:
        num = int(m.group(1))
        return f"{num}F", num
    m = re.search(r"(\d+)[樓層]", name)
    if m:
        num = int(m.group(1))
        return f"{num}F", num
    return "1F", 1


def clean_name(name: str) -> str:
    """Remove floor info and type suffix from toilet name to get base location name."""
    clean = name
    for suffix in TYPE_SUFFIXES:
        if clean.endswith(suffix):
            clean = clean[: -len(suffix)]
            break

    clean = re.sub(r"\s*[（(]\s*(?:男廁所|女廁所|無障礙廁所|親子廁所|性別友善廁所|混合廁所|男廁|女廁|男|女|男女|無障礙|親子|性別友善)\s*[）)]$", "", clean)
    clean = re.sub(r"-?[Bb]\d+(?:樓|F)?-?", "", clean)
    clean = re.sub(r"-?地下\d+樓-?", "", clean)
    clean = re.sub(r"(?<![0-9])(\d{1,2})F(?![a-zA-Z0-9])", "", clean)
    clean = re.sub(r"(\d{1,2})[樓層]", "", clean)
    clean = re.sub(r"\s*[（(]\s*[）)]", "", clean)

    clean = re.sub(r"-+$", "", clean)
    clean = re.sub(r"^-+", "", clean)
    clean = re.sub(r"--+", "-", clean)
    return clean.strip()


def find_common_prefix(names: list[str]) -> str:
    if not names:
        return ""
    prefix = names[0]
    for name in names[1:]:
        while not name.startswith(prefix) and prefix:
            prefix = prefix[:-1]
    return normalize_location_name(prefix)


def extract_location_name(toilets: list[dict[str, Any]], address: str = "") -> str:
    if not toilets:
        return ""
    cleaned = [clean_name(t.get("name", "")) for t in toilets]
    cleaned = [n for n in cleaned if n]
    if not cleaned:
        return normalize_location_name(toilets[0].get("name", ""), address)
    prefix = find_common_prefix(cleaned)
    if prefix and len(prefix) >= 2:
        return normalize_location_name(prefix, address)
    counts = Counter(cleaned)
    return normalize_location_name(counts.most_common(1)[0][0], address)


def haversine(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(dlng / 2) ** 2
    )
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def get_type_flag(t_type: str) -> int:
    flags = {
        "女廁所": 1,
        "男廁所": 2,
        "無障礙廁所": 4,
        "親子廁所": 8,
        "性別友善廁所": 16,
        "混合廁所": 3,
    }
    return flags.get(t_type, 0)


def transform_toilets(raw_data: list[dict[str, Any]]) -> list[dict[str, Any]]:
    valid: list[dict[str, Any]] = []
    for item in raw_data:
        t = normalize_raw_record(item)
        try:
            lat = float(t.get("latitude", "0"))
            lng = float(t.get("longitude", "0"))
        except (ValueError, TypeError):
            continue
        if 21.5 < lat < 26.5 and 118.0 < lng < 123.0:
            t["_lat"] = lat
            t["_lng"] = lng
            valid.append(t)

    print(f"Valid records: {len(valid)}")

    # === Step 1: Group by address (like App) ===
    addr_groups: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for t in valid:
        addr = t.get("address", "").strip()
        if addr:
            addr_groups[addr].append(t)
        else:
            key = f"{round(t['_lat'], 4)},{round(t['_lng'], 4)}"
            addr_groups[key].append(t)

    print(f"Address groups: {len(addr_groups)}")

    locations = []
    for addr in sorted(addr_groups.keys()):
        toilets = addr_groups[addr]
        avg_lat = sum(t["_lat"] for t in toilets) / len(toilets)
        avg_lng = sum(t["_lng"] for t in toilets) / len(toilets)
        locations.append({
            "toilets": toilets,
            "lat": avg_lat,
            "lng": avg_lng,
            "address": toilets[0].get("address", ""),
        })

    # === Step 2: Merge locations within 20m (like App) ===
    merge_threshold = 20.0
    merged = []
    used: set[int] = set()

    # 確保排序具決定性，避免相同資料每次產出不同順序
    locations.sort(key=lambda loc: (loc["lat"], loc["lng"], loc["address"]))

    for i, loc in enumerate(locations):
        if i in used:
            continue
        group = [loc]
        used.add(i)

        for j in range(i + 1, len(locations)):
            if j in used:
                continue
            if locations[j]["lat"] - loc["lat"] > 0.0003:
                break
            dist = haversine(loc["lat"], loc["lng"], locations[j]["lat"], locations[j]["lng"])
            if dist <= merge_threshold:
                group.append(locations[j])
                used.add(j)

        all_toilets = []
        for g in group:
            all_toilets.extend(g["toilets"])
        avg_lat = sum(t["_lat"] for t in all_toilets) / len(all_toilets)
        avg_lng = sum(t["_lng"] for t in all_toilets) / len(all_toilets)

        merged.append({
            "toilets": all_toilets,
            "lat": avg_lat,
            "lng": avg_lng,
            "address": group[0]["address"],
        })

    print(f"After 20m merge: {len(merged)}")

    # === Step 3: Build output with floor grouping ===
    result: list[dict[str, Any]] = []
    multi_floor_count = 0

    for loc in merged:
        toilets = loc["toilets"]
        addr = clean_address(loc["address"])
        name = extract_location_name(toilets, addr)

        grade = 0
        for t in toilets:
            g = GRADE_MAP.get(t.get("grade", ""), 0)
            if g and (not grade or g < grade):
                grade = g

        cat = ""
        for t in toilets:
            type2 = t.get("type2", "")
            if type2 and type2 in CAT_MAP:
                cat = CAT_MAP[type2]
                break

        has_diaper = any(t.get("diaper", "0") in ("1", "Y", "y", "true", "True", "有") for t in toilets)

        floors_dict: dict[str, dict[str, Any]] = defaultdict(
            lambda: {"fn": "", "fo": 0, "types": set()}
        )
        for t in toilets:
            fn, fo = extract_floor(t.get("name", ""))
            key = f"{fn}-{fo}"
            floors_dict[key]["fn"] = fn
            floors_dict[key]["fo"] = fo
            t_type = t.get("type", "")
            if t_type and t_type not in ("特優級",) and "場所" not in t_type and "風景區" not in t_type:
                floors_dict[key]["types"].add(t_type)

        all_flags = 0
        floors_list = []
        for floor in floors_dict.values():
            f_bits = 0
            for tt in floor["types"]:
                f_bits |= get_type_flag(tt)
            all_flags |= f_bits
            floors_list.append({"fn": floor["fn"], "fo": floor["fo"], "f": f_bits})
        if has_diaper:
            all_flags |= 32

        floors_list.sort(key=lambda x: (x["fo"], x["fn"]))

        entry: dict[str, Any] = {
            "n": name,
            "a": addr,
            "lt": round(loc["lat"], 6),
            "lg": round(loc["lng"], 6),
            "g": grade,
            "c": cat,
            "f": all_flags,
            "tc": len(toilets),
        }
        if len(floors_list) > 1:
            entry["fl"] = floors_list
            multi_floor_count += 1

        result.append(entry)

    # 穩定排序，讓 GitHub Actions diff 只在資料真的異動時觸發 commit
    result.sort(key=lambda e: (e["lt"], e["lg"], e["a"], e["n"]))

    print(f"Total locations: {len(result)}")
    print(f"Multi-floor: {multi_floor_count}")
    return result


def normalize_existing_dataset(entries: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], int, int]:
    """對既有已合併的 toilets.json 套用相同的名稱與地址正規化規則。"""
    name_changed = 0
    addr_changed = 0
    updated: list[dict[str, Any]] = []
    for entry in entries:
        item = dict(entry)
        old_a = item.get("a", "")
        new_a = clean_address(old_a)
        if new_a != old_a:
            item["a"] = new_a
            addr_changed += 1
        old_n = item.get("n", "")
        new_n = normalize_location_name(old_n, new_a)
        if new_n != old_n:
            item["n"] = new_n
            name_changed += 1
        updated.append(item)
    return updated, name_changed, addr_changed


def main() -> int:
    parser = argparse.ArgumentParser(description="更新 FindToilets 公廁靜態資料集")
    parser.add_argument(
        "--source",
        choices=("api", "local", "normalize"),
        default="local",
        help="資料來源：api（環境部 OpenData v2 fac_p_07）、local（Swift App toilet.json）或 normalize（正規化既有 toilets.json）",
    )
    parser.add_argument("--api-key", default=os.environ.get("MOENV_API_KEY", ""), help="環境部 OpenData API Key")
    parser.add_argument("--input", default=DEFAULT_LOCAL_INPUT, help="local 模式輸入檔案路徑")
    parser.add_argument("--min-raw", type=int, default=MIN_RAW_RECORDS_DEFAULT, help="安全門檻：最少原始筆數")
    parser.add_argument("--min-locations", type=int, default=MIN_LOCATIONS_DEFAULT, help="安全門檻：最少合併地點數")
    parser.add_argument("--dry-run", action="store_true", help="僅轉換並檢查筆數，不寫入檔案")
    args = parser.parse_args()

    if args.source == "normalize":
        src_path = OUTPUT_PATHS[1]
        print(f"正規化既有資料集：{src_path}")
        with open(src_path, "r", encoding="utf-8") as f:
            existing = json.load(f)
        result, n_chg, a_chg = normalize_existing_dataset(existing)
        print(f"已正規化：名稱異動 {n_chg} 筆、地址異動 {a_chg} 筆（總地點數 {len(result)}）")
    elif args.source == "api":
        if not args.api_key.strip():
            print("❌ --source api 需要提供 MOENV_API_KEY 環境變數或 --api-key 參數。", file=sys.stderr)
            return 1
        print(f"從環境部 OpenData API ({MOENV_API_BASE}) 抓取最新全國公廁資料...")
        raw_data = fetch_all_from_moenv(args.api_key.strip())
        if len(raw_data) < args.min_raw:
            print(
                f"❌ 安全檢查未通過：原始筆數 {len(raw_data)} 低於門檻 {args.min_raw}，拒絕覆寫既有資料。",
                file=sys.stderr,
            )
            return 2
        result = transform_toilets(raw_data)
    else:
        print(f"從本機檔案讀取：{args.input}")
        with open(args.input, "r", encoding="utf-8-sig") as f:
            raw_data = json.load(f)
        if len(raw_data) < args.min_raw:
            print(
                f"❌ 安全檢查未通過：原始筆數 {len(raw_data)} 低於門檻 {args.min_raw}，拒絕覆寫既有資料。",
                file=sys.stderr,
            )
            return 2
        result = transform_toilets(raw_data)

    if len(result) < args.min_locations:
        print(
            f"❌ 安全檢查未通過：合併地點數 {len(result)} 低於門檻 {args.min_locations}，拒絕覆寫既有資料。",
            file=sys.stderr,
        )
        return 2

    if args.dry_run:
        print("💡 dry-run 完成，未寫入檔案。")
        return 0

    serialized = json.dumps(result, ensure_ascii=False, separators=(",", ":"))
    for out_path in OUTPUT_PATHS:
        os.makedirs(os.path.dirname(out_path), exist_ok=True)
        with open(out_path, "w", encoding="utf-8") as f:
            f.write(serialized)
        size_mb = os.path.getsize(out_path) / 1024 / 1024
        print(f"✅ Saved: {out_path} ({size_mb:.2f} MB)")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
