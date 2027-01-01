---
title: "FindToilets 1.5 大改版開發筆記：原生面板、iPhone Duo 與免費網頁版"
description: "重寫 FindToilets 1.5 的設計與工程紀錄：為什麼改用 UIKit UISheetPresentationController、動畫與地圖更新錯開 0.35 秒防掉幀、iPhone Duo 側邊欄適配、MapLibre 網頁版與 AppTransaction 保留舊用戶權益。"
excerpt: "把 FindToilets 整個介面推翻重做一次：用 UIKit 面板解掉 SwiftUI detent 跳動、地圖與按鈕錯開 0.35 秒防掉幀、iPhone Duo 適配、免下載網頁版與 AppTransaction 舊用戶權益實作紀錄。"
date: "2026-12-30"
updatedDate: "2026-12-30"
verifiedNote: "本文記錄 FindToilets iOS 1.5.0 與網頁版公廁地圖（12,866 處環境部列管場所）實際上線與送審版本的設計與程式架構。"
author: "Kenny"
readMin: 9
category: "dev"
label: "DEV LOG"
---

[FindToilets 找廁所](/findtoilet/) 是我第一個上架的獨立 App。從初版上線到現在，功能一路往上加——篩選條件、樓層資訊、使用者評論、多語系、衛星地圖——久了之後，畫面開始變得像一張把所有按鈕攤開在桌上的工具箱。

但回頭看大家打開找廁所的真實情境，其實很單純：<strong>人已經在外面，而且通常只有幾秒鐘可以決定往哪邊走。</strong>

於是 1.5.0 沒有走局部微調，而是把整個首頁、底部面板、地點詳情與地圖互動全部重新設計了一遍，同時把 iPhone Duo 折疊大螢幕與免下載的[網頁版公廁地圖](/findtoilet/map/)一起補齊。這篇記錄這次改版中幾個關鍵的設計取捨，以及在 SwiftUI、UIKit、CloudKit、StoreKit 2 與 Astro 上實際踩過的技術細節。

<div class="not-prose my-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
  <figure class="m-0">
    <div class="overflow-hidden rounded-[18px] border border-line bg-surface">
      <img
        src="/assets/guide/findtoilets-v15-01.webp"
        alt="FindToilets 1.5 全新改版首頁，支援 iPhone 與 iPhone Duo 並同步推出網頁版"
        width="960"
        height="1200"
        loading="lazy"
        class="w-full h-auto block"
      />
    </div>
    <figcaption class="mt-2 text-center font-mono text-[11.5px] text-fg-4">
      1.5 全新首頁：打開直接鎖定最近一間，一鍵步行導航
    </figcaption>
  </figure>
  <figure class="m-0">
    <div class="overflow-hidden rounded-[18px] border border-line bg-surface">
      <img
        src="/assets/guide/findtoilets-v15-02.webp"
        alt="FindToilets 1.5 地點頁拆分資訊與評論分頁，提供樓層快篩、尿布台明細與真實評價"
        width="960"
        height="1200"
        loading="lazy"
        class="w-full h-auto block"
      />
    </div>
    <figcaption class="mt-2 text-center font-mono text-[11.5px] text-fg-4">
      地點頁拆分為「資訊」與「評論」雙分頁，樓層與設施一目瞭然
    </figcaption>
  </figure>
</div>

## 一、把動線壓回「打開 1 秒就能出發」

舊版打開後，使用者通常得先在地圖上看標記、點開清單、比對距離再進詳情頁按導航。1.5 把首頁的優先順序完全反過來：

