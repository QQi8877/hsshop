# 系統架構與修改規則

給之後接手的人或模型看的，照這份就能改，不用把整個專案讀一遍。
`CLAUDE.md` 放的是一定要遵守的規則和工作流程；這份是「東西在哪、怎麼改、改完怎麼驗」。

## 1. 先看這裡：省用量的讀法

- **不要讀、不要改** `p/`、`c/`、`data/site.json`、`sitemap.xml`、`llms.txt`、`fonts/`：都是每小時自動產生的。
- 大檔案先用搜尋找段落標題，再只讀那一段。每個檔案都用 `/* ── 標題 ──` 分段（見第 3 節的段落表）。
- 改畫面通常只要動 `site.css`；改前台行為通常只要動 `site.js` 某一段；
  改「商品頁右邊那欄、卡片、尺寸」這類文字內容才動 `shop-render.js`。
- 不確定一段樣式或程式有沒有人用：先搜尋 class 名或函式名，再決定。

## 2. 檔案分工（誰負責什麼、誰依賴誰）

| 檔案 | 負責 | 可以用 document／window | 誰在用 |
|---|---|---|---|
| `index.html` | 首頁的 HTML、開頭幾段要最早跑的小程式 | 是 | 瀏覽器；也是 `p/`、`c/` 的版型 |
| `site.css` | 前台全部樣式（2026-12 從 index.html 的 `<style>` 搬出來，76 個自動產生的頁面共用、瀏覽器會記住） | 否 | 瀏覽器 |
| `site.js` | 前台主程式：載資料、畫商品格、分類、搜尋、收藏、商品頁、siteFx 互動 | 是 | `index.html` 和所有產生的頁面 |
| `shop-render.js` | 共用的顯示規則（純函式：吃資料、吐 HTML 字串） | **不行** | `site.js`、後台、`build-pages.mjs` |
| `dim-figures.js` | 尺寸示意圖（線稿 SVG） | 不行 | `shop-render.js`、後台 |
| `manage.html` + `admin/` | 後台（商品、分類、照片、設定） | 是 | 老闆 |
| `_tools/build-pages.mjs` | 定時（見下面「每小時更新」）：讀 Firestore → 產生 `p/`、`c/`、首頁填資料、sitemap、llms.txt | Node | GitHub Actions |
| `_tools/subset-fonts.py` | 把思源黑體（全站）、明體（店名、首頁大標、三個大標題）瘦身成只含網站用到的字（數字、英文用的 `fonts/inter-latin.woff2` 不會變，不用重做） | — | GitHub Actions |
| `_tools/tests/` | 測試工具（不會發佈到網站） | — | 改完驗證用 |
| `404.html` | 舊網址轉址 | — | — |

後台的 `admin/`（都能碰畫面）：

| 檔案 | 負責 |
|---|---|
| `manage.js`、`manage.css` | 後台主程式：登入、商品列表、商品視窗、網站設定、批次工具、報表、備份；後台樣式 |
| `photo-editor.js` → `photo-engine.js` | 點商品照片打開的「編輯照片」：視窗和手指操作 → 算圖（構圖、調色、去背、影子、標註） |
| `rich-text.js` → `rich-edit.js`、`rich-paste.js` | 商品說明編輯器：工具列、小視窗、上傳 → 怎麼改內容、復原；貼上 Word、Google 文件、AI 內容的整理 |
| `image-tools.js`、`csv.js`、`util.js` | 上傳圖床、縮圖、白底置中；CSV 的格式；共用小工具 |

依賴方向只能往下：`index.html → site.js → shop-render.js → dim-figures.js`。
`shop-render.js` 不能 import `site.js`，也不能碰畫面，否則後台和 `build-pages.mjs`（Node，沒有畫面）會壞。

