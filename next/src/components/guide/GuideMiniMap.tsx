import React, { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import "maplibre-gl/dist/maplibre-gl.css";

maplibregl.setWorkerUrl(maplibreWorkerUrl);

export interface MiniMapPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
  subtitle?: string;
  badge?: string;
  badgeTone?: "emerald" | "blue" | "amber" | "red" | "neutral";
  countLabel?: string;
  tags?: string[];
  kind?: "anchor" | "spot";
  href?: string;
}

export interface MiniMapTab {
  id: string;
  label: string;
  lat: number;
  lng: number;
  zoom: number;
  note?: string;
  fullMapHref?: string;
}

export interface GuideMiniMapProps {
  title: string;
  subtitle?: string;
  badge?: string;
  datasetLabel?: string;
  fullMapHref: string;
  fullMapLabel?: string;
  tabs: MiniMapTab[];
  points: MiniMapPoint[];
}

const TONE_HEX: Record<NonNullable<MiniMapPoint["badgeTone"]>, string> = {
  emerald: "#15803d",
  blue: "#0062cc",
  amber: "#b45309",
  red: "#c81e1e",
  neutral: "#594236",
};

const TONE_BG: Record<NonNullable<MiniMapPoint["badgeTone"]>, string> = {
  emerald: "#dcfce7",
  blue: "#dbeafe",
  amber: "#fef3c7",
  red: "#fee2e2",
  neutral: "#efebe8",
};