- **開啟直接給出答案**：底部面板預設只呈現距離最近的那一間，標題、樓層與設施摘要、距離與步行時間排在同一個視線焦點，底下是一顆滿版的<strong>「步行導航」</strong>按鈕。
- **不開清單也能換下一間**：如果最近這間剛好不順路，按一下導航旁的 `>` 箭頭，膠囊按鈕會平滑分裂成 `< 步行導航 >`，最多連續切換前 10 近的地點；滑到最後一間再自然併回單顆按鈕。想看更遠或比對多個地點，把面板往上拉才是完整附近清單。
- **防誤觸的定位防抖（`focusOrigin`）**：戶外 GPS 常常在幾公尺之間飄動。如果每次定位微調就重排首頁卡片，很可能手指正要按下「步行導航」的那一瞬間畫面突然跳成另一間。現在只有在使用者實際移動超過 **100 公尺**（或剛啟動精準度提升一倍且移動超過 20 公尺）時，首頁卡片才會重新挑選最近的一間，平常只靜靜更新距離數字。
- **地點頁改為「資訊」與「評論」雙分頁**：把原本很長的單頁拆成兩個支援左右滑動的分頁。「資訊」分頁保留樓層膠囊快篩（預設「全部」，點一下切換 B1、1F、2F……）、無障礙／親子／尿布台數量與現場回報；「評論」分頁集中顯示評分分佈、篩選排序與寫評論入口。
- **桌面小工具與出國備援**：補上主畫面與鎖定畫面小工具，急用時不進 App 就能看到最近一間並直接定位。另外考量到不少人出國旅遊也會習慣開這個 App，當使用者周圍 **5 公里內**沒有台灣環境部資料時，背景會自動改向 Apple 地圖查詢附近公廁，搭配原有的繁中、英、日、韓四語系，離開台灣一樣派得上用場。

## 二、讓地圖與面板「像系統原生一樣順」的四個細節

這次花最多時間的其實不是畫新畫面，而是把互動裡的「小卡頓」和「小跳動」一個個修掉。最後留下四個最有感的工程調整：

### 1. 放棄 SwiftUI `presentationDetents`，改包 UIKit `UISheetPresentationController`

地圖 App 的核心體驗幾乎都在那塊常駐底部面板。一開始我用 SwiftUI 原生的 `presentationDetents`，很快就撞到一個限制：SwiftUI 是用「高度數值」來辨識停留點，只要首頁卡片從定位中變成顯示地點、或是切換到地點頁導致內容高度變高，系統就會把新高度當成「另一組完全不同的 detent」，面板不是順著滑過去，而是直接跳一下。

最後改用 `UIViewControllerRepresentable` 包了一層 UIKit 的 `UISheetPresentationController`：

- 幫四段高度（`lowest`、`collapsed`、`medium`、`large`）綁定**固定的 `Detent.Identifier`**，內容變高時只重新計算數值，再透過 `animateChanges { invalidateDetents() }` 讓系統用同一套彈簧動畫平滑補間。
- 把所有地圖懸浮按鈕的位置交給 `viewDidLayoutSubviews` 跟著面板上緣走，並加上**拖曳鎖（`guard !isDragging else { return }`）**——手指正拉著面板時就算剛好收到 GPS 更新，也等放開再調整高度，面板不會從指尖下突然抽走。
- 關掉 `prefersScrollingExpandsWhenScrolledToEdge`，半開狀態滑清單不會誤把整個面板拉滿；要展開或收合，拉搜尋列或標題區就行，手感非常接近 Apple 地圖。

### 2. 按鈕動畫與地圖更新刻意錯開 `0.35` 秒

首頁按「下一間」時，膠囊按鈕會用 `0.35` 秒分裂出 `<` 返回鍵。剛做好時發現每次按下去都會掉一兩格幀，追查後發現原因很單純：同一瞬間既在做按鈕形狀補間，又在重排地圖標記、更新附近清單、移動地圖鏡頭，主執行緒直接擠在一起。

解法意外地乾淨：在 `HomeModel` 裡多拆一個狀態 `settledNearby`。當按下「下一間」會觸發按鈕形狀變化時，先立刻換掉卡片文字讓按鈕順順動完 `0.35` 秒，**地圖標記與鏡頭先按兵不動**；等這 `0.35` 秒結束才真正把鏡頭移到新地點，如果按鈕形狀沒變（例如從第 2 間換第 3 間），地圖就立刻跟上。

