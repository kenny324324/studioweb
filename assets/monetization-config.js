/* Kennicraft — 網頁版互動工具變現與贊助單一設定入口（供 findtoilet/map/ 等純靜態頁使用）。
 *
 * 使用方式：
 * 1. 取得 App Store Connect Provider Token 後填入 appleProviderToken，
 *    地圖頁的下載按鈕會自動附帶 Campaign 追蹤參數（?pt=...&ct=...&mt=8）。
 * 2. 建立好贊助頁（例如 Portaly 傳送門或 Buy Me a Coffee）後填入 support.url，
 *    網頁版公廁地圖的「詳情頁底部」與「附近清單底部」會自動顯示贊助入口。
 *    未填入網址（空字串）時完全不渲染任何按鈕或空白區塊。
 */
window.KENNY_MONETIZATION = {
  appleProviderToken: '',
  support: {
    url: 'https://portaly.cc/kennicraft/support',
    label: '請開發者喝杯咖啡',
    detailTitle: '有幫上忙嗎？支持一人開發者',
    detailNote: '這個免費公廁地圖由一人獨立維護，歡迎小額贊助支持持續更新。',
    listNote: '免費公廁地圖由 Kennicraft 一人維護 · 覺得好用歡迎請我喝杯咖啡'
  }
};
