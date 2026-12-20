# 本機開發與測試

[返回專案首頁](../README.md)

## 本機執行

前端使用 HTML、CSS 與原生 JavaScript ES Modules。使用 Node.js 22 以上版本，在專案根目錄執行下列指令即可啟動本機網站。

```bash
npm run dev
```

啟動前會先同步線上的刻印版本；相同內容的檔案會沿用本機副本。線上版本尚未建立、無法同步或落後最近一次週五 18:00（UTC+8），且本機也沒有本週版本時，才從 SeerAPI 產生資料。更新失敗時沿用完整的本機舊檔並提示日期；沒有可用資料時停止，待網路恢復後重試。這項檢查只在啟動時執行，跨過週五 18:00 後請重新啟動。

所有產生的刻印列表與完整資料都放在已忽略的 `tmp/mintmarks/`，不會改寫 Git 追蹤的 `data/`。本機伺服器將 `/data/mintmarks/` 對應到這個暫存目錄。

開啟 [本機前台](http://127.0.0.1:5500/)；後台位於 [admin.html](http://127.0.0.1:5500/admin.html)。如連接埠已被使用，可執行 `npm run dev -- --port 5501`。

平常也可直接使用 VS Code **Go Live** 或一般靜態伺服器。在 `localhost`、`127.0.0.1` 或 IPv6 loopback 開頁時，瀏覽器會比較正式站與本機的精靈快照，優先使用較新的版本。圖鑑、種族值、技能與魂印共用同一來源。Go Live 不會寫入本機檔案，若要更新磁碟上的快照，請執行 `npm run dev`。

本機預覽若沒有刻印版本檔，圖鑑會連線讀取正式網站的刻印資料。使用 `npm run dev` 時會優先提供 `tmp/mintmarks/` 的資料。正式網站不會套用本機預覽的來源切換。

ES Modules 需透過 HTTP 載入，請避免直接以 `file://` 開啟。瀏覽網站不需要 Node.js 或安裝 npm 套件，但圖鑑、玩家查詢、資料庫與 CDN 資源仍需網路連線；本專案只包含網站前端，玩家與票選 API 由外部服務提供。

## 開發與檢查

### 我的培養配置

配置庫支援搜尋、篩選、排序、預覽、改名、複製與批次刪除。同一精靈可有多個方案，載入後可更新原配置或另存。模擬培養儲存與匯出快照使用 v5，仍可讀取 v1 至 v4。欄位、分享權限與廣場頭像同步詳見[會員培養配置介接](training-builds.md)。

### 會員收藏

從會員選單進入 `favorites.html`。可在精靈與皮膚圖鑑的頁內預覽、精靈資訊、皮膚圖庫及刻印詳情點選愛心。收藏中心可直接開啟精靈資訊、皮膚圖庫及刻印詳情，皮膚依篩選、搜尋與排序後的清單切換。套裝暫停新增收藏，既有套裝仍可分類或取消收藏。收藏使用類型與圖鑑 ID 作為鍵。皮膚圖片資源編號只供顯示。收藏夾與分類操作集中在收藏中心。

- 透過 `js/account/favorites.js` 依本人工作階段分頁載入收藏、收藏夾與關聯。切換帳號須清空狀態並丟棄舊回應。篩選與排序留在記憶體，禁止逐卡查詢。
- 全部收藏為虛擬分類。收藏與關聯只新增或刪除，收藏夾只更新名稱。由資料庫管理額度欄位、時間與 UUID。取消有分類的收藏前須確認。
- 修改後執行 `node --test tests/favorites.test.mjs`。同步刻印資料並設定 `PLAYWRIGHT_MODULE`、`SUPABASE_SDK_PATH` 後，執行 `node tools/favorites-smoke.cjs`，用模擬會員檢查精靈、皮膚與刻印詳情、收藏中心與登出。另檢查既有套裝管理與錯誤回滾。不可用真實會員資料做刪除測試。

### 修改頁面

1. 從 [頁面來源對照表](../pages/README.md) 找到 `pages/` 下的模板。共用骨架在 `pages/index.html`，導覽、頁尾和彈窗在 `pages/components/`。獨立後台直接編輯 `admin.html` 和 `css/admin.css`。
2. 使用 `npm run dev` 可即時預覽模板。只檢查不依賴刻印的頁面時，可用 `node tools/dev-server.mjs` 跳過啟動前的刻印同步。
3. 修改模板後執行 `npm run build:html`，將來源與根目錄產生的 HTML 一起提交。Go Live 等一般靜態伺服器只會讀取建置成品。

### 驗證

測試及維護工具使用 **Node.js 22 以上版本**，目前沒有需要安裝的 npm 相依套件。

```bash
npm run build:html
npm test
npm run check
node tools/check-assets.mjs
```

| 指令 | 用途 |
| --- | --- |
| `npm test` | 使用 Node.js 內建 test runner 執行測試 |
| `npm run build:html` | 組合公開頁面及共用的精靈預覽片段 |
| `npm run dev` | 開站前檢查刻印與精靈圖鑑版本，必要時同步種族值、技能與魂印。精靈快照存於 `tmp/pet-data/`，同步失敗時沿用原資料 |
| `npm run mintmarks:refresh` | 不論資料日期，立即從 SeerAPI 更新 `tmp/mintmarks/` |
| `npm run check` | 檢查 JavaScript 語法、本地模組引用與循環依賴 |
| `node tools/check-assets.mjs` | 依資源清單核對檔案大小與 SHA-256 |
| `npm run news:refresh` | 擷取台服官網更新公告並更新本機 JSON |

測試涵蓋圖鑑資料與搜尋、屬性與培養計算、傷害模型、玩家查詢、競技池、繁簡轉換及分享導覽。推送與 Pull Request 由 [CI](../.github/workflows/ci.yml) 執行測試與模組檢查。`tools/` 另有瀏覽器檢查腳本，需另外準備 Playwright 與相符的瀏覽器環境。

### 專案結構

要改網頁，從 [pages/ 的來源對照表](../pages/README.md) 開始。根目錄的公開頁面與 `pet-preview.html` 是 `npm run build:html` 的產物；`admin.html` 是手寫的獨立頁面，不在此流程內。

VS Code 檔案總管會把產物收在 `package.json` 下。展開即可開啟，實際路徑不變。暫存 `tmp/`、預覽 `artifacts/` 和本機工具執行檔則只從側邊欄隱藏，原檔不清除；若要看暫存，可用檔案總管直接開。

```text
.
├─ pages/                     共用骨架、元件與各公開頁面模板
├─ index.html                 首頁建置成品
├─ admin.html                 管理後台
├─ pet-preview.html           首頁與競技池按需載入的共用片段
├─ assets/                    圖片、圖示與遊戲素材
├─ css/                       共用、功能分區與獨立頁面樣式
├─ data/                      官網公告、更新紀錄與異常狀態資料
├─ js/
│  ├─ app/                    首頁、搜尋、導覽與 Session
│  ├─ admin/                  後台編輯與預覽
│  ├─ competitive/            競技池與陸服票選
│  ├─ data/                   圖鑑資料存取
│  ├─ lookup/                 精靈與皮膚查詢
│  ├─ training/               模擬培養
│  ├─ damage/                 傷害計算
│  ├─ types/                  屬性計算
│  ├─ shared/                 共用工具與繁簡轉換
│  └─ player-lookup.js 等      各功能入口與控制器
├─ sql/                       Supabase 建置、遷移與維護腳本
├─ tests/                     自動化測試
├─ tools/                     資料更新與檢查工具
├─ docs/                      功能維護文件
└─ .github/workflows/         CI 與公告更新／發布流程
```

前端使用 Supabase、OpenCC、Ruffle、Flatpickr 與 ExcelJS 等服務或函式庫，依頁面及功能載入。