鏡頭移到定位後，選中的那根藍色大頭針還會加上一段 `isAdditive = true` 的 `CAKeyframeAnimation`，以大頭針針尖（`-centerOffset`）為軸心輕微左右晃動幾下停住，讓眼睛不用找就能一眼看到新目標在哪，而且完全不會跟 MapKit 自己的縮放與位置動畫打架（也同時尊重系統「減少動態效果」設定）。

### 3. 地圖縮遠時的固定地理格點計數

全台灣有超過 12,800 處公廁，縮到整個縣市或全島視角時，如果把所有標記都丟給 MapKit 做即時群集（Clustering），手指一拖曳地圖就會頻繁重新分群、圓圈數字還會被邊緣裁切。

1.5 在縮放到大範圍時改成自建的**固定地理格點計數（`CountAnnotation`）**：把地面切好固定網格，每個格子只放一個總數標記，因為格子固定在地面座標上，平移地圖時完全不用重算群集，點下去直接放大進那個區塊，滑起來順很多。

### 4. 不動 CloudKit Schema 的向下相容

新版的地點頁加入了「有沒有衛生紙」一鍵現場回報，但線上還有不少使用者停留在 1.4.4 以前的版本。如果大改 CloudKit 公開資料庫結構，很容易讓舊版壞掉，或需要多查好幾次網路。

最後的做法是把一鍵現場回報存進原本的 `Review` 紀錄類型裡，把星等設為 `0`、不寫舊版用來分類評論的 `type` 欄位：

- **1.4.4 以前的舊版**：讀到沒有 `type` 的紀錄會自動略過，完全不受影響。
- **1.5.0 新版**：開啟地點頁只要發一次 `CKQuery`，就能同時拿回這個地點的所有文字評論與現場回報，並透過對照表（`LegacyPlaceIDs`）把舊版不同編號底下的歷史評論一起撈出來，資料完全無縫銜接。

<div class="not-prose my-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
  <figure class="m-0">
    <div class="overflow-hidden rounded-[18px] border border-line bg-surface">
      <img
        src="/assets/guide/findtoilets-v15-03.webp"
        alt="FindToilets 1.5 iPhone Duo 專屬適配，展開大螢幕時面板靠左、地圖靠右同時瀏覽"
        width="960"
        height="1200"
        loading="lazy"
        class="w-full h-auto block"
      />
    </div>
    <figcaption class="mt-2 text-center font-mono text-[11.5px] text-fg-4">
      iPhone Duo 展開時面板自動靠左，地圖與清單雙欄同時看
    </figcaption>
  </figure>
  <figure class="m-0">
    <div class="overflow-hidden rounded-[18px] border border-line bg-surface">
      <img
        src="/assets/guide/findtoilets-v15-04.webp"
        alt="FindToilets 免費網頁版公廁地圖，電腦與 Android 手機打開瀏覽器即可查詢"
        width="960"
        height="1200"
        loading="lazy"
        class="w-full h-auto block"
      />
    </div>
    <figcaption class="mt-2 text-center font-mono text-[11.5px] text-fg-4">
      同步推出免費網頁版，電腦規劃行程或 Android 手機都能直接查
    </figcaption>
  </figure>
</div>

## 三、跨型態與跨平台：iPhone Duo 與免下載網頁版

### iPhone Duo 展開雙欄適配

因為前面已經把底部面板重寫成 UIKit `UISheetPresentationController`，幫 iPhone Duo 做大螢幕適配時反而水到渠成。透過 `iOS 27` 新增的 `controller.preferredPlacement = .leading`，當裝置展開成寬螢幕時，系統會直接把面板貼在畫面左側，右半邊完整留給地圖；收起切回外螢幕時，同一套 View 結構自動變回經典的底部面板，不需要為了折疊機維護兩份重複的版面邏輯。

### 免下載網頁版與上線前抓到的 CSS 層疊坑

做 iOS App 久了，最常收到的私訊就是「Android 可以用嗎？」或「我只是想先在電腦上查演唱會場館附近哪裡有廁所」。

