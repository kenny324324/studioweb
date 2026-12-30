/**
 * findtoilet 地區頁分群邏輯與全站統一公廁口徑。
 * 與 scripts/update-toilets.py 及 scripts/generate-regional-pages.py 對齊。
 */
import rawData from "../data/toilets.json";

export interface Toilet {
  /** 名稱 */
  n: string;
  /** 地址 */
  a: string;
  /** 緯度 */
  lt: number;
  /** 經度 */
  lg: number;
  /** 環境部評等 1=特優級 2=優等級 3=普通級 4=不合格 */
  g?: number;
  /** 場所類別 */
  c?: string;
  /** 設施 bitmask */
  f?: number;
  /** 環境部列管公廁紀錄數（男女／無障礙／樓層分別列管，非隔間數） */
  tc?: number;
}

export const BASE_URL = "https://kennicraft.com";

/** 環境部資料集公開快照查核日期 */
export const TOILET_SNAPSHOT_DATE = "2026-12-30";

/** 環境部政府資料開放平臺來源網址 */
export const MOENV_SOURCE_URL = "https://data.moenv.gov.tw/";

/** 行政區頁面產生門檻：少於此數量不產生獨立頁 */
export const MIN_TOILETS_PER_DISTRICT = 3;

/** 行政區頁面建立搜尋索引與納入 Sitemap 門檻（低於此門檻採 noindex,follow 避免薄內容稀釋） */
export const INDEXABLE_TOILETS_THRESHOLD = 20;

export const GRADE_LABELS: Record<number, string> = {
  1: "特優級",
  2: "優等級",
  3: "普通級",
  4: "不合格",
};

/** 場域類型分組定義與進出／開放時段提醒 */
export interface VenueGroupMeta {
  id: string;
  label: string;
  icon: string;
  categories: string[];
  accessNote: string;
}

export const VENUE_GROUPS: VenueGroupMeta[] = [
  {
    id: "transport",
    label: "交通轉運（車站／捷運／停車場）",
    icon: "directions_bus",
    categories: ["交通"],
    accessNote: "多配合營運或停車場開放時段；捷運付費區內外位置與跨閘門協助請依各站務公告為準。",
  },
  {
    id: "park",
    label: "公園與觀光景點",
    icon: "park",
    categories: ["公園", "景點"],
    accessNote: "戶外公園與風景區公廁請留意夜間照明、安全與園區開放管制時間。",
  },
  {
    id: "commercial",
    label: "商業營業場所（百貨／超商／加油站）",
    icon: "store",
    categories: ["商業"],
    accessNote: "百貨與商場僅於營業時間開放；加油站與超商實際開放與夜間借用依現場門市公告為準。",
  },
  {
    id: "culture",
    label: "文教與休閒運動場館",
    icon: "school",
    categories: ["文教", "休閒"],
    accessNote: "學校、圖書館、展館與運動場館多限開館時段，遇賽事、休館日或夜間可能管制進出。",
  },
  {
    id: "civic",
    label: "公務機關與社福集會場所",
    icon: "account_balance",
    categories: ["政府", "社福"],
    accessNote: "多屬平日白天辦公或活動開館時段對外開放，週末假日與晚間原則上不對外開放。",
  },
  {
    id: "other",
    label: "宗教場所與其他列管公廁",
    icon: "temple_buddhist",
    categories: ["宗教", "其他"],
    accessNote: "開放時段與進出方式依各管理單位現場公告為準。",
  },
];

export function getVenueGroupId(category?: string): string {
  const c = (category || "其他").trim() || "其他";
  const found = VENUE_GROUPS.find((g) => g.categories.includes(c));
  return found ? found.id : "other";
}

export interface ToiletDisplayInfo {
  /** 畫面上呈現的主名稱（不直接以純地址充當景點名） */
  displayName: string;
  /** 地址文字 */
  address: string;
  /** 原始資料僅提供地址、無獨立場所名稱 */
  addressOnly: boolean;
}

/** 判斷是否為環境部原始資料僅提供地址（名稱與地址相同） */
export function isAddressOnlyToilet(t: Toilet): boolean {
  const n = (t.n ?? "").trim();
  const a = (t.a ?? "").trim();
  if (!n || !a) return false;
  return n === a;
}

