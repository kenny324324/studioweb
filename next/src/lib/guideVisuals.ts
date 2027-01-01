import rawToilets from "../data/toilets.json";
import rawTrails from "../data/trails.json";
import rawCamping from "../data/camping.json";
import type { GuideCategory } from "./monetization";
import type { GuideMiniMapProps, MiniMapPoint, MiniMapTab } from "../components/guide/GuideMiniMap";
import type { VisualDiagramId } from "../components/guide/GuideVisualDiagram.astro";
import { facilityLabels, GRADE_LABELS, type Toilet } from "./toilets";

export interface GuideStatItem {
  label: string;
  value: string;
  tone?: "primary" | "emerald" | "amber" | "red";
}

export interface GuideCoverMeta {
  /** WebP image path under /assets/guide/ for fast inline rendering */
  src: string;
  /** JPG image path under /assets/guide/ for universal social OG card support */
  ogSrc: string;
  alt: string;
  /** Subtle editorial photo attribution */
  credit?: string;
}

export interface GuideVisualBundle {
  cover: GuideCoverMeta;
  stats?: GuideStatItem[];
  diagram?: VisualDiagramId;
  map?: GuideMiniMapProps;
}

const toilets = rawToilets as Toilet[];
const trailsData = (rawTrails as {
  trails: Array<{
    id: string;
    name: string;
    county: string;
    position?: string;
    lt?: number;
    lg?: number;
    diff?: number;
    lengthText?: string;
    tour?: string;
    status?: string;
  }>;
}).trails;
const campingData = (rawCamping as {
  camps: Array<{
    id: string;
    n: string;
    c: string;
    d: string;
    ok: boolean;
    lt?: number;
    lg?: number;
    a?: string;
  }>;
}).camps;

function distMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dp / 2) ** 2 +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function toiletTone(g?: number): MiniMapPoint["badgeTone"] {
  if (g === 1) return "emerald";
  if (g === 2) return "blue";
  if (g === 4) return "red";
  return "amber";
}

interface ToiletAreaSpec {
  id: string;
  label: string;
  lat: number;
  lng: number;
  zoom: number;
  radiusM: number;
  limit?: number;
  anchorName?: string;
  anchorSubtitle?: string;
  anchorHref?: string;
  note?: string;
  /** Exclude obviously mis-geocoded entries outside expected city prefix */
  cityAllow?: string[];
}