所以在 1.5 改版的同時，我也把環境部 **12,866 處場所**資料整理成免安裝的[網頁版公廁地圖](/findtoilet/map/)，底圖用開源的 MapLibre GL JS 向量圖磚，電腦和 Android 手機打開瀏覽器就能即時定位、篩選車站／百貨／公園與無障礙、尿布台設施。

順帶記一個很經典的上線前插曲：網頁版用 Astro 建置，本機開發時一切正常，但正式版一打開整塊地圖竟然是一片灰色空白。打開 DevTools 檢查才發現，Astro 在正式打包時把套件的 `maplibre-gl.css` 排在我自訂的 `findtoilet-map.css` 後面；`maplibre-gl.css` 裡的 `.maplibregl-map { position: relative; }` 剛好覆蓋了我原本寫在 `.map-canvas` 上的 `position: absolute; inset: 0;`，導致沒有明確高度的容器瞬間被壓成 `0px`。把選擇器補成 `.map-canvas, .map-canvas.maplibregl-map` 加上 `width: 100%; height: 100%;` 之後，正式站的地圖才穩穩地長回來。

## 四、買斷定價與舊用戶承諾：用 `AppTransaction` 守住衛星地圖

1.5.0 同時導入了 StoreKit 2 的一次性買斷 **Premium（NT$90）**，解鎖無廣告、常用篩選組合與衛星地圖；而最核心的「找最近廁所、查看設施、導航、寫評論與回報」維持免費。

這裡有一個我很在意的原則：**衛星地圖在 1.4.4 以前本來就是免費功能，不應該因為新版推出付費方案就把舊用戶原本能用的東西鎖回去。**

為了做到「舊用戶就算換手機、刪掉重裝，衛星地圖也永遠保持免費」，我在 `PremiumManager` 做了兩層判斷：

1. **升級偵測**：在 1.5.0 寫入任何新資料之前，先檢查本機是否留有舊版 key 或舊快取檔（像是 1.4.4 留下來約 50 MB 的舊位置快取順便清理掉），有就直接標記為舊用戶。
2. **重裝驗證（`AppTransaction.shared`）**：如果是刪掉重裝的舊用戶，向 StoreKit 2 讀取 `AppTransaction.shared` 裡記錄的首次下載版本 `originalAppVersion`，只要小於等於 1.4.4 的最後一個 build（`261227`）就自動永久解鎖衛星地圖。

實作 `AppTransaction` 時有兩個很容易踩的雷，也一併記下來給其他 iOS 開發者參考：

- iOS 的 `originalAppVersion` 回傳的是 **Build 號**（例如 `261227`），不是 Marketing Version（`1.4.4`），要用 `.numeric` 比對 build 號才準。
- **一定要檢查 `app.environment == .production`**：在 Sandbox 與 TestFlight 環境裡，`originalAppVersion` 固定會回傳 `"1.0"`。如果沒排除非正式環境，App Review 審核人員打開時會因為 `"1.0" <= "261227"` 而看到衛星地圖已經解鎖，反而以為付費牆壞了。

另外也幫 Premium 加上了 **30 天離線寬限期**：很多時候使用者打開找廁所剛好人在地下街、捷運站或山區沒訊號，驗證紀錄短時間拿不到時先沿用上次確認的狀態，不會讓已經買斷的人突然看到廣告閃一下。

---

## 小結

把一個維護了一年的 App 整套翻新，確實比想像中花時間——光是在實機上反覆確認面板拖曳、按鈕跟地圖的節奏、還有各種邊界條件，就改了幾十個 commit。但改完之後我自己出門實際打開來用，那種「打開、看一眼、按導航」完全不需要思考的俐落感，讓我覺得這趟翻修很值得。

如果你平常出門、通勤、帶小孩或是看演唱會常需要找乾淨的公廁，歡迎試試看全新的 [FindToilets 1.5 iOS App](/findtoilet/)，Android 或電腦使用者也可以直接開[免下載網頁版地圖](/findtoilet/map/)。使用上有任何想法或資料需要修正，都很歡迎透過[聯絡頁](/contact/)告訴我。