資料流：後台寫 Firestore → 每小時 `build-pages.mjs` 讀 Firestore 產生靜態頁 → 前台先用 `data/site.json` 畫、
再換成 Firestore 的最新資料。照片在 Cloudinary，網址存在商品資料裡。
「每小時更新」是排程的設定，GitHub 忙的時候會跳過，實際大約一天跑 4～5 次；客人看到的商品、價格不受影響（下面那段），
只有 Google 和分享連結看到的靜態頁要等它。急的話到 GitHub 的 Actions 手動跑一次「更新商品頁」。
前台不重讀整份商品：以 `site.json` 為底，只向 Firestore 要 `updatedAt` 比它新的商品（`site.js` 的 `loadFreshProducts`），
所以**後台每次寫商品都要記 `updatedAt`**（照第 4 節 (8) 的函式寫就會記），漏了前台要等下次每小時更新才看得到。

## 3. 段落表（找東西用）

`site.js`（約 2500 行）：Firebase 整合 → 分類頁路由 → 商品標籤 → 搜尋（含打字時的建議）→ 商品格 → 商品列表的體驗（篩選、最近看過、
分類介紹「更多」、手機商品頁底部收藏列）→ 捲動進場 → 每件商品的網址／上一頁
→ 照片飛進商品頁 → 商品頁的照片區、分享 → 流量統計 → 掛到 window 的函式清單 → 啟動流程 → siteFx（最後面）。

`site.css`（約 1700 行，由上往下是「越後面越優先」）：
1. 基本樣式（導覽列、首頁大圖、本月選品、分類磚、商品格、收藏清單、商品頁、聯絡我們）
2. `設計系統 2.0`：統一色票、尺寸的覆蓋
3. `視覺 2.1`：標題、字級、siteFx 用的樣式
4. `視覺 2.2`：商品頁整頁式
5. `詢問方式`：收藏按鈕、按愛心後的提示
6. `手機版商品列表`：手機左邊兩層分類
7. `視覺 3.0`：A 版「清爽型錄」——商品卡的暖灰照片框、各寬度的欄數、篩選、最近看過、手機商品頁底部收藏列
8. `首頁四大區塊・整頁翻頁`（B 版）：整頁對齊（scroll-snap，`html.snap` 由 site.js 開關：只在前兩塊開著，捲進商品列表就關掉，iPhone 才捲得順）、大圖和「本月選品＋分類磚」各剛好一個畫面
   （`#homeB2` 包住兩塊，`--b2-pad`、`--b2-*` 算上下空白、照片框、分類磚多高；`.b2-no-picks`／`.b2-no-tiles`／`.b2-none` 是後台關掉時）、
   `#homeRest` 包住商品列表＋購買須知＋聯繫我們（比畫面高，裡面自由捲）、右邊小圓點

色票、尺寸用 `:root` 的變數（`--text`、`--brand`、`--bg`…），不要寫死顏色。
間距只有兩個：`--side`（最外圈，電腦 32px、手機 16px）和 `--gap`（卡片、區塊之間，電腦 24px、手機 12px），每一塊的左右邊界才會在同一條線（`layout` 會檢查）。
商品卡片上品名、尺寸、價格的字的大小和行高是配好的一組（`site.css`「商品卡片的三行字」，手機、860px 以下各有一組），中間的兩個間隔看起來才會一樣寬：改了其中一個，要用 `layout` 重量。
數字、英文是 Inter、中文是思源黑體：`--font-body` 先寫 Inter，Inter 沒有中文，瀏覽器自己會換成思源黑體，不用另外加 class。

幾個跨檔案的功能，怎麼分工：

- **搜尋**：比對規則在 `shop-render.js`：`searchNorm` 把不同寫法換成同一種（折疊／摺疊、籐／藤、櫃子／櫃…），
  `searchProducts` 回傳 `{list, near}`（`near`＝找不到、改列接近的），`searchCategory` 找出要一起建議的分類。要多認一種寫法就加在那幾張對照表。
  畫面在 `site.js` 的 `runSearch`（標題、件數）和 `suggest`（打字時的下拉）。選分類、按「首頁」會離開搜尋。
- **商品頁的照片區**：`#lbTrack` 是一條橫的，手指左右滑、箭頭、圓點、鍵盤 ← → 都是捲它；第一格固定是 `#lbStage > #lbImg`，
  其他照片和最後一格「尺寸對照」由 `renderLbPhotos` 補上。尺寸對照圖（`dim-figures.js` 的 `sizeCompareSvg`）只在寬深高都有、
  示意圖沒有選「不顯示」時才有；換規格會跟著重畫。收藏清單的「一起比大小」（`sizeLineupSvg`）是同一套畫法。
