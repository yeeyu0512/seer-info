# 會員培養配置介接

模擬培養透過現有會員 Session 按需存取 `public.user_training_builds`。清單依 `updated_at` 降冪排列，每人上限 100 筆。同一精靈可以有多個方案，識別時使用配置 UUID。新增只傳 `name`、`note`、`config`，使用 `.select().single()` 取得初版。刪除依 UUID 篩選並取回 id，必須恰好一筆且符合原 UUID。

## 更新契約

站長已在正式資料庫確認 `public.update_training_build(uuid, integer, text, text, jsonb)` 透過公開包裝函式呼叫 `private_member.update_training_build`。回傳型別為 `user_training_builds`，`proretset = false`。前端僅呼叫 `supabase.rpc("update_training_build", args)`，禁止直接 UPDATE 或 upsert。

| 參數 | 型別 | 內容 |
| --- | --- | --- |
| p_id | uuid | 目前配置 UUID |
| p_expected_revision | integer | 上次成功讀取或儲存的版號 |
| p_name | text | 名稱，去除首尾空白後 1～30 字 |
| p_note | text | 選填備註，最多 200 字 |
| p_config | jsonb | js/training/share-config.js 的 v1 配置 |

接受單筆物件及相容的單元素陣列。空值、空陣列、多筆、會員或配置 UUID 不符、配置內容不符、版號未恰好加一都不能視為成功。比較 JSONB 時忽略物件鍵順序，保留刻印槽位順序。新增版號應為 1。所有權、額度、精靈編號、版號與時間由資料庫管理。

遇到 40001 保留原版號，讓會員選擇重新讀取或另存。P0002 重新取得清單並保留編輯內容。23514 提示額度已滿。切換會員立即捨棄舊請求結果。禁止把私人欄位寫入公開連結或本機儲存。

## 我的培養配置

清單與快速讀取共用 training-builds.js。完整清單達 100 筆時先阻止新增，資料庫仍負責最終檢查。名稱與備註編輯沿用更新 RPC，傳入開啟時的原始 config 和 revision。副本使用新增流程。只有開啟預覽才透過 resolveShareConfig 解析裝備及計算能力值，結果只供顯示。

跨頁只傳配置 UUID，模擬培養重新依目前工作階段查詢並核對 user_id、id 和 revision，再建立編輯基準。公開分享僅編碼 v1 config。批次刪除在 RLS 下以本人 user_id 和所選 UUID 集合篩選，只移除回傳確認的 UUID，未確認項目保留選取。單筆刪除只影響該筆。

已由站長唯讀查證正式資料庫外鍵 `user_training_builds_user_id_fkey`，由 `public.user_training_builds.user_id` 參照 `auth.users(id) ON DELETE CASCADE`（confdeltype = c）。成功刪除會員帳號會自動移除全部配置，前端無須另行刪除。

## 本機驗證

執行 `node --test tests/training-builds.test.mjs tests/training-share.test.mjs`。設定 PLAYWRIGHT_MODULE 和 SUPABASE_SDK_PATH（與 js/supabase.js 同版 UMD）後，執行 `node tools/training-builds-smoke.cjs`。瀏覽器腳本攔截網路請求並模擬會員與資料表，涵蓋快速讀取、配置庫、跨頁更新、部分刪除失敗、額度、圖鑑異常及工作階段切換。登入暫時失效時清除名稱、備註和編輯綁定，保留未儲存的培養參數。主動登出或換人登入則清除原會員的培養草稿。
