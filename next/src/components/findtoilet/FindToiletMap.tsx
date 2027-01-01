import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  Accessibility,
  ArrowLeft,
  ArrowUpRight,
  Baby,
  BadgeCheck,
  BookOpen,
  Building2,
  ChevronLeft,
  ChevronRight,
  CircleParking,
  Clock,
  Coffee,
  Dumbbell,
  Fuel,
  Info,
  Layers,
  Map,
  MapPin,
  Minus,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Share2,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Sparkles,
  Store,
  TrainFront,
  Trees,
  Users,
  Utensils,
  X,
} from "lucide-react";
import "./findtoilet-map.css";

maplibregl.setWorkerUrl(maplibreWorkerUrl);

/* ==========================================================================
   Types & Constants
   ========================================================================== */

interface FloorInfo {
  fn: string;
  fo?: number;
  f: number;
}

interface ToiletItem {
  _idx: number;
  n: string;
  a?: string;
  c?: string;
  lt: number;
  lg: number;
  g?: number;
  f: number;
  tc?: number;
  fl?: FloorInfo[];
}

interface SupportConfig {
  url?: string;
  label?: string;
  detailTitle?: string;
  detailNote?: string;
  listNote?: string;
}

type QuickFilterId =
  | "all"
  | "diaper"
  | "accessible"
  | "anyGender"
  | "clean"
  | "openAllDay"
  | "station"
  | "convenienceStore"
  | "gasStation"
  | "mall"
  | "restaurant"
  | "park"
  | "market"
  | "library"
  | "sports"
  | "parking";

type SheetLevel = "lowest" | "collapsed" | "medium" | "expanded";
type MobileRoute = "home" | "search" | "detail";
type DetailTab = "info" | "reviews";
type MapStyleKey = "positron" | "bright" | "liberty";

declare global {
  interface Window {
    KENNY_MONETIZATION?: {
      appleProviderToken?: string;
      support?: SupportConfig;
    };
    KENNY_ADS?: {
      client?: string;
      slots?: {
        mapDetail?: string;
        mapList?: string;
      };
    };
    adsbygoogle?: unknown[];
  }
}

const TAIWAN_CENTER: [number, number] = [120.96, 23.72];
const ZOOM_DEFAULT = 7.1;
const ZOOM_LOCATED = 15.0;
const ZOOM_SELECTED = 15.8;
const TOP_K = 30;
const MAX_NEAREST_STEP = 10;

const MAP_STYLES: Record<MapStyleKey, { label: string; url: string; darkUrl?: string }> = {
  bright: {
    label: "清爽",
    url: "https://tiles.openfreemap.org/styles/bright",
    darkUrl: "https://tiles.openfreemap.org/styles/dark",
  },
  positron: {
    label: "極簡",
    url: "https://tiles.openfreemap.org/styles/positron",
    darkUrl: "https://tiles.openfreemap.org/styles/dark",
  },
  liberty: { label: "立體", url: "https://tiles.openfreemap.org/styles/liberty" },
};

function resolveStyleUrl(key: MapStyleKey, dark: boolean): string {
  const cfg = MAP_STYLES[key];
  return dark && cfg.darkUrl ? cfg.darkUrl : cfg.url;
}

const GRADE_MAP: Record<number, string> = {
  1: "特優級",
  2: "優等級",
  3: "普通級",
  4: "不合格",
};

/* Ported directly from Swift/Toilet Place.Traits.venueWords for 1:1 parity */
const VENUE_WORDS: Record<
  "convenienceStore" | "gasStation" | "station" | "mall" | "restaurant" | "park" | "market" | "library" | "sports" | "parking",
  string[]
> = {
  convenienceStore: ["超商", "便利商店", "便利店", "7-ELEVEN", "7-11", "全家", "萊爾富", "OKMART", "OK MART", "OK超商"],
  gasStation: ["加油", "中油", "台亞", "台塑石油", "福懋", "北基"],
  station: ["車站", "捷運", "火車", "高鐵", "客運", "轉運", "機場", "航空站", "航廈", "服務區", "休息站"],
  mall: [
    "百貨", "商場", "購物", "MALL", "新光三越", "SOGO", "遠百", "微風", "秀泰", "LALAPORT",
    "OUTLET", "京站", "夢時代", "漢神", "台茂", "三創", "CITYLINK", "CITY LINK", "家樂福", "大潤發", "好市多", "量販",
  ],
  restaurant: [
    "餐廳", "麥當勞", "肯德基", "KFC", "星巴克", "咖啡", "CAFE", "摩斯", "漢堡王", "必勝客",
    "路易莎", "丹堤", "頂呱呱", "三商巧福", "美食", "小吃", "牛排", "壽司", "火鍋", "石二鍋",
    "吉野家", "料理", "餐館", "湘菜", "海霸王",
  ],
  park: ["公園"],
  market: ["市場", "夜市", "漁市"],
  library: ["圖書館", "閱覽室"],
  sports: ["運動中心", "體育", "球場", "游泳", "運動公園"],
  parking: ["停車場"],
};

/* Exact QuickFilter order & labels from App v1.5 PlaceFilter.swift */
const QUICK_FILTERS: { id: QuickFilterId; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "diaper", label: "尿布台・親子" },
  { id: "accessible", label: "無障礙" },
  { id: "anyGender", label: "性別友善" },
  { id: "clean", label: "乾淨優先" },
  { id: "openAllDay", label: "通常 24 小時" },
  { id: "station", label: "車站" },
  { id: "convenienceStore", label: "超商" },
  { id: "gasStation", label: "加油站" },
  { id: "mall", label: "百貨商場" },
  { id: "restaurant", label: "餐廳" },
  { id: "park", label: "公園" },
  { id: "market", label: "市場" },
  { id: "library", label: "圖書館" },
  { id: "sports", label: "運動場館" },
  { id: "parking", label: "停車場" },
];

const FILTER_LABEL_MAP: Record<QuickFilterId, string> = QUICK_FILTERS.reduce(
  (acc, item) => {
    acc[item.id] = item.label;
    return acc;
  },
  {} as Record<QuickFilterId, string>
);

/* ==========================================================================
   Custom Minimalist Icons (SF Symbols-aligned strokes for specialized glyphs)
   ========================================================================== */

function ToiletIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 4h10a1 1 0 0 1 1 1v5H6V5a1 1 0 0 1 1-1Z" />
      <path d="M5 10h14v1a6 6 0 0 1-6 6h-2a6 6 0 0 1-6-6v-1Z" />
      <path d="M9 17l-1 3h8l-1-3" />
    </svg>
  );
}

function WalkIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="13" cy="4.5" r="2" fill="currentColor" stroke="none" />
      <path d="M10.5 21l1.5-5.5 2.5 2v3.5" />
      <path d="M8 12.5l2.5-3.5 3 1.5 2.5 2" />
      <path d="M12.5 9l-1 5.5" />
    </svg>
  );
}

function WomanIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="5" r="2" />
      <path d="M9.5 16h5l-1.3-6.2a1.2 1.2 0 0 0-2.4 0L9.5 16Z" />
      <path d="M10.5 16v4.5M13.5 16v4.5" />
    </svg>
  );
}

function ManIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="5" r="2" />
      <path d="M9.5 10.5a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5V15h-5v-4.5Z" />
      <path d="M10.5 15v5.5M13.5 15v5.5" />
    </svg>
  );
}

function FilterChipIcon({ id }: { id: QuickFilterId }) {
  const props = { size: 15, strokeWidth: 2, "aria-hidden": true as const };
  switch (id) {
    case "all":
      return <ToiletIcon size={15} />;
    case "diaper":
      return <Baby {...props} />;
    case "accessible":
      return <Accessibility {...props} />;
    case "anyGender":
      return <Users {...props} />;
    case "clean":
      return <Sparkles {...props} />;
    case "openAllDay":
      return <Clock {...props} />;
    case "station":
      return <TrainFront {...props} />;
    case "convenienceStore":
      return <Store {...props} />;
    case "gasStation":
      return <Fuel {...props} />;
    case "mall":
      return <ShoppingBag {...props} />;
    case "restaurant":
      return <Utensils {...props} />;
    case "park":
      return <Trees {...props} />;
    case "market":
      return <ShoppingBasket {...props} />;
    case "library":
      return <BookOpen {...props} />;
    case "sports":
      return <Dumbbell {...props} />;
    case "parking":
      return <CircleParking {...props} />;
  }
}

/* ==========================================================================
   Domain Helpers (Aligned with PlaceText.swift & Place.swift)
   ========================================================================== */

function getSidebarWidth(): number {
  const w = window.innerWidth;
  if (w >= 1440) return 400;
  if (w >= 1024) return 380;
  return 360;
}

function hasAnyWord(upper: string, words: string[]): boolean {
  for (let i = 0; i < words.length; i++) {
    if (upper.includes(words[i])) return true;
  }
  return false;
}

function matchesQuickFilter(d: ToiletItem, filter: QuickFilterId): boolean {
  if (filter === "all") return true;
  switch (filter) {
    case "diaper":
      return Boolean((d.f & 32) || (d.f & 8));
    case "accessible":
      return Boolean(d.f & 4);
    case "anyGender":
      return Boolean(d.f & 16);
    case "clean":
      return d.g === 1;
    case "openAllDay": {
      const upper = d.n.toUpperCase();
      return (
        d.c === "公園" ||
        hasAnyWord(upper, VENUE_WORDS.convenienceStore) ||
        hasAnyWord(upper, VENUE_WORDS.gasStation) ||
        hasAnyWord(upper, VENUE_WORDS.park)
      );
    }
    case "station": {
      const upper = d.n.toUpperCase();
      if (hasAnyWord(upper, VENUE_WORDS.station)) return true;
      return (
        d.c === "交通" &&
        !hasAnyWord(upper, VENUE_WORDS.parking) &&
        !hasAnyWord(upper, VENUE_WORDS.gasStation)
      );
    }
    case "park":
      return d.c === "公園" || hasAnyWord(d.n.toUpperCase(), VENUE_WORDS.park);
    default:
      return hasAnyWord(d.n.toUpperCase(), VENUE_WORDS[filter]);
  }
}

function displayTitleOf(d: ToiletItem): string {
  const n = (d.n ?? "").trim();
  const a = (d.a ?? "").trim();
  if (n && a && n === a) {
    return d.c && d.c !== "其他" ? `${d.c}場域列管公廁` : "環境部列管公廁";
  }
  return n || "環境部列管公廁";
}

function sortedFloorsAsc(fl?: FloorInfo[]): FloorInfo[] {
  if (!fl || fl.length === 0) return [];
  return [...fl].sort((a, b) => (a.fo ?? 0) - (b.fo ?? 0));
}

function formatFloorSummary(fl?: FloorInfo[]): string | null {
  const list = sortedFloorsAsc(fl);
  if (list.length === 0) return null;
  if (list.length <= 2) return list.map((x) => x.fn).join("、");
  return `${list[0].fn}–${list[list.length - 1].fn}`;
}

function formatFacilityParts(f: number): string[] {
  const parts: string[] = [];
  if (f & 4) parts.push("無障礙");
  if (f & 32) parts.push("尿布台");
  if (f & 8) parts.push("親子廁所");
  if (f & 16) {
    parts.push("性別友善");
  } else if (Boolean(f & 1) !== Boolean(f & 2)) {
    parts.push(f & 1 ? "只有女廁" : "只有男廁");
  }
  return parts;
}

function formatSummaryText(d: ToiletItem): { failed: boolean; text: string } {
  const floorStr = formatFloorSummary(d.fl);
  const parts = [floorStr, ...formatFacilityParts(d.f)].filter(Boolean) as string[];
  const text = parts.length > 0 ? parts.join("・") : (d.a || "");
  return { failed: d.g === 4, text };
}

