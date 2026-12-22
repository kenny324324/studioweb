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
  DIFF_LABELS,
  STATUS_META,
  formatUpdatedDate,
  trailDataset,
  type TrailItem,
  type TrailStatus,
} from "../../lib/trails";
import "./trail-explorer.css";

maplibregl.setWorkerUrl(maplibreWorkerUrl);

const TAIWAN_CENTER: [number, number] = [120.96, 23.68];
const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/bright";

type StatusFilter = "all" | "open" | "alert" | "closed";
type DiffFilter = "all" | "1" | "2" | "3plus";
type TourFilter = "all" | "半天" | "一日" | "多日";
type ModalPhase = "closed" | "opening" | "open" | "closing";

interface SourceRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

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

function statusDotColor(status: TrailStatus): string {
  switch (status) {
    case "open":
      return "#1f7a53";
    case "partial":
    case "notice":
      return "#d97706";
    case "closed":
      return "#dc2626";
  }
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

export default function TrailExplorer() {
  const dataset = trailDataset;
  const [query, setQuery] = useState("");
  const [county, setCounty] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [diffFilter, setDiffFilter] = useState<DiffFilter>("all");
  const [tourFilter, setTourFilter] = useState<TourFilter>("all");
  const [carOnly, setCarOnly] = useState(false);
  const [mobileView, setMobileView] = useState<"map" | "list">("list");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [modalPhase, setModalPhase] = useState<ModalPhase>("closed");
  const [sourceCardRevealed, setSourceCardRevealed] = useState(false);
  const [originRect, setOriginRect] = useState<SourceRect | null>(null);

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

  const openTrail = useCallback(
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

      setSourceCardRevealed(false);
      setSelectedId(id);
      setModalPhase("opening");
    },
    [clearCloseTimers],
  );

  const closeTrail = useCallback(() => {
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

    // 嘗試找回原卡片當前螢幕位置，做到無閃爍飛回原卡片的共享元素轉場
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

      // 階段 1（0~210ms）：保持 Modal 外框實心不透明縮回原卡片座標，避免出現空白洞
      dialog.style.transformOrigin = "center center";
      dialog.style.transition =
        "transform 250ms cubic-bezier(0.32, 0.72, 0, 1), border-radius 250ms ease, box-shadow 220ms ease";
      dialog.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
      dialog.style.borderRadius = "14px";
      dialog.style.boxShadow = "none";

      // 階段 2（185ms）：在實心縮小的外框正後方「瞬間顯現原卡片」，再讓外框於最後 75ms 無縫溶解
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

  // 初始化讀取 URL query 參數（例如 /trails/?county=宜蘭縣&status=closed）
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const q = params.get("q");
      const c = params.get("county");
      const s = params.get("status");
      const d = params.get("diff");
      const t = params.get("trail");
      if (q) setQuery(q);
      if (c) setCounty(c);
      if (s === "open" || s === "alert" || s === "closed") setStatusFilter(s);
      if (d === "1" || d === "2" || d === "3plus") setDiffFilter(d);
      if (t) {
        setSelectedId(t);
        setModalPhase("opening");
      }
    } catch {
      // ignore invalid URL params
    }
  }, []);

  // FLIP 共享元素開啟轉場（卡片平滑變形成詳情視窗；無原卡片時採彈簧浮出動畫）
  useLayoutEffect(() => {
    if (modalPhase !== "opening" || !selectedId) return;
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
      dialog.style.opacity = "0.72";
      dialog.style.borderRadius = "14px";
    } else {
      dialog.style.transform = "translate3d(0, 22px, 0) scale(0.94)";
      dialog.style.opacity = "0";
    }

    // 強制瀏覽器套用初始幾何狀態
    dialog.getBoundingClientRect();

    const rafId = window.requestAnimationFrame(() => {
      if (backdrop) {
        backdrop.style.transition = "opacity 280ms cubic-bezier(0.22, 1, 0.36, 1)";
        backdrop.style.opacity = "1";
      }
      dialog.style.transition =
        "transform 360ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease, border-radius 340ms ease";
      dialog.style.transform = "translate3d(0, 0, 0) scale(1, 1)";
      dialog.style.opacity = "1";
      dialog.style.borderRadius = "";
      setModalPhase("open");
    });

    return () => window.cancelAnimationFrame(rafId);
  }, [modalPhase, selectedId, originRect]);

  // Escape 鍵關閉＋開啟時鎖定背景滾動
  useEffect(() => {
    if (!selectedId) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeTrail();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [selectedId, closeTrail]);

  const counties = useMemo(() => {
    return Object.entries(dataset.stats.byCounty).sort((a, b) => b[1] - a[1]);
  }, [dataset.stats.byCounty]);

  const counts = useMemo(() => {
    const byStatus = dataset.stats.byStatus;
    const open = byStatus.open ?? 0;
    const alert = (byStatus.partial ?? 0) + (byStatus.notice ?? 0);
    const closed = byStatus.closed ?? 0;
    return { total: dataset.stats.total, open, alert, closed };
  }, [dataset.stats]);

  const filteredTrails = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = dataset.trails.filter((t) => {
      if (county !== "all" && t.county !== county) return false;
      if (statusFilter === "open" && t.status !== "open") return false;
      if (statusFilter === "alert" && t.status !== "partial" && t.status !== "notice") return false;
      if (statusFilter === "closed" && t.status !== "closed") return false;
      if (diffFilter === "1" && t.diff !== 1) return false;
      if (diffFilter === "2" && t.diff !== 2) return false;
      if (diffFilter === "3plus" && t.diff < 3) return false;
      if (tourFilter !== "all" && t.tourBucket !== tourFilter) return false;
      if (carOnly && !t.car) return false;
      if (q) {
        const hay = `${t.name} ${t.county} ${t.position} ${t.mainSys} ${t.special} ${t.pave}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (userLoc) {
      return [...list].sort(
        (a, b) =>
          haversineKm(userLoc.lat, userLoc.lng, a.lt, a.lg) -
          haversineKm(userLoc.lat, userLoc.lng, b.lt, b.lg),
      );
    }

    const order: Record<TrailStatus, number> = { open: 0, notice: 1, partial: 2, closed: 3 };
    return [...list].sort((a, b) => {
      if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
      if (a.diff !== b.diff) return a.diff - b.diff;
      return (a.lengthKm ?? 99) - (b.lengthKm ?? 99);
    });
  }, [dataset.trails, query, county, statusFilter, diffFilter, tourFilter, carOnly, userLoc]);

  const selectedTrail = useMemo<TrailItem | null>(() => {
    if (!selectedId) return null;
    return dataset.trails.find((t) => t.id === selectedId) ?? null;
  }, [dataset.trails, selectedId]);

  const geojson = useMemo(() => {
    return {
      type: "FeatureCollection" as const,
      features: filteredTrails.map((t) => ({
        type: "Feature" as const,
        geometry: {
          type: "Point" as const,
          coordinates: [t.lg, t.lt],
        },
        properties: {
          id: t.id,
          name: t.name,
          status: t.status,
          color: statusDotColor(t.status),
          diff: t.diff,
          selected: t.id === selectedId ? 1 : 0,
        },
      })),
    };
  }, [filteredTrails, selectedId]);

  // 初始化 MapLibre GL 向量地圖
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: MAP_STYLE_URL,
      center: TAIWAN_CENTER,
      zoom: 6.8,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");

    map.on("load", () => {
      mapReadyRef.current = true;

      map.addSource("trails", {
        type: "geojson",
        data: geojson,
      });

      map.addLayer({
        id: "trails-selected-halo",
        type: "circle",
        source: "trails",
        filter: ["==", ["get", "selected"], 1],
        paint: {
          "circle-radius": 15,
          "circle-color": ["get", "color"],
          "circle-opacity": 0.25,
        },
      });

      map.addLayer({
        id: "trails-points",
        type: "circle",
        source: "trails",
        paint: {
          "circle-radius": ["case", ["==", ["get", "selected"], 1], 9, 6.5],
          "circle-color": ["get", "color"],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      });

      map.addLayer({
        id: "trails-labels",
        type: "symbol",
        source: "trails",
        minzoom: 9.2,
        layout: {
          "text-field": ["get", "name"],
          "text-size": 12,
          "text-offset": [0, 1.35],
          "text-anchor": "top",
          "text-optional": true,
        },
        paint: {
          "text-color": "#1f1f1e",
          "text-halo-color": "#ffffff",
          "text-halo-width": 1.6,
        },
      });

      map.on("click", "trails-points", (e) => {
        const feat = e.features?.[0];
        const tid = feat?.properties?.id;
        if (typeof tid === "string") {
          openTrail(tid, null);
        }
      });

      map.on("mouseenter", "trails-points", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "trails-points", () => {
        map.getCanvas().style.cursor = "";
      });
    });

    mapRef.current = map;

    return () => {
      mapReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, [openTrail]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    const src = map.getSource("trails") as maplibregl.GeoJSONSource | undefined;
    if (src) {
      src.setData(geojson);
    }
  }, [geojson]);

  useEffect(() => {
    const map = mapRef.current;
    if (map) {
      setTimeout(() => map.resize(), 60);
    }
  }, [mobileView]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedTrail) return;
    map.flyTo({
      center: [selectedTrail.lg, selectedTrail.lt],
      zoom: Math.max(map.getZoom(), 11.8),
      duration: 650,
    });
  }, [selectedTrail]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current || selectedTrail) return;
    if (county === "all" && !query.trim()) {
      map.flyTo({ center: TAIWAN_CENTER, zoom: 6.8, duration: 500 });
      return;
    }
    if (filteredTrails.length === 1) {
      map.flyTo({ center: [filteredTrails[0].lg, filteredTrails[0].lt], zoom: 11.5, duration: 500 });
    } else if (filteredTrails.length > 1) {
      const bounds = new maplibregl.LngLatBounds();
      filteredTrails.forEach((t) => bounds.extend([t.lg, t.lt]));
      map.fitBounds(bounds, { padding: 48, maxZoom: 11.5, duration: 500 });
    }
  }, [county, statusFilter, diffFilter, tourFilter, carOnly]);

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
        mapRef.current?.flyTo({ center: [next.lng, next.lat], zoom: 9.8, duration: 650 });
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
    setStatusFilter("all");
    setDiffFilter("all");
    setTourFilter("all");
    setCarOnly(false);
    setSelectedId(null);
    setModalPhase("closed");
  };

  const hasActiveFilters =
    query.trim() !== "" ||
    county !== "all" ||
    statusFilter !== "all" ||
    diffFilter !== "all" ||
    tourFilter !== "all" ||
    carOnly;

  const selectedDist =
    selectedTrail && userLoc
      ? haversineKm(userLoc.lat, userLoc.lng, selectedTrail.lt, selectedTrail.lg)
      : null;

  return (
    <div className="w-full">
      {/* 即時路況總覽條 */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
        <button
          type="button"
          onClick={() => setStatusFilter("all")}
          className={`text-left rounded-[14px] border p-3.5 transition-all cursor-pointer ${
            statusFilter === "all"
              ? "border-primary bg-primary-tint/70 shadow-xs"
              : "border-line bg-surface hover:border-line-strong"
          }`}
        >
          <p className="font-mono text-[11px] text-fg-4">全台官方步道</p>
          <p className="mt-1 text-[24px] font-bold leading-none text-fg">{counts.total}</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === "open" ? "all" : "open")}
          className={`text-left rounded-[14px] border p-3.5 transition-all cursor-pointer ${
            statusFilter === "open"
              ? "border-[#1f7a53] bg-[#1f7a53]/10 shadow-xs"
              : "border-line bg-surface hover:border-line-strong"
          }`}
        >
          <p className="font-mono text-[11px] text-[#1f7a53]">● 全線正常開放</p>
          <p className="mt-1 text-[24px] font-bold leading-none text-fg">{counts.open}</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === "alert" ? "all" : "alert")}
          className={`text-left rounded-[14px] border p-3.5 transition-all cursor-pointer ${
            statusFilter === "alert"
              ? "border-[#d97706] bg-[#d97706]/10 shadow-xs"
              : "border-line bg-surface hover:border-line-strong"
          }`}
        >
          <p className="font-mono text-[11px] text-[#b45309]">● 部分封閉／注意</p>
          <p className="mt-1 text-[24px] font-bold leading-none text-fg">{counts.alert}</p>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === "closed" ? "all" : "closed")}
          className={`text-left rounded-[14px] border p-3.5 transition-all cursor-pointer ${
            statusFilter === "closed"
              ? "border-[#dc2626] bg-[#dc2626]/10 shadow-xs"
              : "border-line bg-surface hover:border-line-strong"
          }`}
        >
          <p className="font-mono text-[11px] text-[#b91c1c]">● 暫停開放</p>
          <p className="mt-1 text-[24px] font-bold leading-none text-fg">{counts.closed}</p>
        </button>
      </div>

      {/* 搜尋與多維度篩選列 */}
      <div className="surface-card p-4 mb-4">
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="relative flex-1">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜尋步道名、區域或關鍵字（例：太平山、見晴、谷關、瀑布）..."
              aria-label="搜尋台灣自然步道"
              className="w-full h-11 rounded-[10px] border border-line bg-bg px-3.5 text-[14.5px] text-fg placeholder:text-fg-4 focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex gap-2">
            <select
              value={county}
              onChange={(e) => setCounty(e.target.value)}
              aria-label="選擇縣市"
              className="h-11 rounded-[10px] border border-line bg-bg px-3 text-[14px] text-fg focus:outline-none focus:border-primary min-w-[132px]"
            >
              <option value="all">全部縣市 ({counts.total})</option>
              {counties.map(([name, cnt]) => (
                <option key={name} value={name}>
                  {name} ({cnt})
                </option>
              ))}
            </select>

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
              ["all", "全部難度"],
              ["1", "1 級新手親子"],
              ["2", "2 級大眾"],
              ["3plus", "3+ 級進階"],
            ] as [DiffFilter, string][]
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setDiffFilter(val)}
              className={`h-8 px-3 rounded-full text-[12.5px] font-[500] border cursor-pointer transition-colors ${
                diffFilter === val
                  ? "border-primary bg-primary text-on-primary"
                  : "border-line bg-bg text-fg-2 hover:border-line-strong"
              }`}
            >
              {label}
            </button>
          ))}

          <span className="mx-1 h-4 w-[1px] bg-line hidden sm:inline-block" aria-hidden="true" />

          {(["all", "半天", "一日", "多日"] as TourFilter[]).map((val) => (
            <button
              key={val}
              type="button"
              onClick={() => setTourFilter(val)}
              className={`h-8 px-3 rounded-full text-[12.5px] font-[500] border cursor-pointer transition-colors ${
                tourFilter === val
                  ? "border-fg bg-fg text-bg"
                  : "border-line bg-bg text-fg-2 hover:border-line-strong"
              }`}
            >
              {val === "all" ? "不限時間" : val}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setCarOnly((v) => !v)}
            className={`h-8 px-3 rounded-full text-[12.5px] font-[500] border cursor-pointer transition-colors ${
              carOnly
                ? "border-primary bg-primary-tint text-primary"
                : "border-line bg-bg text-fg-2 hover:border-line-strong"
            }`}
          >
            小客車可達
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

        {/* 手機版 地圖／清單 切換列 */}
        <div className="mt-3 pt-3 border-t border-line flex md:hidden items-center justify-between gap-2">
          <p className="text-[13px] text-fg-3">
            符合 <strong className="text-fg">{filteredTrails.length}</strong> 條 ·{" "}
            <span className="font-mono">{formatUpdatedDate(dataset.updatedAt)}</span>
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

      {/* 主操作區：左側卡片容器包覆清單 ＋ 右側 MapLibre 向量地圖 */}
      <div className="grid grid-cols-1 md:grid-cols-[430px_1fr] gap-4 items-start">
        {/* 外層卡片容器（收斂清單邊界、隱藏裸露捲軸斷裂感） */}
        <section
          aria-label="自然步道查詢結果清單"
          className={`${
            mobileView === "map" ? "hidden md:flex" : "flex"
          } flex-col rounded-[18px] border border-line bg-surface overflow-hidden h-[580px] md:h-[640px] shadow-xs`}
        >
          {/* 清單卡片頂部摘要欄 */}
          <div className="shrink-0 px-4 py-3 border-b border-line bg-surface flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[13.5px] font-[600] text-fg">
                步道清單
              </span>
              <span className="font-mono text-[12px] text-primary bg-primary-tint px-2 py-0.5 rounded-full">
                {filteredTrails.length} 條
              </span>
            </div>
            <span className="font-mono text-[11.5px] text-fg-4 truncate">
              {userLoc ? "依 GPS 距離由近到遠" : `開放優先 · ${formatUpdatedDate(dataset.updatedAt)}`}
            </span>
          </div>

          {/* 內層滾動列表 */}
          <div className="trail-list-scroll flex-1 overflow-y-auto p-3 space-y-2.5">
            {filteredTrails.length === 0 ? (
              <div className="rounded-[14px] border border-dashed border-line-strong bg-bg p-8 text-center my-4">
                <p className="text-[15px] font-[500] text-fg">找不到符合條件的自然步道</p>
                <p className="mt-1 text-[13.5px] text-fg-3">試著放寬難度或改選全部縣市。</p>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-4 h-9 px-4 rounded-full bg-primary text-on-primary text-[13px] font-[500] border-0 cursor-pointer"
                >
                  顯示全部 {counts.total} 條步道
                </button>
              </div>
            ) : (
              filteredTrails.map((trail) => {
                const st = STATUS_META[trail.status];
                const active = trail.id === selectedId;
                const isMorphedOut = active && modalPhase !== "closed" && !sourceCardRevealed;
                const isInstantReveal = active && sourceCardRevealed;
                const dist = userLoc
                  ? haversineKm(userLoc.lat, userLoc.lng, trail.lt, trail.lg)
                  : null;
                const topNotice = trail.notices[0];
                return (
                  <button
                    key={trail.id}
                    ref={(el) => {
                      cardRefs.current[trail.id] = el;
                    }}
                    type="button"
                    onClick={(e) => openTrail(trail.id, e.currentTarget)}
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
                        <h3 className="text-[16px] font-bold text-fg leading-snug truncate">
                          {trail.name}
                        </h3>
                        <p className="mt-0.5 text-[12.5px] text-fg-3">
                          {trail.position || trail.county}
                          {dist !== null && (
                            <span className="ml-2 font-mono text-primary">
                              距 {dist < 10 ? dist.toFixed(1) : Math.round(dist)} km
                            </span>
                          )}
                        </p>
                      </div>
                      <span
                        className="shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-[600]"
                        style={{ color: st.color, backgroundColor: st.bg }}
                      >
                        {st.short}
                      </span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-1.5 text-[12px] text-fg-2">
                      <span className="rounded-md bg-surface border border-line px-2 py-0.5">
                        難度 {trail.diff} 級
                      </span>
                      {trail.lengthKm !== null && (
                        <span className="rounded-md bg-surface border border-line px-2 py-0.5 font-mono">
                          {trail.lengthKm} km
                        </span>
                      )}
                      <span className="rounded-md bg-surface border border-line px-2 py-0.5">
                        {trail.tourBucket}
                      </span>
                      {trail.altHigh !== null && (
                        <span className="rounded-md bg-surface border border-line px-2 py-0.5 font-mono">
                          {trail.altLow !== null ? `${trail.altLow}–` : ""}
                          {trail.altHigh}m
                        </span>
                      )}
                      {trail.car && (
                        <span className="rounded-md bg-surface border border-line px-2 py-0.5">
                          可開車
                        </span>
                      )}
                    </div>

                    {topNotice && trail.status !== "open" && (
                      <p className="mt-2.5 text-[12.5px] leading-relaxed text-[#9a4317] dark:text-[#f6b48a] line-clamp-2">
                        {topNotice.title}
                        {topNotice.openDate ? `（預計 ${topNotice.openDate} 開放）` : ""}
                      </p>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* 地圖容器 */}
        <div
          className={`${
            mobileView === "list" ? "hidden md:block" : "block"
          } relative rounded-[18px] overflow-hidden border border-line bg-surface h-[560px] md:h-[640px] shadow-xs`}
        >
          <div ref={mapContainerRef} className="w-full h-full" />

          {/* 地圖左上角圖例 */}
          <div className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-1.5 rounded-full bg-bg/92 backdrop-blur-md border border-line px-3 py-1.5 text-[11.5px] text-fg-2 shadow-sm">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-[#1f7a53]" /> 開放
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-[#d97706]" /> 部分封閉/注意
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-[#dc2626]" /> 暫停開放
            </span>
          </div>
        </div>
      </div>

      {/* 共享元素轉場詳情 Modal */}
      {selectedTrail && modalPhase !== "closed" && (
        <div
          className="fixed inset-0 z-[1200] flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={selectedTrail.name}
        >
          {/* 背景遮罩 */}
          <div
            ref={backdropRef}
            onClick={closeTrail}
            className="absolute inset-0 bg-black/45 backdrop-blur-[3px]"
          />

          {/* 展開的卡片主體（FLIP 共享元素容器） */}
          <div
            ref={dialogRef}
            onClick={(e) => e.stopPropagation()}
            className="trail-modal-surface relative z-10 w-full sm:max-w-[610px] max-h-[88vh] overflow-y-auto rounded-t-[22px] sm:rounded-[20px] bg-bg border border-line p-5 sm:p-6 shadow-2xl will-change-transform"
          >
            {/* 共享頭部區（結構對齊原卡片，放大銜接最自然） */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-[600]"
                    style={{
                      color: STATUS_META[selectedTrail.status].color,
                      backgroundColor: STATUS_META[selectedTrail.status].bg,
                    }}
                  >
                    {STATUS_META[selectedTrail.status].label}
                  </span>
                  <span className="font-mono text-[12px] text-fg-4">
                    ID {selectedTrail.id} · {selectedTrail.position}
                    {selectedDist !== null
                      ? ` · 距 ${selectedDist < 10 ? selectedDist.toFixed(1) : Math.round(selectedDist)} km`
                      : ""}
                  </span>
                </div>
                <h2 className="mt-2 text-[22px] sm:text-[24px] font-bold text-fg leading-snug">
                  {selectedTrail.name}
                </h2>
                {selectedTrail.mainSys && (
                  <p className="mt-0.5 text-[13px] text-fg-3">{selectedTrail.mainSys}</p>
                )}
              </div>
              <button
                type="button"
                onClick={closeTrail}
                aria-label="關閉視窗"
                className="shrink-0 w-9 h-9 rounded-full border border-line bg-surface text-fg-2 hover:text-fg text-[18px] leading-none cursor-pointer transition-colors"
              >
                ×
              </button>
            </div>

            {/* 詳情展開內容（隨轉場柔和淡入，收合時提前淡出不卡頓） */}
            <div
              className={`trail-modal-body ${
                modalPhase === "open" ? "is-visible" : "is-hidden"
              }`}
            >
              {/* 今日路況公告警示卡片 */}
              {selectedTrail.notices.length > 0 ? (
                <div className="mt-4 space-y-2.5">
                  {selectedTrail.notices.map((n, idx) => (
                    <div
                      key={idx}
                      className="rounded-[12px] border p-3.5"
                      style={{
                        borderColor: STATUS_META[n.status].color,
                        backgroundColor: STATUS_META[n.status].bg,
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] font-[600]">
                        <span style={{ color: STATUS_META[n.status].color }}>
                          官方路況：{n.typ}
                          {n.scope ? `（${n.scope}）` : ""}
                        </span>
                        {n.date && <span className="font-mono text-fg-3">公告 {n.date}</span>}
                      </div>
                      <p className="mt-1.5 text-[14px] font-[500] text-fg leading-relaxed">
                        {n.title}
                      </p>
                      {n.content && (
                        <p className="mt-1 text-[13px] text-fg-2 leading-relaxed">{n.content}</p>
                      )}
                      {(n.closedDate || n.openDate) && (
                        <p className="mt-2 font-mono text-[12px] text-fg-3">
                          {n.closedDate ? `管制起日：${n.closedDate}` : ""}
                          {n.closedDate && n.openDate ? " · " : ""}
                          {n.openDate ? `預計開放：${n.openDate}` : ""}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="mt-4 rounded-[12px] border border-[#1f7a53]/30 bg-[#1f7a53]/8 px-3.5 py-2.5 text-[13.5px] text-[#1f7a53]">
                  林業保育署目前無封閉或施工警示，步道正常開放中（山區天氣多變，出發前仍建議留意氣象預報）。
                </div>
              )}

              {/* 4 格核心指標 */}
              <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-[12px] bg-surface border border-line p-3">
                  <p className="text-[11.5px] text-fg-4">步道長度</p>
                  <p className="mt-1 text-[16px] font-bold text-fg font-mono">
                    {selectedTrail.lengthKm !== null ? `${selectedTrail.lengthKm} km` : "—"}
                  </p>
                </div>
                <div className="rounded-[12px] bg-surface border border-line p-3">
                  <p className="text-[11.5px] text-fg-4">海拔範圍</p>
                  <p className="mt-1 text-[15px] font-bold text-fg font-mono">
                    {selectedTrail.altLow !== null && selectedTrail.altHigh !== null
                      ? `${selectedTrail.altLow}–${selectedTrail.altHigh}m`
                      : selectedTrail.altHigh !== null
                        ? `${selectedTrail.altHigh}m`
                        : "—"}
                  </p>
                </div>
                <div className="rounded-[12px] bg-surface border border-line p-3">
                  <p className="text-[11.5px] text-fg-4">官方難度</p>
                  <p className="mt-1 text-[15px] font-bold text-fg">
                    {selectedTrail.diff} 級 / 5
                  </p>
                </div>
                <div className="rounded-[12px] bg-surface border border-line p-3">
                  <p className="text-[11.5px] text-fg-4">建議行程</p>
                  <p className="mt-1 text-[15px] font-bold text-fg">{selectedTrail.tourBucket}</p>
                </div>
              </div>

              {/* 詳細屬性清單 */}
              <dl className="mt-4 space-y-2 text-[13.5px] border-t border-line pt-4">
                <div className="flex gap-3">
                  <dt className="w-20 shrink-0 text-fg-4">難度說明</dt>
                  <dd className="text-fg-2">
                    {DIFF_LABELS[selectedTrail.diff]?.label} — {DIFF_LABELS[selectedTrail.diff]?.desc}
                  </dd>
                </div>
                {selectedTrail.pave && (
                  <div className="flex gap-3">
                    <dt className="w-20 shrink-0 text-fg-4">路面材質</dt>
                    <dd className="text-fg-2">{selectedTrail.pave}</dd>
                  </div>
                )}
                {selectedTrail.bestSeason && (
                  <div className="flex gap-3">
                    <dt className="w-20 shrink-0 text-fg-4">最佳季節</dt>
                    <dd className="text-fg-2">{selectedTrail.bestSeason}</dd>
                  </div>
                )}
                <div className="flex gap-3">
                  <dt className="w-20 shrink-0 text-fg-4">交通可達</dt>
                  <dd className="text-fg-2">
                    {[
                      selectedTrail.car ? "小客車" : null,
                      selectedTrail.mBus ? "中巴" : null,
                      selectedTrail.lBus ? "大巴" : null,
                    ]
                      .filter(Boolean)
                      .join("、") || "需接駁或步行前往"}
                    {selectedTrail.permit && selectedTrail.permit !== "無"
                      ? ` · 入山管制：${selectedTrail.permit}`
                      : " · 免入山證"}
                  </dd>
                </div>
                {(selectedTrail.admin || selectedTrail.phone) && (
                  <div className="flex gap-3">
                    <dt className="w-20 shrink-0 text-fg-4">管理單位</dt>
                    <dd className="text-fg-2">
                      {selectedTrail.admin}
                      {selectedTrail.phone && (
                        <>
                          {" · "}
                          <a
                            href={`tel:${selectedTrail.phone.replace(/[^0-9+]/g, "")}`}
                            className="text-primary underline"
                          >
                            {selectedTrail.phone}
                          </a>
                        </>
                      )}
                    </dd>
                  </div>
                )}
              </dl>

              {selectedTrail.guide && (
                <p className="mt-4 pt-4 border-t border-line text-[14px] leading-[1.75] text-fg-2">
                  {selectedTrail.guide}
                </p>
              )}

              {/* 行動按鈕 */}
              <div className="mt-5 pt-4 border-t border-line flex flex-wrap gap-2.5">
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${selectedTrail.lt},${selectedTrail.lg}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center h-10 px-4 rounded-full bg-primary text-on-primary text-[13.5px] font-[500] no-underline hover:opacity-90 transition-opacity"
                >
                  Google Maps 導航至步道口 &nearr;
                </a>
                <a
                  href={selectedTrail.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center h-10 px-4 rounded-full border border-line bg-surface text-fg text-[13.5px] font-[500] no-underline hover:border-primary transition-colors"
                >
                  林業保育署官方頁 &nearr;
                </a>
                <a
                  href="/findtoilet/map/"
                  className="inline-flex items-center justify-center h-10 px-4 rounded-full border border-line bg-bg text-fg-2 text-[13.5px] font-[500] no-underline hover:border-primary hover:text-primary transition-colors"
                >
                  查附近免費公廁 &rarr;
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