- **手機底部那一條** `#listBar`（760px 以下）：篩選鈕、「已收藏 N 件」、回到頂端都是同一條的零件，由 siteFx 的 `syncListBar` 依位置決定露出哪幾個
  （class：`has-filter`、`has-line`、`has-top`、`only-top`）。電腦、平板照舊分開放。
- **直接打開的分類頁、商品頁**：`body.cat-landing` 時不顯示首頁大圖（也不下載），標題上面多一行 `.cat-store`（地址＋營業狀態）。
  從商品網址進來、看完關掉，停在 `productListCategory` 算出來的分類（靜態頁先寫在 `#lightbox` 的 `data-back`，程式還沒載完也回得去）。
- **商品說明**：存在商品的 `desc`，是一小段 HTML。哪些格式可以用只由 `shop-render.js` 的 `sanitizeRichHtml` 決定（`RICH_TAGS`、`RICH_CLASSES`、`CSS_RULES`），
  後台存檔和前台顯示都過濾一次；照片只收圖床上的、影片只收 YouTube（存成 `<a class="rt-video">`，客人按了才由 `site.js` 的 `playNoteVideo` 換成播放器）。
  特別的樣子用 class：`rt-small` 小字、`rt-check` 勾勾清單、`rt-tip`（`rt-ok`、`rt-warn`）提醒框、`rt-fold` 折疊段落、
  `rt-pic`（`rt-s`、`rt-m`、`rt-left`、`rt-right`、`rt-side`）照片。樣子寫在 `site.css` 的 `.lb-product-note` 那一段，**編輯器直接讀那一段的文字**
  （`rich-text.js` 的 `borrowLook`），所以那裡每條規則自己一行、用 `.lb-product-note` 開頭、不要包在 `@media` 裡。
  要多一種格式：過濾（shop-render）→ 樣子（site.css）→ 怎麼放進去（rich-edit）→ 按鈕（rich-text）→ `rich-edit`、`rich-text` 兩個測試。
  搜尋、Google 說明、「說明太短」都用 `productDescText` 變成純文字再算。老闆存的「常用段落」在網站設定的 `descSnippets`，不會公開。
- **照片編輯**：每次都從原圖加上「調整紀錄」重新畫，不是調過的再調。`gallery/full` 裡 `photos`（套用後的）、`photoOriginals`（原圖）、`photoEdits`（調整紀錄，JSON 文字）
  三個陣列一一對應，搬動、刪除照片時三個要一起動。去背有兩種：純色背景在瀏覽器裡算；「AI 去背」用 Cloudinary 的 `e_background_removal`（會扣圖床的免費額度）。
- **「新到的商品」排序**看 `createdAt`：2026-12 以後新增的商品自己有記，以前的由 `build-pages.mjs` 用資料庫的建立時間補進 `site.json`。
- **頁尾「© 2026」**的年份由 `shop-render.js` 的 `textOf` 自動換成今年（`TEXT_FIELDS` 裡有 `year:true` 的那一筆）。
- **收藏**：每次都先讀這台裝置存的那份再改再存，另一個分頁改了會收到 `storage` 事件跟著更新，兩個分頁不會互相蓋掉。
  商品頁的大按鈕和手機底部那顆都是開關（`lbAskClick`）：再按一次就取消，不會打開清單；清單從右上角的 ♡ 打開，收藏時愛心飛到那裡（平常飛到導覽列，`favCounter`）。

## 4. 會壞的接點（改之前一定要看）

這些是不同檔案之間約好的東西，改了一邊另一邊會跟著壞。

**(1) 產生頁面靠的 id**：`build-pages.mjs` 只認下面這些 id／屬性，版面可以隨便改，但這些要留著、不能重複：
`structuredData`、`contactItems`、`contactActions`、`catSidebar`、`catStoreAddr`、`listingTitle`、`listingIntro`、
`productsGrid`、`productSearch`、`heroPhotoImg`、`lightbox`、`lbPrev`、`lbNext`、`lbImg`、`lbInfo`、`data-page-field="heroTitle"`、
`navBuyItem`、`mobileNavBuyItem`（首頁第二塊、第三＋四塊的外框 `homeB2`、`homeRest` 是 CSS 和 siteFx 用的，也不要拿掉），以及 `<title>`、`<body>`、`</head>`、`<meta name="description">`、`og:*`、`twitter:*`、`<link rel="canonical">`。
找不到時 `build-pages.mjs` 會直接停下來報錯，不會產生壞頁面。

