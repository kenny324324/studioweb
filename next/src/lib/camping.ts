import rawDataset from "../data/camping.json";

export interface CampsiteItem {
  id: string;
  /** 露營場名稱 */
  n: string;
  /** 縣市別 */
  c: string;
  /** 鄉鎮市區 */
  d: string;
  /** 是否符合相關法規 */
  ok: boolean;
  /** 是否位於原民區 */
  ind: boolean;
  /** 緯度（約 96% 具備） */
  lt?: number;
  /** 經度 */
  lg?: number;
  /** 地址 */
  a?: string;
  /** 市話 */
  t?: string;
  /** 手機 */
  m?: string;
  /** 官方網站 */
  w?: string;
  /** 官方記載之違反相關法規原因 */
  v?: string;
  /** 露營場設置時間／主管機關註記 */
  est?: string;
  /** 營業狀態（非「營業中」時記載） */
  op?: string;
}

export interface CountyCampingStat {
  county: string;
  total: number;
  legal: number;
  illegal: number;
  legalRate: number;
}

export interface CampingDataset {
  updatedAt: string;
  dataDate: string;
  datasetId: string;
  datasetUrl: string;
  authority: string;
  stats: {
    total: number;
    legal: number;
    illegal: number;
    legalRate: number;
    indigenous: number;
    geocoded: number;
    byCounty: CountyCampingStat[];
    topViolations: { reason: string; count: number }[];
  };
  camps: CampsiteItem[];
}

export const campingDataset = rawDataset as CampingDataset;

/** 民國 6–7 碼日期（如 1140730 → 2025/07/30）格式化 */
export function formatEstLabel(raw?: string): string {
  if (!raw) return "";
  const s = raw.trim();
  const m = s.match(/^(\d{2,3})(\d{2})(\d{2})$/);
  if (m) {
    const year = Number(m[1]) + 1911;
    return `${year}/${m[2]}/${m[3]} 核准登記`;
  }
  return s;
}
