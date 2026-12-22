import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as maplibregl from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  formatEstLabel,
  type CampingDataset,
  type CampsiteItem,
} from "../../lib/camping";
import "../trails/trail-explorer.css";

maplibregl.setWorkerUrl(maplibreWorkerUrl);

const TAIWAN_CENTER: [number, number] = [120.96, 23.68];
const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/bright";
const PAGE_SIZE = 60;

type LegalFilter = "all" | "ok" | "no";
type ModalPhase = "closed" | "opening" | "open" | "closing";

interface SourceRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const BOOKING_CHECKLIST = [
  "向營主確認是否持有最新核發的「露營場登記證」或休閒農場許可字號",
  "確認營地是否已依法投保「公共意外責任險」",
  "確認營區位置是否避開溪床低窪與土石流潛勢區，並有明確撤離動線",
  "確認豪雨／颱風發布警報時的「全額退費或免費延期」條款",
];

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isRectVisibleInViewport(rect: DOMRect): boolean {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.bottom > 0 &&
    rect.top < window.innerHeight &&
    rect.right > 0 &&
    rect.left < window.innerWidth
  );
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

export default function CampingExplorer() {
  const [dataset, setDataset] = useState<CampingDataset | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [county, setCounty] = useState("all");
  const [district, setDistrict] = useState("all");
  const [legalFilter, setLegalFilter] = useState<LegalFilter>("all");
  const [indOnly, setIndOnly] = useState(false);
  const [webOnly, setWebOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [mobileView, setMobileView] = useState<"map" | "list">("list");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modalPhase, setModalPhase] = useState<ModalPhase>("closed");
  const [sourceCardRevealed, setSourceCardRevealed] = useState(false);
  const [originRect, setOriginRect] = useState<SourceRect | null>(null);
  const [checkedSteps, setCheckedSteps] = useState<boolean[]>([false, false, false, false]);

  const [userLoc, setUserLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [locLoading, setLocLoading] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const mapReadyRef = useRef(false);

  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const closeTimersRef = useRef<number[]>([]);

  const clearCloseTimers = useCallback(() => {
    closeTimersRef.current.forEach((id) => window.clearTimeout(id));
    closeTimersRef.current = [];
  }, []);

  // 載入靜態露營場資料（420 KB，瀏覽器與 CDN 可快取）
  useEffect(() => {
    let active = true;
    fetch("/assets/camping/camping.json")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data: CampingDataset) => {
        if (active) setDataset(data);
      })
      .catch(() => {
        if (active) setLoadError("露營場資料載入失敗，請重新整理頁面。");
      });
    return () => {
      active = false;
    };
  }, []);

  // 讀取 URL 篩選參數（例：/camping/?county=苗栗縣&legal=ok）
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get("q");
      const c = params.get("county");
      const d = params.get("district");
      const l = params.get("legal");
      const camp = params.get("camp");
      if (q) setQuery(q);
      if (c) setCounty(c);
      if (d) setDistrict(d);
      if (l === "ok" || l === "no") setLegalFilter(l);
      if (camp) {
        setSelectedId(camp);
        setModalPhase("opening");
      }
    } catch {
      // ignore
    }
  }, []);

  const openCamp = useCallback(
    (id: string, sourceEl?: HTMLElement | null) => {
      clearCloseTimers();

      const el = sourceEl ?? cardRefs.current[id] ?? null;
      if (el && !prefersReducedMotion()) {
        const r = el.getBoundingClientRect();
        if (isRectVisibleInViewport(r)) {
          setOriginRect({ top: r.top, left: r.left, width: r.width, height: r.height });
        } else {
          setOriginRect(null);
        }
      } else {
        setOriginRect(null);
      }

      setCheckedSteps([false, false, false, false]);
      setSourceCardRevealed(false);
      setSelectedId(id);
      setModalPhase("opening");
    },
    [clearCloseTimers],
  );

  const closeCamp = useCallback(() => {
    if (!selectedId || modalPhase === "closing") return;
    const dialog = dialogRef.current;
    const backdrop = backdropRef.current;

    if (!dialog || prefersReducedMotion()) {
      clearCloseTimers();
      setModalPhase("closed");
      setSourceCardRevealed(false);
      setSelectedId(null);
      setOriginRect(null);
      return;
    }

    clearCloseTimers();
    setModalPhase("closing");

    const targetCard = cardRefs.current[selectedId];
    const targetCardRect = targetCard?.getBoundingClientRect();
    const canMorphBack = Boolean(targetCardRect && isRectVisibleInViewport(targetCardRect));

    const finishClose = () => {
      clearCloseTimers();
      setModalPhase("closed");
      setSourceCardRevealed(false);
      setSelectedId(null);
      setOriginRect(null);
    };

    if (backdrop) {
      backdrop.style.transition = "opacity 240ms cubic-bezier(0.32, 0.72, 0, 1)";
      backdrop.style.opacity = "0";
    }

    if (canMorphBack && targetCardRect) {
      const currentRect = dialog.getBoundingClientRect();
      const dx =
        targetCardRect.left +
        targetCardRect.width / 2 -
        (currentRect.left + currentRect.width / 2);
      const dy =
        targetCardRect.top +
        targetCardRect.height / 2 -
        (currentRect.top + currentRect.height / 2);
      const sx = Math.max(0.25, targetCardRect.width / currentRect.width);
      const sy = Math.max(0.18, targetCardRect.height / currentRect.height);

      dialog.style.transformOrigin = "center center";
      dialog.style.transition =
        "transform 250ms cubic-bezier(0.32, 0.72, 0, 1), border-radius 250ms ease, box-shadow 220ms ease";
      dialog.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
      dialog.style.borderRadius = "14px";
      dialog.style.boxShadow = "none";

      const revealId = window.setTimeout(() => {
        setSourceCardRevealed(true);
        if (dialogRef.current) {
          dialogRef.current.style.transition =
            "transform 250ms cubic-bezier(0.32, 0.72, 0, 1), opacity 75ms linear";
          dialogRef.current.style.opacity = "0";
        }
      }, 185);

      const doneId = window.setTimeout(finishClose, 265);
      closeTimersRef.current = [revealId, doneId];
    } else {
      setSourceCardRevealed(true);
      dialog.style.transformOrigin = "center center";
      dialog.style.transition =
        "transform 210ms cubic-bezier(0.32, 0.72, 0, 1), opacity 190ms ease";
      dialog.style.transform = "translate3d(0, 16px, 0) scale(0.95)";
      dialog.style.opacity = "0";

      const doneId = window.setTimeout(finishClose, 220);
      closeTimersRef.current = [doneId];
    }
  }, [selectedId, modalPhase, clearCloseTimers]);

  useEffect(() => clearCloseTimers, [clearCloseTimers]);

  // FLIP 共享元素開啟轉場
  useLayoutEffect(() => {
    if (modalPhase !== "opening" || !selectedId || !dataset) return;
    const dialog = dialogRef.current;
    const backdrop = backdropRef.current;
    if (!dialog) return;

    if (prefersReducedMotion()) {
      setModalPhase("open");
      return;
    }

    if (backdrop) {
      backdrop.style.transition = "none";
      backdrop.style.opacity = "0";
    }

    dialog.style.transition = "none";
    dialog.style.transformOrigin = "center center";

    if (originRect) {
      const targetRect = dialog.getBoundingClientRect();
      const dx =
        originRect.left +
        originRect.width / 2 -
        (targetRect.left + targetRect.width / 2);
      const dy =
        originRect.top +
        originRect.height / 2 -
        (targetRect.top + targetRect.height / 2);
      const sx = Math.max(0.25, originRect.width / targetRect.width);
      const sy = Math.max(0.18, originRect.height / targetRect.height);

      dialog.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
      dialog.style.opacity = "0.75";
      dialog.style.borderRadius = "14px";
    } else {
      dialog.style.transform = "translate3d(0, 22px, 0) scale(0.94)";
      dialog.style.opacity = "0";
    }

    dialog.getBoundingClientRect();

    const rafId = window.requestAnimationFrame(() => {
      if (backdrop) {
        backdrop.style.transition = "opacity 280ms cubic-bezier(0.22, 1, 0.36, 1)";
        backdrop.style.opacity = "1";
      }
      dialog.style.transition =
        "transform 350ms cubic-bezier(0.22, 1, 0.36, 1), opacity 230ms ease, border-radius 330ms ease";
      dialog.style.transform = "translate3d(0, 0, 0) scale(1, 1)";
      dialog.style.opacity = "1";
      dialog.style.borderRadius = "";
      setModalPhase("open");
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [modalPhase, selectedId, originRect, dataset]);

  useEffect(() => {
    if (!selectedId) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeCamp();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [selectedId, closeCamp]);

  // 切換條件時重置分頁與鄉鎮
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [query, county, district, legalFilter, indOnly, webOnly]);

  const districts = useMemo(() => {
    if (!dataset || county === "all") return [];
    const map = new Map<string, number>();
    dataset.camps.forEach((item) => {
      if (item.c === county && item.d) {
        map.set(item.d, (map.get(item.d) ?? 0) + 1);
      }
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [dataset, county]);

  const filteredCamps = useMemo(() => {
    if (!dataset) return [];
    const q = query.trim().toLowerCase();
    const list = dataset.camps.filter((item) => {
      if (county !== "all" && item.c !== county) return false;
      if (district !== "all" && item.d !== district) return false;
      if (legalFilter === "ok" && !item.ok) return false;
      if (legalFilter === "no" && item.ok) return false;
      if (indOnly && !item.ind) return false;
      if (webOnly && !item.w) return false;
      if (q) {
        const hay = `${item.n} ${item.c} ${item.d} ${item.a ?? ""} ${item.v ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (userLoc) {
      return [...list].sort((a, b) => {
        const da =
          a.lt !== undefined && a.lg !== undefined
            ? haversineKm(userLoc.lat, userLoc.lng, a.lt, a.lg)
            : 9999;
        const db =
          b.lt !== undefined && b.lg !== undefined
            ? haversineKm(userLoc.lat, userLoc.lng, b.lt, b.lg)
            : 9999;
        return da - db;
      });
    }

    // 預設合法優先，其次依縣市與名稱
    return [...list].sort((a, b) => {
      if (a.ok !== b.ok) return a.ok ? -1 : 1;
      return a.n.localeCompare(b.n, "zh-Hant");
    });
  }, [dataset, query, county, district, legalFilter, indOnly, webOnly, userLoc]);

  const displayedCamps = useMemo(
    () => filteredCamps.slice(0, visibleCount),
    [filteredCamps, visibleCount],
  );

  const selectedCamp = useMemo<CampsiteItem | null>(() => {
    if (!dataset || !selectedId) return null;
    return dataset.camps.find((x) => x.id === selectedId) ?? null;
  }, [dataset, selectedId]);

  const geojson = useMemo(() => {
    return {
      type: "FeatureCollection" as const,
      features: filteredCamps
        .filter((x) => x.lt !== undefined && x.lg !== undefined)
        .map((x) => ({
          type: "Feature" as const,
          geometry: {
            type: "Point" as const,
            coordinates: [x.lg as number, x.lt as number],
          },
          properties: {
            id: x.id,
            name: x.n,
            ok: x.ok ? 1 : 0,
            selected: x.id === selectedId ? 1 : 0,
          },
        })),
    };
  }, [filteredCamps, selectedId]);

  // 初始化 MapLibre GL 向量地圖
  useEffect(() => {
    if (!dataset || !mapContainerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: MAP_STYLE_URL,
      center: TAIWAN_CENTER,
      zoom: 6.9,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");

    map.on("load", () => {
      mapReadyRef.current = true;
      map.addSource("camps", { type: "geojson", data: geojson });

      // 違規點位（底層，淡紅半透明避免過度視覺雜訊）
      map.addLayer({
        id: "camps-illegal",
        type: "circle",
        source: "camps",
        filter: ["==", ["get", "ok"], 0],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 3.2, 11, 5.5, 14, 7],
          "circle-color": "#dc2626",
          "circle-opacity": 0.62,
          "circle-stroke-width": 1,
          "circle-stroke-color": "#ffffff",
        },
      });

      // 合法營地（上層，醒目翠綠確保永遠不被違規點位遮蓋）
      map.addLayer({
        id: "camps-legal",
        type: "circle",
        source: "camps",
        filter: ["==", ["get", "ok"], 1],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 5.5, 11, 7.5, 14, 9],
          "circle-color": "#15803d",
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      });

      // 選取高亮外圈
      map.addLayer({
        id: "camps-selected-halo",
        type: "circle",
        source: "camps",
        filter: ["==", ["get", "selected"], 1],
        paint: {
          "circle-radius": 15,
          "circle-color": ["case", ["==", ["get", "ok"], 1], "#15803d", "#dc2626"],
          "circle-opacity": 0.28,
        },
      });

      map.addLayer({
        id: "camps-labels",
        type: "symbol",
        source: "camps",
        minzoom: 11.2,
        layout: {
          "text-field": ["get", "name"],
          "text-size": 11.5,
          "text-offset": [0, 1.3],
          "text-anchor": "top",
          "text-optional": true,
        },
        paint: {
          "text-color": "#1f1f1e",
          "text-halo-color": "#ffffff",
          "text-halo-width": 1.6,
        },
      });

      const handleClick = (e: maplibregl.MapLayerMouseEvent) => {
        const tid = e.features?.[0]?.properties?.id;
        if (typeof tid === "string") openCamp(tid, null);
      };
      for (const layerId of ["camps-legal", "camps-illegal"]) {
        map.on("click", layerId, handleClick);
        map.on("mouseenter", layerId, () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", layerId, () => {
          map.getCanvas().style.cursor = "";
        });
      }
    });

    mapRef.current = map;

    return () => {
      mapReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, [dataset, openCamp]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    const src = map.getSource("camps") as maplibregl.GeoJSONSource | undefined;
    if (src) src.setData(geojson);
  }, [geojson]);

  useEffect(() => {
    const map = mapRef.current;
    if (map) setTimeout(() => map.resize(), 60);
  }, [mobileView]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedCamp || selectedCamp.lt === undefined || selectedCamp.lg === undefined) {
      return;
    }
    map.flyTo({
      center: [selectedCamp.lg, selectedCamp.lt],
      zoom: Math.max(map.getZoom(), 12.2),
      duration: 600,
    });
  }, [selectedCamp]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current || selectedCamp) return;
    if (county === "all" && !query.trim()) {
      map.flyTo({ center: TAIWAN_CENTER, zoom: 6.9, duration: 500 });
      return;
    }
    const pts = filteredCamps.filter((x) => x.lt !== undefined && x.lg !== undefined);
    if (pts.length === 1) {
      map.flyTo({ center: [pts[0].lg!, pts[0].lt!], zoom: 12, duration: 500 });
    } else if (pts.length > 1) {
      const bounds = new maplibregl.LngLatBounds();
      pts.slice(0, 300).forEach((p) => bounds.extend([p.lg!, p.lt!]));
      map.fitBounds(bounds, { padding: 48, maxZoom: 11.8, duration: 500 });
    }
  }, [county, district, legalFilter, indOnly, webOnly]);

  const handleLocate = () => {
    if (!navigator.geolocation) {
      setLocError("此瀏覽器不支援定位功能");
      return;
    }
    setLocLoading(true);
    setLocError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserLoc(next);
        setLocLoading(false);
        mapRef.current?.flyTo({ center: [next.lng, next.lat], zoom: 10.2, duration: 600 });
      },
      () => {
        setLocLoading(false);
        setLocError("無法取得定位權限，請改用縣市篩選");
      },
      { enableHighAccuracy: false, timeout: 8000 },
    );
  };

  const resetFilters = () => {
    setQuery("");
    setCounty("all");
    setDistrict("all");
    setLegalFilter("all");
    setIndOnly(false);
    setWebOnly(false);
  };

  const hasActiveFilters =
    query.trim() !== "" ||
    county !== "all" ||
    district !== "all" ||
    legalFilter !== "all" ||
    indOnly ||
    webOnly;

  if (loadError) {
    return (
      <div className="surface-card p-8 text-center">
        <p className="text-[15px] text-fg">{loadError}</p>
      </div>
    );
  }

  if (!dataset) {
    return (
      <div className="surface-card p-10 text-center">
        <p className="font-mono text-[13px] text-fg-3">正在載入全台 1,807 家觀光署露營場資料...</p>
      </div>
    );
  }

  const { stats } = dataset;

  return (
    <div className="w-full">
      {/* 4 格即時統計篩選卡 */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
        <button
          type="button"
          onClick={() => {
            setLegalFilter("all");
            setIndOnly(false);
          }}
          className={`text-left rounded-[14px] border p-3.5 transition-all cursor-pointer ${
            legalFilter === "all" && !indOnly
              ? "border-primary bg-primary-tint/70 shadow-xs"
              : "border-line bg-surface hover:border-line-strong"
          }`}
        >
          <p className="font-mono text-[11px] text-fg-4">觀光署建檔營地</p>
          <p className="mt-1 text-[24px] font-bold leading-none text-fg">
            {stats.total.toLocaleString()}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setLegalFilter(legalFilter === "ok" ? "all" : "ok")}
          className={`text-left rounded-[14px] border p-3.5 transition-all cursor-pointer ${
            legalFilter === "ok"
              ? "border-[#15803d] bg-[#15803d]/10 shadow-xs"
              : "border-line bg-surface hover:border-line-strong"
          }`}
        >
          <p className="font-mono text-[11px] text-[#15803d]">● 符合相關法規（合法）</p>
          <p className="mt-1 text-[24px] font-bold leading-none text-fg">
            {stats.legal}{" "}
            <span className="text-[12.5px] font-mono font-normal text-fg-4">
              ({stats.legalRate}%)
            </span>
          </p>
        </button>

        <button
          type="button"
          onClick={() => setLegalFilter(legalFilter === "no" ? "all" : "no")}
          className={`text-left rounded-[14px] border p-3.5 transition-all cursor-pointer ${
            legalFilter === "no"
              ? "border-[#dc2626] bg-[#dc2626]/10 shadow-xs"
              : "border-line bg-surface hover:border-line-strong"
          }`}
        >
          <p className="font-mono text-[11px] text-[#b91c1c]">● 違反相關法規</p>
          <p className="mt-1 text-[24px] font-bold leading-none text-fg">
            {stats.illegal.toLocaleString()}
          </p>
        </button>

        <button
          type="button"
          onClick={() => setIndOnly((v) => !v)}
          className={`text-left rounded-[14px] border p-3.5 transition-all cursor-pointer ${
            indOnly
              ? "border-primary bg-primary-tint/70 shadow-xs"
              : "border-line bg-surface hover:border-line-strong"
          }`}
        >
          <p className="font-mono text-[11px] text-fg-4">位於原民區營地</p>
          <p className="mt-1 text-[24px] font-bold leading-none text-fg">
            {stats.indigenous.toLocaleString()}
          </p>
        </button>
      </div>

      {/* 3 秒輸入營地名查詢列 ＋ 縣市／鄉鎮聯動篩選 */}
      <div className="surface-card p-4 mb-4">
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="relative flex-1">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="輸入露營區名稱 3 秒驗明正身（例：那一村、飛牛、向海那漾、鳳梨屋、泰安）..."
              aria-label="搜尋台灣露營場名稱或區域"
              className="w-full h-11 rounded-[10px] border border-line bg-bg px-3.5 text-[14.5px] text-fg placeholder:text-fg-4 focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex flex-wrap sm:flex-nowrap gap-2">
            <select
              value={county}
              onChange={(e) => {
                setCounty(e.target.value);
                setDistrict("all");
              }}
              aria-label="選擇縣市"
              className="h-11 rounded-[10px] border border-line bg-bg px-3 text-[14px] text-fg focus:outline-none focus:border-primary min-w-[136px]"
            >
              <option value="all">全部縣市 ({stats.total})</option>
              {stats.byCounty.map((c) => (
                <option key={c.county} value={c.county}>
                  {c.county} ({c.total}｜合法{c.legal})
                </option>
              ))}
            </select>

            {districts.length > 0 && (
              <select
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                aria-label="選擇鄉鎮市區"
                className="h-11 rounded-[10px] border border-line bg-bg px-3 text-[14px] text-fg focus:outline-none focus:border-primary min-w-[120px]"
              >
                <option value="all">全部鄉鎮</option>
                {districts.map(([name, cnt]) => (
                  <option key={name} value={name}>
                    {name} ({cnt})
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={handleLocate}
              disabled={locLoading}
              className={`h-11 px-3.5 rounded-[10px] border text-[13.5px] font-[500] whitespace-nowrap cursor-pointer transition-colors ${
                userLoc
                  ? "border-primary bg-primary text-on-primary"
                  : "border-line bg-bg text-fg hover:border-primary"
              }`}
            >
              {locLoading ? "定位中..." : userLoc ? "已依距離排序" : "離我最近"}
            </button>
          </div>
        </div>

        {/* 快捷篩選膠囊 */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {(
            [
              ["all", "全部營地"],
              ["ok", "只看合法露營場 (203)"],
              ["no", "只看違反法規名單"],
            ] as [LegalFilter, string][]
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setLegalFilter(val)}
              className={`h-8 px-3 rounded-full text-[12.5px] font-[500] border cursor-pointer transition-colors ${
                legalFilter === val
                  ? "border-primary bg-primary text-on-primary"
                  : "border-line bg-bg text-fg-2 hover:border-line-strong"
              }`}
            >
              {label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setWebOnly((v) => !v)}
            className={`h-8 px-3 rounded-full text-[12.5px] font-[500] border cursor-pointer transition-colors ${
              webOnly
                ? "border-fg bg-fg text-bg"
                : "border-line bg-bg text-fg-2 hover:border-line-strong"
            }`}
          >
            附有官網／粉專
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="h-8 px-2.5 text-[12.5px] text-fg-4 hover:text-fg underline bg-transparent border-0 cursor-pointer ml-auto"
            >
              清除篩選
            </button>
          )}
        </div>

        {locError && <p className="mt-2 text-[12.5px] text-[#b45309]">{locError}</p>}

        {/* 手機版 地圖／清單切換 */}
        <div className="mt-3 pt-3 border-t border-line flex md:hidden items-center justify-between gap-2">
          <p className="text-[13px] text-fg-3">
            符合 <strong className="text-fg">{filteredCamps.length}</strong> 家 · 資料基準{" "}
            <span className="font-mono">{dataset.dataDate}</span>
          </p>
          <div className="flex rounded-lg border border-line bg-bg p-0.5">
            <button
              type="button"
              onClick={() => setMobileView("list")}
              className={`px-3 py-1 rounded-md text-[12.5px] font-[500] border-0 cursor-pointer ${
                mobileView === "list" ? "bg-primary text-on-primary" : "bg-transparent text-fg-3"
              }`}
            >
              清單
            </button>
            <button
              type="button"
              onClick={() => setMobileView("map")}
              className={`px-3 py-1 rounded-md text-[12.5px] font-[500] border-0 cursor-pointer ${
                mobileView === "map" ? "bg-primary text-on-primary" : "bg-transparent text-fg-3"
              }`}
            >
              地圖
            </button>
          </div>
        </div>
      </div>

      {/* 主操作區：外層卡片包覆清單 ＋ 右側 MapLibre 地圖 */}
      <div className="grid grid-cols-1 md:grid-cols-[430px_1fr] gap-4 items-start">
        <section
          aria-label="露營場查詢結果清單"
          className={`${
            mobileView === "map" ? "hidden md:flex" : "flex"
          } flex-col rounded-[18px] border border-line bg-surface overflow-hidden h-[580px] md:h-[640px] shadow-xs`}
        >
          <div className="shrink-0 px-4 py-3 border-b border-line bg-surface flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[13.5px] font-[600] text-fg">露營場清單</span>
              <span className="font-mono text-[12px] text-primary bg-primary-tint px-2 py-0.5 rounded-full">
                {filteredCamps.length} 家
              </span>
            </div>
            <span className="font-mono text-[11.5px] text-fg-4 truncate">
              {userLoc ? "依 GPS 距離排序" : `合法優先 · ${dataset.dataDate}`}
            </span>
          </div>

          <div className="trail-list-scroll flex-1 overflow-y-auto p-3 space-y-2.5">
            {displayedCamps.length === 0 ? (
              <div className="rounded-[14px] border border-dashed border-line-strong bg-bg p-8 text-center my-4">
                <p className="text-[15px] font-[500] text-fg">查無相符的觀光署建檔露營場</p>
                <p className="mt-1.5 text-[13px] text-fg-3 leading-relaxed">
                  若輸入完整名稱查無資料，可能為未納入觀光署本次季報盤點之新設營地，訂位前建議直接向營主索取縣市政府核發之登記證文號。
                </p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-4 h-9 px-4 rounded-full bg-primary text-on-primary text-[13px] font-[500] border-0 cursor-pointer"
                >
                  顯示全部 {stats.total} 家
                </button>
              </div>
            ) : (
              <>
                {displayedCamps.map((camp) => {
                  const active = camp.id === selectedId;
                  const isMorphedOut = active && modalPhase !== "closed" && !sourceCardRevealed;
                  const isInstantReveal = active && sourceCardRevealed;
                  const dist =
                    userLoc && camp.lt !== undefined && camp.lg !== undefined
                      ? haversineKm(userLoc.lat, userLoc.lng, camp.lt, camp.lg)
                      : null;
                  return (
                    <button
                      key={camp.id}
                      ref={(el) => {
                        cardRefs.current[camp.id] = el;
                      }}
                      type="button"
                      onClick={(e) => openCamp(camp.id, e.currentTarget)}
                      className={`trail-item-card w-full text-left rounded-[14px] border p-4 cursor-pointer ${
                        active
                          ? "border-primary bg-primary-tint/40"
                          : "border-line bg-bg hover:border-line-strong hover:shadow-xs"
                      } ${isMorphedOut ? "is-morphed-out" : ""} ${
                        isInstantReveal ? "is-instant-reveal" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="text-[15.5px] font-bold text-fg leading-snug truncate">
                            {camp.n}
                          </h3>
                          <p className="mt-0.5 text-[12.5px] text-fg-3">
                            {camp.c} {camp.d}
                            {dist !== null && (
                              <span className="ml-2 font-mono text-primary">
                                距 {dist < 10 ? dist.toFixed(1) : Math.round(dist)} km
                              </span>
                            )}
                          </p>
                        </div>
                        <span
                          className="shrink-0 inline-flex items-center rounded-full px-2.5 py-0.5 text-[11.5px] font-[600]"
                          style={
                            camp.ok
                              ? { color: "#15803d", backgroundColor: "rgba(21,128,61,0.12)" }
                              : { color: "#b91c1c", backgroundColor: "rgba(185,28,28,0.11)" }
                          }
                        >
                          {camp.ok ? "符合法規" : "違反法規"}
                        </span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11.5px] text-fg-2">
                        {camp.ind && (
                          <span className="rounded-md bg-surface border border-line px-2 py-0.5">
                            原民區
                          </span>
                        )}
                        {camp.w && (
                          <span className="rounded-md bg-surface border border-line px-2 py-0.5">
                            有官網
                          </span>
                        )}
                        {camp.lt === undefined && (
                          <span className="rounded-md bg-surface border border-line px-2 py-0.5 text-fg-4">
                            無地圖座標
                          </span>
                        )}
                        {camp.ok && camp.est && (
                          <span className="rounded-md bg-surface border border-line px-2 py-0.5 truncate max-w-[230px]">
                            {formatEstLabel(camp.est)}
                          </span>
                        )}
                      </div>

                      {!camp.ok && camp.v && (
                        <p className="mt-2 text-[12px] text-[#9a4317] dark:text-[#f6b48a] line-clamp-1">
                          官方記載：{camp.v}
                        </p>
                      )}
                    </button>
                  );
                })}

                {filteredCamps.length > visibleCount && (
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                    className="w-full h-10 rounded-[12px] border border-line bg-bg text-[13.5px] font-[500] text-fg-2 hover:border-primary hover:text-primary cursor-pointer transition-colors"
                  >
                    顯示更多（尚有 {filteredCamps.length - visibleCount} 家）
                  </button>
                )}
              </>
            )}
          </div>
        </section>

        {/* MapLibre 向量地圖 */}
        <div
          className={`${
            mobileView === "list" ? "hidden md:block" : "block"
          } relative rounded-[18px] overflow-hidden border border-line bg-surface h-[560px] md:h-[640px] shadow-xs`}
        >
          <div ref={mapContainerRef} className="w-full h-full" />

          <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-2 rounded-full bg-bg/92 backdrop-blur-md border border-line px-3 py-1.5 text-[11.5px] text-fg-2 shadow-sm">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-[#15803d]" /> 符合法規 ({stats.legal})
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-[#dc2626]/75" /> 違反相關法規
            </span>
          </div>
        </div>
      </div>

      {/* 無閃爍共享元素轉場詳情視窗 */}
      {selectedCamp && modalPhase !== "closed" && (
        <div
          className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={selectedCamp.n}
        >
          <div
            ref={backdropRef}
            onClick={closeCamp}
            className="absolute inset-0 bg-black/45 backdrop-blur-[3px]"
          />

          <div
            ref={dialogRef}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full sm:max-w-[610px] max-h-[88vh] overflow-y-auto rounded-t-[22px] sm:rounded-[20px] bg-bg border border-line p-5 sm:p-6 shadow-2xl will-change-transform"
          >
            {/* 共享頭部 */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-[600]"
                    style={
                      selectedCamp.ok
                        ? { color: "#15803d", backgroundColor: "rgba(21,128,61,0.12)" }
                        : { color: "#b91c1c", backgroundColor: "rgba(185,28,28,0.12)" }
                    }
                  >
                    {selectedCamp.ok ? "符合相關法規露營場" : "違反相關法規露營場"}
                  </span>
                  <span className="font-mono text-[12px] text-fg-4">
                    {selectedCamp.c} {selectedCamp.d}
                    {selectedCamp.ind ? " · 原民區" : ""}
                  </span>
                </div>
                <h2 className="mt-2 text-[22px] sm:text-[24px] font-bold text-fg leading-snug">
                  {selectedCamp.n}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeCamp}
                aria-label="關閉視窗"
                className="shrink-0 w-9 h-9 rounded-full border border-line bg-surface text-fg-2 hover:text-fg text-[18px] leading-none cursor-pointer"
              >
                ×
              </button>
            </div>

            <div
              className={`trail-modal-body ${modalPhase === "open" ? "is-visible" : "is-hidden"}`}
            >
              {/* 官方查核結果橫幅（嚴格引用觀光署原文） */}
              {selectedCamp.ok ? (
                <div className="mt-4 rounded-[12px] border border-[#15803d]/35 bg-[#15803d]/10 p-3.5 text-[13.5px] leading-relaxed">
                  <p className="font-[600] text-[#15803d]">
                    觀光署開放資料列為「符合相關法規露營場」
                  </p>
                  {selectedCamp.est && (
                    <p className="mt-1 text-fg-2">
                      設置／權管註記：{formatEstLabel(selectedCamp.est)}
                    </p>
                  )}
                </div>
              ) : (
                <div className="mt-4 rounded-[12px] border border-[#dc2626]/40 bg-[#dc2626]/10 p-3.5 text-[13.5px] leading-relaxed">
                  <p className="font-[600] text-[#b91c1c]">
                    觀光署開放資料列為「違反相關法規露營場」
                  </p>
                  <p className="mt-1 text-fg">
                    官方記載事由：<strong>{selectedCamp.v || "未符合現行露營場設置法規"}</strong>
                  </p>
                  <p className="mt-1.5 text-[12.5px] text-fg-3">
                    部分業者可能正在進行輔導合法化或已於季報後取得登記證，訂位前建議請營主提供縣市政府最新核發之登記證明文件。
                  </p>
                </div>
              )}

              {/* 基本聯絡與地址欄位 */}
              <dl className="mt-4 space-y-2 text-[13.5px] border-t border-line pt-4">
                {selectedCamp.a && (
                  <div className="flex gap-3">
                    <dt className="w-20 shrink-0 text-fg-4">營地地址</dt>
                    <dd className="text-fg-2">{selectedCamp.a}</dd>
                  </div>
                )}
                {(selectedCamp.t || selectedCamp.m) && (
                  <div className="flex gap-3">
                    <dt className="w-20 shrink-0 text-fg-4">聯絡電話</dt>
                    <dd className="text-fg-2 flex flex-wrap gap-3">
                      {selectedCamp.t && (
                        <a
                          href={`tel:${selectedCamp.t.replace(/[^0-9+]/g, "")}`}
                          className="text-primary underline font-mono"
                        >
                          {selectedCamp.t}
                        </a>
                      )}
                      {selectedCamp.m && (
                        <a
                          href={`tel:${selectedCamp.m.replace(/[^0-9+]/g, "")}`}
                          className="text-primary underline font-mono"
                        >
                          {selectedCamp.m}
                        </a>
                      )}
                    </dd>
                  </div>
                )}
                {selectedCamp.w && (
                  <div className="flex gap-3">
                    <dt className="w-20 shrink-0 text-fg-4">官方網站</dt>
                    <dd className="min-w-0">
                      <a
                        href={selectedCamp.w}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary underline break-all"
                      >
                        {selectedCamp.w}
                      </a>
                    </dd>
                  </div>
                )}
              </dl>

              {/* 互動式「訂位前 4 項避雷自檢表」 */}
              <div className="mt-4 rounded-[12px] border border-line bg-surface p-4">
                <p className="font-mono text-[11px] uppercase tracking-[0.06em] text-primary">
                  PRE-BOOKING CHECKLIST · 訂位前避雷自檢
                </p>
                <ul className="mt-2.5 space-y-2 list-none p-0 m-0">
                  {BOOKING_CHECKLIST.map((item, idx) => (
                    <li key={idx}>
                      <label className="flex items-start gap-2.5 text-[13px] text-fg-2 cursor-pointer leading-relaxed">
                        <input
                          type="checkbox"
                          checked={checkedSteps[idx]}
                          onChange={() =>
                            setCheckedSteps((prev) =>
                              prev.map((v, i) => (i === idx ? !v : v)),
                            )
                          }
                          className="mt-1 accent-[var(--c-primary)] shrink-0"
                        />
                        <span className={checkedSteps[idx] ? "line-through text-fg-4" : ""}>
                          {item}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>

              {/* 行動與跨工具內連 */}
              <div className="mt-5 pt-4 border-t border-line flex flex-wrap gap-2.5">
                {selectedCamp.lt !== undefined && selectedCamp.lg !== undefined && (
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${selectedCamp.lt},${selectedCamp.lg}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center h-10 px-4 rounded-full bg-primary text-on-primary text-[13.5px] font-[500] no-underline hover:opacity-90 transition-opacity"
                  >
                    Google Maps 導航 &nearr;
                  </a>
                )}
                <a
                  href={`/trails/?county=${encodeURIComponent(selectedCamp.c)}`}
                  className="inline-flex items-center justify-center h-10 px-4 rounded-full border border-line bg-surface text-fg text-[13.5px] font-[500] no-underline hover:border-primary transition-colors"
                >
                  查{selectedCamp.c}自然步道 &rarr;
                </a>
                <a
                  href="/findtoilet/map/"
                  className="inline-flex items-center justify-center h-10 px-4 rounded-full border border-line bg-bg text-fg-2 text-[13.5px] font-[500] no-underline hover:border-primary hover:text-primary transition-colors"
                >
                  查附近免費公廁
                </a>
              </div>

              {/* 中立免責與官方來源聲明 */}
              <p className="mt-4 text-[11.5px] text-fg-4 leading-relaxed">
                資料完整轉載自交通部觀光署政府資料開放平臺（
                <a
                  href={dataset.datasetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline text-fg-3"
                >
                  資料集編號 {dataset.datasetId}
                </a>
                ，基準日 {dataset.dataDate}）。本工具僅提供公開資料檢索，不構成消費推薦或法律裁定；最新登記狀況請以各縣市政府核發之露營場登記證為準。
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
