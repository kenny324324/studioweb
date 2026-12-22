import rawDataset from "../data/trails.json";

export type TrailStatus = "open" | "partial" | "notice" | "closed";

export interface TrailNotice {
  typ: string;
  status: TrailStatus;
  title: string;
  content: string;
  scope: string;
  date: string;
  closedDate: string;
  openDate: string;
  dep: string;
}

export interface TrailEntrance {
  lt: number;
  lg: number;
  h: number | null;
  memo: string;
}

export interface TrailItem {
  id: string;
  name: string;
  county: string;
  position: string;
  mainSys: string;
  admin: string;
  phone: string;
  lt: number;
  lg: number;
  diff: number;
  lengthKm: number | null;
  lengthText: string;
  altHigh: number | null;
  altLow: number | null;
  tour: string;
  tourBucket: "半天" | "一日" | "多日" | string;
  pave: string;
  bestSeason: string;
  special: string;
  permit: string;
  car: boolean;
  mBus: boolean;
  lBus: boolean;
  url: string;
  guide: string;
  status: TrailStatus;
  notices: TrailNotice[];
  entrances: TrailEntrance[];
}

export interface TrailDataset {
  updatedAt: string;
  authority: string;
  stats: {
    total: number;
    byStatus: Record<string, number>;
    byDifficulty: Record<string, number>;
    byCounty: Record<string, number>;
  };
  trails: TrailItem[];
}

export const trailDataset = rawDataset as TrailDataset;

export const STATUS_META: Record<
  TrailStatus,
  { label: string; short: string; color: string; bg: string }
> = {
  open: {
    label: "全線開放",
    short: "開放",
    color: "#1f7a53",
    bg: "rgba(31, 122, 83, 0.12)",
  },
  partial: {
    label: "部分封閉",
    short: "部分封閉",
    color: "#b45309",
    bg: "rgba(180, 83, 9, 0.12)",
  },
  notice: {
    label: "施工／注意",
    short: "注意",
    color: "#9a5b00",
    bg: "rgba(217, 119, 6, 0.14)",
  },
  closed: {
    label: "暫停開放",
    short: "封閉",
    color: "#b91c1c",
    bg: "rgba(185, 28, 28, 0.12)",
  },
};

export const DIFF_LABELS: Record<number, { label: string; desc: string }> = {
  1: { label: "1 級 · 新手親子", desc: "坡度平緩、多木棧道或完善土石路，適合入門與親子同遊" },
  2: { label: "2 級 · 大眾健行", desc: "具中度坡度或階梯，需基本體力與防滑健行鞋" },
  3: { label: "3 級 · 中階山徑", desc: "落差較大、原始山徑為主，建議攜帶登山杖與離線地圖" },
  4: { label: "4 級 · 進階縱走", desc: "長距離或高海拔地形，需具備山野經驗與完整裝備" },
  5: { label: "5 級 · 高難度挑戰", desc: "艱難地形或長程越嶺，需充分規劃與專業登山準備" },
};

export function formatUpdatedDate(iso: string): string {
  try {
    const d = new Date(iso);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}/${m}/${day}`;
  } catch {
    return iso.slice(0, 10);
  }
}
