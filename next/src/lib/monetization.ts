/**
 * Kennicraft 全站聯盟分潤與贊助單一管理檔（Astro 頁面使用）。
 *
 * 啟用步驟：
 * 1. 【聯盟分潤】AdSense 複查通過（預計 2026-12-20 後）前，請維持 AFFILIATE_ENABLED = false，
 *    避免審查前公開頁面出現大量外部聯盟導購連結。
 *    通過後，把對應平台的真實推廣連結填入 url，再把 AFFILIATE_ENABLED 改為 true 即可全站生效。
 * 2. 【一人開發者贊助】建立 Portaly / Buy Me a Coffee 後把網址填入 SUPPORT_CONFIG.url
 *    （同時可填入 assets/monetization-config.js 讓網頁版公廁地圖同步顯示）。
 */

export type GuideCategory = "toilet" | "pickup" | "mish" | "dev";

export interface AffiliateOffer {
  id: string;
  partner: string;
  title: string;
  description: string;
  cta: string;
  /** 填入聯盟平台產生的專屬分潤網址；留空時此卡片不會渲染 */
  url: string;
  categories: GuideCategory[];
  /** 若指定文章 slug，僅在這些文章顯示；省略則套用於整個 categories */
  slugs?: string[];
}

/** AdSense 通過前保持 false；通過後改為 true 即自動啟用所有已填網址的聯盟卡片 */
export const AFFILIATE_ENABLED = false;

export const AFFILIATE_DISCLOSURE =
  "以下包含合作夥伴推廣連結，透過連結消費不會增加您的費用，我們會獲得微薄分潤以支持 Kennicraft 免費工具持續維護。";

export const AFFILIATE_OFFERS: AffiliateOffer[] = [
  // --- 蝦皮分潤（已持有帳號：填入專屬分潤短網址即可啟用） ---
  {
    id: "shopee-free-shipping",
    partner: "蝦皮購物",
    title: "領取本月免運券與店到店優惠",
    description: "下單前先領免運券與商城折價券，再搭配 Pickup 取貨吧追蹤每筆貨態不漏領。",
    cta: "前往領券",
    url: "https://s.shopee.tw/1LiAm2lYot",
    categories: ["pickup"],
    slugs: [
      "shopee-spx-pickup-guide",
      "convenience-store-package-tracking",
      "taiwan-courier-tracking-guide",
    ],
  },
  {
    id: "shopee-crossborder-essentials",
    partner: "蝦皮商城",
    title: "逛蝦皮商城品牌館與網購收納小物",
    description: "正品保障與 15 天鑑賞期，日常補貨或挑拆箱收納小物，再統一丟進 Pickup 取貨吧追蹤。",
    cta: "逛蝦皮商城",
    url: "https://s.shopee.tw/5fr9wEcbke",
    categories: ["pickup"],
    slugs: [
      "japan-taobao-consolidation-parcel-guide",
      "international-parcel-customs-ezway",
    ],
  },

  // --- 閱讀與購書分潤（博客來 AP / Readmoo 讀墨 AP 過審後填入） ---
  {
    id: "books-com-tw-reading",
    partner: "博客來",
    title: "紙本書單與新書優惠查詢",
    description: "文中提到的經典書單皆可查閱繁體中文版本，買完記得到 Mish 建進專屬書櫃。",
    cta: "前往博客來",
    url: "",
    categories: ["mish"],
  },
  {
    id: "readmoo-ebooks",
    partner: "Readmoo 讀墨",
    title: "通勤族電子書版本試閱",
    description: "想利用搭車 15 分鐘隨時翻書，可先看電子書免費試閱再決定要不要入手。",
    cta: "前往 Readmoo",
    url: "",
    categories: ["mish"],
  },

  // --- 旅遊交通分潤（Klook / KKday 過審後填入，對應各地區車站／景點找廁所攻略） ---
  {
    id: "klook-taiwan-travel",
    partner: "Klook",
    title: "台灣高鐵聯票與城市景點門票",
    description: "安排北中南一日遊或連假出遊前，可先比價高鐵國旅聯票與熱門景點快速通關。",
    cta: "查看優惠",
    url: "",
    categories: ["toilet"],
    slugs: [
      "taipei-station-toilet",
      "xinyi-ximen-toilet",
      "banqiao-station-toilet",
      "taichung-station-fengjia-toilet",
      "tainan-downtown-toilet",
      "kaohsiung-zuoying-pier2-toilet",
    ],
  },
];

export function getAffiliateOffers(category: GuideCategory, slug: string): AffiliateOffer[] {
  if (!AFFILIATE_ENABLED) return [];
  return AFFILIATE_OFFERS.filter((offer) => {
    if (!offer.url.trim()) return false;
    if (!offer.categories.includes(category)) return false;
    if (offer.slugs && !offer.slugs.includes(slug)) return false;
    return true;
  });
}

/** 一人開發者贊助連結（Portaly / Buy Me a Coffee 建好後填入） */
export const SUPPORT_CONFIG = {
  url: "",
  label: "請一人開發者喝杯咖啡",
  description: "如果你常使用找廁所網頁版地圖或攻略，歡迎小額贊助支持 Kennicraft 持續維護更新。",
};