function buildToiletMiniMap(
  title: string,
  subtitle: string,
  areas: ToiletAreaSpec[]
): GuideMiniMapProps {
  const points: MiniMapPoint[] = [];
  const seen = new Set<string>();

  for (const area of areas) {
    if (area.anchorName) {
      const aid = `anchor-${area.id}`;
      if (!seen.has(aid)) {
        seen.add(aid);
        points.push({
          id: aid,
          name: area.anchorName,
          lat: area.lat,
          lng: area.lng,
          subtitle: area.anchorSubtitle ?? area.note,
          badge: "核心地標",
          badgeTone: "neutral",
          kind: "anchor",
          href: area.anchorHref,
        });
      }
    }

    const nearby = toilets
      .filter((t) => {
        if (typeof t.lt !== "number" || typeof t.lg !== "number") return false;
        if (area.cityAllow && area.cityAllow.length > 0) {
          const norm = (t.a || "").replace(/臺/g, "台");
          if (!area.cityAllow.some((c) => norm.startsWith(c))) return false;
        }
        return distMeters(area.lat, area.lng, t.lt, t.lg) <= area.radiusM;
      })
      .map((t) => ({
        t,
        d: distMeters(area.lat, area.lng, t.lt, t.lg),
      }))
      .sort((a, b) => {
        // Prioritize larger & closer restrooms
        const scoreA = a.d - Math.min(a.t.tc ?? 0, 50) * 14;
        const scoreB = b.d - Math.min(b.t.tc ?? 0, 50) * 14;
        return scoreA - scoreB;
      })
      .slice(0, area.limit ?? 14);

    for (const { t, d } of nearby) {
      const key = `${t.n}-${t.lt.toFixed(4)}-${t.lg.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const facs = facilityLabels(t.f);
      const gradeLabel = GRADE_LABELS[t.g ?? 1] ?? "特優級";
      const distText = d < 1000 ? `約 ${Math.round(d)}m` : `約 ${(d / 1000).toFixed(1)}km`;
      points.push({
        id: key,
        name: t.n,
        lat: t.lt,
        lng: t.lg,
        subtitle: `${t.a}（${distText}）`,
        badge: gradeLabel,
        badgeTone: toiletTone(t.g),
        countLabel: t.tc && t.tc > 0 ? String(t.tc) : undefined,
        tags: facs,
        kind: "spot",
      });
    }
  }

  const tabs: MiniMapTab[] = areas.map((a) => ({
    id: a.id,
    label: a.label,
    lat: a.lat,
    lng: a.lng,
    zoom: a.zoom,
    note: a.note,
    fullMapHref: `/findtoilet/map/?lat=${a.lat.toFixed(4)}&lng=${a.lng.toFixed(4)}&zoom=${Math.min(16, Math.round(a.zoom))}`,
  }));

  const first = areas[0];
  return {
    title,
    subtitle,
    badge: "INTERACTIVE MAP · 環境部公廁資料地圖",
    datasetLabel: `顯示 ${points.filter((p) => p.kind !== "anchor").length} 處場所（數字為環境部列管紀錄數，非隔間數）`,
    fullMapHref: `/findtoilet/map/?lat=${first.lat.toFixed(4)}&lng=${first.lng.toFixed(4)}&zoom=${Math.min(16, Math.round(first.zoom))}`,
    fullMapLabel: "開全台公廁地圖",
    tabs,
    points,
  };
}

function buildTrailMiniMap(
  title: string,
  subtitle: string,
  counties: string[] | null,
  center: [number, number],
  zoom: number,
  extraFilter?: (t: (typeof trailsData)[number]) => boolean
): GuideMiniMapProps {
  const filtered = trailsData
    .filter((t) => typeof t.lt === "number" && typeof t.lg === "number")
    .filter((t) => (!counties ? true : counties.some((c) => t.county.replace(/臺/g, "台").includes(c))))
    .filter((t) => (extraFilter ? extraFilter(t) : true))
    .slice(0, 32);

  const points: MiniMapPoint[] = filtered.map((t) => {
    const isClosed = t.status === "closed";
    const isPartial = t.status === "partial";
    return {
      id: `trail-${t.id}`,
      name: t.name,
      lat: t.lt!,
      lng: t.lg!,
      subtitle: `${t.position || t.county} · ${t.lengthText || ""} · ${t.tour || ""}`,
      badge: isClosed ? "暫停開放" : isPartial ? "部分管制" : "全線開放",
      badgeTone: isClosed ? "red" : isPartial ? "amber" : "emerald",
      tags: [
        t.diff ? `難度 ${t.diff}` : "自然步道",
        t.tour || "健行",
      ],
      kind: "spot",
    };
  });

  return {
    title,
    subtitle,
    badge: "LIVE TRAIL MAP · 林業保育署即時路況",
    datasetLabel: `顯示 ${points.length} 條步道（綠開放／黃管制／紅封閉）`,
    fullMapHref: "/trails/",
    fullMapLabel: "開全台 115 條步道地圖",
    tabs: [{ id: "trails", label: "步道分佈", lat: center[0], lng: center[1], zoom }],
    points,
  };
}

function buildCampingMiniMap(
  title: string,
  subtitle: string,
  counties: string[] | null,
  center: [number, number],
  zoom: number
): GuideMiniMapProps {
  const legal = campingData
    .filter((c) => c.ok && typeof c.lt === "number" && typeof c.lg === "number")
    .filter((c) => (!counties ? true : counties.some((ct) => c.c.replace(/臺/g, "台").includes(ct))))
    .slice(0, 36);

  const points: MiniMapPoint[] = legal.map((c) => ({
    id: `camp-${c.id}`,
    name: c.n,
    lat: c.lt!,
    lng: c.lg!,
    subtitle: c.a || `${c.c}${c.d}`,
    badge: "合法露營場",
    badgeTone: "emerald",
    tags: [c.c, c.d],
    kind: "spot",
  }));

  return {
    title,
    subtitle,
    badge: "LEGAL CAMPING MAP · 觀光署合法營地地圖",
    datasetLabel: `標示 ${points.length} 處合法露營場`,
    fullMapHref: "/camping/",
    fullMapLabel: "查全台 1,807 家營地",
    tabs: [{ id: "camps", label: "合法營地", lat: center[0], lng: center[1], zoom }],
    points,
  };
}

function coverMeta(fileKey: string, alt: string, credit?: string): GuideCoverMeta {
  return {
    src: `/assets/guide/${fileKey}.webp`,
    ogSrc: `/assets/guide/${fileKey}.jpg`,
    alt,
    credit,
  };
}

const CATEGORY_DEFAULT_COVERS: Record<GuideCategory, GuideCoverMeta> = {
  toilet: coverMeta("toilet-city", "台北信義區街景與城市建築鳥瞰實景", "Photo: othree / Wikimedia Commons (CC BY 2.0)"),
  pickup: coverMeta("pickup-parcel", "網購物流紙箱與寄件包裹實景", "Photo: Matt Bango (CC0)"),
  catchup: coverMeta("catchup-bookmarks", "木質桌面上的智慧型手機、咖啡與極簡閱讀空間", "Photo: Unsplash"),
  sideprofit: coverMeta("sideprofit-kpop", "溫潤木質書桌上的筆記本、咖啡與記帳工作空間", "Photo: Markus Spiske (CC0)"),
  trails: coverMeta("trails", "阿里山森林步道與台灣杉木山徑實景", "Photo: Bernard Gagnon / Wikimedia Commons (CC BY-SA 3.0)"),
  camping: coverMeta("camping", "暮色山谷中點亮營燈的露營帳篷實景", "Photo: Rawpixel Public Domain (CC0)"),
  mish: coverMeta("reading-mish", "木桌上的空白筆記本、鋼筆與黑咖啡閱讀時光", "Photo: Rawpixel Public Domain (CC0)"),
  dev: coverMeta("reading-mish", "安靜書桌與筆記本的獨立開發工作空間", "Photo: Rawpixel Public Domain (CC0)"),
};

const SLUG_COVER_OVERRIDES: Record<string, GuideCoverMeta> = {
  "taiwan-concert-venue-toilet-exit-guide": coverMeta(
    "concert-venues",
    "演唱會現場舞台燈海與高舉雙手的觀眾實景",
    "Photo: Nainoa Shizuru (CC0)"
  ),
  "taipei-arena-ticc-zepp-concert-toilet-guide": coverMeta(
    "concert-taipei-arena",
    "台北小巨蛋滿場萬人室內看台實景",
    "Photo: 臺北市政府體育局 / Wikimedia Commons"
  ),
  "taipei-nangang-songshan-dome-toilet": coverMeta(
    "concert-taipei-dome",
    "臺北大巨蛋萬人室內場館全景實拍",
    "Photo: 臺北市政府 / Wikimedia Commons"
  ),
  "kaohsiung-national-stadium-concert-guide": coverMeta(
    "concert-kaohsiung",
    "高雄國家體育場（世運主場館）空拍實景",
    "Photo: Peellden / Wikimedia Commons (CC BY-SA 3.0)"
  ),
  "linkou-arena-concert-survival-guide": coverMeta(
    "concert-linkou",
    "林口體育館（國立體育大學綜合體育館）演出日夕陽實景",
    "Photo: MiNe / Wikimedia Commons (CC BY 2.0)"
  ),
  "korea-weverse-album-shipping-ezway-guide": coverMeta(
    "korea-shipping",
    "韓國首爾暮色夜景與漢江天際線實景",
    "Photo: Joon Kyu Park / Wikimedia Commons (CC BY-SA 3.0)"
  ),
  "japan-taobao-consolidation-parcel-guide": coverMeta(
    "korea-shipping",
    "跨境電商集運與東亞城市暮色夜景",
    "Photo: Joon Kyu Park / Wikimedia Commons (CC BY-SA 3.0)"
  ),
  "international-parcel-customs-ezway": coverMeta(
    "pickup-parcel",
    "跨境包裹紙箱與國際快遞清關實景",
    "Photo: Matt Bango (CC0)"
  ),
  "kpop-photocard-myship-pickup-tracking-guide": coverMeta(
    "pickup-parcel",
    "超商取貨紙箱與網購包裹實景",
    "Photo: Matt Bango (CC0)"
  ),
  "cross-platform-save-later-kpop-bookmarks-guide": coverMeta(
    "catchup-bookmarks",
    "桌面手機通知、咖啡與極簡資訊整理實景",
    "Photo: Unsplash"
  ),
  "kpop-korea-proxy-group-order-profit-guide": coverMeta(
    "sideprofit-kpop",
    "溫潤木桌筆記本、手機與代購對帳空間實景",
    "Photo: Markus Spiske (CC0)"
  ),
  "findtoilets-v1-5-redesign-devlog": coverMeta(
    "findtoilets-v15-cover",
    "FindToilets 1.5 在 MacBook Pro 網頁版、iPhone Duo 展開雙欄與 iPhone 18 Pro 的介面總覽"
  ),
  "taipei-kaohsiung-music-center-concert-toilet-guide": coverMeta(
    "concert-venues",
    "演唱會場館舞台燈海與觀眾實景",
    "Photo: Nainoa Shizuru (CC0)"
  ),
  "taichung-taoyuan-baseball-stadium-concert-toilet-guide": coverMeta(
    "concert-kaohsiung",
    "大型戶外體育場館空拍實景",
    "Photo: Peellden / Wikimedia Commons (CC BY-SA 3.0)"
  ),
};

const SLUG_STATS: Record<string, GuideStatItem[]> = {
  "taiwan-concert-venue-toilet-exit-guide": [
    { label: "涵蓋主力場館", value: "8 大場館", tone: "primary" },
    { label: "環境部資料規模", value: "12,866 處場所", tone: "emerald" },
    { label: "周邊據點最少", value: "林口（2km 內 5 處）", tone: "red" },
    { label: "資料更新日期", value: "2026-12-30", tone: "amber" },
  ],
  "kaohsiung-national-stadium-concert-guide": [
    { label: "場館容納人潮", value: "4.5–5 萬人", tone: "primary" },
    { label: "2km 登錄公廁", value: "29 處（本體 6 筆紀錄）", tone: "amber" },
    { label: "前站轉乘據點", value: "R16 新光（56 筆紀錄）", tone: "emerald" },
    { label: "高流珊瑚礁群提醒", value: "資料集標註不合格", tone: "red" },
  ],
  "linkou-arena-concert-survival-guide": [
    { label: "2km 內去重場所", value: "8 場館最少・僅 5 處", tone: "red" },
    { label: "A7 體育大學站", value: "僅 3 筆列管紀錄", tone: "amber" },
    { label: "前站商場補血", value: "A8 環球／長庚周邊", tone: "emerald" },
    { label: "建議搭車策略", value: "先於 A8／A9 解決", tone: "primary" },
  ],
  "taipei-arena-ticc-zepp-concert-toilet-guide": [
    { label: "小巨蛋 1km 內", value: "53 處（434 筆紀錄）", tone: "emerald" },
    { label: "TICC 本館紀錄", value: "僅 8 筆（900m 內 47 處）", tone: "amber" },
    { label: "Zepp 營業時段", value: "宏匯可改走 3F–6F", tone: "primary" },
    { label: "門禁時段提醒", value: "公務／百貨夜間關閉", tone: "red" },
  ],
  "korea-weverse-album-shipping-ezway-guide": [
    { label: "免關稅完稅門檻", value: "NT$2,000（含運費）", tone: "primary" },
    { label: "免稅次數上限", value: "每半年 6 次", tone: "amber" },
    { label: "常見換單號次數", value: "韓境→空運→台灣 3 段", tone: "primary" },
    { label: "最大運費地雷", value: "海報筒＆空箱材積重", tone: "red" },
  ],
  "kpop-photocard-myship-pickup-tracking-guide": [
    { label: "賣貨便／好賣+", value: "到店 7 天內", tone: "emerald" },
    { label: "蝦皮店到店／智取", value: "僅 5 天（易逾期）", tone: "red" },
    { label: "0 元純取貨鐵則", value: "本名＋實體證件", tone: "amber" },
    { label: "防爆黑捷徑", value: "AI 截圖辨識＋10:00 推播", tone: "primary" },
  ],
  "cross-platform-save-later-kpop-bookmarks-guide": [
    { label: "自動支援平台", value: "YT・Threads・IG・X・TikTok", tone: "primary" },
    { label: "存入耗時", value: "1 秒分享不切畫面", tone: "emerald" },
    { label: "治癒補檔囤積", value: "隨機「幫我挑一則」", tone: "amber" },
    { label: "隱私與定價", value: "無廣告・NT$190 買斷", tone: "emerald" },
  ],
  "kpop-korea-proxy-group-order-profit-guide": [
    { label: "30 張實算總實收", value: "NT$18,800", tone: "primary" },
    { label: "隱形成本吞噬", value: "KRW 匯差＋空運＋包材", tone: "amber" },
    { label: "真實結案淨利", value: "+NT$950（毛利 5.1%）", tone: "emerald" },
    { label: "即時匯率支援", value: "21 國貨幣（含 KRW）", tone: "primary" },
  ],
  "findtoilets-v1-5-redesign-devlog": [
    { label: "主要改版範圍", value: "UI 重構・Duo・Web", tone: "primary" },
    { label: "環境部資料規模", value: "12,866 處場所", tone: "emerald" },
    { label: "支援裝置與平台", value: "iPhone・Duo・網頁", tone: "primary" },
    { label: "舊版衛星圖權益", value: "終身保留免費", tone: "amber" },
  ],
  "taipei-kaohsiung-music-center-concert-toilet-guide": [
    { label: "北流 1.2km 內", value: "26 處（本館 47 筆）", tone: "emerald" },
    { label: "高流 1.2km 內", value: "35 處（108 筆紀錄）", tone: "primary" },
    { label: "高流珊瑚礁群提醒", value: "資料集標註不合格", tone: "red" },
    { label: "資料查核日期", value: "2027-01-01", tone: "amber" },
  ],
  "taichung-taoyuan-baseball-stadium-concert-toilet-guide": [
    { label: "台中洲際 2km 內", value: "27 處（本體 26 筆）", tone: "emerald" },
    { label: "桃園 A19 1.8km 內", value: "8 處（45 筆紀錄）", tone: "amber" },
    { label: "A19 商場打烊提醒", value: "約 21:30–22:00 閉館", tone: "red" },
    { label: "資料查核日期", value: "2027-01-01", tone: "primary" },
  ],
  "dihua-street-lunar-new-year-market-toilet-guide": [
    { label: "2027 官方檔期", value: "1/23（六）– 2/4（四）", tone: "primary" },
    { label: "核心 1km 內公廁", value: "44 處（239 筆紀錄）", tone: "emerald" },
    { label: "永樂市場本體", value: "27 筆（標示無障礙）", tone: "amber" },
    { label: "資料查核日期", value: "2027-01-01", tone: "primary" },
  ],
  "taiwan-2027-lunar-new-year-courier-shopee-guide": [
    { label: "2027 春節連假", value: "2/4（四）– 2/10（三）", tone: "primary" },
    { label: "除夕／初一", value: "除夕 2/5・初一 2/6", tone: "amber" },
    { label: "蝦皮店到店期限", value: "常見 5 天（易逾期）", tone: "red" },
    { label: "四大超商常溫期", value: "原則 7 天", tone: "emerald" },
  ],
  "north-taiwan-old-street-lunar-new-year-toilet-guide": [
    { label: "九份 1.5km 內", value: "19 處（53 筆紀錄）", tone: "primary" },
    { label: "淡水 1.2km 內", value: "30 處（74 筆紀錄）", tone: "emerald" },
    { label: "金山 1km 內", value: "28 處（80 筆紀錄）", tone: "amber" },
    { label: "淡水三民停車場", value: "資料集標註不合格", tone: "red" },
  ],
  "central-south-old-street-lunar-new-year-toilet-guide": [
    { label: "鹿港 1km 內", value: "35 處（72 筆紀錄）", tone: "primary" },
    { label: "安平 1km 內", value: "28 處（85 筆紀錄）", tone: "emerald" },
    { label: "旗津側 1.5km 內", value: "11 處（28 筆紀錄）", tone: "amber" },
    { label: "資料查核日期", value: "2027-01-01", tone: "primary" },
  ],
  "taiwan-2027-cherry-blossom-trails-traffic-guide": [
    { label: "2027-01-01 步道同步", value: "84 開放／11 封閉", tone: "emerald" },
    { label: "阿里山巨木群(1)", value: "施工封閉至 2027/5/31", tone: "amber" },
    { label: "塔山／福巴越嶺", value: "目前暫停開放", tone: "red" },
    { label: "2027 賞櫻交管", value: "待官方公告（附入口）", tone: "primary" },
  ],
  "miaoli-2027-taiwan-lantern-festival-toilet-guide": [
    { label: "2027 台灣燈會", value: "2/20（六）– 3/7（日）", tone: "primary" },
    { label: "主辦主燈區", value: "高鐵苗栗站特定區", tone: "emerald" },
    { label: "1.5km 固定公廁", value: "僅 11 處（35 筆）", tone: "amber" },
    { label: "臨時流動廁所", value: "待 2027 苗栗官網公告", tone: "red" },
  ],
};

const SLUG_DIAGRAMS: Record<string, VisualDiagramId> = {
  "taiwan-concert-venue-toilet-exit-guide": "concert-timeline",
  "korea-weverse-album-shipping-ezway-guide": "korea-shipping-flow",
  "kpop-photocard-myship-pickup-tracking-guide": "pickup-deadline-radar",
  "cross-platform-save-later-kpop-bookmarks-guide": "catchup-funnel",
  "kpop-korea-proxy-group-order-profit-guide": "kpop-profit-waterfall",
};

function getSlugMiniMap(slug: string): GuideMiniMapProps | undefined {
  switch (slug) {
    // === Wave 1 Concert Venues ===
    case "taiwan-concert-venue-toilet-exit-guide":
      return buildToiletMiniMap(
        "全台 8 大韓星演唱會主場＆分流公廁互動地圖",
        "切換上方場館標籤，立即飛往各場館查看周邊環境部特優級洗手間與廁間規模。",
        [
          {
            id: "all-tw",
            label: "全台總覽",
            lat: 23.85,
            lng: 120.95,
            zoom: 6.7,
            radiusM: 0,
            note: "點上方各場館按鈕可瞬間飛至現場看周邊特優公廁與分流點。",
          },
          {
            id: "kh-stadium",
            label: "高雄世運",
            lat: 22.703,
            lng: 120.295,
            zoom: 14.3,
            radiusM: 1800,
            limit: 10,
            anchorName: "高雄世運主場館",
            anchorHref: "/guide/kaohsiung-national-stadium-concert-guide/",
            note: "R17 世運站僅 3 間，建議先在 R16 左營新光（56 間）或 R14 漢神巨蛋（48 間）解決。",
            cityAllow: ["高雄市"],
          },
          {
            id: "tp-dome",
            label: "臺北大巨蛋",
            lat: 25.0425,
            lng: 121.56,
            zoom: 15.2,
            radiusM: 900,
            limit: 10,
            anchorName: "臺北大巨蛋",
            anchorHref: "/guide/taipei-nangang-songshan-dome-toilet/",
            note: "散場避開國父紀念館站，北切松菸（26 間）＋誠品松菸（19 間）最快。",
            cityAllow: ["台北市"],
          },
          {
            id: "linkou",
            label: "林口體育館",
            lat: 25.0419,
            lng: 121.3879,
            zoom: 13.8,
            radiusM: 2800,
            limit: 10,
            anchorName: "林口體育館（國體大）",
            anchorHref: "/guide/linkou-arena-concert-survival-guide/",
            note: "2km 內僅 5 間公廁！請先在機捷 A8 環球購物中心或 A9 林口解決再進 A7。",
            cityAllow: ["桃園市", "新北市"],
          },
          {
            id: "tp-arena",
            label: "台北小巨蛋",
            lat: 25.051,
            lng: 121.55,
            zoom: 15.6,
            radiusM: 600,
            limit: 10,
            anchorName: "台北小巨蛋",
            anchorHref: "/guide/taipei-arena-ticc-zepp-concert-toilet-guide/",
            note: "1km 內 53 處場所（434 筆列管紀錄）；鄰近田徑場、體育局與微風南京皆有營業／門禁時段限制。",
            cityAllow: ["台北市"],
          },
          {
            id: "ticc",
            label: "TICC",
            lat: 25.0332,
            lng: 121.5608,
            zoom: 15.6,
            radiusM: 650,
            limit: 10,
            anchorName: "TICC 國際會議中心",
            anchorHref: "/guide/taipei-arena-ticc-zepp-concert-toilet-guide/",
            note: "本館僅 8 筆列管紀錄；開演前可先用 101、微風南山或世貿一館（依營業與展覽時段）。",
            cityAllow: ["台北市"],
          },
          {
            id: "zepp",
            label: "Zepp 宏匯",
            lat: 25.0596,
            lng: 121.4494,
            zoom: 15,
            radiusM: 1200,
            limit: 8,
            anchorName: "Zepp New Taipei（宏匯 8F）",
            anchorHref: "/guide/taipei-arena-ticc-zepp-concert-toilet-guide/",
            note: "營業時段可跨樓層使用 3F–6F；11:00 開門前與深夜改走機捷 A4 站或周邊加油站。",
            cityAllow: ["新北市"],
          },
          {
            id: "tmc",
            label: "北流 TMC",
            lat: 25.0525,
            lng: 121.5985,
            zoom: 15,
            radiusM: 1200,
            limit: 8,
            anchorName: "臺北流行音樂中心",
            anchorHref: "/guide/taipei-nangang-songshan-dome-toilet/",
            note: "北流達 47 間，轉車亦可先在 CITYLINK 南港（45 間）或捷運昆陽站解決。",
            cityAllow: ["台北市"],
          },
        ]
      );

    case "kaohsiung-national-stadium-concert-guide":
      return buildToiletMiniMap(
        "高雄世運主場館 × 左營 R16 × 高流實查公廁地圖",
        "數字代表環境部登錄廁間數；紅色點為資料集現行標註不合格之據點，請優先挑選綠／藍特優據點。",
        [
          {
            id: "kh-stadium",
            label: "世運主場館（R17）",
            lat: 22.703,
            lng: 120.295,
            zoom: 14.4,
            radiusM: 1900,
            limit: 16,
            anchorName: "高雄世運主場館",
            note: "R17 世運站僅 3 間；散場優先搭免費接駁至高鐵左營，或北走 R18 油廠國小站。",
            cityAllow: ["高雄市"],
          },
          {
            id: "kh-zuoying",
            label: "R16 左營高鐵補血",
            lat: 22.6873,
            lng: 120.3075,
            zoom: 15.2,
            radiusM: 1200,
            limit: 12,
            anchorName: "高鐵左營＆新光三越",
            note: "進世運前先上新光三越左營店（56 間）中高樓層，冷氣強免排隊。",
            cityAllow: ["高雄市"],
          },
          {
            id: "kh-music",
            label: "高流愛河灣",
            lat: 22.6177,
            lng: 120.2874,
            zoom: 15.2,
            radiusM: 1000,
            limit: 14,
            anchorName: "高雄流行音樂中心",
            note: "戶外逛市集優先走大義駁二、福容大飯店或高雄市電影館特優據點。",
            cityAllow: ["高雄市"],
          },
        ]
      );

    case "linkou-arena-concert-survival-guide":
      return buildToiletMiniMap(
        "林口體育館（A7）vs 機捷 A8／A9 補血地圖",
        "一目瞭然林口體育館周邊有多空蕩，以及為何老手都在 A8 環球購物中心先上完廁所再進 A7。",
        [
          {
            id: "linkou-a7",
            label: "林口體育館＆A7",
            lat: 25.0419,
            lng: 121.3879,
            zoom: 14.1,
            radiusM: 2200,
            limit: 10,
            anchorName: "林口體育館（國體大）",
            note: "2km 內僅 5 間公廁！A7 站僅 3 間且須走 15 分鐘緩上坡進館。",
            cityAllow: ["桃園市"],
          },
          {
            id: "linkou-a8",
            label: "A8 環球／長庚補血",
            lat: 25.0608,
            lng: 121.3698,
            zoom: 15.2,
            radiusM: 1200,
            limit: 14,
            anchorName: "機捷 A8 環球購物中心",
            note: "從台北搭紫色直達車 22 分鐘到 A8 吃飯補血，再搭 1 站普通車回 A7 最順！",
            cityAllow: ["桃園市", "新北市"],
          },
          {
            id: "linkou-a9",
            label: "A9 林口商圈",
            lat: 25.0659,
            lng: 121.3616,
            zoom: 15,
            radiusM: 1400,
            limit: 12,
            anchorName: "機捷 A9 環球林口店",
            note: "開車下林口交流道或從高鐵桃園北上者，可在 A9 環球（8 間）先解決。",
            cityAllow: ["新北市"],
          },
        ]
      );

    case "taipei-arena-ticc-zepp-concert-toilet-guide":
      return buildToiletMiniMap(
        "台北小巨蛋 × TICC × Zepp New Taipei 周邊候選公廁地圖",
        "點上方按鈕切換三大室內場館，數字圈為環境部列管公廁紀錄數（非隔間數）；前往前請核對商場與公部門開放時段。",
        [
          {
            id: "tp-arena",
            label: "台北小巨蛋周邊",
            lat: 25.051,
            lng: 121.55,
            zoom: 15.8,
            radiusM: 650,
            limit: 15,
            anchorName: "台北小巨蛋",
            note: "230m 內有臺北田徑場（42 筆紀錄）、體育局（38 筆）與微風南京（10 筆），惟體育局限平日白天、微風夜間打烊、田徑場門禁以現場為準。",
            cityAllow: ["台北市"],
          },
          {
            id: "tp-ticc",
            label: "TICC 見面會",
            lat: 25.0332,
            lng: 121.5608,
            zoom: 15.7,
            radiusM: 650,
            limit: 15,
            anchorName: "TICC 國際會議中心",
            note: "本館僅 8 筆紀錄；開演前可先用 101、微風南山或世貿一館（依營業／展覽時段），打烊後改看公有地下停車場。",
            cityAllow: ["台北市"],
          },
          {
            id: "ntp-zepp",
            label: "Zepp 宏匯廣場",
            lat: 25.0596,
            lng: 121.4494,
            zoom: 15,
            radiusM: 1200,
            limit: 14,
            anchorName: "Zepp New Taipei（宏匯 8F）",
            note: "營業時段可往 3F–6F 分流；11:00 開門前與深夜散場改走機捷 A4 站（3 筆紀錄）或周邊加油站。",
            cityAllow: ["新北市"],
          },
        ]
      );

    // === Part A: Music Centers & Baseball Stadiums ===
    case "taipei-kaohsiung-music-center-concert-toilet-guide":
      return buildToiletMiniMap(
        "北流（南港／昆陽）× 高流（愛河灣／駁二）實查公廁地圖",
        "點上方按鈕切換北流與高流；數字圈為環境部列管紀錄數（非隔間數），紅點為現行標註不合格據點。",
        [
          {
            id: "tmc-nangang",
            label: "臺北流行音樂中心",
            lat: 25.0525,
            lng: 121.5985,
            zoom: 15.2,
            radiusM: 1200,
            limit: 15,
            anchorName: "臺北流行音樂中心（北流）",
            note: "本館 47 筆紀錄（無障礙／親子／性別友善）；開演前可先於 CITYLINK 南港（營業時段）或捷運昆陽站解決。",
            cityAllow: ["台北市"],
          },
          {
            id: "kpmc-bay",
            label: "高雄流行音樂中心",
            lat: 22.6177,
            lng: 120.2874,
            zoom: 15.2,
            radiusM: 1200,
            limit: 15,
            anchorName: "高雄流行音樂中心（高流）",
            note: "珊瑚礁群（海邊路 110 號）現行標註不合格；戶外逛市集優先走大義駁二、高雄福容大飯店或高雄市電影館。",
            cityAllow: ["高雄市"],
          },
        ]
      );

    case "taichung-taoyuan-baseball-stadium-concert-toilet-guide":
      return buildToiletMiniMap(
        "台中洲際棒球場 × 桃園樂天棒球場（A19）周邊公廁地圖",
        "切換北屯洲際與青埔 A19，快速核對球場周邊停車場、商場、公園與加油站固定公廁。",
        [
          {
            id: "tc-intercontinental",
            label: "台中洲際棒球場",
            lat: 24.1994,
            lng: 120.6859,
            zoom: 14.8,
            radiusM: 2000,
            limit: 15,
            anchorName: "臺中洲際棒球場",
            note: "場館本體 26 筆紀錄、洲際立體停車場 8 筆（無障礙）；市圖總館限白天開館，晚間可看崇德／環中路加油站。",
            cityAllow: ["台中市"],
          },
          {
            id: "ty-rakuten-a19",
            label: "桃園樂天棒球場（A19）",
            lat: 25.0003,
            lng: 121.2007,
            zoom: 14.9,
            radiusM: 1800,
            limit: 10,
            anchorName: "樂天桃園棒球場（A19）",
            note: "1.8km 內僅 8 處！Global Mall A19（27 筆）約 21:30–22:00 打烊，深夜散場請看機捷 A19、青塘園或福懋加油站。",
            cityAllow: ["桃園市"],
          },
        ]
      );

    // === Part B: 2027 Lunar New Year & Lantern Festival ===
    case "dihua-street-lunar-new-year-market-toilet-guide":
      return buildToiletMiniMap(
        "2027 迪化街年貨大街（永樂市場・北門・大橋頭）公廁地圖",
        "切換永樂市場核心與北段歸綏街／大橋頭站，避開年貨人潮直達特優公廁與地下停車場。",
        [
          {
            id: "dihua-core",
            label: "永樂市場／霞海城隍廟",
            lat: 25.0545,
            lng: 121.51,
            zoom: 15.8,
            radiusM: 900,
            limit: 15,
            anchorName: "迪化街・永樂市場",
            note: "永樂市場 27 筆（無障礙）最貼近主街；南端可先用捷運北門站（6 筆、親子／尿布台）與塔城公園地下停車場。",
            cityAllow: ["台北市"],
          },
          {
            id: "dihua-north",
            label: "北段／大稻埕公園／大橋頭",
            lat: 25.0595,
            lng: 121.5105,
            zoom: 15.6,
            radiusM: 850,
            limit: 14,
            anchorName: "大稻埕北段／歸綏街",
            note: "大稻埕公園地下停車場（無障礙／尿布台）與捷運大橋頭站（5 筆、親子）適合北段逛街與夜間備案。",
            cityAllow: ["台北市"],
          },
        ]
      );

    case "north-taiwan-old-street-lunar-new-year-toilet-guide":
      return buildToiletMiniMap(
        "2027 春節北部三大老街（九份・淡水・金山）公廁地圖",
        "切換九份山城、淡水河岸與金山金包里老街，先避開不合格據點與春節休館公署。",
        [
          {
            id: "jiufen",
            label: "九份老街（瑞芳）",
            lat: 25.1098,
            lng: 121.8452,
            zoom: 15.5,
            radiusM: 1500,
            limit: 14,
            anchorName: "九份老街",
            note: "推車與無障礙優先走汽車路（九份遊客中心）與平緩輕便路（輕便路遊客中心、昇平戲院、五番坑公廁）。",
            cityAllow: ["新北市"],
          },
          {
            id: "tamsui",
            label: "淡水老街",
            lat: 25.1695,
            lng: 121.4422,
            zoom: 15.4,
            radiusM: 1200,
            limit: 15,
            anchorName: "淡水老街・捷運站",
            note: "優先使用捷運淡水站北邊站外（11 筆）、中正觀光市場與金色水岸；三民立體停車場現行標註不合格。",
            cityAllow: ["新北市"],
          },
          {
            id: "jinshan",
            label: "金山老街",
            lat: 25.2219,
            lng: 121.6373,
            zoom: 15.5,
            radiusM: 1000,
            limit: 14,
            anchorName: "金山老街（金包里）",
            note: "春節公署休館，優先用金山立體停車場（無障礙／親子／尿布台）、杜鵑公園與中山公園。",
            cityAllow: ["新北市"],
          },
        ]
      );

    case "central-south-old-street-lunar-new-year-toilet-guide":
      return buildToiletMiniMap(
        "2027 春節中南部三大老街（鹿港・安平・旗津）公廁地圖",
        "切換彰化鹿港、台南安平與高雄旗津，快速找到無障礙與外圍公園分流據點。",
        [
          {
            id: "lukang",
            label: "彰化鹿港老街",
            lat: 24.0565,
            lng: 120.4326,
            zoom: 15.4,
            radiusM: 1100,
            limit: 15,
            anchorName: "鹿港老街・公會堂",
            note: "優先用公會堂（親子／尿布台）、天后宮（無障礙／尿布台）與北區遊客中心；鹿港鎮網球場男廁現行標註不合格。",
            cityAllow: ["彰化縣"],
          },
          {
            id: "anping",
            label: "台南安平老街",
            lat: 23.0008,
            lng: 120.1618,
            zoom: 15.3,
            radiusM: 1100,
            limit: 15,
            anchorName: "安平老街・古堡",
            note: "延平街太擠時，往西切古堡段公 11 與水景公園，或往南走安億／港濱歷史公園（均具無障礙）。",
            cityAllow: ["台南市"],
          },
          {
            id: "cijin",
            label: "高雄旗津老街",
            lat: 22.6122,
            lng: 120.2689,
            zoom: 15.2,
            radiusM: 1500,
            limit: 14,
            anchorName: "旗津老街・輪渡站",
            note: "上船前先於鼓山輪渡站解決；旗津側優先用旗津輪渡站、旗后觀光市場（無障礙）與海岸公園（無障礙／尿布台）。",
            cityAllow: ["高雄市"],
          },
        ]
      );

    case "miaoli-2027-taiwan-lantern-festival-toilet-guide":
      return buildToiletMiniMap(
        "2027 苗栗台灣燈會（高鐵苗栗站特定區）周邊固定公廁地圖",
        "顯示高鐵苗栗站與台鐵豐富站周邊 3.5km 內環境部列管固定公廁；燈區臨時流動廁所點位以 2027 官方公告為準。",
        [
          {
            id: "miaoli-hsr",
            label: "高鐵特定區核心",
            lat: 24.6054,
            lng: 120.8251,
            zoom: 15,
            radiusM: 1600,
            limit: 12,
            anchorName: "2027 苗栗台灣燈會（高鐵特定區）",
            note: "1.5km 內固定公廁僅 11 處！高鐵苗栗站（8 筆、無障礙）與豐富火車站（3 筆、親子）為夜間固定主力；環保局夜間不開放。",
            cityAllow: ["苗栗縣"],
          },
          {
            id: "houlong-outer",
            label: "後龍交流道／外圍補給",
            lat: 24.608,
            lng: 120.805,
            zoom: 13.5,
            radiusM: 3600,
            limit: 16,
            anchorName: "後龍交流道與苗栗市外圍",
            note: "開車賞燈建議先於後龍交流道或經國路／國華路加油站與超商休息再進管制區。",
            cityAllow: ["苗栗縣"],
          },
        ]
      );

    case "taiwan-2027-cherry-blossom-trails-traffic-guide":
      return buildTrailMiniMap(
        "2027 台灣賞櫻區周邊自然步道即時路況地圖",
        "同步自林業保育署（2027-01-01）：綠點全線開放、黃點部分封閉／注意、紅點暫停開放。",
        ["台中", "嘉義", "新竹", "桃園", "宜蘭"],
        [24.15, 121.1],
        8.0
      );

    // === Existing Taiwan City & Station Toilet Guides ===
    case "taipei-nangang-songshan-dome-toilet":
      return buildToiletMiniMap(
        "臺北大巨蛋 × 南港北流 × 松山饒河夜市公廁地圖",
        "切換東台北三大動線，直接看環境部特優級大據點分佈。",
        [
          {
            id: "dome",
            label: "臺北大巨蛋／東區",
            lat: 25.0425,
            lng: 121.56,
            zoom: 15.2,
            radiusM: 1100,
            limit: 15,
            anchorName: "臺北大巨蛋",
            note: "散場往北走 3 分鐘進松菸（26 間）＋誠品松菸（19 間）最順暢。",
            cityAllow: ["台北市"],
          },
          {
            id: "nangang",
            label: "南港車站／北流／展覽館",
            lat: 25.0535,
            lng: 121.6073,
            zoom: 14.8,
            radiusM: 1400,
            limit: 15,
            anchorName: "南港車站＆北流",
            note: "逛展避排隊切中信金融園區（29 間）；轉車上 CITYLINK（45 間）中高樓層。",
            cityAllow: ["台北市"],
          },
          {
            id: "songshan",
            label: "松山車站／饒河夜市",
            lat: 25.0499,
            lng: 121.5778,
            zoom: 15.4,
            radiusM: 900,
            limit: 12,
            anchorName: "饒河夜市＆松山站",
            note: "東口進場先用 CITYLINK 松山（24 間）；西口出去直接過馬路用八德立體停車場（9 間）。",
            cityAllow: ["台北市"],
          },
        ]
      );

    case "taipei-station-toilet":
      return buildToiletMiniMap(
        "台北車站＆周邊地下街、百貨公廁位置地圖",
        "先查北捷 M1／M2 非付費區與付費區站內廁所，再對照台北地下街與周邊百貨營業時段據點。",
        [
          {
            id: "tpe-main",
            label: "台北車站周邊",
            lat: 25.0478,
            lng: 121.517,
            zoom: 15.5,
            radiusM: 800,
            limit: 18,
            anchorName: "台北車站",
            note: "未進捷運站可往 M1／M2 非付費區或請站務人員協助借用；地下街與百貨依營業時段開放。",
            cityAllow: ["台北市"],
          },
        ]
      );

    case "xinyi-ximen-toilet":
      return buildToiletMiniMap(
        "信義計畫區百貨 × 西門町商圈公廁地圖",
        "一鍵切換信義區與西門町，逛街看電影免排隊。",
        [
          {
            id: "xinyi",
            label: "信義百貨商圈",
            lat: 25.036,
            lng: 121.5674,
            zoom: 15.5,
            radiusM: 800,
            limit: 16,
            anchorName: "信義商圈",
            note: "威秀與新光 1F 最擠，搭手扶梯上 4F 以上或切微風南山（38 間）快很多。",
            cityAllow: ["台北市"],
          },
          {
            id: "ximen",
            label: "西門町商圈",
            lat: 25.0422,
            lng: 121.5074,
            zoom: 15.6,
            radiusM: 750,
            limit: 14,
            anchorName: "捷運西門站",
            note: "避開 6 號出口站內，轉進誠品西門、萬年大樓或西門紅樓周邊更好等。",
            cityAllow: ["台北市"],
          },
        ]
      );

    case "banqiao-station-toilet":
      return buildToiletMiniMap(
        "板橋車站三鐵共構與新板特區公廁地圖",
        "整理板橋大遠百、麗寶百貨與市民廣場周邊公廁據點。",
        [
          {
            id: "banqiao",
            label: "板橋車站／新板特區",
            lat: 25.0143,
            lng: 121.4637,
            zoom: 15.3,
            radiusM: 950,
            limit: 16,
            anchorName: "板橋車站",
            note: "站內 B1 連通道尖峰易排隊，切大遠百 Mega City 中高樓層最寬敞。",
            cityAllow: ["新北市"],
          },
        ]
      );

    case "taoyuan-hsr-station-zhongli-toilet":
      return buildToiletMiniMap(
        "高鐵桃園青埔 × 桃園車站 × 中壢車站公廁地圖",
        "切換青埔華泰／Xpark／A19 棒球場、桃園站前與中壢夜市三大熱點。",
        [
          {
            id: "qingpu",
            label: "青埔高鐵／A19",
            lat: 25.0134,
            lng: 121.2151,
            zoom: 14.3,
            radiusM: 2200,
            limit: 14,
            anchorName: "高鐵桃園青埔",
            note: "高鐵 1F 人多改走 IKEA（23 間）或華泰名品城二三期外側；A19 看球用環球（27 間）。",
            cityAllow: ["桃園市"],
          },
          {
            id: "ty-stn",
            label: "桃園火車站",
            lat: 24.9892,
            lng: 121.3136,
            zoom: 15.5,
            radiusM: 800,
            limit: 14,
            anchorName: "桃園火車站",
            note: "站前統領、遠百、新光三越合計 82 間，出站 2 分鐘完勝站內。",
            cityAllow: ["桃園市"],
          },
          {
            id: "zhongli",
            label: "中壢車站／夜市",
            lat: 24.9537,
            lng: 121.2256,
            zoom: 15,
            radiusM: 1200,
            limit: 12,
            anchorName: "中壢火車站",
            note: "前站排隊改走中壢藝術館（16 間）；逛中壢夜市就近用新明國小停車場。",
            cityAllow: ["桃園市"],
          },
        ]
      );

    case "hsinchu-station-bigcity-hsr-toilet":
      return buildToiletMiniMap(
        "新竹車站／城隍廟 × 巨城 × 高鐵新竹站公廁地圖",
        "快速切換新竹三大生活與轉乘商圈。",
        [
          {
            id: "hc-city",
            label: "新竹車站／巨城",
            lat: 24.8055,
            lng: 120.972,
            zoom: 14.5,
            radiusM: 1400,
            limit: 16,
            anchorName: "新竹車站＆巨城",
            cityAllow: ["新竹市"],
          },
          {
            id: "hc-hsr",
            label: "高鐵新竹站／竹北",
            lat: 24.8084,
            lng: 121.0402,
            zoom: 14.8,
            radiusM: 1400,
            limit: 12,
            anchorName: "高鐵新竹站",
            cityAllow: ["新竹縣"],
          },
        ]
      );

    case "taichung-hsr-wuri-yichung-centralpark-toilet":
      return buildToiletMiniMap(
        "高鐵台中烏日 × 一中商圈 × 中央公園公廁地圖",
        "切換台中跨年與旅遊三大熱點，直接看周邊特優公廁。",
        [
          {
            id: "tc-hsr",
            label: "高鐵台中烏日",
            lat: 24.1119,
            lng: 120.6157,
            zoom: 14.8,
            radiusM: 1400,
            limit: 12,
            anchorName: "高鐵台中站",
            cityAllow: ["台中市"],
          },
          {
            id: "tc-yichung",
            label: "一中商圈",
            lat: 24.1496,
            lng: 120.6848,
            zoom: 15.3,
            radiusM: 900,
            limit: 14,
            anchorName: "一中商圈",
            cityAllow: ["台中市"],
          },
          {
            id: "tc-cp",
            label: "水湳中央公園",
            lat: 24.1852,
            lng: 120.6544,
            zoom: 14.6,
            radiusM: 1500,
            limit: 12,
            anchorName: "台中中央公園",
            cityAllow: ["台中市"],
          },
        ]
      );

    case "taichung-station-fengjia-toilet":
      return buildToiletMiniMap(
        "台中火車站與逢甲夜市公廁地圖",
        "整理逢甲夜市與台中站前周邊百貨及公有停車場洗手間。",
        [
          {
            id: "tc-stn",
            label: "台中火車站",
            lat: 24.1373,
            lng: 120.6869,
            zoom: 15.2,
            radiusM: 1000,
            limit: 14,
            anchorName: "台中火車站",
            cityAllow: ["台中市"],
          },
          {
            id: "tc-fj",
            label: "逢甲夜市",
            lat: 24.1788,
            lng: 120.6467,
            zoom: 15.2,
            radiusM: 1000,
            limit: 12,
            anchorName: "逢甲夜市",
            cityAllow: ["台中市"],
          },
        ]
      );

    case "tainan-downtown-toilet":
      return buildToiletMiniMap(
        "台南中西區古蹟美食 × 台南車站公廁地圖",
        "吃國華街、正興街與逛林百貨、赤崁樓周邊特優公廁一覽。",
        [
          {
            id: "tn-dt",
            label: "中西區／台南車站",
            lat: 22.9942,
            lng: 120.2035,
            zoom: 14.6,
            radiusM: 1500,
            limit: 18,
            anchorName: "台南中西區",
            cityAllow: ["台南市"],
          },
        ]
      );

    case "kaohsiung-station-formosa-dreammall-toilet":
      return buildToiletMiniMap(
        "高雄車站 × 美麗島六合夜市 × 夢時代公廁地圖",
        "切換南高雄三大轉乘與逛街跨年主場。",
        [
          {
            id: "kh-stn",
            label: "高雄車站／美麗島",
            lat: 22.6345,
            lng: 120.3021,
            zoom: 14.8,
            radiusM: 1200,
            limit: 16,
            anchorName: "高雄車站＆六合夜市",
            cityAllow: ["高雄市"],
          },
          {
            id: "kh-dm",
            label: "夢時代／亞灣",
            lat: 22.5951,
            lng: 120.3069,
            zoom: 14.8,
            radiusM: 1300,
            limit: 12,
            anchorName: "統一夢時代",
            cityAllow: ["高雄市"],
          },
        ]
      );

    case "kaohsiung-zuoying-pier2-toilet":
      return buildToiletMiniMap(
        "左營高鐵 × 漢神巨蛋 × 駁二藝術特區公廁地圖",
        "北高雄轉乘看演唱會與駁二散步最常經過的三大據點。",
        [
          {
            id: "kh-zy",
            label: "左營高鐵／巨蛋",
            lat: 22.6795,
            lng: 120.3045,
            zoom: 14.1,
            radiusM: 1800,
            limit: 14,
            anchorName: "左營高鐵＆漢神巨蛋",
            cityAllow: ["高雄市"],
          },
          {
            id: "kh-p2",
            label: "駁二／鹽埕",
            lat: 22.6202,
            lng: 120.2816,
            zoom: 15,
            radiusM: 1100,
            limit: 14,
            anchorName: "駁二藝術特區",
            cityAllow: ["高雄市"],
          },
        ]
      );

    case "taipei-101-new-year-eve-toilet":
      return buildToiletMiniMap(
        "台北 101 跨年交管＆大巨蛋散場公廁地圖",
        "跨年夜百貨打烊前後的地下停車場與外圍特優據點。",
        [
          {
            id: "nye-101",
            label: "台北 101／信義",
            lat: 25.0339,
            lng: 121.5645,
            zoom: 15.2,
            radiusM: 1000,
            limit: 16,
            anchorName: "台北 101 跨年主場",
            cityAllow: ["台北市"],
          },
          {
            id: "nye-dome",
            label: "臺北大巨蛋",
            lat: 25.0425,
            lng: 121.56,
            zoom: 15.2,
            radiusM: 900,
            limit: 12,
            anchorName: "臺北大巨蛋",
            cityAllow: ["台北市"],
          },
        ]
      );

    case "taiwan-new-year-eve-toilet-guide":
      return buildToiletMiniMap(
        "全台跨年四大主場公廁互動地圖",
        "點上方按鈕一秒切換台北 101、桃園青埔、台中中央公園與高雄夢時代。",
        [
          { id: "nye-tp", label: "台北 101", lat: 25.0339, lng: 121.5645, zoom: 15, radiusM: 900, limit: 10, anchorName: "台北 101", cityAllow: ["台北市"] },
          { id: "nye-ty", label: "桃園青埔", lat: 25.0085, lng: 121.211, zoom: 14.3, radiusM: 1800, limit: 10, anchorName: "桃園青埔", cityAllow: ["桃園市"] },
          { id: "nye-tc", label: "台中中央公園", lat: 24.1852, lng: 120.6544, zoom: 14.5, radiusM: 1400, limit: 10, anchorName: "台中中央公園", cityAllow: ["台中市"] },
          { id: "nye-kh", label: "高雄夢時代", lat: 22.5951, lng: 120.3069, zoom: 14.7, radiusM: 1200, limit: 10, anchorName: "高雄夢時代", cityAllow: ["高雄市"] },
        ]
      );

    // === Trail Guides ===
    case "yilan-taipingshan-forest-trails-guide":
      return buildTrailMiniMap("宜蘭自然步道即時狀態地圖", "點選圖釘查看太平山、林美石磐與聖母山莊最新開放／封閉資訊。", ["宜蘭"], [24.62, 121.65], 9.2);
    case "taichung-guguan-daxueshan-trails-guide":
      return buildTrailMiniMap("台中谷關＆大雪山自然步道地圖", "即時核對谷關七雄與大雪山森林遊樂區步道狀態。", ["台中"], [24.22, 120.98], 9.4);
    case "chiayi-alishan-nantou-forest-trails-guide":
      return buildTrailMiniMap("嘉義阿里山＆南投森林步道地圖", "快速篩選嘉義、南投高山與森林浴路線即時路況。", ["嘉義", "南投"], [23.72, 120.85], 8.6);
    case "newtaipei-taoyuan-hsinchu-forest-trails":
      return buildTrailMiniMap("新北、桃園、新竹自然步道地圖", "北台灣半日／一日郊山與國家森林步道即時開放狀態。", ["新北", "桃園", "新竹", "台北"], [24.75, 121.32], 8.9);
    case "hualien-taitung-trails-status-guide":
      return buildTrailMiniMap("花蓮＆台東自然步道即時路況地圖", "東台灣步道受地震與颱風影響變動較大，出發前務必核對紅／綠狀態。", ["花蓮", "台東"], [23.45, 121.32], 7.8);
    case "south-taiwan-tainan-kaohsiung-pingtung-trails":
      return buildTrailMiniMap("南台灣（台南／高雄／屏東）自然步道地圖", "南部冬季避寒健行與墾丁／藤枝／雙流步道即時狀態。", ["台南", "高雄", "屏東"], [22.65, 120.62], 8.4);
    case "senior-stroller-friendly-flat-trails-taiwan":
      return buildTrailMiniMap("全台平緩友善（難度 1–2）自然步道地圖", "精選坡度平緩、適合親子與長輩同遊的林業保育署步道。", null, [23.85, 120.98], 6.9, (t) => (t.diff ?? 3) <= 2);
    case "taiwan-trail-closure-status-guide":
    case "taiwan-national-forest-recreation-tickets-guide":
    case "taiwan-seasonal-trails-calendar-guide":
    case "beginner-easy-trails-and-gear-checklist":
    case "taiwan-2027-lunar-new-year-outdoor-guide":
      return buildTrailMiniMap("全台自然步道即時路況總覽地圖", "綠點＝全線開放、黃點＝部分管制、紅點＝暫停開放（每日同步林業保育署資料）。", null, [23.8, 120.98], 6.8);

    // === Camping Guides ===
    case "south-taiwan-kaohsiung-pingtung-tainan-legal-camping":
      return buildCampingMiniMap("南台灣合法露營區地圖（高雄／屏東／台南）", "僅顯示觀光署政府開放資料核定之合法露營場，避開違規營地。", ["高雄", "屏東", "台南"], [22.72, 120.52], 8.5);
    case "north-taiwan-newtaipei-taoyuan-legal-camping":
      return buildCampingMiniMap("雙北＆桃園合法露營區地圖", "北台灣週末免跑遠的合法露營場實查點位。", ["台北", "新北", "桃園"], [24.92, 121.45], 9.1);
    case "miaoli-hsinchu-legal-camping-guide":
      return buildCampingMiniMap("苗栗＆新竹合法露營區地圖", "竹苗露營一級戰區中少數符合法規的合法營地位置。", ["苗栗", "新竹"], [24.55, 121.02], 9.2);
    case "nantou-taichung-yilan-legal-camping-guide":
      return buildCampingMiniMap("南投、台中＆宜蘭合法露營區地圖", "清境、日月潭、和平與宜蘭合法露營場實查地圖。", ["南投", "台中", "宜蘭"], [24.22, 121.15], 8.3);
    case "east-taiwan-hualien-taitung-legal-camping":
      return buildCampingMiniMap("花蓮＆台東合法露營區地圖", "花東縱谷與海岸線合法營地位置，點圖釘一鍵導航。", ["花蓮", "台東"], [23.4, 121.35], 7.8);
    case "taiwan-legal-camping-check-guide":
    case "winter-camping-warmth-power-station-guide":
    case "camping-rain-refund-insurance-pitfalls-guide":
    case "beginner-camping-gear-checklist-guide":
      return buildCampingMiniMap("全台合法露營場抽樣總覽地圖", "全台 1,807 家營地僅 203 家合法；點選右上角按鈕開啟完整搜尋器核對營地名稱。", null, [23.8, 120.95], 6.8);

    default:
      return undefined;
  }
}

export function getGuideVisuals(slug: string, category: GuideCategory): GuideVisualBundle {
  return {
    cover: SLUG_COVER_OVERRIDES[slug] ?? CATEGORY_DEFAULT_COVERS[category],
    stats: SLUG_STATS[slug],
    diagram: SLUG_DIAGRAMS[slug],
    map: getSlugMiniMap(slug),
  };
}
