# 獨立頁面

編輯 `pages/index.html` 的共用骨架。各頁只組合自己的內容和需要的視窗。
資源路徑以根目錄的 HTML 成品為基準。

| 成品 | 內容來源 |
| --- | --- |
| index.html、about.html | home.html、about.html |
| builds.html、favorites.html | builds.html、favorites.html |
| changelog.html、privacy.html | changelog.html、privacy.html |
| pet.html、skin.html | catalog/pet-skin.html |
| mintmark.html、suit.html、abnormal.html | catalog/ 同名檔案 |
| competitive.html、types.html、training.html、damage.html | tools/ 同名檔案 |

管理後台 `admin.html` 獨立維護，不經此建置流程。

圖鑑導覽在 `catalog/navigation.html`，共用導覽、頁尾和視窗在 `components/`。
首頁與競技池首次點選精靈時才請求 `pet-preview.html`。這是共用視窗所需的片段。
玩家查詢維持共用對話框。

`js/app/pages.js` 定義公開頁面。舊版 `?tab=pet&id=3507` 會轉往
`pet.html?id=3507`。切換功能時瀏覽器會載入新的文件。

`npm run dev` 會即時組合頁面。修改後執行 `npm run build:html`，
再執行 `npm test` 檢查成品同步、重複 ID 和頁面隔離。根目錄的成品與來源一起提交。
部署時會再執行相同建置。新增頁面時也要更新 `tools/build-html.mjs` 和 `sitemap.xml`。