**(2) HTML 的 onclick**：`site.js` 是 module，函式不會自動變成全域。HTML 上 `onclick="xxx()"` 要能用，
`xxx` 必須加進 `site.js` 裡 `Object.assign(window,{...})` 那份清單。

**(3) siteFx 跟主程式只用事件溝通**：`hs:favcount`（收藏件數和那句字，`detail` 是 `{n, text}`）、`hs:favpanel`（收藏清單開關）、
`hs:listbar`（主程式送給 siteFx：篩選鈕要不要出現變了，手機底部那一條重新排一次）、
`hs:gridall`（siteFx 送給主程式：跳到購買須知／聯繫之前，先把商品格還沒畫的商品一次畫完）、
`hs:landed`（主程式送給 siteFx：開頁第一次畫好商品，重新整理／上一頁回到原本位置也做完了，siteFx 這時才打開整頁對齊；
位置記在 sessionStorage 的 `hs_scroll_v1`）。siteFx 不要去讀主程式的變數；例外是「3. 整頁翻頁」要看首頁幾個區塊
（`#hero`、`#homeB2`、`#categories`、`#buyInfo`、`#contact`）的位置和選單的字（小圓點的名稱），改這些 id 時要一起改。
捲動時要做的事（主程式和 siteFx 都一樣）一律用 `site.js` 的 `onScrollFrame(fn)` 登記，整份只有一個 scroll 監聽、每個畫面跑一次；
不要再自己 `addEventListener("scroll")`（2026-12 從五組整合成一組）。

**收藏清單的分享連結**：`sitedata/{SITE_DOC}/wishlists/{短碼}` 存 `{ids, items, createdAt}`，`items` 是每件的
`{id, qty, note, spec, color}`（打開連結時照客人選的規格、顏色、數量、備註顯示）；後台「詢價熱度」只看 `ids`。
資料庫權限擋掉 `items` 時前台會退回只存 `{ids, createdAt}`，連結照樣能開。

**(4) 版本號 `?v=`**：瀏覽器會快取，改了檔案就要把「引用它的地方」的數字加一：

| 改了 | 要加一的地方 |
|---|---|
| `site.css` | `index.html` 一處（`<link rel="stylesheet">`） |
| `site.js` | `index.html` 兩處（modulepreload、script） |
| `shop-render.js` | `index.html`、`site.js`、`admin/manage.js`、`admin/rich-text.js`、`admin/rich-edit.js`、`admin/rich-paste.js` |
| `dim-figures.js` | `index.html`、`shop-render.js`、`admin/manage.js` |
| `admin/*.js`、`manage.css` | 引用它的那幾行（`manage.html` 或 `admin/` 裡的其他檔案；`image-tools.js`、`util.js` 有好幾個檔案在用） |

一個檔案的 import 網址變了，它自己的內容也算改了，要再往上加一層（例如 `shop-render.js` 改版號 → `admin/rich-text.js` 內容變了 → `admin/manage.js` 裡 `rich-text.js?v=` 也要加）。
引用的地方數字要一樣，不然同一個檔案會載入兩份（`grep -rn '檔名?v=' index.html manage.html site.js shop-render.js admin/` 檢查）。
目前版本：site.css 11、site 23、shop-render 31、dim-figures 6、manage.js 29、manage.css 10、rich-text 25、rich-edit 3、rich-paste 3、photo-editor 1、photo-engine 1、image-tools 5、csv 2、util 1。

