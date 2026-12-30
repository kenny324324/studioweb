import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import { Button, Glass, SearchField, SegmentedControl } from "glisse";
import "glisse/styles.css";
import "./findtoilet-map.css";

maplibregl.setWorkerUrl(maplibreWorkerUrl);

interface FloorInfo {
  fn: string;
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
const ZOOM_LOCATED = 14.5;
const ZOOM_SELECTED = 15.5;
const TOP_K = 25;

const MAP_STYLES: Record<string, { label: string; url: string }> = {
  bright: { label: "清爽", url: "https://tiles.openfreemap.org/styles/bright" },
  positron: { label: "極簡", url: "https://tiles.openfreemap.org/styles/positron" },
  liberty: { label: "立體", url: "https://tiles.openfreemap.org/styles/liberty" },
};

const PIN_PALETTE = ["#69696B", "#38BA8C", "#8766F2", "#FA9E47", "#F05C87", "#3D87F5"];
const GRADE_MAP: Record<number, string> = { 1: "特優級", 2: "優等級", 3: "普通級", 4: "普通級" };
const FACILITY: Record<number, string> = {
  1: "女廁所",
  2: "男廁所",
  4: "無障礙廁所",
  8: "親子廁所",
  16: "性別友善廁所",
  32: "尿布台",
};
const FACILITY_COLORS: Record<number, string> = {
  1: "#F05C87",
  2: "#3D87F5",
  4: "#69696B",
  8: "#38BA8C",
  16: "#8766F2",
  32: "#FA9E47",
};
const FACILITY_ICONS: Record<number, string> = {
  1: "woman",
  2: "man",
  4: "accessible",
  8: "family_restroom",
  16: "wc",
  32: "baby_changing_station",
};

const CATEGORY_TAGS: Record<string, string[]> = {
  車站: ["車站", "捷運", "mrt", "火車", "高鐵", "客運", "轉運"],
  百貨公司: ["百貨", "商場", "購物中心", "mall"],
  餐廳: ["餐廳", "麥當勞", "肯德基", "星巴克", "咖啡", "cafe"],
  加油站: ["加油站", "中油"],
  公園: ["公園", "park"],
  市場: ["市場", "夜市", "market"],
  圖書館: ["圖書館"],
  運動中心: ["運動中心", "體育館", "球場"],
  停車場: ["停車場"],
};

const FILTER_CHIPS: { value: string; label: string; icon?: string; dot?: string }[] = [
  { value: "all", label: "全部" },
  { value: "cat:車站", label: "車站", icon: "train" },
  { value: "cat:百貨公司", label: "百貨公司", icon: "shopping_bag" },
  { value: "cat:餐廳", label: "餐廳", icon: "restaurant" },
  { value: "cat:加油站", label: "加油站", icon: "local_gas_station" },
  { value: "cat:公園", label: "公園", icon: "forest" },
  { value: "cat:市場", label: "市場", icon: "storefront" },
  { value: "cat:圖書館", label: "圖書館", icon: "book_2" },
  { value: "cat:運動中心", label: "運動中心", icon: "fitness_center" },
  { value: "cat:停車場", label: "停車場", icon: "local_parking" },
  { value: "accessible", label: "無障礙", dot: "var(--gray)" },
  { value: "family", label: "親子", dot: "var(--green)" },
  { value: "diaper", label: "尿布台" },
  { value: "gender", label: "性別友善", dot: "var(--purple)" },
  { value: "premium", label: "特優級" },
];

const FILTER_LABELS: Record<string, string> = {
  all: "",
  accessible: "無障礙",
  family: "親子",
  diaper: "尿布台",
  gender: "性別友善",
  premium: "特優級",
};

function getSidebarWidth(): number {
  const w = window.innerWidth;
  if (w >= 1440) return 400;
  if (w >= 1024) return 380;
  return 340;
}

function getMarkerColor(d: ToiletItem): string {
  if (d.f & 4) return "#69696B";
  if (d.f & 8) return "#38BA8C";
  if (d.f & 16) return "#8766F2";
  if ((d.f & 3) === 3) return "#FA9E47";
  if (d.f & 1) return "#F05C87";
  if (d.f & 2) return "#3D87F5";
  return "#3D87F5";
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

function formatDist(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(1)}km`;
}

function distClass(meters: number): string {
  if (meters <= 200) return "dist-green";
  if (meters <= 500) return "dist-orange";
  if (meters <= 1000) return "dist-red";
  return "dist-gray";
}

function walkTime(meters: number): string {
  const roadDist = meters * 1.3;
  let speedKmh: number;
  if (roadDist < 200) speedKmh = 4.0;
  else if (roadDist < 500) speedKmh = 4.5;
  else if (roadDist < 1000) speedKmh = 5.0;
  else speedKmh = 5.5;
  const walkSec = roadDist / ((speedKmh * 1000) / 3600);
  const bufferMin = Math.max(1, roadDist / 1000);
  const minutes = Math.max(1, Math.ceil((walkSec + bufferMin * 60) / 60));
  if (minutes < 60) return `${minutes}分鐘`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem === 0 ? `${hours}小時` : `${hours}小時${rem}分鐘`;
}

function matchesFilter(d: ToiletItem, filter: string): boolean {
  if (filter === "all") return true;
  if (filter.startsWith("cat:")) {
    const keywords = CATEGORY_TAGS[filter.slice(4)];
    if (!keywords) return false;
    const hay = `${d.n} ${d.a || ""} ${d.c || ""}`.toLowerCase();
    return keywords.some((kw) => hay.includes(kw));
  }
  switch (filter) {
    case "accessible":
      return Boolean(d.f & 4);
    case "family":
      return Boolean(d.f & 8);
    case "diaper":
      return Boolean(d.f & 32);
    case "gender":
      return Boolean(d.f & 16);
    case "premium":
      return d.g === 1;
    default:
      return true;
  }
}

/**
 * O(N * K) top-K selection (K=25) — ~20x faster than sorting all 12,866 records on every pan.
 */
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

function createPinImageData(color: string, iconType: "wc" | "apt"): ImageData {
  const w = 36;
  const h = 44;
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);

  const cx = 18;
  const cy = 16.5;
  const r = 13.2;
  const tipY = 38.5;

  const tracePin = () => {
    ctx.beginPath();
    ctx.moveTo(cx, tipY);
    ctx.bezierCurveTo(cx - 3.6, 33, cx - r, 25.2, cx - r, cy);
    ctx.arc(cx, cy, r, Math.PI, 0, false);
    ctx.bezierCurveTo(cx + r, 25.2, cx + 3.6, 33, cx, tipY);
    ctx.closePath();
  };

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.24)";
  ctx.shadowBlur = 5;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 2.5;
  tracePin();
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();

  tracePin();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 2.1;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  if (iconType === "apt") {
    ctx.fillRect(14.5, 10.6, 7.0, 11.4);
    ctx.fillRect(11.4, 14.4, 2.7, 7.6);
    ctx.fillRect(21.9, 14.4, 2.7, 7.6);
    ctx.fillStyle = color;
    for (const x of [15.8, 18.8]) {
      for (const y of [12.1, 15.0, 17.9]) {
        ctx.fillRect(x, y, 1.5, 1.7);
      }
    }
    ctx.fillRect(12.2, 16.0, 1.2, 1.5);
    ctx.fillRect(12.2, 18.6, 1.2, 1.5);
    ctx.fillRect(22.6, 16.0, 1.2, 1.5);
    ctx.fillRect(22.6, 18.6, 1.2, 1.5);
  } else {
    ctx.beginPath();
    ctx.arc(14.3, 12.1, 1.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(12.6, 14.3, 3.4, 4.7, 1.1);
    ctx.fill();
    ctx.fillRect(13.0, 18.7, 1.1, 3.3);
    ctx.fillRect(14.5, 18.7, 1.1, 3.3);

    ctx.beginPath();
    ctx.arc(21.7, 12.1, 1.55, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(20.5, 14.3);
    ctx.lineTo(22.9, 14.3);
    ctx.lineTo(24.1, 19.3);
    ctx.lineTo(19.3, 19.3);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(20.5, 19.2, 1.05, 2.8);
    ctx.fillRect(21.85, 19.2, 1.05, 2.8);
  }

  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function buildGeoJSON(items: ToiletItem[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: items.map((d) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [d.lg, d.lt] },
      properties: {
        idx: d._idx,
        icon: `pin-${getMarkerColor(d).slice(1)}-${d.fl && d.fl.length > 1 ? "apt" : "wc"}`,
      },
    })),
  };
}

function buildAppUrl(campaign: string): string {
  const base = "https://apps.apple.com/tw/app/id6752564383";
  const pt = window.KENNY_MONETIZATION?.appleProviderToken?.trim();
  if (!pt) return base;
  return `https://apps.apple.com/app/apple-store/id6752564383?pt=${encodeURIComponent(pt)}&ct=${encodeURIComponent(campaign)}&mt=8`;
}

export default function FindToiletMap() {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapStyleReadyRef = useRef(false);
  const layerEventsBoundRef = useRef(false);
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const selectedMarkerRef = useRef<maplibregl.Marker | null>(null);
  const allDataRef = useRef<ToiletItem[]>([]);
  const filterBarRef = useRef<HTMLDivElement | null>(null);
  const sheetShellRef = useRef<HTMLElement | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);
  const detailScrollRef = useRef<HTMLDivElement | null>(null);
  const filterBarWrapRef = useRef<HTMLDivElement | null>(null);
  const stylePopoverRef = useRef<HTMLDivElement | null>(null);
  const styleBtnRef = useRef<HTMLButtonElement | null>(null);
  const mobileAttribCollapsedRef = useRef(false);

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 768px)").matches : true
  );
  const isDesktopRef = useRef(isDesktop);
  isDesktopRef.current = isDesktop;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [geoNotice, setGeoNotice] = useState<"denied" | "unavailable" | null>(null);
  const [allData, setAllData] = useState<ToiletItem[]>([]);
  const [currentFilter, setCurrentFilter] = useState("all");
  const currentFilterRef = useRef(currentFilter);
  currentFilterRef.current = currentFilter;

  const [styleKey, setStyleKey] = useState("bright");
  const [styleOpen, setStyleOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const sidebarCollapsedRef = useRef(sidebarCollapsed);
  sidebarCollapsedRef.current = sidebarCollapsed;

  const [sheetState, setSheetState] = useState<"collapsed" | "medium" | "expanded">("collapsed");
  const sheetStateRef = useRef(sheetState);
  sheetStateRef.current = sheetState;

  const [sortMode, setSortMode] = useState<"distance" | "rating">("distance");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>(null);
  const [mapCenter, setMapCenter] = useState<{ lat: number; lng: number }>({
    lat: TAIWAN_CENTER[1],
    lng: TAIWAN_CENTER[0],
  });
  const [selectedToilet, setSelectedToilet] = useState<ToiletItem | null>(null);
  const selectedToiletRef = useRef<ToiletItem | null>(null);
  selectedToiletRef.current = selectedToilet;

  const [activeFloorIdx, setActiveFloorIdx] = useState(0);
  const [filterScroll, setFilterScroll] = useState({ canLeft: false, canRight: false });
  const [listScrolled, setListScrolled] = useState(false);
  const [supportCfg, setSupportCfg] = useState<SupportConfig | null>(null);
  const [bannerUrl, setBannerUrl] = useState("https://apps.apple.com/tw/app/id6752564383");
  const [reviewUrl, setReviewUrl] = useState("https://apps.apple.com/tw/app/id6752564383");

  // Read monetization config once mounted
  useEffect(() => {
    setBannerUrl(buildAppUrl("kennicraft_map_banner"));
    setReviewUrl(buildAppUrl("kennicraft_map_review"));
    const sup = window.KENNY_MONETIZATION?.support;
    if (sup?.url?.trim()) {
      setSupportCfg(sup);
    }
  }, []);

  // Debounce search input
  useEffect(() => {
    const id = window.setTimeout(() => {
      setSearchQuery(searchInput.trim().toLowerCase());
    }, 220);
    return () => window.clearTimeout(id);
  }, [searchInput]);

  // Pre-filtered dataset (memoized — only runs when allData or filter changes!)
  const filteredData = useMemo(() => {
    if (currentFilter === "all") return allData;
    return allData.filter((d) => matchesFilter(d, currentFilter));
  }, [allData, currentFilter]);

  // Ref center for distances
  const refLat = userPos ? userPos.lat : mapCenter.lat;
  const refLng = userPos ? userPos.lng : mapCenter.lng;

  // Fast O(N*25) nearby list (skips recompute when detail view is open on desktop)
  const listItems = useMemo(() => {
    if (!allData.length) return [];
    if (searchQuery) {
      const matched = allData.filter((d) =>
        `${d.n} ${d.a || ""} ${d.c || ""}`.toLowerCase().includes(searchQuery)
      );
      return selectTopToilets(matched, refLat, refLng, "distance", TOP_K);
    }
    return selectTopToilets(filteredData, refLat, refLng, sortMode, TOP_K);
  }, [allData, filteredData, searchQuery, refLat, refLng, sortMode]);

  const activeFilterLabel = useMemo(() => {
    if (currentFilter.startsWith("cat:")) return currentFilter.slice(4);
    return FILTER_LABELS[currentFilter] || "";
  }, [currentFilter]);

  // Map padding helper
  const applyMapPadding = useCallback((animate: boolean) => {
    const map = mapRef.current;
    if (!map) return;
    const padding = isDesktopRef.current
      ? {
          top: 68,
          right: 68,
          bottom: 24,
          left: sidebarCollapsedRef.current ? 24 : getSidebarWidth() + 32,
        }
      : {
          top: 16,
          right: 16,
          bottom:
            sheetStateRef.current === "collapsed"
              ? 210
              : Math.min(window.innerHeight * 0.44, 340),
          left: 16,
        };
    if (animate) {
      map.easeTo({ padding, duration: 280 });
    } else {
      map.setPadding(padding);
    }
  }, []);

  // Selected pin marker sync
  useEffect(() => {
    const map = mapRef.current;
    if (selectedMarkerRef.current) {
      selectedMarkerRef.current.remove();
      selectedMarkerRef.current = null;
    }
    if (!map || !selectedToilet) return;
    const color = getMarkerColor(selectedToilet);
    const iconName = selectedToilet.fl && selectedToilet.fl.length > 1 ? "apartment" : "wc";
    const el = document.createElement("div");
    el.className = "selected-pin-wrap";
    el.innerHTML =
      `<div class="selected-pin-halo"></div>` +
      `<div class="selected-pin-body" style="background:${color}">` +
      `<span class="mi" aria-hidden="true">${iconName}</span>` +
      `</div>`;
    selectedMarkerRef.current = new maplibregl.Marker({ element: el, anchor: "bottom" })
      .setLngLat([selectedToilet.lg, selectedToilet.lt])
      .addTo(map);
  }, [selectedToilet]);

  // Select a toilet
  const openToilet = useCallback((d: ToiletItem, fly = true) => {
    setSelectedToilet(d);
    setActiveFloorIdx(0);
    if (isDesktopRef.current && sidebarCollapsedRef.current) {
      setSidebarCollapsed(false);
    }
    if (!isDesktopRef.current) {
      setSheetState("medium");
    }
    if (fly && mapRef.current) {
      mapRef.current.flyTo({
        center: [d.lg, d.lt],
        zoom: Math.max(mapRef.current.getZoom(), ZOOM_SELECTED),
        duration: 460,
        essential: true,
      });
    }
    requestAnimationFrame(() => {
      if (detailScrollRef.current) detailScrollRef.current.scrollTop = 0;
    });
  }, []);

  const closeDetail = useCallback(() => {
    setSelectedToilet(null);
  }, []);

  // Setup MapLibre layers & Traditional Chinese labels
  const setupToiletLayers = useCallback((map: maplibregl.Map) => {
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
        if (serialized.includes("name:nonlatin") || serialized.includes("name_en")) {
          try {
            map.setLayoutProperty(layer.id, "text-field", zhExpr);
          } catch {}
        }
      }
    }

    // Register @2x crisp pin sprites
    for (const color of PIN_PALETTE) {
      for (const type of ["wc", "apt"] as const) {
        const id = `pin-${color.slice(1)}-${type}`;
        if (!map.hasImage(id)) {
          map.addImage(id, createPinImageData(color, type), { pixelRatio: 2 });
        }
      }
    }

    const items =
      currentFilterRef.current === "all"
        ? allDataRef.current
        : allDataRef.current.filter((d) => matchesFilter(d, currentFilterRef.current));
    const geojson = buildGeoJSON(items);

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

    map.addLayer({
      id: "toilets-cluster-halo",
      type: "circle",
      source: "toilets",
      filter: ["has", "point_count"],
      paint: {
        "circle-color": "rgba(135, 102, 242, 0.22)",
        "circle-radius": ["step", ["get", "point_count"], 20, 20, 24, 100, 28, 500, 33],
      },
    });

    map.addLayer({
      id: "toilets-clusters",
      type: "circle",
      source: "toilets",
      filter: ["has", "point_count"],
      paint: {
        "circle-color": "#8766F2",
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2,
        "circle-radius": ["step", ["get", "point_count"], 14, 20, 18, 100, 22, 500, 26],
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
      paint: { "text-color": "#ffffff" },
    });

    map.addLayer({
      id: "toilets-unclustered",
      type: "symbol",
      source: "toilets",
      filter: ["!", ["has", "point_count"]],
      layout: {
        "icon-image": ["get", "icon"],
        "icon-anchor": "bottom",
        "icon-offset": [0, 4],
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
      }
    });
  }, [openToilet]);

  // Geolocation helper
  const geolocate = useCallback((shouldFly: boolean) => {
    if (!navigator.geolocation) {
      setGeoNotice("unavailable");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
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
          map.flyTo({ center: [lng, lat], zoom: ZOOM_LOCATED, duration: 750, essential: true });
          if (!isDesktopRef.current) setSheetState("medium");
        }
      },
      (err) => {
        if (err && err.code === 1) {
          setGeoNotice("denied");
        } else {
          setGeoNotice("unavailable");
        }
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, []);

  // Initialize MapLibre once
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
      ? 11.5
      : ZOOM_DEFAULT;

    setMapCenter({ lat: initCenter[1], lng: initCenter[0] });

    const map = new maplibregl.Map({
      container,
      style: MAP_STYLES.bright.url,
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
      if (allDataRef.current.length > 0) {
        setupToiletLayers(map);
      } else {
        setupToiletLayers(map);
      }
      requestAnimationFrame(collapseMobileAttribOnce);
    });

    map.on("sourcedata", collapseMobileAttribOnce);

    map.on("moveend", () => {
      if (selectedToiletRef.current) return; // Avoid unnecessary list churn while viewing detail
      const c = map.getCenter();
      setMapCenter({ lat: c.lat, lng: c.lng });
    });

    mapRef.current = map;

    // Fetch toilet data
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
          if (src) src.setData(buildGeoJSON(indexed));
          else setupToiletLayers(map);
        }
        window.setTimeout(() => setLoading(false), 260);
        geolocate(!hasUrlCenter);
      })
      .catch(() => setLoadError(true));

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [applyMapPadding, geolocate, setupToiletLayers]);

  // Update GeoJSON source whenever filter changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapStyleReadyRef.current) return;
    const src = map.getSource("toilets") as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(buildGeoJSON(filteredData));
  }, [filteredData]);

  // Responsive breakpoint listener
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const onChange = () => {
      const desktop = mq.matches;
      setIsDesktop(desktop);
      if (!desktop) {
        setSidebarCollapsed(false);
        mobileAttribCollapsedRef.current = false;
      }
      requestAnimationFrame(() => {
        mapRef.current?.resize();
        applyMapPadding(false);
      });
    };
    mq.addEventListener("change", onChange);
    window.addEventListener("resize", onChange);
    return () => {
      mq.removeEventListener("change", onChange);
      window.removeEventListener("resize", onChange);
    };
  }, [applyMapPadding]);

  // Sync map padding when sidebar collapses/expands or mobile sheet snaps
  useEffect(() => {
    applyMapPadding(true);
  }, [sidebarCollapsed, sheetState, applyMapPadding]);

  // Update filter bar edge blur state (works on both desktop & mobile!)
  const updateFilterScroll = useCallback(() => {
    const el = filterBarRef.current;
    if (!el) {
      setFilterScroll({ canLeft: false, canRight: false });
      return;
    }
    const max = el.scrollWidth - el.clientWidth;
    setFilterScroll({
      canLeft: el.scrollLeft > 4,
      canRight: max > 4 && el.scrollLeft < max - 4,
    });
  }, []);

  useEffect(() => {
    updateFilterScroll();
    const id = window.setTimeout(updateFilterScroll, 340);
    window.addEventListener("resize", updateFilterScroll);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("resize", updateFilterScroll);
    };
  }, [isDesktop, sidebarCollapsed, updateFilterScroll]);

  // Close style popover on outside click / Escape
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (
        styleOpen &&
        stylePopoverRef.current &&
        !stylePopoverRef.current.contains(e.target as Node) &&
        styleBtnRef.current &&
        !styleBtnRef.current.contains(e.target as Node)
      ) {
        setStyleOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (styleOpen) {
        setStyleOpen(false);
      } else if (selectedToiletRef.current) {
        setSelectedToilet(null);
      }
    };
    document.addEventListener("click", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [styleOpen]);

  // Mobile sheet positioning & touch drag
  const getMobileSheetY = useCallback((state: "collapsed" | "medium" | "expanded") => {
    const h =
      state === "collapsed"
        ? 200
        : state === "medium"
        ? Math.round(window.innerHeight * 0.44)
        : Math.round(window.innerHeight * 0.86);
    return window.innerHeight - h;
  }, []);

  useEffect(() => {
    const shell = sheetShellRef.current;
    const fbWrap = filterBarWrapRef.current;
    if (!shell || !fbWrap) return;

    if (isDesktop) {
      shell.style.transform = "";
      fbWrap.style.transform = "";
      return;
    }

    const y = getMobileSheetY(sheetState);
    shell.style.transform = `translate3d(0, ${y}px, 0)`;
    const fbH = fbWrap.offsetHeight || 40;
    fbWrap.style.transform = `translate3d(0, ${Math.max(0, y - fbH)}px, 0)`;
  }, [isDesktop, sheetState, getMobileSheetY]);

  // Mobile touch drag handlers
  const dragRef = useRef({ active: false, startY: 0, startTranslate: 0, currentY: 0 });
  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (isDesktop) return;
      const shell = sheetShellRef.current;
      const fbWrap = filterBarWrapRef.current;
      if (!shell || !fbWrap) return;
      const startTranslate = getMobileSheetY(sheetState);
      dragRef.current = {
        active: true,
        startY: e.touches[0].clientY,
        startTranslate,
        currentY: startTranslate,
      };
      shell.style.transition = "none";
      fbWrap.style.transition = "none";
    },
    [isDesktop, sheetState, getMobileSheetY]
  );

  useEffect(() => {
    const onTouchMove = (e: TouchEvent) => {
      if (!dragRef.current.active || isDesktopRef.current) return;
      const shell = sheetShellRef.current;
      const fbWrap = filterBarWrapRef.current;
      if (!shell || !fbWrap) return;
      const minY = window.innerHeight - Math.round(window.innerHeight * 0.86);
      const newY = Math.max(
        minY,
        dragRef.current.startTranslate + (e.touches[0].clientY - dragRef.current.startY)
      );
      dragRef.current.currentY = newY;
      shell.style.transform = `translate3d(0, ${newY}px, 0)`;
      const fbH = fbWrap.offsetHeight || 40;
      fbWrap.style.transform = `translate3d(0, ${Math.max(0, newY - fbH)}px, 0)`;
    };
    const onTouchEnd = () => {
      if (!dragRef.current.active) return;
      dragRef.current.active = false;
      const shell = sheetShellRef.current;
      const fbWrap = filterBarWrapRef.current;
      if (shell) shell.style.transition = "";
      if (fbWrap) fbWrap.style.transition = "";
      const visibleH = window.innerHeight - dragRef.current.currentY;
      const medH = Math.round(window.innerHeight * 0.44);
      if (visibleH > medH + 70) setSheetState("expanded");
      else if (visibleH > 240) setSheetState("medium");
      else setSheetState("collapsed");
    };
    document.addEventListener("touchmove", onTouchMove, { passive: true });
    document.addEventListener("touchend", onTouchEnd);
    return () => {
      document.removeEventListener("touchmove", onTouchMove);
      document.removeEventListener("touchend", onTouchEnd);
    };
  }, []);

  const handleStyleChange = (nextStyle: string) => {
    if (!MAP_STYLES[nextStyle] || nextStyle === styleKey) {
      setStyleOpen(false);
      return;
    }
    setStyleKey(nextStyle);
    setStyleOpen(false);
    mapStyleReadyRef.current = false;
    mapRef.current?.setStyle(MAP_STYLES[nextStyle].url);
  };

  const detailFlags = useMemo(() => {
    if (!selectedToilet) return 0;
    if (selectedToilet.fl && selectedToilet.fl.length > 1) {
      return selectedToilet.fl[activeFloorIdx]?.f ?? selectedToilet.f;
    }
    return selectedToilet.f;
  }, [selectedToilet, activeFloorIdx]);

  const detailNavUrl = selectedToilet
    ? `https://www.google.com/maps/dir/?api=1&destination=${selectedToilet.lt},${selectedToilet.lg}&travelmode=walking`
    : "#";

  const detailWalkLabel = useMemo(() => {
    if (!selectedToilet || !userPos) return "導航";
    return walkTime(calcDist(userPos.lat, userPos.lng, selectedToilet.lt, selectedToilet.lg));
  }, [selectedToilet, userPos]);

  return (
    <div className="ft-app">
      <h1 className="sr-only">附近公廁地圖 — 找廁所！Find Toilet 網頁版</h1>

      {/* Loading / Load Error Fallback */}
      {loading && (
        <div className={`loading-overlay${allData.length ? " fade-out" : ""}`}>
          <img
            src="/assets/findtoilet/icon-160.png?v=2"
            alt="找廁所"
            className="loading-icon"
            width={64}
            height={64}
          />
          {!loadError && <div className="loading-spinner" />}
          <div className="loading-text">
            {loadError ? "公廁地圖資料載入失敗，可能是網路連線不穩" : "載入公廁資料中..."}
          </div>
          {loadError && (
            <div className="loading-fallback-actions">
              <a href="/findtoilet/area/" className="fallback-primary-link">
                改用縣市地區清單查詢（免地圖） &rarr;
              </a>
              <button
                type="button"
                className="fallback-retry-btn"
                onClick={() => window.location.reload()}
              >
                重新載入地圖
              </button>
            </div>
          )}
        </div>
      )}

      {/* Mobile App Download Banner */}
      <div className="app-banner">
        <img
          src="/assets/findtoilet/icon-160.png?v=3"
          alt="找廁所 App"
          className="app-banner-icon"
          width={38}
          height={38}
        />
        <div className="app-banner-info">
          <strong>找廁所！Find Toilet</strong>
          <span>免費 — 離線查詢 · 社群評價 · 即時導航</span>
        </div>
        <div className="btn-nowrap">
          <Button
            variant="filled"
            size="sm"
            onClick={() => window.open(bannerUrl, "_blank", "noopener,noreferrer")}
          >
            開啟
          </Button>
        </div>
      </div>

      {/* Map Canvas */}
      <main className="map-wrap">
        <div
          ref={mapContainerRef}
          className="map-canvas"
          role="region"
          aria-label="全台公共廁所互動地圖"
        />

        {/* Zoom Controls (Liquid Glass) */}
        <div className="map-ctrl-group map-ctrl-zoom">
          <Glass interactive className="map-ctrl-glass">
            <button
              type="button"
              className="map-ctrl-btn"
              aria-label="放大地圖"
              onClick={() => mapRef.current?.zoomIn({ duration: 220 })}
            >
              <span className="mi" aria-hidden="true">add</span>
            </button>
            <button
              type="button"
              className="map-ctrl-btn"
              aria-label="縮小地圖"
              onClick={() => mapRef.current?.zoomOut({ duration: 220 })}
            >
              <span className="mi" aria-hidden="true">remove</span>
            </button>
          </Glass>
        </div>

        {/* Top-Right Action Controls (Liquid Glass) */}
        <div className="map-ctrl-group map-ctrl-actions">
          <Glass interactive className="map-ctrl-glass">
            <button
              type="button"
              className="map-ctrl-btn"
              aria-label="定位目前位置"
              onClick={() => geolocate(true)}
            >
              <span className="mi" style={{ color: "var(--blue)" }} aria-hidden="true">
                my_location
              </span>
            </button>
            <button
              ref={styleBtnRef}
              type="button"
              className={`map-ctrl-btn${styleOpen ? " active" : ""}`}
              aria-label="切換地圖樣式"
              aria-expanded={styleOpen}
              onClick={(e) => {
                e.stopPropagation();
                setStyleOpen((v) => !v);
              }}
            >
              <span className="mi" aria-hidden="true">layers</span>
            </button>
            <button
              type="button"
              className="map-ctrl-btn"
              aria-label="關於找廁所"
              onClick={() => {
                window.location.href = "/findtoilet/";
              }}
            >
              <span className="mi" aria-hidden="true">info</span>
            </button>
          </Glass>
        </div>

        {/* Liquid Glass Style Picker (Glisse SegmentedControl) */}
        <div ref={stylePopoverRef} className={`style-popover-wrap${styleOpen ? " open" : ""}`}>
          <Glass className="style-popover-glass">
            <SegmentedControl
              aria-label="地圖樣式"
              size="sm"
              value={styleKey}
              onValueChange={handleStyleChange}
              items={[
                { value: "bright", label: "清爽" },
                { value: "positron", label: "極簡" },
                { value: "liberty", label: "立體" },
              ]}
            />
          </Glass>
        </div>
      </main>

      {/* Desktop Reopen Sidebar Icon Button (42x42px, matches map controls & filter bar) */}
      <div className={`sidebar-reopen-wrap${isDesktop && sidebarCollapsed ? " visible" : ""}`}>
        <Glass interactive className="sidebar-reopen-glass">
          <button
            type="button"
            className="sidebar-reopen-btn"
            aria-label="展開側邊列表"
            title="展開側邊列表"
            onClick={() => setSidebarCollapsed(false)}
          >
            <span className="mi" aria-hidden="true">dock_to_right</span>
          </button>
        </Glass>
      </div>

      {/* Mobile Dim Overlay */}
      <div
        className={`sheet-overlay${!isDesktop && sheetState === "expanded" ? " visible" : ""}`}
        onClick={() => setSheetState("medium")}
      />

      {/* Filter Chips Bar — Arrowless Liquid Glass Bar with Edge-to-Edge Mask Fade */}
      <div
        ref={filterBarWrapRef}
        className={`filter-bar-wrap${sidebarCollapsed ? " sidebar-collapsed" : ""}`}
      >
        <Glass className="filter-bar-glass">
          <div
            ref={filterBarRef}
            className={`filter-bar${filterScroll.canLeft ? " fade-left" : ""}${filterScroll.canRight ? " fade-right" : ""}`}
            role="toolbar"
            aria-label="公廁類型篩選"
            onScroll={updateFilterScroll}
            onWheel={(e) => {
              if (!isDesktop || !filterBarRef.current) return;
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                e.preventDefault();
                filterBarRef.current.scrollLeft += e.deltaY;
              }
            }}
          >
            {FILTER_CHIPS.map((chip) => {
              const active = currentFilter === chip.value;
              return (
                <button
                  key={chip.value}
                  type="button"
                  className={`filter-chip${active ? " active" : ""}`}
                  aria-pressed={active}
                  onClick={() => setCurrentFilter(chip.value)}
                >
                  {chip.icon && (
                    <span className="mi mi-sm" aria-hidden="true">
                      {chip.icon}
                    </span>
                  )}
                  {chip.dot && (
                    <span className="dot" style={{ background: chip.dot }} aria-hidden="true" />
                  )}
                  {chip.label}
                </button>
              );
            })}
          </div>
        </Glass>
      </div>

      {/* Unified Floating Left Sidebar (Desktop/Tablet) / Bottom Sheet (Mobile) */}
      <aside
        ref={sheetShellRef}
        className={`panel-shell${isDesktop && sidebarCollapsed ? " collapsed" : ""}`}
        aria-label={selectedToilet ? "公廁詳細資訊" : "附近公共廁所列表"}
      >
        {/* Translucent Liquid Glass panel with real optical refraction */}
        <Glass className="panel-glass">
          {/* Desktop/Tablet Brand Header */}
          <div className="sidebar-brand">
            <img
              src="/assets/findtoilet/icon-160.png?v=3"
              alt="找廁所 App"
              className="sidebar-brand-icon"
              width={36}
              height={36}
            />
            <div className="sidebar-brand-info">
              <strong>找廁所！Find Toilet</strong>
              <span>全台 12,866 處環境部列管公廁</span>
            </div>
            <div className="sidebar-brand-actions btn-nowrap">
              <Button
                variant="filled"
                size="sm"
                onClick={() => window.open(bannerUrl, "_blank", "noopener,noreferrer")}
              >
                iOS App ↗
              </Button>
              <Button
                size="sm"
                icon={<span className="mi mi-sm">dock_to_left</span>}
                aria-label="收合側邊列表"
                onClick={() => setSidebarCollapsed(true)}
              />
            </div>
          </div>

          {/* Mobile Drag Handle */}
          <div
            className="sheet-handle-area"
            onTouchStart={handleTouchStart}
            onClick={() => {
              if (isDesktop) return;
              setSheetState((s) =>
                s === "collapsed" ? "medium" : s === "medium" ? "expanded" : "collapsed"
              );
            }}
          >
            <div className="sheet-handle-pill">
              <div className="bar" />
            </div>
          </div>

          {/* Switch smoothly between Nearby List and Toilet Detail inside ONE glass surface */}
          {!selectedToilet ? (
            <div key="list" className="panel-view panel-view-list">
              <div className="sheet-sticky-top">
                <div className="sheet-search">
                  <SearchField
                    aria-label="搜尋廁所"
                    placeholder="尋找廁所、地址或地標"
                    value={searchInput}
                    onValueChange={setSearchInput}
                  />
                </div>

                <div className="sheet-header">
                  <div className="sheet-title-group">
                    <h2>附近</h2>
                    {activeFilterLabel && (
                      <span className="sheet-filter-badge">{activeFilterLabel}</span>
                    )}
                  </div>
                  <div className="sheet-header-right">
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
                </div>
              </div>

              <div
                ref={sheetScrollRef}
                className={`sheet-scroll${listScrolled ? " scrolled" : ""}`}
                onScroll={(e) => {
                  const scrolled = e.currentTarget.scrollTop > 2;
                  if (scrolled !== listScrolled) setListScrolled(scrolled);
                }}
              >
                {geoNotice && (
                  <div className="geo-fallback-banner" role="status">
                    <div className="geo-fallback-body">
                      <span>
                        {geoNotice === "denied"
                          ? "未授權定位，可改以搜尋、拖動地圖或直接用清單查詢。"
                          : "目前無法取得定位，可改以搜尋、拖動地圖或直接用清單查詢。"}
                      </span>
                      <a href="/findtoilet/area/" className="geo-fallback-link">
                        改用縣市地區清單查詢 &rarr;
                      </a>
                    </div>
                    <button
                      type="button"
                      className="geo-fallback-close"
                      aria-label="關閉定位提示"
                      onClick={() => setGeoNotice(null)}
                    >
                      <span className="mi mi-xs" aria-hidden="true">close</span>
                    </button>
                  </div>
                )}

                <div className="sheet-list">
                  {listItems.length === 0 ? (
                    <div className="empty-state">
                      <span className="mi" aria-hidden="true">search_off</span>
                      找不到符合條件的公廁
                      <br />
                      試試清除篩選、改換關鍵字，或改用縣市清單瀏覽
                      <div className="empty-fallback-actions">
                        {(currentFilter !== "all" || searchInput.trim() !== "") && (
                          <button
                            type="button"
                            className="fallback-retry-btn"
                            onClick={() => {
                              setCurrentFilter("all");
                              setSearchInput("");
                              setSearchQuery("");
                            }}
                          >
                            清除篩選與搜尋
                          </button>
                        )}
                        <a href="/findtoilet/area/" className="fallback-primary-link">
                          改用縣市地區清單查詢 &rarr;
                        </a>
                      </div>
                    </div>
                  ) : (
                    listItems.map((d) => {
                      const dist = calcDist(refLat, refLng, d.lt, d.lg);
                      const hasFloors = Boolean(d.fl && d.fl.length > 1);
                      const tc = d.tc || 1;
                      const pinColor = getMarkerColor(d);
                      const gradeNum = d.g && GRADE_MAP[d.g] ? d.g : 3;
                      const gradeLabel = GRADE_MAP[gradeNum] || "普通級";
                      const isAddrOnly = Boolean(d.n && d.a && d.n.trim() === d.a.trim());
                      const displayTitle = isAddrOnly
                        ? `${d.c && d.c !== "其他" ? `${d.c}場域` : "環境部"}列管公廁`
                        : d.n;
                      return (
                        <button
                          key={d._idx}
                          type="button"
                          className="list-item"
                          onClick={() => openToilet(d, true)}
                        >
                          <div
                            className="list-icon"
                            style={{ background: `${pinColor}1F` }}
                          >
                            <span
                              className="mi"
                              style={{ color: pinColor }}
                              aria-hidden="true"
                            >
                              {hasFloors ? "apartment" : "wc"}
                            </span>
                          </div>
                          <div className="list-content">
                            <div className="list-name">{displayTitle}</div>
                            <div className="list-meta">
                              <span className={`grade-badge grade-${Math.min(gradeNum, 3)}`}>
                                {gradeLabel}
                              </span>
                              {isAddrOnly && <span className="list-meta-tc">來源僅提供地址</span>}
                              {tc > 1 && <span className="list-meta-tc">{tc}筆紀錄</span>}
                              {hasFloors && (
                                <span className="list-meta-fl">
                                  <span className="mi" style={{ fontSize: 11 }} aria-hidden="true">
                                    apartment
                                  </span>
                                  {d.fl!.length}層
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="list-right">
                            <span className={`distance-badge ${distClass(dist)}`}>
                              {formatDist(dist)}
                            </span>
                            <span className="mi mi-xs list-chevron" aria-hidden="true">
                              chevron_right
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                <a href="/findtoilet/area/" className="sheet-support-link">
                  <span className="mi mi-xs" style={{ color: "var(--blue)" }} aria-hidden="true">
                    location_city
                  </span>
                  <span>改用縣市地區清單查詢（21 縣市）&rarr;</span>
                </a>

                {supportCfg?.url && (
                  <a
                    href={supportCfg.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sheet-support-link"
                  >
                    <span className="mi mi-xs" style={{ color: "var(--orange)" }} aria-hidden="true">
                      local_cafe
                    </span>
                    <span>{supportCfg.listNote || supportCfg.label || "請開發者喝杯咖啡"}</span>
                  </a>
                )}
              </div>
            </div>
          ) : (
            <div key={`detail-${selectedToilet._idx}`} className="panel-view">
              <div className="detail-header">
                <div className="detail-top-bar">
                  <div className="btn-nowrap">
                    <Button
                      size="sm"
                      icon={<span className="mi mi-sm">arrow_back_ios_new</span>}
                      onClick={closeDetail}
                    >
                      附近
                    </Button>
                  </div>
                  <Button
                    size="sm"
                    icon={<span className="mi mi-sm">close</span>}
                    aria-label="關閉詳細資訊"
                    onClick={closeDetail}
                  />
                </div>

                <div className="detail-title-row">
                  <div>
                    <div className="detail-title">
                      {selectedToilet.n && selectedToilet.a && selectedToilet.n.trim() === selectedToilet.a.trim()
                        ? `${selectedToilet.c && selectedToilet.c !== "其他" ? `${selectedToilet.c}場域` : "環境部"}列管公廁`
                        : selectedToilet.n}
                    </div>
                    <div className="detail-badges">
                      <span
                        className={`grade-badge grade-${Math.min(
                          selectedToilet.g && GRADE_MAP[selectedToilet.g] ? selectedToilet.g : 3,
                          3
                        )}`}
                      >
                        {(selectedToilet.g && GRADE_MAP[selectedToilet.g]) || "普通級"}
                      </span>
                      {selectedToilet.n && selectedToilet.a && selectedToilet.n.trim() === selectedToilet.a.trim() && (
                        <span className="detail-badge badge-tc">來源僅提供地址</span>
                      )}
                      {(selectedToilet.tc || 1) > 1 && (
                        <span className="detail-badge badge-tc">
                          <span className="mi" aria-hidden="true">wc</span>
                          {selectedToilet.tc}筆紀錄
                        </span>
                      )}
                      {selectedToilet.fl && selectedToilet.fl.length > 1 && (
                        <span className="detail-badge badge-fl">
                          <span className="mi" aria-hidden="true">apartment</span>
                          {selectedToilet.fl.length}層
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="btn-nowrap">
                    <Button
                      variant="filled"
                      size="md"
                      icon={<span className="mi mi-sm">directions_walk</span>}
                      onClick={() => window.open(detailNavUrl, "_blank", "noopener,noreferrer")}
                    >
                      {detailWalkLabel}
                    </Button>
                  </div>
                </div>
              </div>

              <div ref={detailScrollRef} className="detail-scroll">
                {selectedToilet.fl && selectedToilet.fl.length > 1 && (
                  <div className="detail-section">
                    <div className="detail-section-label">選擇樓層</div>
                    {selectedToilet.fl.length <= 5 ? (
                      <SegmentedControl
                        aria-label="選擇樓層"
                        size="sm"
                        value={String(activeFloorIdx)}
                        onValueChange={(v) => setActiveFloorIdx(Number(v))}
                        items={selectedToilet.fl.map((fl, idx) => ({
                          value: String(idx),
                          label: fl.fn,
                        }))}
                      />
                    ) : (
                      <div className="floor-tabs">
                        {selectedToilet.fl.map((fl, idx) => (
                          <button
                            key={fl.fn + idx}
                            type="button"
                            className={`floor-tab${idx === activeFloorIdx ? " active" : ""}`}
                            onClick={() => setActiveFloorIdx(idx)}
                          >
                            {fl.fn}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {detailFlags > 0 && (
                  <div className="detail-section">
                    <div className="detail-section-label">可用廁所類型</div>
                    <div className="type-tags">
                      {Object.entries(FACILITY).map(([bitStr, label]) => {
                        const bit = Number(bitStr);
                        if (!(detailFlags & bit)) return null;
                        const color = FACILITY_COLORS[bit] || "#999";
                        return (
                          <div
                            key={bit}
                            className="type-tag"
                            style={{ background: `${color}1A`, color }}
                          >
                            <span className="mi mi-sm" aria-hidden="true">
                              {FACILITY_ICONS[bit] || "wc"}
                            </span>
                            {label}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="detail-card">
                  {selectedToilet.a && (
                    <div className="info-row">
                      <div className="info-label">地址</div>
                      <div className="info-value">{selectedToilet.a}</div>
                    </div>
                  )}
                  {selectedToilet.c && (
                    <div className="info-row">
                      <div className="info-label">場所類型</div>
                      <div className="info-value">{selectedToilet.c}</div>
                    </div>
                  )}
                  {selectedToilet.g && GRADE_MAP[selectedToilet.g] && (
                    <div className="info-row">
                      <div className="info-label">評等</div>
                      <div className="info-value">{GRADE_MAP[selectedToilet.g]}</div>
                    </div>
                  )}
                  <div className="info-row">
                    <div className="info-label">尿布台</div>
                    <div className="info-value">{selectedToilet.f & 32 ? "✓ 有" : "✗ 無"}</div>
                  </div>
                </div>

                {/* Locked Community Reviews */}
                <div className="review-section">
                  <div className="detail-section-label">社群評價</div>
                  <div className="detail-card">
                    <div className="review-placeholder-items">
                      <div className="review-placeholder-item">
                        <div className="review-avatar" style={{ background: "#FFD6E0" }} />
                        <div className="review-ph-content">
                          <div className="review-ph-stars">
                            <span /><span /><span /><span /><span />
                          </div>
                          <div className="review-ph-bar" style={{ width: "85%" }} />
                          <div className="review-ph-bar" style={{ width: "60%" }} />
                        </div>
                      </div>
                      <div className="review-placeholder-item">
                        <div className="review-avatar" style={{ background: "#D6E5FF" }} />
                        <div className="review-ph-content">
                          <div className="review-ph-stars">
                            <span /><span /><span /><span />
                            <span style={{ background: "#ddd" }} />
                          </div>
                          <div className="review-ph-bar" style={{ width: "70%" }} />
                          <div className="review-ph-bar" style={{ width: "45%" }} />
                        </div>
                      </div>
                    </div>
                    <div className="review-lock-overlay">
                      <span className="mi" style={{ fontSize: 28 }} aria-hidden="true">lock</span>
                      <div className="review-lock-text">下載 App 查看真實評價</div>
                      <div className="btn-nowrap">
                        <Button
                          variant="filled"
                          size="sm"
                          onClick={() => window.open(reviewUrl, "_blank", "noopener,noreferrer")}
                        >
                          免費下載
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>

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
                      className="support-card-btn"
                    >
                      <span className="mi mi-xs" style={{ color: "#fff" }} aria-hidden="true">
                        local_cafe
                      </span>
                      <span>{supportCfg.label || "請開發者喝杯咖啡"}</span>
                    </a>
                  </div>
                )}
              </div>
            </div>
          )}
        </Glass>
      </aside>
    </div>
  );
}
