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

export type GuideCategory = "toilet" | "pickup" | "mish" | "sideprofit" | "catchup" | "trails" | "camping" | "dev";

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
      "taiwan-2027-lunar-new-year-courier-shopee-guide",
      "shopee-spx-pickup-guide",
      "convenience-store-package-tracking",
      "taiwan-courier-tracking-guide",
      "kpop-photocard-myship-pickup-tracking-guide",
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
      "korea-weverse-album-shipping-ezway-guide",
    ],
  },
  {
    id: "shopee-concert-essentials",
    partner: "蝦皮商城",
    title: "演唱會看台＆夜排必備：望遠鏡、輕量行充、手燈電池與雨衣",
    description: "出發去大巨蛋、高雄世運或林口體育館前一次補齊 8–10 倍輕量望遠鏡、全新 4 號鹼性電池與加厚雨衣。",
    cta: "逛演唱會裝備",
    url: "",
    categories: ["toilet"],
    slugs: [
      "taiwan-concert-venue-toilet-exit-guide",
      "kaohsiung-national-stadium-concert-guide",
      "linkou-arena-concert-survival-guide",
      "taipei-arena-ticc-zepp-concert-toilet-guide",
      "taipei-kaohsiung-music-center-concert-toilet-guide",
      "taichung-taoyuan-baseball-stadium-concert-toilet-guide",
      "taipei-nangang-songshan-dome-toilet",
    ],
  },
  {
    id: "shopee-kpop-packing-supplies",
    partner: "蝦皮商城",
    title: "收卡／出卡與代購包材補貨：硬卡套、卡膜、飛機盒與氣泡袋",
    description: "打包小卡與專輯不踩損耗地雷，一次補齊高透平口卡膜、硬卡套、雙面紙板與破壞袋，降低每單包材成本。",
    cta: "補貨包材耗材",
    url: "",
    categories: ["pickup", "sideprofit"],
    slugs: [
      "kpop-photocard-myship-pickup-tracking-guide",
      "kpop-korea-proxy-group-order-profit-guide",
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
      "taiwan-concert-venue-toilet-exit-guide",
      "kaohsiung-national-stadium-concert-guide",
      "linkou-arena-concert-survival-guide",
      "taipei-arena-ticc-zepp-concert-toilet-guide",
      "taipei-kaohsiung-music-center-concert-toilet-guide",
      "taichung-taoyuan-baseball-stadium-concert-toilet-guide",
      "dihua-street-lunar-new-year-market-toilet-guide",
      "north-taiwan-old-street-lunar-new-year-toilet-guide",
      "central-south-old-street-lunar-new-year-toilet-guide",
      "miaoli-2027-taiwan-lantern-festival-toilet-guide",
      "taiwan-new-year-eve-toilet-guide",
      "taipei-101-new-year-eve-toilet",
      "kaohsiung-station-formosa-dreammall-toilet",
      "taichung-hsr-wuri-yichung-centralpark-toilet",
      "taoyuan-hsr-station-zhongli-toilet",
      "hsinchu-station-bigcity-hsr-toilet",
      "taipei-nangang-songshan-dome-toilet",
      "taipei-station-toilet",
      "xinyi-ximen-toilet",
      "banqiao-station-toilet",
      "taichung-station-fengjia-toilet",
      "tainan-downtown-toilet",
      "kaohsiung-zuoying-pier2-toilet",
    ],
  },
  {
    id: "kkday-taiwan-travel",
    partner: "KKday",
    title: "高鐵國旅聯票、台北 101 觀景台與城市交通票券",
    description: "跨年連假或北中南輕旅行前先預訂高鐵套票、高捷／中捷聯票與熱門景點門票更省時。",
    cta: "看旅遊票券",
    url: "",
    categories: ["toilet"],
    slugs: [
      "taiwan-concert-venue-toilet-exit-guide",
      "kaohsiung-national-stadium-concert-guide",
      "linkou-arena-concert-survival-guide",
      "taipei-arena-ticc-zepp-concert-toilet-guide",
      "taipei-kaohsiung-music-center-concert-toilet-guide",
      "taichung-taoyuan-baseball-stadium-concert-toilet-guide",
      "dihua-street-lunar-new-year-market-toilet-guide",
      "north-taiwan-old-street-lunar-new-year-toilet-guide",
      "central-south-old-street-lunar-new-year-toilet-guide",
      "miaoli-2027-taiwan-lantern-festival-toilet-guide",
      "taiwan-new-year-eve-toilet-guide",
      "taipei-101-new-year-eve-toilet",
      "kaohsiung-station-formosa-dreammall-toilet",
      "taichung-hsr-wuri-yichung-centralpark-toilet",
      "taoyuan-hsr-station-zhongli-toilet",
      "hsinchu-station-bigcity-hsr-toilet",
      "taipei-nangang-songshan-dome-toilet",
      "taipei-station-toilet",
      "xinyi-ximen-toilet",
      "banqiao-station-toilet",
      "taichung-station-fengjia-toilet",
      "tainan-downtown-toilet",
      "kaohsiung-zuoying-pier2-toilet",
    ],
  },

  // --- 自然步道＆山林旅遊分潤（AdSense 過審後填入對應聯盟短網址，啟用 AFFILIATE_ENABLED 即可全站生效） ---
  {
    id: "klook-forest-recreation-tickets",
    partner: "KLOOK",
    title: "國家森林遊樂區優惠門票＆太平山／阿里山一日遊",
    description: "出發前先訂太平山、阿里山、溪頭或大雪山電子門票與接駁專車，現場免排隊還能省車資。",
    cta: "查詢森林門票",
    url: "",
    categories: ["trails"],
    slugs: [
      "trails-index",
      "taiwan-national-forest-recreation-tickets-guide",
      "taiwan-2027-lunar-new-year-outdoor-guide",
      "taiwan-2027-cherry-blossom-trails-traffic-guide",
      "yilan-taipingshan-forest-trails-guide",
      "taichung-guguan-daxueshan-trails-guide",
      "chiayi-alishan-nantou-forest-trails-guide",
      "south-taiwan-tainan-kaohsiung-pingtung-trails",
      "taiwan-seasonal-trails-calendar-guide",
      "taiwan-trail-closure-status-guide",
    ],
  },
  {
    id: "kkday-taiwan-hiking-tours",
    partner: "KKday",
    title: "台灣熱門自然步道包車接駁＆季節賞景團",
    description: "不開車也能輕鬆走山毛櫸、鎮西堡、霞喀羅、花東縱谷或阿里山步道，一次搞定交通與保險。",
    cta: "看步道行程",
    url: "",
    categories: ["trails"],
    slugs: [
      "trails-index",
      "taiwan-national-forest-recreation-tickets-guide",
      "taiwan-2027-lunar-new-year-outdoor-guide",
      "taiwan-2027-cherry-blossom-trails-traffic-guide",
      "yilan-taipingshan-forest-trails-guide",
      "chiayi-alishan-nantou-forest-trails-guide",
      "newtaipei-taoyuan-hsinchu-forest-trails",
      "hualien-taitung-trails-status-guide",
      "taiwan-seasonal-trails-calendar-guide",
    ],
  },
  {
    id: "shopee-hiking-gear-essentials",
    partner: "蝦皮商城",
    title: "新手一日郊山必備：登山杖、護膝與防滑健行鞋",
    description: "下坡護膝蓋與抓地力最重要，精選高 CP 值入門鋁合金／碳纖登山杖、纏繞型護膝與止滑鞋。",
    cta: "逛登山裝備",
    url: "",
    categories: ["trails"],
    slugs: [
      "trails-index",
      "beginner-easy-trails-and-gear-checklist",
      "hiking-knee-brace-trekking-poles-guide",
      "taiwan-mountain-cell-signal-offline-map-112-guide",
      "taiwan-2027-lunar-new-year-outdoor-guide",
      "taichung-guguan-daxueshan-trails-guide",
      "senior-stroller-friendly-flat-trails-taiwan",
      "taiwan-trail-closure-status-guide",
    ],
  },
  {
    id: "coupang-outdoor-supplies",
    partner: "酷澎 Coupang",
    title: "戶外補給速配：防蚊液、電解質粉與護膝配件",
    description: "明天就要出發？快速補齊派卡瑞丁防蚊、透氣護膝、雨衣與行動糧，開箱即刻上山。",
    cta: "前往酷澎補貨",
    url: "",
    categories: ["trails"],
    slugs: [
      "beginner-easy-trails-and-gear-checklist",
      "hiking-knee-brace-trekking-poles-guide",
      "taiwan-mountain-cell-signal-offline-map-112-guide",
      "taiwan-trail-closure-status-guide",
      "newtaipei-taoyuan-hsinchu-forest-trails",
      "hualien-taitung-trails-status-guide",
      "south-taiwan-tainan-kaohsiung-pingtung-trails",
    ],
  },
  {
    id: "rakuten-outdoor-packs",
    partner: "臺灣樂天市場",
    title: "日系山系輕量背包、保溫瓶與防風防水外套",
    description: "挑耐用好背的 15–25L 一日健行背包與高海拔防風外套，搭配點數回饋更划算。",
    cta: "逛樂天戶外館",
    url: "",
    categories: ["trails"],
    slugs: [
      "beginner-easy-trails-and-gear-checklist",
      "taiwan-mountain-cell-signal-offline-map-112-guide",
      "taiwan-national-forest-recreation-tickets-guide",
      "yilan-taipingshan-forest-trails-guide",
      "taichung-guguan-daxueshan-trails-guide",
      "chiayi-alishan-nantou-forest-trails-guide",
      "newtaipei-taoyuan-hsinchu-forest-trails",
      "senior-stroller-friendly-flat-trails-taiwan",
      "taiwan-seasonal-trails-calendar-guide",
    ],
  },
  {
    id: "pinkoi-outdoor-style",
    partner: "Pinkoi",
    title: "風格山系設計選物：輕量隨身小包、登山帽與鈦杯",
    description: "喜歡質感戶外選物？逛台灣與日本獨立設計品牌的機能漁夫帽、胸前小包與水壺袋。",
    cta: "逛 Pinkoi 戶外選物",
    url: "",
    categories: ["trails"],
    slugs: [
      "beginner-easy-trails-and-gear-checklist",
      "hiking-knee-brace-trekking-poles-guide",
      "senior-stroller-friendly-flat-trails-taiwan",
      "taiwan-seasonal-trails-calendar-guide",
      "taiwan-2027-lunar-new-year-outdoor-guide",
    ],
  },
  {
    id: "readmoo-taiwan-trail-books",
    partner: "Readmoo 讀墨",
    title: "台灣步道全圖鑑＆山野安全電子書",
    description: "出發前用手機或閱讀器先翻路線功課與山林植物圖鑑，免背厚重紙本書上山。",
    cta: "看山林書單",
    url: "",
    categories: ["trails"],
    slugs: [
      "beginner-easy-trails-and-gear-checklist",
      "hiking-knee-brace-trekking-poles-guide",
      "taiwan-mountain-cell-signal-offline-map-112-guide",
      "taiwan-seasonal-trails-calendar-guide",
    ],
  },

  // --- 全台合法露營＆戶外裝備分潤（AdSense 過審後填入專屬連結並開啟 AFFILIATE_ENABLED） ---
  {
    id: "klook-glamping-taiwan",
    partner: "KLOOK",
    title: "台灣免裝備豪華露營＆合法休閒農場住宿優惠",
    description: "第一次露營不想買整套裝備？直接預訂一泊二食／一泊三食合法露營園區，拎包入住最安心。",
    cta: "看豪華露營優惠",
    url: "",
    categories: ["camping"],
    slugs: [
      "camping-index",
      "taiwan-legal-camping-check-guide",
      "south-taiwan-kaohsiung-pingtung-tainan-legal-camping",
      "north-taiwan-newtaipei-taoyuan-legal-camping",
      "east-taiwan-hualien-taitung-legal-camping",
      "miaoli-hsinchu-legal-camping-guide",
      "nantou-taichung-yilan-legal-camping-guide",
      "camping-rain-refund-insurance-pitfalls-guide",
      "beginner-camping-gear-checklist-guide",
    ],
  },
  {
    id: "kkday-glamping-taiwan",
    partner: "KKday",
    title: "全台北中南東人氣懶人露營＆露營車預訂",
    description: "精選熱門合法園區免搭帳體驗與親子露營車專案，查看空房與明確免費取消規定一次搞定。",
    cta: "逛 KKday 露營專區",
    url: "",
    categories: ["camping"],
    slugs: [
      "camping-index",
      "south-taiwan-kaohsiung-pingtung-tainan-legal-camping",
      "north-taiwan-newtaipei-taoyuan-legal-camping",
      "east-taiwan-hualien-taitung-legal-camping",
      "miaoli-hsinchu-legal-camping-guide",
      "nantou-taichung-yilan-legal-camping-guide",
      "camping-rain-refund-insurance-pitfalls-guide",
      "beginner-camping-gear-checklist-guide",
    ],
  },
  {
    id: "shopee-camping-gear",
    partner: "蝦皮商城",
    title: "露營必備裝備：折疊露營椅、高 R 值睡墊、電熱毯與營燈",
    description: "從最影響睡眠的厚睡墊、低瓦數電熱毯與防雨天幕挑起，搭配蝦皮免運與品牌館折扣入手最省預算。",
    cta: "逛露營裝備館",
    url: "",
    categories: ["camping"],
    slugs: [
      "camping-index",
      "winter-camping-warmth-power-station-guide",
      "camping-rain-refund-insurance-pitfalls-guide",
      "beginner-camping-gear-checklist-guide",
      "taiwan-legal-camping-check-guide",
    ],
  },
  {
    id: "coupang-camping-supplies",
    partner: "酷澎 Coupang",
    title: "露營出發前速配：保冷冰桶、卡式爐瓦斯與防蚊雨具",
    description: "週末臨時決定上山？快速補齊防蚊液、營釘錘、防水地布與收納箱，隔日收貨超方便。",
    cta: "前往酷澎補貨",
    url: "",
    categories: ["camping"],
    slugs: [
      "winter-camping-warmth-power-station-guide",
      "camping-rain-refund-insurance-pitfalls-guide",
      "beginner-camping-gear-checklist-guide",
      "south-taiwan-kaohsiung-pingtung-tainan-legal-camping",
      "miaoli-hsinchu-legal-camping-guide",
      "nantou-taichung-yilan-legal-camping-guide",
      "east-taiwan-hualien-taitung-legal-camping",
    ],
  },
  {
    id: "rakuten-camping-power",
    partner: "臺灣樂天市場",
    title: "磷酸鐵鋰戶外儲能行動電源、黑膠天幕與防風帳篷",
    description: "解決營區限電 500W 痛點！精選 BSMI 認證純弦波儲能電源與耐風雨帳篷，搭配點數回饋更划算。",
    cta: "逛樂天露營裝備",
    url: "",
    categories: ["camping"],
    slugs: [
      "camping-index",
      "winter-camping-warmth-power-station-guide",
      "camping-rain-refund-insurance-pitfalls-guide",
      "beginner-camping-gear-checklist-guide",
      "taiwan-legal-camping-check-guide",
    ],
  },
  {
    id: "pinkoi-camping-style",
    partner: "Pinkoi",
    title: "美學露營風格選物：質感營燈、鈦金屬杯與保暖毛毯",
    description: "打造高顏值風格營位！挑台灣與日本獨立設計品牌的露營燈罩、收納箱與風格餐具。",
    cta: "逛 Pinkoi 露營選物",
    url: "",
    categories: ["camping"],
    slugs: [
      "beginner-camping-gear-checklist-guide",
      "winter-camping-warmth-power-station-guide",
      "north-taiwan-newtaipei-taoyuan-legal-camping",
      "nantou-taichung-yilan-legal-camping-guide",
      "east-taiwan-hualien-taitung-legal-camping",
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
  url: "https://portaly.cc/kennicraft/support",
  label: "請一人開發者喝杯咖啡",
  description: "如果你常使用找廁所網頁版地圖或攻略，歡迎小額贊助支持 Kennicraft 持續維護更新。",
};