**(5) 網站文字（後台「網站文字」）**：給客人看的固定文字都登記在 `shop-render.js` 的 `TEXT_FIELDS`（key、預設文字、後台分組）。
HTML 裡整段固定的字加 `data-page-field="key"`（改程式時寫預設文字；每小時更新會把根目錄 `index.html` 換成老闆的字，所以 main 上看到的可能是老闆改過的字），前台 `applyPageText` 和 `build-pages.mjs` 的 `fillPageText` 都會換成後台填的字；
程式畫出來的字用 `textOf(pageText,key)`／`textHtml(...)`。後台表單照 `TEXT_FIELDS` 自動排出來。分類介紹另外存在 catalog 每個分類的 `intro`（後台分類管理的 📝）。
`_tools/tests/site-texts.mjs` 會檢查 HTML 的字是預設文字或老闆的字。

**(6) 每小時更新的觸發**：`.github/workflows/build-pages.yml` 的 `paths`。新增一個「產生頁面會用到」的檔案要加進去。

**(7) 商品格的欄數 ↔ 照片大小**：`site.css`「視覺 3.0」的 `--grid-cols` 斷點（手機 2 欄；電腦 761／1100／1500／1900px 起 3～6 欄）
跟 `shop-render.js` 的 `GRID_IMG_SIZES` 是一組：欄數改了沒跟著改，照片會抓太小（糊）或太大（慢）。
改了 `--side`、`--gap` 也一樣，要重量三個地方：`GRID_IMG_SIZES`、`HERO_IMG_SIZES`（首頁大圖）、`site.js` 的 `PICK_IMG_SIZES`（本月選品）。

**(8) 後台怎麼存資料**（`admin/manage.js`；2026-12 檢查時找到好幾種會弄丟照片、互相蓋掉的情況，`_tools/tests/admin-safe.mjs` 每一種都會測）：
- 商品只用兩個函式寫：`writeProducts`（整筆寫，先看別的裝置有沒有改過，有就問）、`patchProducts`（只寫有變的欄位，不用問；
  別的裝置剛改過的會拿最新內容再改一次，已經永久刪除的不寫）。畫面上的操作再包一層：`saveProductsChange`（上架、封存、垃圾桶）、
  `saveProductFields`（順序、分類、標籤、價格、CSV），沒存成功會把畫面還原。不要自己呼叫 `setDoc` 寫商品。
- 完整照片（`gallery/full`）跟商品放同一批寫（`gallery` 參數）。`currentGallery` 讀不到會丟錯誤，**不能當成沒有照片**去存。
- 讀整個資料夾用 `readAll`：斷線時資料庫不會說失敗，而是給空的。商品沒讀到之前，上面的設定、工具都不能按（`.needs-data`）。
- 網站設定用 `saveMeta({這次要改的})`：確定寫進去了才換掉畫面上的。設定視窗用 `openSettingForm`／`requestCloseForm`（沒存就關會先問），
  存的時候包在 `savingIn` 裡（視窗先不能動、按鈕寫「儲存中…」）。
- 拖曳排序一律用 `makeSortable`（電腦、手機同一套），不要用瀏覽器內建的拖放。

## 5. 常見修改要動哪裡

| 想改 | 動這裡 | 注意 |
|---|---|---|
| 網站上的固定文字（標題、按鈕、提示） | `shop-render.js` 的 `TEXT_FIELDS` 加一筆，HTML 加 `data-page-field` 或程式用 `textOf` | 不要把客人看的字直接寫死在程式裡，老闆要能在後台改 |
| 顏色、字級、間距 | `site.css`：直接改原本那條規則 | 不要在最後面再加一條蓋掉它 |
| 手機版排版 | `site.css` 裡 `@media(max-width:760px)` 的區塊 | 手機／電腦的分界是 760／761px |
| 商品卡片、商品頁右邊那欄、尺寸區、價格格式 | `shop-render.js` | 改完 `p/` 要等每小時更新才會換 |
| 首頁互動、收藏、搜尋、分類切換 | `site.js` 對應段落 | 新的 onclick 記得掛 window |
| 篩選、最近看過、底部收藏列 | `site.js`「商品列表的體驗」段落；樣式在 `site.css`「視覺 3.0」 | 手機（760px 以下）、電腦擺的位置不同，兩種都要測（`list-ux`、`landing`） |
| 搜尋認得的寫法 | `shop-render.js` 的 `searchNorm` 上面那幾張對照表 | 改完跑 `search` |
| 滑鼠移過去的效果 | `site.css`，一律包在 `@media(hover:hover)` 裡 | 不然手機點完會停在那個樣子（`landing` 會檢查） |
| 尺寸示意圖 | `dim-figures.js`（`FIGURES` 加一筆） | 後台選單會自動多一項 |
| 商品說明可以用的格式、範本 | 第 3 節「商品說明」列的那幾個檔案；範本是 `admin/rich-text.js` 的 `SAMPLES` | 編輯器不用瀏覽器的 `execCommand`，改內容都走 `rich-edit.js` 的 `edit()`，復原才會對 |
| 照片編輯的功能 | 算圖 `admin/photo-engine.js`、按鈕 `admin/photo-editor.js` | 不要用畫布的 `filter`（舊 iPhone 沒有）；改完跑 `photo-editor` |
| 後台功能 | `admin/manage.js` 對應段落、`manage.html` | 不能寫正式 Firestore 來測；存資料照第 4 節 (8) |
| 產生頁面的內容（SEO、麵包屑） | `_tools/build-pages.mjs` | 用第 4 節的 id 找位置，不要比對整段 HTML |

