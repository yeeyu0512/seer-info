# 內容維護

[返回專案首頁](../README.md)

| 內容 | 維護位置 |
| --- | --- |
| 首頁輪播 | `js/app/home-carousel.js` 的 `homeCarouselSlides`，圖片放在 `assets/site/` |
| 網站圖示 | `assets/site/site-icon.png` 為原始圖，`favicon.ico` 包含 16／32／48／64／128px；另有 `assets/site/favicon-32.png` 與 180px 的 `assets/site/apple-touch-icon.png`。更新時同步 `pages/index.html`、共用元件與 `admin.html` 的圖示版本，再重新建置 |
| 公開更新紀錄 | `data/changelog.json`；首頁顯示最新四筆，完整列表見 `changelog.html` |
| 官網公告 | `data/official-news.json`，以 `npm run news:refresh` 更新本機資料，線上流程見[公告自動更新](deployment.md#官網公告自動更新) |
| 異常狀態 | `data/abnormal.json`、`assets/icons/abnormal/`；見 [維護說明](abnormal-catalog.md) |
| 精靈與皮膚快照 | `data/pet-catalog.json`，由 `js/data/pet-catalog-snapshot.js` 載入與驗證 |
| 屬性與圖示 | `js/seer-type-data.js`、`assets/icons/types/` |
| 頁面樣式 | 首頁 `css/home-portal.css`、共用內頁 `css/portal-pages.css`、圖鑑 `css/catalog.css`、隱私權政策 `css/privacy.css`、後台 `css/admin.css` |
| 競技池與台服進度 | 管理後台；資料庫變更另參考 `sql/` 與[競技池維護說明](competitive-pool-maintenance.md) |

## 撰寫更新紀錄

- `date` 同一天只留一筆，當天追加的內容合併到原紀錄。
- `title` 最多 **18 個字**，含標點與空格，由自動測試檢查。
- `details` 每點最多 30 個全形字。只寫玩家看得見的功能、用法與體驗變化，實作細節留在提交紀錄或維護文件。