function formatFloorKinds(f: number): string {
  const kinds: string[] = [];
  if (f & 1) kinds.push("女廁");
  if (f & 2) kinds.push("男廁");
  if (f & 4) kinds.push("無障礙");
  if (f & 8) kinds.push("親子");
  if (f & 16) kinds.push("性別友善");
  if (f & 32) kinds.push("尿布台");
  return kinds.join("・") || "公廁";
}

function distSq(d: ToiletItem, lat: number, lng: number): number {
  const dLat = d.lt - lat;
  const dLng = d.lg - lng;
  return dLat * dLat + dLng * dLng;
}

function calcDist(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDistanceParts(meters: number): { num: string; unit: string; full: string } {
  if (meters < 1000) {
    const num = Math.round(meters).toLocaleString("zh-TW");
    return { num, unit: "公尺", full: `${num} 公尺` };
  }
  const km = meters / 1000;
  const num = km < 10 ? km.toFixed(1) : Math.round(km).toString();
  return { num, unit: "公里", full: `${num} 公里` };
}

/* Aligned with PlaceText.swift Walking.text */
function formatWalkText(meters: number): string | null {
  const minutes = Math.max(1, Math.ceil((meters * 1.3) / 80));
  return minutes <= 60 ? `步行 ${minutes} 分` : null;
}

function selectTopToilets(
  data: ToiletItem[],
  cLat: number,
  cLng: number,
  sortMode: "distance" | "rating",
  k: number
): ToiletItem[] {
  const top: { item: ToiletItem; g: number; d2: number }[] = [];
  for (let i = 0; i < data.length; i++) {
    const item = data[i];
    const d2 = distSq(item, cLat, cLng);
    const g = sortMode === "rating" ? item.g || 99 : 0;

    if (top.length === k) {
      const last = top[k - 1];
      if (g > last.g || (g === last.g && d2 >= last.d2)) continue;
    }

    let pos = top.length;
    while (pos > 0) {
      const prev = top[pos - 1];
      if (g < prev.g || (g === prev.g && d2 < prev.d2)) {
        pos--;
      } else {
        break;
      }
    }
    top.splice(pos, 0, { item, g, d2 });
    if (top.length > k) top.pop();
  }
  return top.map((x) => x.item);
}

function buildAppUrl(campaign: string): string {
  const base = "https://apps.apple.com/tw/app/id6752564383";
  const pt = window.KENNY_MONETIZATION?.appleProviderToken?.trim();
  if (!pt) return base;
  return `https://apps.apple.com/app/apple-store/id6752564383?pt=${encodeURIComponent(pt)}&ct=${encodeURIComponent(campaign)}&mt=8`;
}

function buildGoogleNavUrl(d: ToiletItem): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${d.lt},${d.lg}&travelmode=walking`;
}

function buildGoogleSearchUrl(d: ToiletItem): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${displayTitleOf(d)} ${d.a || ""}`.trim())}`;
}

/* ==========================================================================
   Map Pin Sprites (Aligned with PlaceMarkers.swift: Uniform Cobalt Blue)
   ========================================================================== */

function createUniformPinImageData(isDark: boolean): ImageData {
  const w = 34;
  const h = 42;
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);

  const fillColor = isDark ? "#5B8BFF" : "#3F67C9";
  const glyphColor = isDark ? "#10182B" : "#FFFFFF";
  const strokeColor = isDark ? "#10182B" : "#FFFFFF";

  const cx = 17;
  const cy = 15.5;
  const r = 12.2;
  const tipY = 37.5;

  const tracePin = () => {
    ctx.beginPath();
    ctx.moveTo(cx, tipY);
    ctx.bezierCurveTo(cx - 3.4, 32, cx - r, 24.4, cx - r, cy);
    ctx.arc(cx, cy, r, Math.PI, 0, false);
    ctx.bezierCurveTo(cx + r, 24.4, cx + 3.4, 32, cx, tipY);
    ctx.closePath();
  };

  ctx.save();
  ctx.shadowColor = "rgba(16, 24, 43, 0.22)";
  ctx.shadowBlur = 4;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 2;
  tracePin();
  ctx.fillStyle = strokeColor;
  ctx.fill();
  ctx.restore();

  tracePin();
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = strokeColor;
  ctx.stroke();

  // Crisp minimalist toilet glyph matching SF Symbol toilet.fill
  ctx.fillStyle = glyphColor;
  // Tank
  ctx.beginPath();
  ctx.roundRect(12.2, 9.2, 9.6, 4.4, 1.3);
  ctx.fill();
  // Seat & bowl
  ctx.beginPath();
  ctx.roundRect(11.1, 14.4, 11.8, 1.6, 0.8);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(17, 16.0, 5.2, 0, Math.PI, false);
  ctx.closePath();
  ctx.fill();
  // Base
  ctx.beginPath();
  ctx.roundRect(14.3, 20.6, 5.4, 2.2, 0.9);
  ctx.fill();

  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function createSelectedPinSVG(isDark: boolean): string {
  const fill = isDark ? "#2F66E8" : "#1D4ED0";
  return `<svg class="selected-pin-svg" viewBox="0 0 42 52" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M21 49.5 C16.5 42.5 5.5 32.5 5.5 20.5 A15.5 15.5 0 1 1 36.5 20.5 C36.5 32.5 25.5 42.5 21 49.5 Z" fill="${fill}" stroke="#FFFFFF" stroke-width="2.5"/>
    <rect x="14.6" y="12.2" width="12.8" height="5.6" rx="1.8" fill="#FFFFFF"/>
    <rect x="13.2" y="18.9" width="15.6" height="2.1" rx="1" fill="#FFFFFF"/>
    <path d="M14.2 21.1 H27.8 A6.8 6.8 0 0 1 14.2 21.1 Z" fill="#FFFFFF"/>
    <rect x="17.4" y="27.2" width="7.2" height="2.8" rx="1.1" fill="#FFFFFF"/>
  </svg>`;
}

function buildGeoJSON(items: ToiletItem[], excludeIdx?: number | null): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (let i = 0; i < items.length; i++) {
    const d = items[i];
    if (excludeIdx != null && d._idx === excludeIdx) continue;
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: [d.lg, d.lt] },
      properties: { idx: d._idx },
    });
  }
  return { type: "FeatureCollection", features };
}

/* ==========================================================================
   Small Presentational Sub-components
   ========================================================================== */

function DistanceLabel({ meters, size = "sm" }: { meters: number; size?: "sm" | "md" | "lg" }) {
  const d = formatDistanceParts(meters);
  return (
    <span className={`dist-label ${size}`} aria-label={d.full}>
      <span className="dist-num">{d.num}</span>
      <span className="dist-unit">{d.unit}</span>
    </span>
  );
}

function PlaceSummaryLine({ item }: { item: ToiletItem }) {
  const { failed, text } = formatSummaryText(item);
  if (failed) {
    return (
      <>
        <span className="summary-warning">有評鑑不合格</span>
        {text ? `・${text}` : ""}
      </>
    );
  }
  return <>{text || "環境部列管公廁"}</>;
}

/* ==========================================================================
   Main Component
   ========================================================================== */

export default function FindToiletMap() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapStyleReadyRef = useRef(false);
  const layerEventsBoundRef = useRef(false);
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const selectedMarkerRef = useRef<maplibregl.Marker | null>(null);
  const allDataRef = useRef<ToiletItem[]>([]);

  const desktopFilterBarRef = useRef<HTMLDivElement | null>(null);
  const sheetShellRef = useRef<HTMLElement | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);
  const mobileButtonsRef = useRef<HTMLDivElement | null>(null);
  const mobileHeaderRef = useRef<HTMLDivElement | null>(null);
  const nearestWrapRef = useRef<HTMLDivElement | null>(null);
  const detailTitleBarRef = useRef<HTMLDivElement | null>(null);
  const detailTopRef = useRef<HTMLDivElement | null>(null);
  const detailWalkBtnRef = useRef<HTMLAnchorElement | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);

  const stylePopoverRef = useRef<HTMLDivElement | null>(null);
  const desktopStyleBtnRef = useRef<HTMLButtonElement | null>(null);
  const mobileStyleBtnRef = useRef<HTMLButtonElement | null>(null);
  const mobileAttribCollapsedRef = useRef(false);

  /* Responsive & Theme State */
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 768px)").matches : true
  );
  const isDesktopRef = useRef(isDesktop);
  isDesktopRef.current = isDesktop;

  const [isDark, setIsDark] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)").matches : false
  );
  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  const [viewportH, setViewportH] = useState(() =>
    typeof window !== "undefined" ? window.visualViewport?.height ?? window.innerHeight : 800
  );
  const viewportHRef = useRef(viewportH);
  viewportHRef.current = viewportH;

  /* Data & Core UI State */
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [geoNotice, setGeoNotice] = useState<"denied" | "unavailable" | null>(null);
  const [allData, setAllData] = useState<ToiletItem[]>([]);

  const [quickFilter, setQuickFilter] = useState<QuickFilterId>("all");
  const quickFilterRef = useRef(quickFilter);
  quickFilterRef.current = quickFilter;

  const [styleKey, setStyleKey] = useState<MapStyleKey>("bright");
  const styleKeyRef = useRef<MapStyleKey>(styleKey);
  styleKeyRef.current = styleKey;
  const isDarkMap = isDark && Boolean(MAP_STYLES[styleKey].darkUrl);
  const isDarkMapRef = useRef(isDarkMap);
  isDarkMapRef.current = isDarkMap;
  const [styleOpen, setStyleOpen] = useState(false);
  const [styleAnchor, setStyleAnchor] = useState<{ top: number; right: number }>({ top: 72, right: 72 });
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const sidebarCollapsedRef = useRef(sidebarCollapsed);
  sidebarCollapsedRef.current = sidebarCollapsed;

  const [sortMode, setSortMode] = useState<"distance" | "rating">("distance");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>(null);
  const userPosRef = useRef(userPos);
  userPosRef.current = userPos;
  const focusOriginRef = useRef<{ lat: number; lng: number } | null>(null);

  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>({
    lat: TAIWAN_CENTER[1],
    lng: TAIWAN_CENTER[0],
  });
  const [isBrowsingMap, setIsBrowsingMap] = useState(false);

  const [selectedToilet, setSelectedToilet] = useState<ToiletItem | null>(null);
  const selectedToiletRef = useRef<ToiletItem | null>(null);
  selectedToiletRef.current = selectedToilet;

  /* Mobile App-parity States */
  const [mobileRoute, setMobileRoute] = useState<MobileRoute>("home");
  const mobileRouteRef = useRef(mobileRoute);
  mobileRouteRef.current = mobileRoute;
  const [cameFromSearch, setCameFromSearch] = useState(false);
  const [sheetLevel, setSheetLevel] = useState<SheetLevel>("collapsed");
  const sheetLevelRef = useRef(sheetLevel);
  sheetLevelRef.current = sheetLevel;

  const [focusIndex, setFocusIndex] = useState(0);
  const [recentIds, setRecentIds] = useState<number[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  /* Detail View States */
  const [detailTab, setDetailTab] = useState<DetailTab>("info");
  const [selectedFloorKey, setSelectedFloorKey] = useState<string>("all");
  const [showCompactWalk, setShowCompactWalk] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [shareToast, setShareToast] = useState<string | null>(null);

  /* Measured heights for Mobile App-parity Detents */
  const [measuredHeights, setMeasuredHeights] = useState({
    header: 132,
    nearest: 176,
    detailTitle: 60,
    detailTop: 196,
  });

  const [desktopFilterScroll, setDesktopFilterScroll] = useState({ canLeft: false, canRight: false });
  const [supportCfg, setSupportCfg] = useState<SupportConfig | null>(null);
  const [bannerUrl, setBannerUrl] = useState("https://apps.apple.com/tw/app/id6752564383");
  const [reviewUrl, setReviewUrl] = useState("https://apps.apple.com/tw/app/id6752564383");

  /* Read monetization config */
  useEffect(() => {
    setBannerUrl(buildAppUrl("kennicraft_map_banner"));
    setReviewUrl(buildAppUrl("kennicraft_map_review"));
    const sup = window.KENNY_MONETIZATION?.support;
    if (sup?.url?.trim()) setSupportCfg(sup);
  }, []);

  /* Watch color-scheme changes so map markers/clusters update dynamically */
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setIsDark(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  /* Watch visualViewport & window height for iOS Safari toolbar / keyboard */
  useEffect(() => {
    const updateH = () => {
      const h = Math.round(window.visualViewport?.height ?? window.innerHeight);
      if (h > 200) setViewportH(h);
    };
    updateH();
    window.addEventListener("resize", updateH);
    window.visualViewport?.addEventListener("resize", updateH);
    return () => {
      window.removeEventListener("resize", updateH);
      window.visualViewport?.removeEventListener("resize", updateH);
    };
  }, []);

  /* Debounce search input */
  useEffect(() => {
    const id = window.setTimeout(() => {
      setSearchQuery(searchInput.trim().toLowerCase());
    }, 160);
    return () => window.clearTimeout(id);
  }, [searchInput]);

  /* Filtered dataset */
  const filteredData = useMemo(() => {
    if (quickFilter === "all") return allData;
    return allData.filter((d) => matchesQuickFilter(d, quickFilter));
  }, [allData, quickFilter]);

  /* Reference coordinates for distance */
  const refLat = userPos ? userPos.lat : mapCenter.lat;
  const refLng = userPos ? userPos.lng : mapCenter.lng;

  /* Nearest list (sorted by distance for Mobile Nearest card + stepping) */
  const nearestList = useMemo(() => {
    if (!filteredData.length) return [];
    return selectTopToilets(filteredData, refLat, refLng, "distance", TOP_K);
  }, [filteredData, refLat, refLng]);

  /* Focused Nearest place for Mobile Home card */
  const clampedFocusIndex = nearestList.length > 0 ? Math.min(focusIndex, Math.min(nearestList.length - 1, MAX_NEAREST_STEP - 1)) : 0;
  const focusedNearest = nearestList[clampedFocusIndex] ?? null;
  const hasPrevious = clampedFocusIndex > 0;
  const hasNext = clampedFocusIndex + 1 < Math.min(nearestList.length, MAX_NEAREST_STEP);

  /* Main displayed list (Desktop list OR Mobile Nearby list below Nearest card) */
  const nearbyList = useMemo(() => {
    if (!allData.length) return [];
    if (isDesktop && searchQuery) {
      const matched = allData.filter((d) =>
        `${d.n} ${d.a || ""} ${d.c || ""}`.toLowerCase().includes(searchQuery)
      );
      return selectTopToilets(matched, refLat, refLng, "distance", TOP_K);
    }
    const base =
      sortMode === "distance"
        ? nearestList
        : selectTopToilets(filteredData, refLat, refLng, "rating", TOP_K);
    // On Mobile Home, avoid duplicating the focused Nearest card item in the list below (matches HomePage.swift)
    if (!isDesktop && mobileRoute === "home" && focusedNearest) {
      return base.filter((x) => x._idx !== focusedNearest._idx);
    }
    return base;
  }, [allData, filteredData, nearestList, isDesktop, mobileRoute, searchQuery, refLat, refLng, sortMode, focusedNearest]);

  /* Mobile Search results */
  const mobileSearchResults = useMemo(() => {
    if (!searchQuery || !allData.length) return [];
    const matched = allData.filter((d) =>
      `${d.n} ${d.a || ""} ${d.c || ""}`.toLowerCase().includes(searchQuery)
    );
    return selectTopToilets(matched, refLat, refLng, "distance", TOP_K);
  }, [allData, searchQuery, refLat, refLng]);

  const recentPlaces = useMemo(() => {
    if (!recentIds.length || !allData.length) return [];
    return recentIds.map((id) => allData[id]).filter(Boolean) as ToiletItem[];
  }, [recentIds, allData]);

  /* Which pin should be highlighted in Cobalt Blue + Wiggle? */
  const highlightedToilet = useMemo(() => {
    if (selectedToilet) return selectedToilet;
    if (!isDesktop && mobileRoute === "home" && focusedNearest) return focusedNearest;
    return null;
  }, [selectedToilet, isDesktop, mobileRoute, focusedNearest]);

  const highlightedIdxRef = useRef<number | null>(null);
  highlightedIdxRef.current = highlightedToilet?._idx ?? null;

  /* Mobile Detents Calculation */
  const mobileDetents = useMemo(() => {
    const vh = viewportH;
    const maxH = Math.max(280, Math.round(vh - Math.max(12, Math.min(28, vh * 0.05))));
    const medH = Math.min(maxH - 40, Math.max(280, Math.round(vh * 0.56)));
    const lowestH = Math.min(medH - 40, Math.max(116, measuredHeights.header + 16));
    const homeCollapsedH = Math.min(
      medH - 12,
      Math.max(270, measuredHeights.header + measuredHeights.nearest + 28)
    );
    const detailCollapsedH = Math.min(
      medH - 12,
      Math.max(216, measuredHeights.detailTitle + measuredHeights.detailTop - 2)
    );

    if (mobileRoute === "search") {
      return {
        maxH,
        allowed: ["expanded"] as SheetLevel[],
        heights: { lowest: lowestH, collapsed: maxH, medium: maxH, expanded: maxH },
      };
    }
    if (mobileRoute === "detail") {
      return {
        maxH,
        allowed: ["collapsed", "medium", "expanded"] as SheetLevel[],
        heights: { lowest: detailCollapsedH, collapsed: detailCollapsedH, medium: medH, expanded: maxH },
      };
    }
    return {
      maxH,
      allowed: ["lowest", "collapsed", "medium", "expanded"] as SheetLevel[],
      heights: { lowest: lowestH, collapsed: homeCollapsedH, medium: medH, expanded: maxH },
    };
  }, [viewportH, measuredHeights, mobileRoute]);

  const mobileDetentsRef = useRef(mobileDetents);
  mobileDetentsRef.current = mobileDetents;

  const effectiveSheetLevel: SheetLevel = mobileDetents.allowed.includes(sheetLevel)
    ? sheetLevel
    : mobileDetents.allowed[mobileDetents.allowed.length - 1];
  const currentSheetVisibleH = mobileDetents.heights[effectiveSheetLevel];
  const currentSheetVisibleHRef = useRef(currentSheetVisibleH);
  currentSheetVisibleHRef.current = currentSheetVisibleH;

  /* Settled inner height so .sheet-scroll ends right at viewport bottom (fixes scroll cutoff bug!) */
  const [settledInnerH, setSettledInnerH] = useState<number>(currentSheetVisibleH);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);

  useEffect(() => {
    if (isDesktop) return;
    if (isDraggingSheet) {
      setSettledInnerH(mobileDetents.maxH);
      return;
    }
    if (currentSheetVisibleH >= settledInnerH) {
      setSettledInnerH(currentSheetVisibleH);
      return;
    }
    const id = window.setTimeout(() => {
      setSettledInnerH(currentSheetVisibleH);
    }, 310);
    return () => window.clearTimeout(id);
  }, [isDesktop, isDraggingSheet, currentSheetVisibleH, mobileDetents.maxH]);

  /* Scroll disabled on lowest/collapsed so dragging anywhere smoothly pulls sheet up */
  const mobileScrollLocked =
    !isDesktop && (effectiveSheetLevel === "lowest" || effectiveSheetLevel === "collapsed");
  const mobileScrollLockedRef = useRef(mobileScrollLocked);
  mobileScrollLockedRef.current = mobileScrollLocked;

  /* Reset inner scroll to top when collapsing back */
  useEffect(() => {
    if (!isDesktop && mobileScrollLocked && sheetScrollRef.current) {
      sheetScrollRef.current.scrollTop = 0;
      setIsScrolled(false);
      setShowCompactWalk(false);
    }
  }, [isDesktop, mobileScrollLocked]);

  /* Measure mobile header, nearest card, and detail top via ResizeObserver */
  useEffect(() => {
    if (isDesktop || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      setMeasuredHeights((prev) => {
        const header = mobileHeaderRef.current
          ? Math.ceil(mobileHeaderRef.current.getBoundingClientRect().height) + 16
          : prev.header;
        const nearest = nearestWrapRef.current
          ? Math.ceil(nearestWrapRef.current.getBoundingClientRect().height)
          : prev.nearest;
        const detailTitle = detailTitleBarRef.current
          ? Math.ceil(detailTitleBarRef.current.getBoundingClientRect().height) + 16
          : prev.detailTitle;
        const detailTop = detailTopRef.current
          ? Math.ceil(detailTopRef.current.getBoundingClientRect().height)
          : prev.detailTop;
        if (
          header === prev.header &&
          nearest === prev.nearest &&
          detailTitle === prev.detailTitle &&
          detailTop === prev.detailTop
        ) {
          return prev;
        }
        return { header, nearest, detailTitle, detailTop };
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (mobileHeaderRef.current) ro.observe(mobileHeaderRef.current);
    if (nearestWrapRef.current) ro.observe(nearestWrapRef.current);
    if (detailTitleBarRef.current) ro.observe(detailTitleBarRef.current);
    if (detailTopRef.current) ro.observe(detailTopRef.current);
    return () => ro.disconnect();
  }, [isDesktop, mobileRoute, selectedToilet, focusedNearest, geoNotice]);

  /* Apply mobile sheet transform + sync floating map buttons to sheet top edge */
  const positionMobileChrome = useCallback((visibleH: number, maxH: number, vh: number) => {
    const shell = sheetShellRef.current;
    const btns = mobileButtonsRef.current;
    const translateY = Math.max(0, maxH - visibleH);
    if (shell) {
      shell.style.height = `${maxH}px`;
      shell.style.transform = `translate3d(0, ${translateY}px, 0)`;
    }
    if (btns) {
      const sheetTopY = vh - visibleH;
      const btnBlockH = 106; // 48 + 10 + 48
      const topY = sheetTopY - btnBlockH - 14;
      btns.style.transform = `translate3d(0, ${Math.max(12, topY)}px, 0)`;
      btns.classList.toggle("is-hidden", topY < 24);
    }
  }, []);

  useEffect(() => {
    if (isDesktop) {
      if (sheetShellRef.current) {
        sheetShellRef.current.style.height = "";
        sheetShellRef.current.style.transform = "";
      }
      return;
    }
    positionMobileChrome(currentSheetVisibleH, mobileDetents.maxH, viewportH);
  }, [isDesktop, currentSheetVisibleH, mobileDetents.maxH, viewportH, positionMobileChrome]);

  /* ==========================================================================
     Bulletproof Mobile Touch Sheet Physics (Fixes all 7 mobile scroll bugs!)
     ========================================================================== */
  useEffect(() => {
    if (isDesktop) return;
    const shell = sheetShellRef.current;
    if (!shell) return;

    const drag = {
      phase: "idle" as "idle" | "pending" | "sheet" | "native",
      startX: 0,
      startY: 0,
      lastY: 0,
      lastTime: 0,
      vy: 0,
      startVisibleH: 0,
      currentVisibleH: 0,
      inHeader: false,
      inHorizScroller: false,
      scrollEl: null as HTMLElement | null,
    };

    const onTouchStart = (e: TouchEvent) => {
      if (isDesktopRef.current || e.touches.length !== 1) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Don't hijack typing in an input
      if (target.closest("input, textarea, select")) {
        drag.phase = "native";
        return;
      }

      const touch = e.touches[0];
      drag.phase = "pending";
      drag.startX = touch.clientX;
      drag.startY = touch.clientY;
      drag.lastY = touch.clientY;
      drag.lastTime = performance.now();
      drag.vy = 0;
      drag.startVisibleH = currentSheetVisibleHRef.current;
      drag.currentVisibleH = drag.startVisibleH;
      drag.inHorizScroller = Boolean(target.closest(".mobile-filter-bar"));
      drag.inHeader =
        !drag.inHorizScroller &&
        Boolean(target.closest(".sheet-grabber-zone, .home-header, .detail-title-bar, .search-page-header"));
      drag.scrollEl = target.closest(".sheet-scroll") as HTMLElement | null;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (drag.phase === "idle" || drag.phase === "native" || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - drag.startX;
      const dy = touch.clientY - drag.startY;

      if (drag.phase === "pending") {
        const dist = Math.hypot(dx, dy);
        if (dist < 6) return;

        // Horizontal gesture -> always let horizontal filter bar / native swipe win
        if (Math.abs(dx) > Math.abs(dy) * 0.9) {
          drag.phase = "native";
          return;
        }
        // Inside horizontal filter bar, require clear strong vertical intent
        if (drag.inHorizScroller && Math.abs(dy) < Math.abs(dx) * 1.8) {
          drag.phase = "native";
          return;
        }

        if (drag.inHeader || mobileScrollLockedRef.current) {
          drag.phase = "sheet";
        } else if (drag.scrollEl) {
          // Only pull sheet down when scroll container is already at the very top
          if (dy > 0 && drag.scrollEl.scrollTop <= 1) {
            drag.phase = "sheet";
          } else {
            drag.phase = "native";
            return;
          }
        } else {
          drag.phase = "sheet";
        }

        // Entering active sheet drag
        shell.classList.add("dragging");
        mobileButtonsRef.current?.classList.add("dragging");
        setIsDraggingSheet(true);
      }

      if (drag.phase === "sheet") {
        // Prevent iOS Safari rubber-band / pull-to-refresh while dragging the sheet
        if (e.cancelable) e.preventDefault();

        const now = performance.now();
        const dt = Math.max(1, now - drag.lastTime);
        drag.vy = (touch.clientY - drag.lastY) / dt;
        drag.lastY = touch.clientY;
        drag.lastTime = now;

        const detents = mobileDetentsRef.current;
        const minH = detents.heights[detents.allowed[0]];
        const maxH = detents.maxH;
        const rawH = drag.startVisibleH - dy;
        let nextH = rawH;
        if (rawH < minH) nextH = minH - (minH - rawH) * 0.22;
        else if (rawH > maxH) nextH = maxH + (rawH - maxH) * 0.12;

        drag.currentVisibleH = Math.max(minH - 28, Math.min(maxH + 12, nextH));
        positionMobileChrome(drag.currentVisibleH, maxH, viewportHRef.current);
      }
    };

    const finishDrag = () => {
      if (drag.phase !== "sheet") {
        drag.phase = "idle";
        return;
      }
      drag.phase = "idle";
      shell.classList.remove("dragging");
      mobileButtonsRef.current?.classList.remove("dragging");
      setIsDraggingSheet(false);

      const detents = mobileDetentsRef.current;
      const allowed = detents.allowed;
      const curIdx = Math.max(0, allowed.indexOf(sheetLevelRef.current));
      let target: SheetLevel;

      if (drag.vy < -0.42 && curIdx < allowed.length - 1) {
        target = allowed[curIdx + 1];
      } else if (drag.vy > 0.42 && curIdx > 0) {
        target = allowed[curIdx - 1];
      } else {
        target = allowed[0];
        let bestDiff = Infinity;
        for (const lvl of allowed) {
          const diff = Math.abs(detents.heights[lvl] - drag.currentVisibleH);
          if (diff < bestDiff) {
            bestDiff = diff;
            target = lvl;
          }
        }
      }

      setSheetLevel(target);
      positionMobileChrome(detents.heights[target], detents.maxH, viewportHRef.current);
    };

    shell.addEventListener("touchstart", onTouchStart, { passive: true });
    shell.addEventListener("touchmove", onTouchMove, { passive: false });
    shell.addEventListener("touchend", finishDrag, { passive: true });
    shell.addEventListener("touchcancel", finishDrag, { passive: true });

    return () => {
      shell.removeEventListener("touchstart", onTouchStart);
      shell.removeEventListener("touchmove", onTouchMove);
      shell.removeEventListener("touchend", finishDrag);
      shell.removeEventListener("touchcancel", finishDrag);
    };
  }, [isDesktop, positionMobileChrome]);

  /* ==========================================================================
     Map Padding & Selection Sync
     ========================================================================== */

  const applyMapPadding = useCallback((animate: boolean) => {
    const map = mapRef.current;
    if (!map) return;
    const detents = mobileDetentsRef.current;
    const lvl = detents.allowed.includes(sheetLevelRef.current)
      ? sheetLevelRef.current
      : detents.allowed[detents.allowed.length - 1];
    const covered = Math.min(detents.heights[lvl], Math.round(viewportHRef.current * 0.65));

    const padding = isDesktopRef.current
      ? {
          top: 76,
          right: 76,
          bottom: 24,
          left: sidebarCollapsedRef.current ? 24 : getSidebarWidth() + 32,
        }
      : {
          top: 28,
          right: 24,
          bottom: lvl === "expanded" ? Math.round(viewportHRef.current * 0.56) : covered + 16,
          left: 24,
        };
    if (animate) {
      map.easeTo({ padding, duration: 280 });
    } else {
      map.setPadding(padding);
    }
  }, []);

  /* Highlighted pin marker sync (Cobalt Blue + Tip Wiggle) */
  useEffect(() => {
    const map = mapRef.current;
    if (selectedMarkerRef.current) {
      selectedMarkerRef.current.remove();
      selectedMarkerRef.current = null;
    }
    if (!map || !highlightedToilet) return;

    const el = document.createElement("div");
    el.className = "selected-pin-wrap";
    el.innerHTML = createSelectedPinSVG(isDark);
    selectedMarkerRef.current = new maplibregl.Marker({ element: el, anchor: "bottom" })
      .setLngLat([highlightedToilet.lg, highlightedToilet.lt])
      .addTo(map);
  }, [highlightedToilet, isDark]);

  /* Open a toilet detail view */
  const openToilet = useCallback((d: ToiletItem, fromMap = false) => {
    const wasSearch = !isDesktopRef.current && mobileRouteRef.current === "search";
    setCameFromSearch(wasSearch);
    setSelectedToilet(d);
    setDetailTab("info");
    setSelectedFloorKey("all");
    setShowCompactWalk(false);
    setIsScrolled(false);
    setRecentIds((prev) => [d._idx, ...prev.filter((id) => id !== d._idx)].slice(0, 8));

    if (isDesktopRef.current) {
      if (sidebarCollapsedRef.current) setSidebarCollapsed(false);
    } else {
      setMobileRoute("detail");
      if (fromMap) {
        if (sheetLevelRef.current !== "medium") setSheetLevel("collapsed");
      } else {
        setSheetLevel("collapsed");
      }
    }

    if (mapRef.current) {
      mapRef.current.flyTo({
        center: [d.lg, d.lt],
        zoom: fromMap ? mapRef.current.getZoom() : Math.max(mapRef.current.getZoom(), ZOOM_SELECTED),
        duration: 460,
        essential: true,
      });
    }
    requestAnimationFrame(() => {
      if (sheetScrollRef.current) sheetScrollRef.current.scrollTop = 0;
    });
  }, []);

  const closeDetail = useCallback((collapseToHome = false) => {
    setSelectedToilet(null);
    setShowCompactWalk(false);
    setIsScrolled(false);
    if (!isDesktopRef.current) {
      if (!collapseToHome && cameFromSearch) {
        setCameFromSearch(false);
        setMobileRoute("search");
        setSheetLevel("expanded");
      } else {
        setCameFromSearch(false);
        setMobileRoute("home");
        setSheetLevel(collapseToHome ? "collapsed" : "medium");
      }
    }
  }, [cameFromSearch]);

  const startMobileSearch = useCallback(() => {
    setSelectedToilet(null);
    setMobileRoute("search");
    setSheetLevel("expanded");
    window.setTimeout(() => {
      mobileSearchInputRef.current?.focus();
    }, 180);
  }, []);

  const cancelMobileSearch = useCallback(() => {
    setSearchInput("");
    setSearchQuery("");
    setCameFromSearch(false);
    setMobileRoute("home");
    setSheetLevel("collapsed");
  }, []);

  const chooseQuickFilter = useCallback((id: QuickFilterId) => {
    setQuickFilter((prev) => (prev === id ? "all" : id));
    setFocusIndex(0);
    if (!isDesktopRef.current && mobileRouteRef.current !== "home") {
      setSelectedToilet(null);
      setMobileRoute("home");
      setSheetLevel("collapsed");
    }
  }, []);

  const stepNearest = useCallback(
    (delta: number) => {
      setFocusIndex((prev) => {
        const maxIdx = Math.min(nearestList.length - 1, MAX_NEAREST_STEP - 1);
        const next = Math.max(0, Math.min(maxIdx, prev + delta));
        const target = nearestList[next];
        if (target && mapRef.current) {
          setIsBrowsingMap(false);
          mapRef.current.easeTo({
            center: [target.lg, target.lt],
            zoom: Math.max(mapRef.current.getZoom(), ZOOM_LOCATED),
            duration: 420,
          });
        }
        return next;
      });
    },
    [nearestList]
  );

  /* ==========================================================================
     MapLibre Layers & Theme-Aware Uniform Markers + Navy Clusters
     ========================================================================== */

  const setupToiletLayers = useCallback(
    (map: maplibregl.Map) => {
      const dark = isDarkMapRef.current;

      // On Bright light style, match App v1.5's calm Apple Maps POI filter (keep transit & parks, hide commercial clutter)
      if (!dark && styleKeyRef.current === "bright") {
        for (const noisyLayer of ["poi_r20", "poi_r7"]) {
          if (map.getLayer(noisyLayer)) {
            try {
              map.setLayoutProperty(noisyLayer, "visibility", "none");
            } catch {}
          }
        }
        if (map.getLayer("poi_r1")) {
          try {
            map.setFilter("poi_r1", [
              "all",
              ["match", ["geometry-type"], ["MultiPoint", "Point"], true, false],
              ["match", ["get", "class"], ["park", "garden"], true, false],
            ]);
          } catch {}
        }
      }

      // Localize OpenFreeMap labels to Traditional Chinese
      const style = map.getStyle();
      if (style?.layers) {
        const zhExpr: maplibregl.ExpressionSpecification = [
          "coalesce",
          ["get", "name:zh-Hant"],
          ["get", "name:nonlatin"],
          ["get", "name:zh"],
          ["get", "name"],
        ];
        for (const layer of style.layers) {
          if (layer.type !== "symbol" || layer.id.startsWith("toilets-")) continue;
          const tf = (layer.layout as Record<string, unknown> | undefined)?.["text-field"];
          if (!tf) continue;
          const serialized = JSON.stringify(tf);
          if (
            serialized.includes("name:nonlatin") ||
            serialized.includes("name_en") ||
            serialized.includes("name:latin")
          ) {
            try {
              map.setLayoutProperty(layer.id, "text-field", zhExpr);
            } catch {}
          }
        }
      }

      const pinId = dark ? "pin-dark" : "pin-light";
      if (!map.hasImage(pinId)) {
        map.addImage(pinId, createUniformPinImageData(dark), { pixelRatio: 2 });
      }

      const items =
        quickFilterRef.current === "all"
          ? allDataRef.current
          : allDataRef.current.filter((d) => matchesQuickFilter(d, quickFilterRef.current));
      const geojson = buildGeoJSON(items, highlightedIdxRef.current);

      const existing = map.getSource("toilets") as maplibregl.GeoJSONSource | undefined;
      if (existing) {
        existing.setData(geojson);
        return;
      }

      map.addSource("toilets", {
        type: "geojson",
        data: geojson,
        cluster: true,
        clusterMaxZoom: 15,
        clusterRadius: 48,
      });

      // Navy count circles (matches PlaceMarkers.swift CountMarkerView: #1F2A44 light / #E6EBF5 dark)
      map.addLayer({
        id: "toilets-clusters",
        type: "circle",
        source: "toilets",
        filter: ["has", "point_count"],
        paint: {
          "circle-color": dark ? "#E6EBF5" : "#1F2A44",
          "circle-stroke-color": dark ? "#10182B" : "#FFFFFF",
          "circle-stroke-width": 2,
          "circle-radius": ["step", ["get", "point_count"], 16, 20, 18.5, 100, 21, 500, 24],
        },
      });

      map.addLayer({
        id: "toilets-cluster-count",
        type: "symbol",
        source: "toilets",
        filter: ["has", "point_count"],
        layout: {
          "text-field": ["get", "point_count_abbreviated"],
          "text-font": ["Noto Sans Bold"],
          "text-size": 12.5,
          "text-allow-overlap": true,
        },
        paint: {
          "text-color": dark ? "#10182B" : "#FFFFFF",
        },
      });

      map.addLayer({
        id: "toilets-unclustered",
        type: "symbol",
        source: "toilets",
        filter: ["!", ["has", "point_count"]],
        layout: {
          "icon-image": pinId,
          "icon-anchor": "bottom",
          "icon-offset": [0, 3],
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        },
      });

      if (layerEventsBoundRef.current) return;
      layerEventsBoundRef.current = true;

      map.on("click", "toilets-clusters", async (e) => {
        const features = map.queryRenderedFeatures(e.point, { layers: ["toilets-clusters"] });
        if (!features.length) return;
        const clusterId = features[0].properties?.cluster_id;
        try {
          const src = map.getSource("toilets") as maplibregl.GeoJSONSource;
          const zoom = await src.getClusterExpansionZoom(clusterId);
          const coords = (features[0].geometry as GeoJSON.Point).coordinates as [number, number];
          setIsBrowsingMap(true);
          map.easeTo({ center: coords, zoom: Math.min(zoom + 0.5, 17), duration: 380 });
        } catch {}
      });

      map.on("click", "toilets-unclustered", (e) => {
        const features = map.queryRenderedFeatures(e.point, { layers: ["toilets-unclustered"] });
        if (!features.length) return;
        const idx = features[0].properties?.idx;
        const d = allDataRef.current[idx];
        if (!d) return;
        openToilet(d, true);
      });

      for (const layerId of ["toilets-clusters", "toilets-unclustered"]) {
        map.on("mouseenter", layerId, () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", layerId, () => {
          map.getCanvas().style.cursor = "";
        });
      }

      map.on("click", (e) => {
        setStyleOpen(false);
        const layers = ["toilets-clusters", "toilets-unclustered"].filter((id) =>
          Boolean(map.getLayer(id))
        );
        if (layers.length) {
          const hits = map.queryRenderedFeatures(e.point, { layers });
          if (hits.length > 0) return;
        }
        if (selectedToiletRef.current) {
          setSelectedToilet(null);
          if (!isDesktopRef.current) {
            setCameFromSearch(false);
            setMobileRoute("home");
            setSheetLevel("collapsed");
          }
        }
      });
    },
    [openToilet]
  );

  /* Switch basemap style & marker colors when system color scheme changes */
  const prevDarkRef = useRef(isDark);
  useEffect(() => {
    if (prevDarkRef.current === isDark) return;
    prevDarkRef.current = isDark;
    const map = mapRef.current;
    if (!map) return;
    const cfg = MAP_STYLES[styleKeyRef.current];
    if (cfg.darkUrl) {
      mapStyleReadyRef.current = false;
      map.setStyle(resolveStyleUrl(styleKeyRef.current, isDark));
      return;
    }
    if (!mapStyleReadyRef.current) return;
    const dark = isDarkMapRef.current;
    const pinId = dark ? "pin-dark" : "pin-light";
    if (!map.hasImage(pinId)) {
      map.addImage(pinId, createUniformPinImageData(dark), { pixelRatio: 2 });
    }
    if (map.getLayer("toilets-clusters")) {
      map.setPaintProperty("toilets-clusters", "circle-color", dark ? "#E6EBF5" : "#1F2A44");
      map.setPaintProperty("toilets-clusters", "circle-stroke-color", dark ? "#10182B" : "#FFFFFF");
    }
    if (map.getLayer("toilets-cluster-count")) {
      map.setPaintProperty("toilets-cluster-count", "text-color", dark ? "#10182B" : "#FFFFFF");
    }
    if (map.getLayer("toilets-unclustered")) {
      map.setLayoutProperty("toilets-unclustered", "icon-image", pinId);
    }
  }, [isDark]);

  /* Geolocation helper */
  const geolocate = useCallback((shouldFly: boolean) => {
    if (!navigator.geolocation) {
      setGeoNotice("unavailable");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const prevOrigin = focusOriginRef.current;
        const movedFar = !prevOrigin || calcDist(prevOrigin.lat, prevOrigin.lng, lat, lng) > 100;
        if (movedFar || shouldFly) {
          focusOriginRef.current = { lat, lng };
          setFocusIndex(0);
        }
        setUserPos({ lat, lng });
        setGeoNotice(null);

        const map = mapRef.current;
        if (!map) return;
        if (userMarkerRef.current) userMarkerRef.current.remove();
        const el = document.createElement("div");
        el.className = "user-marker-wrap";
        el.innerHTML = '<div class="user-pulse"></div><div class="user-dot"></div>';
        userMarkerRef.current = new maplibregl.Marker({ element: el, anchor: "center" })
          .setLngLat([lng, lat])
          .addTo(map);

        if (shouldFly) {
          setIsBrowsingMap(false);
          if (!isDesktopRef.current && mobileRouteRef.current !== "home") {
            setSelectedToilet(null);
            setMobileRoute("home");
            setSheetLevel("collapsed");
          }
          map.flyTo({ center: [lng, lat], zoom: ZOOM_LOCATED, duration: 720, essential: true });
        }
      },
      (err) => {
        setGeoNotice(err && err.code === 1 ? "denied" : "unavailable");
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, []);

  /* Initialize MapLibre once */
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const urlParams = new URLSearchParams(window.location.search);
    const paramLat = parseFloat(urlParams.get("lat") || "");
    const paramLng = parseFloat(urlParams.get("lng") || "");
    const paramZoom = parseFloat(urlParams.get("zoom") || "");
    const hasUrlCenter = Number.isFinite(paramLat) && Number.isFinite(paramLng);
    const initCenter: [number, number] = hasUrlCenter ? [paramLng, paramLat] : TAIWAN_CENTER;
    const initZoom = Number.isFinite(paramZoom)
      ? Math.max(4, Math.min(18, paramZoom - 1))
      : hasUrlCenter
      ? 12.5
      : ZOOM_DEFAULT;

    setMapCenter({ lat: initCenter[1], lng: initCenter[0] });

    const map = new maplibregl.Map({
      container,
      style: resolveStyleUrl("bright", isDarkRef.current),
      center: initCenter,
      zoom: initZoom,
      minZoom: 4,
      maxZoom: 19,
      attributionControl: false,
      pitchWithRotate: false,
      dragRotate: false,
      localIdeographFontFamily:
        '"PingFang TC", "Noto Sans TC", "Microsoft JhengHei", system-ui, -apple-system, sans-serif',
    });
    map.touchZoomRotate.disableRotation();

    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: "公廁資料來源：環境部",
      }),
      "bottom-right"
    );

    const collapseMobileAttribOnce = () => {
      if (isDesktopRef.current || mobileAttribCollapsedRef.current) return;
      const attrib = container.querySelector(".maplibregl-ctrl-attrib");
      if (attrib) {
        attrib.classList.remove("maplibregl-compact-show");
        attrib.removeAttribute("open");
        mobileAttribCollapsedRef.current = true;
      }
    };

    map.on("style.load", () => {
      mapStyleReadyRef.current = true;
      applyMapPadding(false);
      setupToiletLayers(map);
      requestAnimationFrame(collapseMobileAttribOnce);
    });

    map.on("sourcedata", collapseMobileAttribOnce);

    map.on("dragstart", () => {
      setIsBrowsingMap(true);
    });

    map.on("moveend", () => {
      if (selectedToiletRef.current) return;
      const c = map.getCenter();
      setMapCenter({ lat: c.lat, lng: c.lng });
    });

    mapRef.current = map;

    fetch("/assets/findtoilet/toilets.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((raw: Omit<ToiletItem, "_idx">[]) => {
        if (!Array.isArray(raw) || raw.length === 0) throw new Error("Empty dataset");
        const indexed = raw.map((d, idx) => ({ ...d, _idx: idx }));
        allDataRef.current = indexed;
        setAllData(indexed);
        if (mapStyleReadyRef.current) {
          const src = map.getSource("toilets") as maplibregl.GeoJSONSource | undefined;
          if (src) src.setData(buildGeoJSON(indexed, highlightedIdxRef.current));
          else setupToiletLayers(map);
        }
        window.setTimeout(() => setLoading(false), 240);
        geolocate(!hasUrlCenter);
      })
      .catch(() => setLoadError(true));

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [applyMapPadding, geolocate, setupToiletLayers]);

  /* Sync GeoJSON source when filter or highlighted marker changes */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapStyleReadyRef.current) return;
    const src = map.getSource("toilets") as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(buildGeoJSON(filteredData, highlightedToilet?._idx ?? null));
  }, [filteredData, highlightedToilet]);

  /* Responsive breakpoint listener */
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const onChange = () => {
      const desktop = mq.matches;
      setIsDesktop(desktop);
      setStyleOpen(false);
      setMobileMenuOpen(false);
      if (desktop) {
        if (mobileRouteRef.current === "search") setMobileRoute("home");
      } else {
        setSidebarCollapsed(false);
        mobileAttribCollapsedRef.current = false;
        setMobileRoute(selectedToiletRef.current ? "detail" : "home");
      }
      requestAnimationFrame(() => {
        mapRef.current?.resize();
        applyMapPadding(false);
      });
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [applyMapPadding]);

  /* Sync map padding on sidebar collapse or mobile sheet detent change */
  useEffect(() => {
    if (!mapStyleReadyRef.current) return;
    applyMapPadding(true);
  }, [sidebarCollapsed, effectiveSheetLevel, mobileRoute, applyMapPadding]);

  /* Desktop filter bar scroll edge fades */
  const updateDesktopFilterScroll = useCallback(() => {
    const el = desktopFilterBarRef.current;
    if (!el) {
      setDesktopFilterScroll({ canLeft: false, canRight: false });
      return;
    }
    const max = el.scrollWidth - el.clientWidth;
    setDesktopFilterScroll({
      canLeft: el.scrollLeft > 4,
      canRight: max > 4 && el.scrollLeft < max - 4,
    });
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    updateDesktopFilterScroll();
    const id = window.setTimeout(updateDesktopFilterScroll, 320);
    window.addEventListener("resize", updateDesktopFilterScroll);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("resize", updateDesktopFilterScroll);
    };
  }, [isDesktop, sidebarCollapsed, updateDesktopFilterScroll]);

  /* Close style popover / modal on outside click or Escape */
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        styleOpen &&
        stylePopoverRef.current &&
        !stylePopoverRef.current.contains(target) &&
        !desktopStyleBtnRef.current?.contains(target) &&
        !mobileStyleBtnRef.current?.contains(target)
      ) {
        setStyleOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (mobileMenuOpen) setMobileMenuOpen(false);
      else if (styleOpen) setStyleOpen(false);
      else if (selectedToiletRef.current) closeDetail(false);
      else if (!isDesktopRef.current && mobileRouteRef.current === "search") cancelMobileSearch();
    };
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [styleOpen, mobileMenuOpen, closeDetail, cancelMobileSearch]);

  const toggleStylePopover = (btnEl: HTMLButtonElement | null) => {
    if (styleOpen) {
      setStyleOpen(false);
      return;
    }
    if (btnEl) {
      const r = btnEl.getBoundingClientRect();
      setStyleAnchor({
        top: Math.max(12, Math.round(r.top + r.height / 2 - 22)),
        right: Math.round(window.innerWidth - r.left + 10),
      });
    }
    setStyleOpen(true);
  };

  const handleStyleChange = (nextStyle: MapStyleKey) => {
    setStyleOpen(false);
    if (nextStyle === styleKey) return;
    setStyleKey(nextStyle);
    mapStyleReadyRef.current = false;
    mapRef.current?.setStyle(resolveStyleUrl(nextStyle, isDarkRef.current));
  };

  const handleShare = async (item: ToiletItem) => {
    const title = displayTitleOf(item);
    const shareUrl = `${window.location.origin}/findtoilet/map/?lat=${item.lt}&lng=${item.lg}&zoom=17`;
    const text = [title, item.a || "", shareUrl].filter(Boolean).join("\n");
    try {
      if (navigator.share) {
        await navigator.share({ title, text, url: shareUrl });
        return;
      }
    } catch {
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setShareToast("已複製地點連結");
      window.setTimeout(() => setShareToast(null), 2000);
    } catch {
      setShareToast("無法複製連結");
      window.setTimeout(() => setShareToast(null), 2000);
    }
  };

  const isLocatedOnUser = Boolean(userPos && !isBrowsingMap && !selectedToilet && clampedFocusIndex === 0);

  /* Detail floor computations (aligned with PlacePage.swift: default "全部") */
  const detailFloorsAsc = useMemo(
    () => sortedFloorsAsc(selectedToilet?.fl),
    [selectedToilet]
  );
  const detailFloorsDesc = useMemo(
    () => [...detailFloorsAsc].reverse(),
    [detailFloorsAsc]
  );
  const detailActiveFlags = useMemo(() => {
    if (!selectedToilet) return 0;
    if (selectedFloorKey === "all" || detailFloorsAsc.length <= 1) {
      return selectedToilet.f;
    }
    const found = detailFloorsAsc.find((x) => x.fn === selectedFloorKey);
    return found ? found.f : selectedToilet.f;
  }, [selectedToilet, selectedFloorKey, detailFloorsAsc]);

  const detailDistance = selectedToilet
    ? calcDist(refLat, refLng, selectedToilet.lt, selectedToilet.lg)
    : 0;
  const detailWalk = selectedToilet ? formatWalkText(detailDistance) : null;

  /* Detail scroll listener for top hairline & compact walk pill */
  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const top = e.currentTarget.scrollTop;
    const scrolled = top > 2;
    if (scrolled !== isScrolled) setIsScrolled(scrolled);

    if (selectedToilet && detailWalkBtnRef.current && sheetScrollRef.current) {
      const btnRect = detailWalkBtnRef.current.getBoundingClientRect();
      const scrollRect = sheetScrollRef.current.getBoundingClientRect();
      const hidden = btnRect.bottom <= scrollRect.top + 4;
      if (hidden !== showCompactWalk) setShowCompactWalk(hidden);
    }
  };

  /* Detail facility rows (monochrome icons, zero rainbow pills) */
  const detailFacilities = useMemo(() => {
    const f = detailActiveFlags;
    const rows: { key: string; label: string; icon: React.ReactNode }[] = [];
    if (f & 1) rows.push({ key: "female", label: "女廁", icon: <WomanIcon size={19} /> });
    if (f & 2) rows.push({ key: "male", label: "男廁", icon: <ManIcon size={19} /> });
    if (f & 4) rows.push({ key: "accessible", label: "無障礙廁所", icon: <Accessibility size={18} strokeWidth={1.9} /> });
    if (f & 8) rows.push({ key: "family", label: "親子廁所", icon: <Users size={18} strokeWidth={1.9} /> });
    if (f & 16) rows.push({ key: "gender", label: "性別友善廁所", icon: <Users size={18} strokeWidth={1.9} /> });
    if (f & 32) rows.push({ key: "diaper", label: "尿布台", icon: <Baby size={18} strokeWidth={1.9} /> });
    return rows;
  }, [detailActiveFlags]);

  /* ==========================================================================
     Reusable Render Helpers
     ========================================================================== */

  const renderPlaceRow = (d: ToiletItem) => {
    const dist = calcDist(refLat, refLng, d.lt, d.lg);
    const walk = formatWalkText(dist);
    const isSelected = selectedToilet?._idx === d._idx;
    return (
      <button
        key={d._idx}
        type="button"
        className={`place-row${isSelected ? " selected" : ""}`}
        onClick={() => openToilet(d, false)}
      >
        <div className="place-row-top">
          <span className="place-row-name">{displayTitleOf(d)}</span>
          <DistanceLabel meters={dist} size="sm" />
        </div>
        <div className="place-row-sub">
          <span className="place-row-summary">
            <PlaceSummaryLine item={d} />
          </span>
          {walk && <span className="place-row-walk">{walk}</span>}
        </div>
      </button>
    );
  };

  const renderDetailView = (item: ToiletItem) => {
    const title = displayTitleOf(item);
    const gradeLabel = item.g && GRADE_MAP[item.g] ? GRADE_MAP[item.g] : "沒有評鑑資料";
    const isGradeFailed = item.g === 4;
    const navUrl = buildGoogleNavUrl(item);
    const gmapsUrl = buildGoogleSearchUrl(item);
    const shownFloors =
      selectedFloorKey === "all"
        ? detailFloorsDesc
        : detailFloorsDesc.filter((fl) => fl.fn === selectedFloorKey);

    return (
      <div key={`detail-${item._idx}`} className="panel-view">
        {/* Desktop Back Bar */}
        <div className="detail-desktop-nav">
          <button type="button" className="detail-back-btn" onClick={() => closeDetail(false)}>
            <ArrowLeft size={15} strokeWidth={2.2} aria-hidden="true" />
            <span>附近</span>
          </button>
          <button
            type="button"
            className="circle-btn sm"
            aria-label="關閉詳細資訊"
            onClick={() => closeDetail(false)}
          >
            <X size={18} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>

        {/* Sticky Title Bar (Mobile & Desktop) */}
        <div ref={detailTitleBarRef} className="detail-title-bar">
          <h2 className="detail-title-text">{title}</h2>
          <div className="detail-bar-right">
            {showCompactWalk && (
              <a
                href={navUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="compact-walk-btn"
                aria-label="步行導航"
              >
                <WalkIcon size={16} />
                <span>{formatDistanceParts(detailDistance).full}</span>
              </a>
            )}
            <button
              type="button"
              className="circle-btn md mobile-close-btn"
              aria-label="關閉"
              onClick={() => closeDetail(false)}
            >
              <X size={19} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className={`scroll-divider${isScrolled ? " visible" : ""}`} />

        <div
          ref={sheetScrollRef}
          className={`sheet-scroll${mobileScrollLocked ? " scroll-locked" : ""}`}
          onScroll={handleScroll}
        >
          {/* Top summary + Primary CTA (visible in mobile collapsed detent!) */}
          <div ref={detailTopRef} className="detail-top-actions">
            <div className="detail-meta-stack">
              {item.a && <p className="detail-address">{item.a}</p>}
              <div className="detail-distance-line">
                <DistanceLabel meters={detailDistance} size="md" />
                {detailWalk && <span className="detail-walk-label">{detailWalk}</span>}
              </div>
            </div>

            <div className="detail-cta-row">
              <a
                ref={detailWalkBtnRef}
                href={navUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="primary-cta"
              >
                <WalkIcon size={19} />
                <span>步行導航</span>
              </a>
              <button
                type="button"
                className="circle-btn lg"
                aria-label="分享地點"
                onClick={() => handleShare(item)}
              >
                <Share2 size={19} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Swiss Underline Tabs (資訊 / 評論) */}
          <div className="place-tabs" role="tablist" aria-label="地點分頁">
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === "info"}
              className={`place-tab-btn${detailTab === "info" ? " active" : ""}`}
              onClick={() => setDetailTab("info")}
            >
              資訊
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === "reviews"}
              className={`place-tab-btn${detailTab === "reviews" ? " active" : ""}`}
              onClick={() => setDetailTab("reviews")}
            >
              評論
            </button>
          </div>

          <div className="detail-tab-body" role="tabpanel">
            {detailTab === "info" ? (
              <>
                <div className="detail-block">
                  {/* Floor Picker with "全部" default (matches PlacePage.swift FloorPicker) */}
                  {detailFloorsAsc.length > 1 && (
                    <div className="floor-chips" role="group" aria-label="樓層篩選">
                      <button
                        type="button"
                        className={`choice-chip${selectedFloorKey === "all" ? " active" : ""}`}
                        aria-pressed={selectedFloorKey === "all"}
                        onClick={() => setSelectedFloorKey("all")}
                      >
                        全部
                      </button>
                      {detailFloorsAsc.map((fl) => (
                        <button
                          key={fl.fn}
                          type="button"
                          className={`choice-chip${selectedFloorKey === fl.fn ? " active" : ""}`}
                          aria-pressed={selectedFloorKey === fl.fn}
                          onClick={() => setSelectedFloorKey(fl.fn)}
                        >
                          {fl.fn}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* 設施 Card */}
                  {detailFacilities.length > 0 && (
                    <section className="detail-section">
                      <h3 className="detail-section-title">設施</h3>
                      <div className="info-card">
                        {detailFacilities.map((fac) => (
                          <div key={fac.key} className="info-row">
                            <span className="info-row-icon" aria-hidden="true">
                              {fac.icon}
                            </span>
                            <div className="info-row-main">
                              <span className="info-row-title">{fac.label}</span>
                              <span className="info-row-value">有</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>
                  )}
                </div>

                {/* 樓層 Card (when multi-floor) */}
                {shownFloors.length > 1 && (
                  <section className="detail-section">
                    <h3 className="detail-section-title">樓層</h3>
                    <div className="info-card">
                      {shownFloors.map((fl) => (
                        <div key={fl.fn} className="floor-row">
                          <span className="floor-row-label">{fl.fn}</span>
                          <span className="floor-row-kinds">{formatFloorKinds(fl.f)}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* 詳細資料 Card (each fact stated once — aligned with PlacePage.swift DetailSection) */}
                <section className="detail-section">
                  <h3 className="detail-section-title">詳細資料</h3>
                  <div className="info-card">
                    <div className="info-row">
                      <span className="info-row-icon" aria-hidden="true">
                        <BadgeCheck size={18} strokeWidth={1.9} />
                      </span>
                      <div className="info-row-main">
                        <span className="info-row-title">環境部評鑑</span>
                        <span className={`info-row-value${isGradeFailed ? " warning" : ""}`}>
                          {gradeLabel}
                        </span>
                      </div>
                    </div>

                    <a
                      href={gmapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="info-row info-row-btn"
                    >
                      <span className="info-row-icon" aria-hidden="true">
                        <Clock size={18} strokeWidth={1.9} />
                      </span>
                      <div className="info-row-main">
                        <span className="info-row-title">開放時間</span>
                        <span className="info-row-value action">
                          在 Google 地圖查看
                          <ArrowUpRight size={14} className="info-row-ext" aria-hidden="true" />
                        </span>
                      </div>
                    </a>

                    {item.c && (
                      <div className="info-row">
                        <span className="info-row-icon" aria-hidden="true">
                          <Building2 size={18} strokeWidth={1.9} />
                        </span>
                        <div className="info-row-main">
                          <span className="info-row-title">場所類型</span>
                          <span className="info-row-value">{item.c}</span>
                        </div>
                      </div>
                    )}

                    {(item.tc || 1) > 1 && (
                      <div className="info-row">
                        <span className="info-row-icon" aria-hidden="true">
                          <MapPin size={18} strokeWidth={1.9} />
                        </span>
                        <div className="info-row-main">
                          <span className="info-row-title">列管紀錄</span>
                          <span className="info-row-value">{item.tc} 筆</span>
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                {/* Support Developer (calm Swiss card) */}
                {supportCfg?.url && (
                  <div className="support-card">
                    <div className="support-card-body">
                      <div className="support-card-title">
                        {supportCfg.detailTitle || "有幫上忙嗎？支持一人開發者"}
                      </div>
                      {supportCfg.detailNote && (
                        <div className="support-card-note">{supportCfg.detailNote}</div>
                      )}
                    </div>
                    <a
                      href={supportCfg.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="secondary-cta on-card"
                    >
                      <Coffee size={15} strokeWidth={2} aria-hidden="true" />
                      <span>{supportCfg.label || "贊助咖啡"}</span>
                    </a>
                  </div>
                )}
              </>
            ) : (
              /* Reviews Tab (calm App v1.5 tone) */
              <div className="reviews-app-card">
                <h3 className="reviews-app-title">在 iOS App 查看真實評價與衛生紙回報</h3>
                <p className="reviews-app-desc">
                  使用者評分、乾淨度留言與「有沒有衛生紙」即時現場回報同步於 FindToilets iOS App，免費下載即可瀏覽與參與回報。
                </p>
                <a
                  href={reviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="primary-cta"
                >
                  <Smartphone size={18} strokeWidth={2} aria-hidden="true" />
                  <span>免費下載 FindToilets App</span>
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  /* ==========================================================================
     Render
     ========================================================================== */

  return (
    <div className="ft-app">
      <h1 className="sr-only">附近公廁地圖 — 找廁所 FindToilets 網頁版</h1>

      {/* Loading / Load Error Fallback */}
      {loading && (
        <div className={`loading-overlay${allData.length ? " fade-out" : ""}`}>
          <img
            src="/assets/findtoilet/icon-160.png?v=3"
            alt="找廁所 FindToilets"
            className="loading-icon"
            width={64}
            height={64}
          />
          {!loadError && <div className="loading-spinner" />}
          <div className="loading-text">
            {loadError ? "公廁地圖資料載入失敗，可能是網路連線不穩" : "載入公廁資料中…"}
          </div>
          {loadError && (
            <div className="loading-fallback-actions">
              <a href="/findtoilet/area/" className="primary-cta" style={{ width: "auto" }}>
                改用縣市地區清單查詢
              </a>
              <button
                type="button"
                className="secondary-cta"
                onClick={() => window.location.reload()}
              >
                重新載入地圖
              </button>
            </div>
          )}
        </div>
      )}

      {/* Map Canvas */}
      <main className="map-wrap">
        <div
          ref={mapContainerRef}
          className="map-canvas"
          role="region"
          aria-label="全台公共廁所互動地圖"
        />

        {/* Mobile Floating Circular Map Buttons (synced above bottom sheet, matching MapButtons.swift) */}
        <div ref={mobileButtonsRef} className="mobile-map-buttons">
          <button
            ref={mobileStyleBtnRef}
            type="button"
            className={`float-circle-btn${styleOpen ? " is-on" : ""}`}
            aria-label="切換地圖樣式"
            aria-expanded={styleOpen}
            onClick={(e) => {
              e.stopPropagation();
              toggleStylePopover(mobileStyleBtnRef.current);
            }}
          >
            <Layers size={20} strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`float-circle-btn${isLocatedOnUser ? " is-on" : ""}`}
            aria-label="定位目前位置"
            aria-pressed={isLocatedOnUser}
            onClick={() => geolocate(true)}
          >
            <Navigation size={19} strokeWidth={2} fill={isLocatedOnUser ? "currentColor" : "none"} aria-hidden="true" />
          </button>
        </div>

        {/* Desktop Right Floating Map Actions (keeps right-side spatial layout!) */}
        <div className="desktop-ctrl-actions">
          <button
            type="button"
            className={`float-circle-btn${isLocatedOnUser ? " is-on" : ""}`}
            aria-label="定位目前位置"
            title="定位目前位置"
            aria-pressed={isLocatedOnUser}
            onClick={() => geolocate(true)}
          >
            <Navigation size={19} strokeWidth={2} fill={isLocatedOnUser ? "currentColor" : "none"} aria-hidden="true" />
          </button>
          <button
            ref={desktopStyleBtnRef}
            type="button"
            className={`float-circle-btn${styleOpen ? " is-on" : ""}`}
            aria-label="切換地圖樣式"
            title="切換地圖樣式"
            aria-expanded={styleOpen}
            onClick={(e) => {
              e.stopPropagation();
              toggleStylePopover(desktopStyleBtnRef.current);
            }}
          >
            <Layers size={19} strokeWidth={2} aria-hidden="true" />
          </button>
          <a
            href="/findtoilet/"
            className="float-circle-btn"
            aria-label="關於找廁所"
            title="關於找廁所"
          >
            <Info size={19} strokeWidth={2} aria-hidden="true" />
          </a>
        </div>

        {/* Desktop Bottom-Right Zoom Pill */}
        <div className="desktop-ctrl-zoom float-surface">
          <button
            type="button"
            className="zoom-pill-btn"
            aria-label="放大地圖"
            onClick={() => mapRef.current?.zoomIn({ duration: 220 })}
          >
            <Plus size={19} strokeWidth={2.2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="zoom-pill-btn"
            aria-label="縮小地圖"
            onClick={() => mapRef.current?.zoomOut({ duration: 220 })}
          >
            <Minus size={19} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>

        {/* Map Style Picker Popover (shared by Desktop & Mobile) */}
        <div
          ref={stylePopoverRef}
          className={`style-popover${styleOpen ? " open" : ""}`}
          style={{ top: styleAnchor.top, right: styleAnchor.right }}
          role="dialog"
          aria-label="地圖樣式"
        >
          <div className="style-popover-inner float-surface">
            {(Object.keys(MAP_STYLES) as MapStyleKey[]).map((key) => (
              <button
                key={key}
                type="button"
                className={`style-opt${styleKey === key ? " active" : ""}`}
                aria-pressed={styleKey === key}
                onClick={() => handleStyleChange(key)}
              >
                {MAP_STYLES[key].label}
              </button>
            ))}
          </div>
        </div>
      </main>

      {/* Desktop Reopen Sidebar Circular Button */}
      <div className={`sidebar-reopen-wrap${isDesktop && sidebarCollapsed ? " visible" : ""}`}>
        <button
          type="button"
          className="float-circle-btn"
          aria-label="展開側邊列表"
          title="展開側邊列表"
          onClick={() => setSidebarCollapsed(false)}
        >
          <PanelLeftOpen size={19} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>

      {/* Desktop Top Floating Filter Chips Bar (keeps desktop top-bar architecture, App v1.5 capsule styling) */}
      <div className={`desktop-filter-wrap${sidebarCollapsed ? " sidebar-collapsed" : ""}`}>
        <div className="desktop-filter-bar-shell float-surface">
          <div
            ref={desktopFilterBarRef}
            className={`desktop-filter-bar${desktopFilterScroll.canLeft ? " fade-left" : ""}${desktopFilterScroll.canRight ? " fade-right" : ""}`}
            role="toolbar"
            aria-label="公廁快篩"
            onScroll={updateDesktopFilterScroll}
            onWheel={(e) => {
              if (!isDesktop || !desktopFilterBarRef.current) return;
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                e.preventDefault();
                desktopFilterBarRef.current.scrollLeft += e.deltaY;
              }
            }}
          >
            {QUICK_FILTERS.map((chip) => {
              const active = quickFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  className={`choice-chip${active ? " active" : ""}`}
                  aria-pressed={active}
                  onClick={() => chooseQuickFilter(chip.id)}
                >
                  <FilterChipIcon id={chip.id} />
                  <span>{chip.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Mobile Dim Overlay (when sheet is expanded) */}
      <div
        className={`sheet-overlay${!isDesktop && effectiveSheetLevel === "expanded" ? " visible" : ""}`}
        onClick={() => {
          if (mobileRoute === "search") cancelMobileSearch();
          else setSheetLevel("medium");
        }}
      />

      {/* Unified Panel Shell: Desktop Left Floating Sidebar / Mobile App v1.5 Bottom Sheet */}
      <aside
        ref={sheetShellRef}
        className={`panel-shell${isDesktop && sidebarCollapsed ? " collapsed" : ""}`}
        aria-label={selectedToilet ? "公廁詳細資訊" : "附近公共廁所"}
      >
        <div className="panel-surface">
          <div
            className="panel-sheet-inner"
            style={!isDesktop ? { height: settledInnerH } : undefined}
          >
            {/* Desktop Brand Header */}
            <div className="sidebar-brand">
              <img
                src="/assets/findtoilet/icon-160.png?v=3"
                alt="找廁所 FindToilets"
                className="sidebar-brand-icon"
                width={36}
                height={36}
              />
              <div className="sidebar-brand-info">
                <strong>找廁所 FindToilets</strong>
                <span>全台 12,866 處環境部列管公廁</span>
              </div>
              <div className="sidebar-brand-actions">
                <a
                  href={bannerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="brand-app-pill"
                >
                  <span>iOS App</span>
                  <ArrowUpRight size={14} strokeWidth={2.2} aria-hidden="true" />
                </a>
                <button
                  type="button"
                  className="circle-btn sm"
                  aria-label="收合側邊列表"
                  title="收合側邊列表"
                  onClick={() => setSidebarCollapsed(true)}
                >
                  <PanelLeftClose size={18} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Mobile Subtle Grabber (Tap to cycle detents; entire header is also draggable) */}
            <div
              className="sheet-grabber-zone"
              onClick={() => {
                if (isDesktop || mobileRoute === "search") return;
                const allowed = mobileDetents.allowed;
                const idx = allowed.indexOf(effectiveSheetLevel);
                const next =
                  effectiveSheetLevel === "expanded"
                    ? "collapsed"
                    : allowed[Math.min(allowed.length - 1, idx + 1)];
                setSheetLevel(next);
              }}
            >
              <div className="sheet-grabber" />
            </div>

            {/* ===== VIEW SWITCHER ===== */}
            {selectedToilet ? (
              renderDetailView(selectedToilet)
            ) : !isDesktop && mobileRoute === "search" ? (
              /* Mobile Dedicated Search Page (matches SearchPage.swift) */
              <div key="mobile-search" className="panel-view">
                <div className="search-page-header">
                  <div className="search-input-wrap">
                    <Search size={18} strokeWidth={2} aria-hidden="true" />
                    <input
                      ref={mobileSearchInputRef}
                      type="search"
                      className="search-input"
                      aria-label="搜尋地點、地址"
                      placeholder="搜尋地點、地址"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      enterKeyHint="search"
                    />
                    {searchInput && (
                      <button
                        type="button"
                        className="search-clear-btn"
                        aria-label="清除搜尋文字"
                        onClick={() => {
                          setSearchInput("");
                          setSearchQuery("");
                          mobileSearchInputRef.current?.focus();
                        }}
                      >
                        <X size={16} strokeWidth={2.2} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    className="search-cancel-btn"
                    onClick={cancelMobileSearch}
                  >
                    取消
                  </button>
                </div>

                <div className={`scroll-divider${isScrolled ? " visible" : ""}`} />

                <div ref={sheetScrollRef} className="sheet-scroll" onScroll={handleScroll}>
                  <div className="search-page-body">
                    {!searchQuery ? (
                      recentPlaces.length > 0 ? (
                        <>
                          <div className="search-group-label">最近查看</div>
                          <div className="place-list">
                            {recentPlaces.map((d) => renderPlaceRow(d))}
                          </div>
                        </>
                      ) : (
                        <div className="empty-state">
                          <div className="empty-state-text">
                            輸入車站、百貨、公園、路名或行政區即可快速尋找公廁。
                          </div>
                        </div>
                      )
                    ) : mobileSearchResults.length === 0 ? (
                      <div className="empty-state">
                        <div className="empty-state-title">找不到「{searchInput.trim()}」</div>
                        <div className="empty-state-text">換個地名、路名或行政區試試。</div>
                      </div>
                    ) : (
                      <div className="place-list">
                        {mobileSearchResults.map((d) => renderPlaceRow(d))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              /* Home / List View (Desktop: Search + Nearby List | Mobile: Search + QuickFilter + Nearest Card + Nearby List) */
              <div key="home" className="panel-view">
                <div ref={mobileHeaderRef} className="home-header">
                  <div className="home-search-row">
                    {isDesktop ? (
                      <div className="search-input-wrap">
                        <Search size={18} strokeWidth={2} aria-hidden="true" />
                        <input
                          type="search"
                          className="search-input"
                          aria-label="搜尋地點、地址"
                          placeholder="搜尋地點、地址"
                          value={searchInput}
                          onChange={(e) => setSearchInput(e.target.value)}
                        />
                        {searchInput && (
                          <button
                            type="button"
                            className="search-clear-btn"
                            aria-label="清除搜尋文字"
                            onClick={() => {
                              setSearchInput("");
                              setSearchQuery("");
                            }}
                          >
                            <X size={16} strokeWidth={2.2} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="search-trigger-btn"
                          onClick={startMobileSearch}
                        >
                          <Search size={18} strokeWidth={2} aria-hidden="true" />
                          <span className="search-trigger-placeholder">搜尋地點、地址</span>
                        </button>
                        <button
                          type="button"
                          className="circle-btn"
                          aria-label="更多與 App 下載"
                          onClick={() => setMobileMenuOpen(true)}
                        >
                          <Info size={20} strokeWidth={2} aria-hidden="true" />
                        </button>
                      </>
                    )}
                  </div>

                  {/* Mobile-only QuickFilterBar inside sheet header (exact parity with HomePage.swift!) */}
                  {!isDesktop && (
                    <div className="mobile-filter-bar" role="toolbar" aria-label="公廁快篩">
                      {QUICK_FILTERS.map((chip) => {
                        const active = quickFilter === chip.id;
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            className={`choice-chip${active ? " active" : ""}`}
                            aria-pressed={active}
                            onClick={() => chooseQuickFilter(chip.id)}
                          >
                            <FilterChipIcon id={chip.id} />
                            <span>{chip.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Desktop-only List Subheader (附近 + active filter + 距離/評等) */}
                  {isDesktop && (
                    <div className="desktop-list-subheader">
                      <div className="section-title-group">
                        <h2 className="section-title">附近</h2>
                        {quickFilter !== "all" && (
                          <span className="active-filter-text">{FILTER_LABEL_MAP[quickFilter]}</span>
                        )}
                      </div>
                      <div className="sort-seg" role="radiogroup" aria-label="排序方式">
                        <div
                          className={`sort-seg-thumb${sortMode === "rating" ? " is-right" : ""}`}
                          aria-hidden="true"
                        />
                        <button
                          type="button"
                          role="radio"
                          aria-checked={sortMode === "distance"}
                          className={`sort-seg-btn${sortMode === "distance" ? " active" : ""}`}
                          onClick={() => setSortMode("distance")}
                        >
                          距離
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={sortMode === "rating"}
                          className={`sort-seg-btn${sortMode === "rating" ? " active" : ""}`}
                          onClick={() => setSortMode("rating")}
                        >
                          評等
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className={`scroll-divider${isScrolled ? " visible" : ""}`} />

                <div
                  ref={sheetScrollRef}
                  className={`sheet-scroll${mobileScrollLocked ? " scroll-locked" : ""}`}
                  onScroll={handleScroll}
                >
                  {/* Mobile-only Nearest Place Focal Card (matches HomePage.swift NearestSection!) */}
                  {!isDesktop && (
                    <div ref={nearestWrapRef} className="nearest-wrap">
                      <div className="nearest-card">
                        {allData.length === 0 ? (
                          <div className="nearest-progress">
                            <div className="loading-spinner" />
                            <span>載入附近公廁中…</span>
                          </div>
                        ) : focusedNearest ? (
                          <>
                            <button
                              type="button"
                              className="nearest-info-btn"
                              onClick={() => openToilet(focusedNearest, false)}
                            >
                              <div className="nearest-row-top">
                                <span className="nearest-name">
                                  {displayTitleOf(focusedNearest)}
                                </span>
                                <DistanceLabel
                                  meters={calcDist(refLat, refLng, focusedNearest.lt, focusedNearest.lg)}
                                  size="lg"
                                />
                              </div>
                              <div className="nearest-row-sub">
                                <span className="nearest-summary">
                                  <PlaceSummaryLine item={focusedNearest} />
                                </span>
                                {(() => {
                                  const walk = formatWalkText(
                                    calcDist(refLat, refLng, focusedNearest.lt, focusedNearest.lg)
                                  );
                                  return walk ? <span className="nearest-walk">{walk}</span> : null;
                                })()}
                              </div>
                            </button>

                            <div className="walk-buttons-row">
                              <div className={`walk-step-slot${hasPrevious ? "" : " hidden"}`}>
                                <button
                                  type="button"
                                  className="circle-btn lg on-card"
                                  aria-label="上一間"
                                  tabIndex={hasPrevious ? 0 : -1}
                                  onClick={() => stepNearest(-1)}
                                >
                                  <ChevronLeft size={20} strokeWidth={2.2} aria-hidden="true" />
                                </button>
                              </div>
                              <a
                                href={buildGoogleNavUrl(focusedNearest)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="primary-cta"
                              >
                                <WalkIcon size={19} />
                                <span>步行導航</span>
                              </a>
                              <div className={`walk-step-slot${hasNext ? "" : " hidden"}`}>
                                <button
                                  type="button"
                                  className="circle-btn lg on-card"
                                  aria-label="下一間"
                                  tabIndex={hasNext ? 0 : -1}
                                  onClick={() => stepNearest(1)}
                                >
                                  <ChevronRight size={20} strokeWidth={2.2} aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          </>
                        ) : (
                          <div className="nearest-msg">
                            <div>
                              <div className="nearest-msg-title">附近沒有符合條件的公廁</div>
                              <p className="nearest-msg-text">試試切換快篩條件或清除篩選。</p>
                            </div>
                            <button
                              type="button"
                              className="secondary-cta on-card"
                              onClick={() => setQuickFilter("all")}
                            >
                              清除篩選
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Geo Fallback Notice (calm Swiss banner) */}
                  {geoNotice && (
                    <div className="geo-notice" role="status">
                      <div className="geo-notice-body">
                        <span>
                          {geoNotice === "denied"
                            ? "未授權定位，目前依地圖中心顯示最近公廁；也可搜尋、拖曳地圖或改用縣市清單。"
                            : "目前無法取得定位，已改依地圖中心顯示附近公廁。"}
                        </span>
                        <a href="/findtoilet/area/" className="geo-notice-link">
                          改用縣市地區清單查詢 →
                        </a>
                      </div>
                      <button
                        type="button"
                        className="geo-notice-close"
                        aria-label="關閉定位提示"
                        onClick={() => setGeoNotice(null)}
                      >
                        <X size={15} strokeWidth={2.2} aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  {/* Nearby List Section */}
                  <section className="nearby-section">
                    {!isDesktop && (
                      <div className="section-header-row">
                        <h2 className="section-title">附近</h2>
                        <div className="sort-seg" role="radiogroup" aria-label="排序方式">
                          <div
                            className={`sort-seg-thumb${sortMode === "rating" ? " is-right" : ""}`}
                            aria-hidden="true"
                          />
                          <button
                            type="button"
                            role="radio"
                            aria-checked={sortMode === "distance"}
                            className={`sort-seg-btn${sortMode === "distance" ? " active" : ""}`}
                            onClick={() => setSortMode("distance")}
                          >
                            距離
                          </button>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={sortMode === "rating"}
                            className={`sort-seg-btn${sortMode === "rating" ? " active" : ""}`}
                            onClick={() => setSortMode("rating")}
                          >
                            評等
                          </button>
                        </div>
                      </div>
                    )}

                    {nearbyList.length === 0 ? (
                      <div className="empty-state">
                        <div className="empty-state-title">找不到符合條件的公廁</div>
                        <div className="empty-state-text">
                          試試清除篩選、換個關鍵字，或改用縣市地區清單瀏覽。
                        </div>
                        <div className="empty-state-actions">
                          {(quickFilter !== "all" || searchInput.trim() !== "") && (
                            <button
                              type="button"
                              className="secondary-cta"
                              onClick={() => {
                                setQuickFilter("all");
                                setSearchInput("");
                                setSearchQuery("");
                              }}
                            >
                              清除篩選
                            </button>
                          )}
                          <a href="/findtoilet/area/" className="secondary-cta">
                            縣市清單查詢 →
                          </a>
                        </div>
                      </div>
                    ) : (
                      <div className="place-list">
                        {nearbyList.map((d) => renderPlaceRow(d))}
                      </div>
                    )}
                  </section>

                  {/* Footer Links */}
                  <div className="sheet-footer-links">
                    <a href="/findtoilet/area/" className="sheet-footer-link">
                      <span className="sheet-footer-link-left">
                        <Map size={17} strokeWidth={1.9} aria-hidden="true" />
                        <span>依縣市地區清單查詢（21 縣市）</span>
                      </span>
                      <ChevronRight size={16} className="sheet-footer-link-arrow" aria-hidden="true" />
                    </a>

                    {supportCfg?.url && (
                      <a
                        href={supportCfg.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="sheet-footer-link"
                      >
                        <span className="sheet-footer-link-left">
                          <Coffee size={17} strokeWidth={1.9} aria-hidden="true" />
                          <span>{supportCfg.listNote || supportCfg.label || "請開發者喝杯咖啡"}</span>
                        </span>
                        <ArrowUpRight size={16} className="sheet-footer-link-arrow" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Mobile Info / App Download Modal Sheet */}
      {mobileMenuOpen && (
        <div
          className="menu-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="關於找廁所 FindToilets"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div className="menu-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="menu-sheet-head">
              <div className="menu-sheet-brand">
                <img
                  src="/assets/findtoilet/icon-160.png?v=3"
                  alt="找廁所 FindToilets"
                  className="menu-sheet-icon"
                  width={40}
                  height={40}
                />
                <div>
                  <strong>找廁所 FindToilets</strong>
                  <span>全台 12,866 處環境部列管公廁</span>
                </div>
              </div>
              <button
                type="button"
                className="circle-btn sm"
                aria-label="關閉選單"
                onClick={() => setMobileMenuOpen(false)}
              >
                <X size={18} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>

            <a
              href={bannerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="primary-cta"
            >
              <Smartphone size={18} strokeWidth={2} aria-hidden="true" />
              <span>下載 iOS App（離線・評價・衛星圖）</span>
            </a>

            <div className="menu-card">
              <a href="/findtoilet/area/" className="menu-row">
                <span className="menu-row-left">
                  <Map size={18} strokeWidth={1.9} aria-hidden="true" />
                  <span>依縣市地區清單查詢</span>
                </span>
                <ChevronRight size={17} color="var(--ink-deco)" aria-hidden="true" />
              </a>
              <a href="/findtoilet/" className="menu-row">
                <span className="menu-row-left">
                  <Info size={18} strokeWidth={1.9} aria-hidden="true" />
                  <span>關於 FindToilets</span>
                </span>
                <ChevronRight size={17} color="var(--ink-deco)" aria-hidden="true" />
              </a>
              {supportCfg?.url && (
                <a
                  href={supportCfg.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="menu-row"
                >
                  <span className="menu-row-left">
                    <Coffee size={18} strokeWidth={1.9} aria-hidden="true" />
                    <span>{supportCfg.label || "請開發者喝杯咖啡"}</span>
                  </span>
                  <ArrowUpRight size={17} color="var(--ink-deco)" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Share Toast */}
      {shareToast && (
        <div className="share-toast" role="status" aria-live="polite">
          {shareToast}
        </div>
      )}
    </div>
  );
}
