# 通用特性與培養配置的整合評估

前端使用 [v7 配置合約](training-builds.md)。[Phase 1 驗收報告](training-traits-audit.md) 保留原始資料與逐星差異。後端狀態依站長提供的驗收結果記錄。

## 資料快照

以 [SeerAPI 分組與效果](https://github.com/SeerAPI/api-data/tree/7f053e57c86dee138fe98c4a2de371315ea8e563/data/v1/sharded_data) 的 pet_effect_group 和 pet_effect 為主，與圖鑑固定在同一版本。只收錄雙向引用相符且在[陸服 Flash 設定鏡像](https://github.com/SeerAPI/config-sources/blob/8847a36614166bf88deb1a577adbf64df921be0b/flash/config.xml.PetEffectXMLInfo.xml) 有效的 Stat=1 項目。兩者同屬 SeerAPI 維護，不能視為獨立實戰證據。未匯入專屬效果、魂印或其他戰鬥效果。

執行 `node tools/prepare-training-traits.mjs --build` 從固定版本重建，省略參數即可離線驗證。更新來源時須重新核對分類、總數及星級範圍。以 `node --test tests/training-traits.test.mjs` 測試錯誤資料。無需部署同步任務。

data/training-traits.json 的 schema 為 1，source 記錄兩份來源版本和取得規則出處。traits 每組含 id、name、kind、levels。id 是 SeerAPI 群組編號，跨版本更新時須比對名稱與效果 ID，防止編號重新分配。每一級保留 effectId（遊戲 Idx）、stars、description 和 alias（原始 effect_alias）。簡體原文留在資料內，顯示時沿用 convertToTraditionalChinese。零星是有效選項。逐組讀取 levels，不按編號或公式補值。

## 規則與差異

- 48 組 standard 有 CanReset=1，另 2 組 chipOnly 無此標記。[培養機制](https://wiki.biligame.com/seer/培养机制) 記載反彈（49）與吸血（50）僅能用各自的特性附體芯片取得，開啟、重組及全能轉化無法直接產生。此分類不保證當期道具供應或隨機池。
- 本版 50 組各有 0～5 星，共 300 筆。反彈依序為 20%、25%、30%、35%、40%、45% 機率反彈 60、70、80、90、100、110 點固定傷害。吸血依序恢復造成傷害的 6%、7%、8%、9%、10%、11%。[特性圖鑑](https://wiki.biligame.com/seer/性格/特性图鉴) 的反彈只列到 3 星。保留原始 4、5 星，實際升星限制仍需遊戲確認。
- 圖鑑列 52 種，其中聖靈 1021、中毒 1030、睡眠 1034 在 XML 已註解。另有圖鑑未列的亂舞（42），資料有效，組隊戰下線後適用情境待確認。
- 會心、免爆文案未給機率。瞬殺與堅硬部分星級的文案和 Wiki 實戰說明有差異。保留來源文字，不解讀參數或補算。
- 兩個資料集均無逐項圖示對照。魂印和道具圖示不可用群組編號直接代入。待確認官方映射與授權後，可於建置時驗證並存成本機圖檔，現階段省略圖示欄位。

## 維護與驗證

- `js/data/training-traits.js` 以群組 ID 對照固定名稱。更新來源時不得重新排序識別表或重用舊 ID。若遊戲下架特性，先保留原資料供歷史還原，再區分是否可新增。來源失配時建置與讀取都會中止。群組的可選星級由 allowed 管理，反彈和吸血各自暫開 0～5 星。原始效果與可選範圍分開維護。
- `js/data/training-trait-notes.js` 單獨保存 BWIKI 記載，依群組 ID 與實際星級查表。修改時核對來源，來源與未實測說明保留在文件中，無可靠補充時省略。亂舞可選，顯示組隊戰下線提示。特殊特性另顯示取得方式。純文字顯示，無圖示依賴。
- 以 `node tools/prepare-training-traits.mjs --compare` 重新取得固定版本做唯讀比對。測試見 `tests/training-share.test.mjs`。靜態 JSON 按需讀取，失敗後可重試。還原與其他資料並行解析，全部成功才套用。切星不重算能力或傷害。
- v6 使用單數 star。長網址另有 2048 字元上限，JSON 大小以 UTF-8 計入 JSONB 在冒號與逗號後的空格。更改格式時須同步檢查版本白名單、欄位及未儲存比較。

## 配置格式與相容性

v6 沿用配置 JSONB，完整繼承 v5 的 19 個欄位，新增必填的 `trait`，共 20 欄。配置 JSON 的 UTF-8 大小上限維持 2048 bytes。

- 未選時寫入 `"trait": null`。已選時例如 `"trait": {"id":49,"star":0}`，僅允許這兩個鍵。
- `id` 是 0～99999999 的整數，對應本地特性群組 `traits[].id`。`star` 是 0～5 的整數，對應該組的 `levels[].stars`。0 星有效。
- `js/training/share-config.js` 驗證結構及範圍，前端資料層再核對群組與星級組合是否存在。名稱、效果和圖示均由本地資料解析，不寫入配置。
- v1～v5 先按原版本驗證，讀取時補上 `trait: null`，還原時清除前一筆特性。後續前端新產生的配置統一輸出 v7。

## 接入位置

| 功能 | 整合行為 |
| --- | --- |
| 模擬培養 | 在 `js/data/training-snapshot.js` 沿用本機快照快取，於 `js/training/template.js` 和 `js/seer-training.js` 接入選取、清空、切換精靈與草稿重設。選取變動更新配置狀態，不傳入能力計算。 |
| 快照與還原 | 在 `js/seer-training.js` 擷取配置，在 `resolveShareConfig` 解析全部資料後才套用。未選時跳過載入。未知 ID、非法星級、快照失敗時保留目前內容，沿用取消與過期請求防護。 |
| 我的配置 | `js/account/training-builds.js` 的 `fingerprint` 依序補齊舊版本，再將 v5 正規化為 v6 空選並統一版本為 v7，避免誤報未儲存。儲存前也要驗證組合。`js/account/build-library.js` 和 `js/training/build-dialogs.js` 在改名、複製、直接分享時統一套用版本處理，無需批次回寫。 |
| 配置廣場 | 檢查 `js/training/plaza.js`、`plaza-composer.js` 的清單與發布預覽，以及共用 `build-preview.js` 詳情。清單若沒有完整配置，僅在詳情解析，避免逐筆追加請求。 |
| 公開分享 | 長網址 `?build=` 使用同一驗證器，分別測試 JSON 2048 位元組與 Base64url 2048 字元上限。短網址 `?s=` 的 `get_shared_training_build` 須保留新欄位，維持權限和副本語意。 |
| 圖片匯出 | 從 `js/seer-training.js` 傳到 `js/training/export-data.js`，由 `js/seer-training-export.js` 載圖，`js/training/export-layout.js` 排版。核對 `export-preview.js`、長名稱、缺圖及未選狀態。 |

## 雲端存檔與測試

依站長回報，Supabase 已套用 `support_training_build_v6_traits`，完成向下相容及非法資料攔截，25 筆既有配置全部通過。本階段未連線複驗，無需再次修改資料庫。由前端透過 `create_training_build` 和 `update_training_build` 的 `p_config` 傳入 v7，驗證儲存與讀回，沿用 revision 衝突處理及驗證失敗保留草稿的行為。

相關測試包含 `tests/training-share.test.mjs`、`tests/training-builds.test.mjs`、`tools/training-builds-smoke.cjs` 和 `tools/training-plaza-smoke.cjs`，涵蓋跨版本往返、空選與非法組合、變更判定、跨帳號清除、分享副本與圖片預覽。模擬 RPC 測試與資料庫實測分開記錄。
