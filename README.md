# Seer Info｜賽爾號資訊站

《賽爾號》非官方玩家資訊工具，整合遊戲圖鑑、模擬培養、屬性克制、競技池與玩家查詢，支援繁簡中文搜尋及台服／陸服相關資料。

**[前往網站](https://seerinfo.app/)** · [更新紀錄](https://seerinfo.app/changelog.html) · [關於本站](https://seerinfo.app/about.html) · [隱私權政策](https://seerinfo.app/privacy.html)

一般訪客無須註冊或登入；會員可使用 Google 或 Discord 登入，使用個人設定與收藏功能。

## 主要功能

| 類別 | 功能 |
| --- | --- |
| 遊戲圖鑑 | [精靈](https://seerinfo.app/pet.html)、[皮膚](https://seerinfo.app/skin.html)、[刻印](https://seerinfo.app/mintmark.html)、[套裝](https://seerinfo.app/suit.html)、[技能](https://seerinfo.app/effect.html)與[異常狀態](https://seerinfo.app/abnormal.html) |
| 搜尋與反查 | 名稱、ID、關鍵字搜尋；技能效果與相關精靈反查 |
| [屬性克制](https://seerinfo.app/types.html) | 單／雙屬性倍率、對局屬性助手與技能石分析 |
| [模擬培養](https://seerinfo.app/training.html) | Lv.100 能力配置、基礎／PVE／PVP 比較、圖片匯出與配置分享 |
| [競技池](https://seerinfo.app/competitive.html) | 台服與陸服當期名單、票選排名及票數 |
| 玩家查詢 | 台服／陸服玩家資料、巔峰戰績與精靈陣容 |
| [會員收藏](https://seerinfo.app/favorites.html) | 精靈、皮膚與刻印收藏、自訂收藏夾、搜尋與分類 |
| 首頁情報 | 台服官網公告、陸服本週更新、站長推薦與更新紀錄 |

網站支援明暗模式及精靈、皮膚圖鑑的縮圖／清單瀏覽。PVE 傷害計算維護中，寶石圖鑑尚未開放；[Android 版](https://seerinfo.app/download.html)仍在開發中。

完整使用方式、分享連結及功能限制見 [功能與使用指南](docs/user-guide.md)。

## 本機開發

前端採用 HTML、CSS 與原生 JavaScript ES Modules，使用 GitHub Pages 部署。開發與測試需要 **Node.js 22 以上版本**，目前不需要安裝 npm 相依套件。

```bash
npm run dev
```

開啟 [http://127.0.0.1:5500/](http://127.0.0.1:5500/) 即可預覽。開站前會檢查刻印資料；若只需預覽不依賴刻印的頁面，可執行 `node tools/dev-server.mjs`。

修改公開頁面時，先編輯 `pages/` 的來源模板，再建置並檢查：

```bash
npm run build:html
npm test
npm run check
```

根目錄的公開 HTML 為建置產物；`admin.html` 為獨立維護頁面。提交模板變更時請一併提交建置結果。

## 維護文件

| 文件 | 內容 |
| --- | --- |
| [功能與使用指南](docs/user-guide.md) | 圖鑑、工具、會員、使用限制與分享路徑 |
| [開發與內容維護](docs/development.md) | 本機資料、專案結構、測試、會員實作與內容維護 |
| [部署與後台維護](docs/deployment.md) | GitHub Pages、Supabase、資料快照與自動更新 |
| [頁面來源對照表](pages/README.md) | HTML 模板與建置成品的對應 |
| [競技池維護與資料庫遷移](docs/competitive-pool-maintenance.md) | 競技池管理、遷移與相容性 |
| [異常狀態圖鑑維護](docs/abnormal-catalog.md) | 資料來源與核實方式 |
| [資料來源、使用聲明與鳴謝](docs/usage-policy.md) | 完整免責聲明、API 使用規則與來源致謝 |

公開更新紀錄集中在 `data/changelog.json`，實作細節留在相應維護文件。README 僅保留專案介紹、功能入口、快速開始與文件索引。

## 資料來源與聲明

感謝 [SeerAPI](https://github.com/SeerAPI/seerapi)、[賽爾號 Wiki](https://wiki.biligame.com/seer/)、[seer-info-summary](https://github.com/WhY15w/seer-info-summary) 及 IronsBot 等上游專案與維護者的分享；完整來源與鳴謝見 [使用聲明](docs/usage-policy.md)。

本站為玩家自行開發與維護的非官方工具，與遊戲官方及營運方沒有隸屬、合作或背書關係。遊戲素材權利歸原權利人所有；資料與計算結果僅供參考，請以遊戲內資訊與官方公告為準。

本站玩家查詢及票選 API 僅供本站與本站 Bot 使用，未開放第三方直接串接。程式碼公開不代表授予本站運行資源的使用權。完整規則見 [資料來源、使用聲明與鳴謝](docs/usage-policy.md)。