## 6. 寫法規則

- **樣式**：改原本的規則，不要用「後面再加一條覆蓋」的方式疊；真的要整批改版時，在 `site.css` 最後開一個有日期的段落並寫清楚蓋掉什麼，之後找時間併回去。用變數，不寫死顏色。字型只有 400／500／600（說明在 `index.html` 開頭的字型註解）。
- **程式**：沿用現在的寫法（不用框架、不用打包工具，原生 JS module）。新功能放進對應段落，段落開頭用一兩行中文寫「做什麼、為什麼」。
- **刪東西**：拿掉功能時，它專用的 class、函式、import 要一起刪（先搜尋確定沒人用）。
- **不要做的**：不要加 LINE 按鈕（見 `CLAUDE.md` 詢問方式）；不要在 `shop-render.js` 碰畫面；不要手改 `p/`、`c/`。
- **註解**：寫給不是工程師的人也看得懂的中文；不要留「改了什麼」的歷史，那個看 git。

## 7. 改完怎麼驗（不碰正式資料）

需要 Node 和 Playwright（雲端環境已預先裝好）。

```bash
node _tools/tests/run.mjs                         # 測專案現在的樣子（只改樣式、site.js 時夠用），一次跑三個檔案，約兩三分鐘
ROOT=$(node _tools/tests/stage.mjs 暫存資料夾 | tail -1) node _tools/tests/run.mjs   # 改了 index.html 結構、shop-render.js、build-pages.mjs 時用：先用 data/site.json 重新產生全部頁面再測
node _tools/tests/run.mjs front-smoke mobile-rail # 只跑幾個
```

- 測試用假的 Firebase、假的照片（色塊），不會寫進正式資料庫。截圖存在系統暫存資料夾（可用 `SHOTS=` 指定）。
- **重構（畫面不該變）時**：改之前、改之後各跑一次 `node _tools/tests/ui-snapshot.mjs 輸出.json`（同樣可加 `ROOT=`），
  再 `node _tools/tests/ui-diff.mjs 前.json 後.json` 比對約 60 個元件實際算出來的樣式和位置。
  `margin-left/right` 是 auto 的那幾項每次跑會略有不同，可以忽略。
- **改 `build-pages.mjs` 時**：改前改後各產生一次，用 `python3 _tools/tests/compare-generated.py 前 後` 比對（會忽略屬性順序）。
- 新功能請在 `_tools/tests/` 加一個測試檔（照現有的寫法，最後印 `N passed, M failed`）。手機、電腦這種互不相干的檢查
  各開自己的視窗，用 `Promise.all` 或 `lib.mjs` 的 `together` 一起跑，一個檔案盡量一分鐘內跑完。

## 8. 已知可以再改善的地方（還沒做）

- `site.css` 還有一些「後段蓋掉前段」的覆蓋（設計系統 2.0、視覺 2.1／2.2）。要併回去時，一次只併一個段落，
  每次都用第 7 節的 ui-snapshot 比對，確定畫面沒變再做下一段。
- `admin/manage.js` 約 3250 行，之後可以依段落拆成幾個檔案（照片、分類、設定…），拆法同 2026-11 把前台主程式抽成 `site.js`。