export default function GuideMiniMap({
  title,
  subtitle,
  badge = "INTERACTIVE MAP · 實查互動地圖",
  datasetLabel,
  fullMapHref,
  fullMapLabel = "開啟全螢幕地圖",
  tabs,
  points,
}: GuideMiniMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);

  const [activeTabId, setActiveTabId] = useState(tabs[0]?.id ?? "main");
  const [selectedId, setSelectedId] = useState<string | null>(
    points.find((p) => p.kind === "anchor")?.id ?? points[0]?.id ?? null
  );
  const [mapReady, setMapReady] = useState(false);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );

  const selectedPoint = useMemo(
    () => points.find((p) => p.id === selectedId) ?? null,
    [points, selectedId]
  );

  const quickPicks = useMemo(() => {
    const anchors = points.filter((p) => p.kind === "anchor");
    const highlights = points
      .filter((p) => p.kind !== "anchor")
      .slice(0, Math.max(0, 8 - Math.min(anchors.length, 3)));
    return [...anchors.slice(0, 3), ...highlights];
  }, [points]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !activeTab) return;

    const map = new maplibregl.Map({
      container,
      style: "https://tiles.openfreemap.org/styles/bright",
      center: [activeTab.lng, activeTab.lat],
      zoom: activeTab.zoom,
      attributionControl: false,
      scrollZoom: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");

    map.on("load", () => {
      setMapReady(true);
    });

    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Render markers whenever mapReady or selectedId changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    points.forEach((pt) => {
      const isAnchor = pt.kind === "anchor";
      const isSelected = pt.id === selectedId;
      const tone = pt.badgeTone ?? (isAnchor ? "neutral" : "blue");
      const bgColor = isAnchor ? "var(--c-primary, #0062cc)" : TONE_HEX[tone];

      const el = document.createElement("button");
      el.type = "button";
      el.setAttribute("aria-label", pt.name);
      el.style.cursor = "pointer";
      el.style.border = isSelected ? "2.5px solid #ffffff" : "2px solid #ffffff";
      el.style.boxShadow = isSelected
        ? "0 6px 18px rgba(0,0,0,0.32)"
        : "0 2px 8px rgba(0,0,0,0.22)";
      el.style.transition = "transform 160ms ease, box-shadow 160ms ease";
      el.style.fontFamily = "system-ui, -apple-system, sans-serif";
      el.style.lineHeight = "1";
      el.style.display = "inline-flex";
      el.style.alignItems = "center";
      el.style.justifyContent = "center";
      el.style.zIndex = isAnchor ? "20" : isSelected ? "18" : "10";

      if (isAnchor) {
        el.style.padding = "5px 10px";
        el.style.borderRadius = "999px";
        el.style.background = bgColor;
        el.style.color = "#ffffff";
        el.style.fontSize = "12px";
        el.style.fontWeight = "700";
        el.style.whiteSpace = "nowrap";
        el.textContent = pt.name;
      } else if (pt.countLabel) {
        el.style.minWidth = isSelected ? "32px" : "26px";
        el.style.height = isSelected ? "32px" : "26px";
        el.style.padding = "0 6px";
        el.style.borderRadius = "999px";
        el.style.background = bgColor;
        el.style.color = "#ffffff";
        el.style.fontSize = "11px";
        el.style.fontWeight = "700";
        el.textContent = pt.countLabel;
      } else {
        const size = isSelected ? "18px" : "13px";
        el.style.width = size;
        el.style.height = size;
        el.style.borderRadius = "999px";
        el.style.background = bgColor;
      }

      if (isSelected) {
        el.style.transform = "scale(1.12)";
      }

      el.addEventListener("click", (e) => {
        e.stopPropagation();
        setSelectedId(pt.id);
        map.easeTo({
          center: [pt.lng, pt.lat],
          zoom: Math.max(map.getZoom(), isAnchor ? 14.2 : 14.8),
          duration: 450,
        });
      });

      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([pt.lng, pt.lat])
        .addTo(map);
      markersRef.current.push(marker);
    });
  }, [points, selectedId, mapReady]);

  const handleTabClick = (tab: MiniMapTab) => {
    setActiveTabId(tab.id);
    const map = mapRef.current;
    if (map) {
      map.flyTo({
        center: [tab.lng, tab.lat],
        zoom: tab.zoom,
        duration: 650,
        essential: true,
      });
    }
    // Select closest anchor to this tab if any
    let best: MiniMapPoint | null = null;
    let bestD = Infinity;
    for (const pt of points) {
      const d = Math.hypot(pt.lat - tab.lat, pt.lng - tab.lng);
      if (d < bestD) {
        bestD = d;
        best = pt;
      }
    }
    if (best) setSelectedId(best.id);
  };

  const handlePickPoint = (pt: MiniMapPoint) => {
    setSelectedId(pt.id);
    const map = mapRef.current;
    if (map) {
      map.flyTo({
        center: [pt.lng, pt.lat],
        zoom: Math.max(map.getZoom(), pt.kind === "anchor" ? 14.4 : 15),
        duration: 500,
        essential: true,
      });
    }
  };

  const currentFullHref = activeTab?.fullMapHref || fullMapHref;
  const gmapsUrl = selectedPoint
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${selectedPoint.lat},${selectedPoint.lng}`
      )}`
    : null;

  return (
    <section
      aria-label={title}
      className="not-prose my-7 rounded-[22px] border border-line bg-surface overflow-hidden shadow-[0_8px_28px_rgba(31,31,30,0.05)]"
    >
      {/* Top Bar */}
      <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-primary bg-primary-tint px-2.5 py-0.5 rounded-full">
              {badge}
            </span>
            {datasetLabel && (
              <span className="font-mono text-[11px] text-fg-4">{datasetLabel}</span>
            )}
          </div>
          <h2 className="mt-1.5 text-[18px] sm:text-[19px] font-bold text-fg leading-snug">
            {title}
          </h2>
          {subtitle && (
            <p className="mt-0.5 text-[13px] text-fg-3 leading-relaxed">{subtitle}</p>
          )}
        </div>
        <a
          href={currentFullHref}
          rel="nofollow"
          className="shrink-0 inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-full bg-primary text-on-primary text-[13px] font-[500] no-underline hover:opacity-90 transition-opacity"
        >
          <span>{fullMapLabel}</span>
          <span aria-hidden="true">↗</span>
        </a>
      </div>

      {/* Venue / Area Switch Tabs */}
      {tabs.length > 1 && (
        <div className="px-4 sm:px-5 py-2.5 bg-bg/70 border-b border-line flex items-center gap-2 overflow-x-auto">
          <span className="shrink-0 font-mono text-[11px] text-fg-4">切換區域：</span>
          {tabs.map((tab) => {
            const active = tab.id === activeTabId;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabClick(tab)}
                className={`shrink-0 px-3 py-1 rounded-full text-[12.5px] font-[500] cursor-pointer transition-colors border ${
                  active
                    ? "bg-primary text-on-primary border-transparent"
                    : "bg-surface text-fg-2 border-line hover:border-primary hover:text-primary"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Interactive Map Canvas */}
      <div className="relative h-[320px] sm:h-[380px] w-full bg-[#e9ece7]">
        <div ref={containerRef} className="w-full h-full" />

        {/* Subtle interaction hint */}
        <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-full bg-bg/90 backdrop-blur px-2.5 py-1 border border-line text-[11px] font-mono text-fg-3">
          點圖釘看詳情 · 雙指／按鈕縮放
        </div>

        {/* Floating Active Spot Card */}
        {selectedPoint && (
          <div className="absolute left-3 right-3 sm:right-auto sm:max-w-[360px] bottom-3 z-20 rounded-[16px] border border-line bg-bg/95 backdrop-blur-md p-3.5 shadow-[0_8px_24px_rgba(0,0,0,0.14)]">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedPoint.badge && (
                    <span
                      className="inline-block font-mono text-[10.5px] font-[600] px-2 py-0.5 rounded-full"
                      style={{
                        color: TONE_HEX[selectedPoint.badgeTone ?? "blue"],
                        background: TONE_BG[selectedPoint.badgeTone ?? "blue"],
                      }}
                    >
                      {selectedPoint.badge}
                    </span>
                  )}
                  {selectedPoint.countLabel && (
                    <span className="font-mono text-[11px] text-fg-3">
                      {selectedPoint.countLabel} 間
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[14.5px] font-bold text-fg leading-snug truncate">
                  {selectedPoint.name}
                </p>
                {selectedPoint.subtitle && (
                  <p className="mt-0.5 text-[12px] text-fg-3 leading-snug line-clamp-2">
                    {selectedPoint.subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="關閉據點資訊"
                className="shrink-0 w-6 h-6 rounded-full bg-surface text-fg-4 hover:text-fg text-[13px] flex items-center justify-center cursor-pointer border border-line"
              >
                ×
              </button>
            </div>

            {selectedPoint.tags && selectedPoint.tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1">
                {selectedPoint.tags.map((tag) => (
                  <span
                    key={tag}
                    className="text-[11px] px-2 py-0.5 rounded-full bg-surface border border-line text-fg-2"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}

            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              {gmapsUrl && (
                <a
                  href={gmapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 h-7 px-3 rounded-full bg-primary text-on-primary text-[12px] font-[500] no-underline hover:opacity-90"
                >
                  Google 地圖導航 ↗
                </a>
              )}
              {selectedPoint.href && (
                <a
                  href={selectedPoint.href}
                  className="inline-flex items-center gap-1 h-7 px-3 rounded-full border border-line-strong bg-surface text-fg text-[12px] font-[500] no-underline hover:border-primary"
                >
                  看專篇攻略 →
                </a>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Quick-Pick Highlight Bar */}
      {quickPicks.length > 0 && (
        <div className="px-4 sm:px-5 py-3 bg-surface border-t border-line">
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            <span className="shrink-0 font-mono text-[11px] text-fg-4">重點據點：</span>
            {quickPicks.map((pt) => {
              const active = pt.id === selectedId;
              return (
                <button
                  key={pt.id}
                  type="button"
                  onClick={() => handlePickPoint(pt)}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] cursor-pointer transition-colors border ${
                    active
                      ? "bg-primary-tint border-primary text-primary font-[600]"
                      : "bg-bg border-line text-fg-2 hover:border-primary"
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      background:
                        pt.kind === "anchor"
                          ? "var(--c-primary, #0062cc)"
                          : TONE_HEX[pt.badgeTone ?? "blue"],
                    }}
                  />
                  <span className="max-w-[160px] truncate">{pt.name}</span>
                  {pt.countLabel && (
                    <span className="font-mono text-[10.5px] opacity-75">
                      {pt.countLabel}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {activeTab?.note && (
            <p className="mt-2 text-[12.5px] text-fg-3 leading-relaxed">
              <strong className="text-fg">實戰小抄：</strong>
              {activeTab.note}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
