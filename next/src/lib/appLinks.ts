/**
 * 統一管理 Kennicraft 各款 iOS App 的 App Store 下載網址與 Campaign 追蹤參數。
 *
 * 填入 App Store Connect Provider Token（`pt`）後，全站所有下載按鈕會自動轉為
 * App Store Analytics 可追蹤來源與訂閱轉換的 Campaign Link：
 *   https://apps.apple.com/app/apple-store/id{appId}?pt={pt}&ct={campaign}&mt=8
 *
 * 取得方式：App Store Connect -> App 分析 -> 來源 -> 產生行銷活動連結，
 * 複製網址中 `pt=` 後方的數字填入下方 APPLE_PROVIDER_TOKEN 即可。
 */
export const APPLE_PROVIDER_TOKEN = "";

export type AppKey = "toilet" | "pickup" | "mish" | "sideprofit" | "catchup";

export interface AppMeta {
  key: AppKey;
  appId: string;
  name: string;
  badge: string;
  tagline: string;
  description: string;
  icon: string;
  primaryCta: string;
  secondaryCta: { label: string; href: string };
  productHref: string;
  note: string;
}

export const APPS: Record<AppKey, AppMeta> = {
  toilet: {
    key: "toilet",
    appId: "6752564383",
    name: "FindToilets 找廁所",
    badge: "iOS 免費 App",
    tagline: "出門臨時要找廁所，打開 1 秒定位最近特優公廁",
    description:
      "內建全臺超過 12,800 間環境部公廁資料，支援離線查詢、評等與無障礙／親子尿布台篩選，地下街沒訊號也能馬上導航。",
    icon: "/assets/findtoilet/icon-160.png?v=3",
    primaryCta: "免費下載找廁所 App",
    secondaryCta: { label: "免安裝開網頁地圖", href: "/findtoilet/map/" },
    productHref: "/findtoilet/",
    note: "免費下載 · 支援中英日韓 · 本機快取可離線查清單",
  },
  pickup: {
    key: "pickup",
    appId: "6758759908",
    name: "Pickup 取貨吧",
    badge: "21 家物流整合",
    tagline: "超商、蝦皮、宅配與海外包裹，截圖就能一頁追蹤",
    description:
      "丟進訂單截圖就能用 AI 自動辨識單號與物流商；包裹到店即時推播，超商自動倒數取貨期限，不怕放到逾期退件。",
    icon: "/assets/packagetracker/icon-160.png?v=3",
    primaryCta: "免費下載取貨吧 App",
    secondaryCta: { label: "支援的 21 家物流", href: "/packagetracker/#carriers" },
    productHref: "/packagetracker/",
    note: "免費下載 · AI 截圖辨識 · 到貨推播與期限提醒",
  },
  mish: {
    key: "mish",
    appId: "6749848120",
    name: "Mish 讀書筆記",
    badge: "免註冊即可開始",
    tagline: "不催進度、不打卡焦慮，安靜留下讀過的每一本書",
    description:
      "把書櫃進度、專注閱讀計時與輕量讀書筆記收在同一個地方。三句話收尾一本書，年底回顧一整年的閱讀軌跡。",
    icon: "/assets/mish/icon-160.png?v=3",
    primaryCta: "免費下載 Mish App",
    secondaryCta: { label: "了解 App 功能", href: "/mish/" },
    productHref: "/mish/",
    note: "免費下載 · 訪客免註冊即可用 · 支援跨裝置同步",
  },
  sideprofit: {
    key: "sideprofit",
    appId: "6775373808",
    name: "SideProfit: Profit Tracker",
    badge: "免登入本機優先",
    tagline: "算清每一筆轉賣、接案與副業的真實淨利、毛利率與回本進度",
    description:
      "專為二手轉賣（Vinted / Whatnot / eBay）、批發接單、裝修接案與副業設計的 iOS 利潤追蹤器。支援 21 國即時匯率、數量×單價計算、自訂分類、收據照片與 CSV 匯出。",
    icon: "/assets/sideprofit/icon-160.png",
    primaryCta: "免費下載 SideProfit App",
    secondaryCta: { label: "了解產品功能", href: "/sideprofit/zh/" },
    productHref: "/sideprofit/",
    note: "免費下載 · 免註冊免登入 · 年訂提供 7 天免費試用",
  },
  catchup: {
    key: "catchup",
    appId: "6848051606",
    name: "Catchup 晚點看",
    badge: "跨平台連結清單",
    tagline: "把 IG、Threads、YouTube 和網頁連結收進同一份清單",
    description:
      "從其他 App 點一下「分享」就能自動存入，依來源平台分類整理並移除追蹤參數，點開直接回到原 App 觀看。免費不限儲存筆數，免先註冊也能直接開始用。",
    icon: "/assets/catchup/icon-160.png",
    primaryCta: "免費下載晚點看 App",
    secondaryCta: { label: "了解 App 功能", href: "/catchup/" },
    productHref: "/catchup/",
    note: "免費下載 · iPhone 與 iPad · 無廣告 · 一次性買斷 Pro",
  },
};

export function appStoreUrl(app: AppKey, campaign: string, storefront: "tw" | "global" = "tw"): string {
  const { appId } = APPS[app];
  const pt = APPLE_PROVIDER_TOKEN.trim();
  if (pt) {
    return `https://apps.apple.com/app/apple-store/id${appId}?pt=${encodeURIComponent(pt)}&ct=${encodeURIComponent(campaign)}&mt=8`;
  }
  if (storefront === "global" || app === "sideprofit") {
    return `https://apps.apple.com/app/id${appId}`;
  }
  return `https://apps.apple.com/tw/app/id${appId}`;
}