/** 格式化公廁顯示名稱：對「來源僅提供地址」改以清楚場域標籤呈現 */
export function formatToiletDisplay(t: Toilet): ToiletDisplayInfo {
  const n = (t.n ?? "").trim();
  const a = (t.a ?? "").trim();
  if (isAddressOnlyToilet(t)) {
    const catLabel = t.c && t.c !== "其他" ? `${t.c}場域列管公廁` : "環境部列管公廁";
    return {
      displayName: catLabel,
      address: a,
      addressOnly: true,
    };
  }
  return {
    displayName: n || "環境部列管公廁",
    address: a,
    addressOnly: false,
  };
}

/** 依設施 bitmask 轉為可讀標籤 */
export function facilityLabels(f?: number): string[] {
  const bits = f ?? 0;
  const out: string[] = [];
  if (bits & 4) out.push("無障礙");
  if (bits & 8) out.push("親子");
  if (bits & 32) out.push("尿布台");
  if (bits & 16) out.push("性別友善");
  return out;
}

/** 臺 → 台 正規化 */
export function normalizeCity(name: string): string {
  return name.replace(/臺/g, "台");
}

/** 縣市 → slug 對照 */
export const CITY_SLUGS: Record<string, string> = {
  台北市: "taipei", 新北市: "newtaipei", 桃園市: "taoyuan",
  台中市: "taichung", 台南市: "tainan", 高雄市: "kaohsiung",
  基隆市: "keelung", 新竹市: "hsinchu-city", 新竹縣: "hsinchu",
  苗栗縣: "miaoli", 彰化縣: "changhua", 南投縣: "nantou",
  雲林縣: "yunlin", 嘉義市: "chiayi-city", 嘉義縣: "chiayi",
  屏東縣: "pingtung", 宜蘭縣: "yilan", 花蓮縣: "hualien",
  台東縣: "taitung", 澎湖縣: "penghu", 金門縣: "kinmen",
  連江縣: "lienchiang",
};

const SUFFIX_RE = /[鄉鎮市區]$/;
const SUFFIXES = "鄉鎮市區";

/** 區域名稱 → URL slug（去掉鄉鎮市區後綴，例：板橋區 → 板橋） */
export function districtSlug(districtName: string): string {
  return districtName.replace(SUFFIX_RE, "").toLowerCase();
}

/** 從地址提取區域名稱（含全形空格正規化） */
export function extractDistrict(address: string): string | null {
  const m = address.match(/^.{3}(.{2,3}[鄉鎮市區])/);
  if (!m) return null;
  const district = m[1].replace(/　/g, "").replace(/ /g, "");
  if (district.length < 2) return null;
  return district;
}

/**
 * 合併貪婪比對造成的錯誤區名。
 */
export function mergeBogusDistricts(
  districts: Map<string, Toilet[]>,
): Map<string, Toilet[]> {
  const bases = new Map<string, string>();
  for (const d of districts.keys()) {
    if (d !== "其他") bases.set(d.replace(SUFFIX_RE, ""), d);
  }
  const merged = new Map<string, Toilet[]>();
  for (const [d, toilets] of districts) {
    let target = d;
    if (d !== "其他") {
      const base = d.replace(SUFFIX_RE, "");
      if (base && SUFFIXES.includes(base[base.length - 1])) {
        const inner = base.slice(0, -1);
        const normal = bases.get(inner);
        if (normal !== undefined && normal !== d) {
          target = normal;
        }
      }
    }
    if (!merged.has(target)) merged.set(target, []);
    merged.get(target)!.push(...toilets);
  }
  return merged;
}

/**
 * 解析縣市與鄉鎮市區（補救原始資料缺標準三字縣市前綴的 20 筆紀錄，
 * 讓地區總覽與互動地圖全站總數完全一致，且不更動既有行政區網址結構）。
 */
function resolveCityAndDistrict(d: Toilet): { city: string; district: string } | null {
  const addr = (d.a ?? "").replace(/^[?？\s]+/, "").trim();
  if (addr.length >= 3) {
    const city3 = normalizeCity(addr.slice(0, 3));
    if (city3 in CITY_SLUGS) {
      return { city: city3, district: extractDistrict(addr) ?? "其他" };
    }
  }
  // 缺縣市前綴之已知單筆補救（南投市 -> 南投縣、西屯區 -> 台中市）
  if (addr.startsWith("南投市")) {
    return { city: "南投縣", district: "南投市" };
  }
  if (addr.startsWith("西屯區")) {
    return { city: "台中市", district: "西屯區" };
  }
  // 馬祖列島座標（東引、南北竿、東西莒）缺「連江縣」前綴者歸入連江縣／其他
  if (d.lt >= 25.9 && d.lg <= 120.6) {
    return { city: "連江縣", district: "其他" };
  }
  return null;
}

