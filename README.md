# Seer Info｜賽爾號資訊站

《賽爾號》非官方玩家資訊工具，整合遊戲圖鑑、模擬培養、屬性克制、競技池及玩家查詢，支援繁簡中文搜尋與台服／陸服相關資料。

[前往網站](https://seerinfo.app/) ｜ [更新紀錄](https://seerinfo.app/changelog.html) ｜ [隱私權政策](https://seerinfo.app/privacy.html)

一般訪客無須註冊或登入。本站由玩家自行開發與維護，與遊戲官方及營運方沒有隸屬或合作關係。

## 功能總覽

| 類別 | 功能 |
| --- | --- |
| 遊戲圖鑑 | 精靈、皮膚、刻印、套裝與異常狀態的搜尋、篩選及詳情 |
| 全站搜尋 | 依名稱、ID 或關鍵字尋找圖鑑資料與工具入口 |
| 屬性克制 | 單／雙屬性倍率、對局屬性助手與技能石分析 |
| 模擬培養 | Lv.100 能力配置、配招、刻印寶石與通用特性，支援基礎／PVE／PVP 比較、圖片匯出與配置分享 |
| 會員功能 | Google 或 Discord 登入、個人設定、收藏夾與雲端培養配置 |
| 配置廣場 | 瀏覽玩家心得、依精靈、模式或作者篩選，載入模擬培養 |
| PVE 傷害計算 | **維護中，暫停開放** |
| 競技池 | 台服與陸服的當期名單、票選排名及票數 |
| 玩家查詢 | 台服／陸服玩家資料、巔峰戰績與精靈陣容 |
| 首頁情報 | 全站搜尋、站長推薦、台服官網公告與最近四則更新紀錄 |

[查看玩家指南](docs/player-guide.md)，了解搜尋與篩選、培養配置、戰績查詢和分享連結的用法。

## 快速啟動

使用 Node.js 22 以上版本，在專案根目錄執行下列指令。

```bash
npm run dev
```

啟動時會先同步刻印資料。伺服器就緒後，開啟[本機前台](http://127.0.0.1:5500/)或[管理後台](http://127.0.0.1:5500/admin.html)。

## 開發與維護

- [本機開發與測試](docs/development.md) 包含資料同步、頁面建置、驗證指令與專案結構。
- [內容維護](docs/maintenance.md) 列出首頁、更新紀錄、圖鑑資料與樣式的檔案位置。
- [培養配置](docs/training-builds.md) 說明配置格式與版本相容性，另見[通用特性整合](docs/training-traits-integration.md)。
- [部署與後台](docs/deployment.md) 說明靜態網站部署、會員登入、Supabase 權限與自動更新。

## 資料來源

- [SeerAPI](https://api.seerapi.com/)：精靈、皮膚、刻印、套裝、裝備與其他遊戲資料。
- 賽爾號官方資源：精靈圖片、刻印、套裝 SWF 等素材；台服官網提供更新公告。
- [賽爾號 Wiki](https://wiki.biligame.com/seer/)：部分百科內容、魂印圖片、通用特性的實戰補充與外部參考。
- 網站內建資料：屬性克制關係與異常狀態；異常狀態的來源及核實紀錄保留於 JSON。
- 玩家查詢與陸服票選 API：公開玩家資料、戰績、陣容及票選排名；遊戲登入憑證由服務端管理。

請參閱[免責與使用聲明](docs/terms.md)，了解內容權利、計算結果的使用限制與 API 使用規範。

## 鳴謝

感謝以下專案與維護者的開源分享、資料服務及研究成果，讓本站得以持續開發與完善。

### 開發啟發

- **[WhY15w/seer-info-summary](https://github.com/WhY15w/seer-info-summary)**：其賽爾號資訊整合與開源分享，是本站開發及持續分享成果的重要啟發。

### 資料與工具

- **[SeerAPI](https://github.com/SeerAPI/seerapi)**：提供本站圖鑑與工具使用的遊戲資料。
- **[賽爾號 Wiki](https://wiki.biligame.com/seer/)**：提供部分百科內容、魂印圖片與資料核對參考。

### 後端協議參考

- **[Nattsu39/ironsbot](https://github.com/Nattsu39/ironsbot)** 與 **[Murmansk5000/IronsBot](https://github.com/Murmansk5000/IronsBot)**：本站共用 Bot 後端的陸服協議、登入流程與部分玩家戰績欄位參考來源。
- **[oldml/saixiaoxi](https://github.com/oldml/saixiaoxi)**：上述 IronsBot 登入實作所註明的上游來源。

以上分別列出本站的開發啟發、資料來源與後端技術參考。感謝原作者與社群的累積；相關程式、資料及素材的權利與授權條件仍依各來源規定，本節不取代其版權與授權聲明。