/** 將資料依縣市 → 區域分群 */
export function groupData(data: Toilet[]): Map<string, Map<string, Toilet[]>> {
  const cities = new Map<string, Map<string, Toilet[]>>();
  for (const d of data) {
    const resolved = resolveCityAndDistrict(d);
    if (!resolved) continue;
    const { city, district } = resolved;
    if (!cities.has(city)) cities.set(city, new Map());
    const districts = cities.get(city)!;
    if (!districts.has(district)) districts.set(district, []);
    districts.get(district)!.push(d);
  }
  const merged = new Map<string, Map<string, Toilet[]>>();
  for (const [city, districts] of cities) {
    merged.set(city, mergeBogusDistricts(districts));
  }
  return merged;
}

/** 回傳會實際產生獨立頁面的行政區（與連結、JSON-LD 共用同一條件） */
export function publishableDistricts(
  districts: Map<string, Toilet[]>,
): Map<string, Toilet[]> {
  const out = new Map<string, Toilet[]>();
  for (const [d, ts] of districts) {
    if (d !== "其他" && ts.length >= MIN_TOILETS_PER_DISTRICT) out.set(d, ts);
  }
  return out;
}

/** 統計各類別廁所數量（依數量遞減，穩定排序） */
export function categoryStats(toilets: Toilet[]): Array<[string, number]> {
  const cats = new Map<string, number>();
  for (const t of toilets) {
    const c = t.c || "其他";
    cats.set(c, (cats.get(c) ?? 0) + 1);
  }
  return [...cats.entries()].sort((a, b) => b[1] - a[1]);
}

/** 統計評等分布（依標籤排序） */
export function gradeStats(toilets: Toilet[]): Array<[string, number]> {
  const grades = new Map<string, number>();
  for (const t of toilets) {
    const g = t.g ?? 0;
    const label = GRADE_LABELS[g];
    if (label) grades.set(label, (grades.get(label) ?? 0) + 1);
  }
  return [...grades.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

/** 計算平均座標（四捨五入到小數 4 位） */
export function avgCoords(toilets: Toilet[]): [number, number] {
  if (!toilets.length) return [23.7, 120.96];
  const lat = toilets.reduce((s, t) => s + t.lt, 0) / toilets.length;
  const lng = toilets.reduce((s, t) => s + t.lg, 0) / toilets.length;
  return [Math.round(lat * 10000) / 10000, Math.round(lng * 10000) / 10000];
}

/** 主要公廁：評等優先（缺評等排最後）、列管紀錄數多者優先，取前 N 筆 */
export function topToilets(toilets: Toilet[], limit = 10): Toilet[] {
  return [...toilets]
    .sort((a, b) => ((a.g ?? 99) - (b.g ?? 99)) || ((b.tc ?? 1) - (a.tc ?? 1)))
    .slice(0, limit);
}

// ---- 快取的分群結果 ----

const allToilets = rawData as Toilet[];
export const citiesData: Map<string, Map<string, Toilet[]>> = groupData(allToilets);

export interface CityEntry {
  city: string;
  slug: string;
  districts: Map<string, Toilet[]>;
  total: number;
}

/** 所有縣市（依資料出現順序） */
export function getCities(): CityEntry[] {
  const out: CityEntry[] = [];
  for (const [city, districts] of citiesData) {
    let total = 0;
    for (const ts of districts.values()) total += ts.length;
    out.push({ city, slug: CITY_SLUGS[city], districts, total });
  }
  return out;
}

/** 全站去重場所總數（與 toilets.json 筆數一致） */
export function allToiletsCount(): number {
  return allToilets.length;
}

/** 全站環境部列管公廁紀錄總數（男女／無障礙／樓層分別計筆） */
export function totalRecordsCount(): number {
  return allToilets.reduce((s, t) => s + (t.tc ?? 1), 0);
}

/** 地區頁收錄之全站去重場所總數 */
export function grandTotal(): number {
  return getCities().reduce((s, c) => s + c.total, 0);
}
