# 會員培養配置介接

模擬培養透過現有會員 Session 按需存取 `public.user_training_builds`。清單依 `updated_at` 降冪排列，每人上限 100 筆。同一精靈可以有多個方案，識別時使用配置 UUID。新增只傳 `name`、`note`、`config`，使用 `.select().single()` 取得初版。刪除依 UUID 篩選並取回 id，必須恰好一筆且符合原 UUID。

## 培養配置 v1 至 v3

v1 的 15 個欄位為 `v、pet、skin、nature、iv、ev、team、hp、year、mint、suit、eye、title、mode、awakened`。v2 將 `v` 設為 2，只新增 `skills`，共 16 個欄位。各版都拒絕未知欄位，其他欄位限制和大小上限不變。分享連結的 build 參數使用無填充的 Base64URL，最多 2048 字元。

`"skills": [12345, 12346, null, null]` 代表依序裝備兩招，第三、四欄空白。陣列長度必須為 4，每格僅限 null 或 1～99999999 的整數。非空 ID 不得重複。允許全空或中間留空，不排序或壓縮，不在此陣列儲存技能名稱、描述、物件或第五技能。

v3 保留 v2 全部欄位，將 `v` 改為 3，只新增必填欄位 `fifthSkill`，共 17 個欄位。資料庫驗證函式需同時接受三版，部署前須確認支援 v3。以下為 JSON 值，缺少鍵與明確的 null 意義不同。

| fifthSkill | 意義 |
| --- | --- |
| `"auto"` | 依目前狀態列出可用第五技能，不指定 ID |
| `null` | 不攜帶 |
| 1～99999999 的整數 | 指定第五技能，不得與 skills 內的 ID 重複 |

前端透過精靈和技能快照檢查指定 ID 是否具有 is_fifth 且符合覺醒狀態。指定技能失效或載入失敗時中止還原，不降級為自動。

- 讀取 v1 時，編輯器將配招初始化為四個空欄。比較未儲存變更時，v1 等同四格全空的 v2。v1 與 v2 的第五技能視為自動，只有明確變更才標示未儲存。從模擬培養儲存或分享時輸出 v3。配置庫改名、改備註、複製和直接分享沿用原始 config，不批次遷移。
- 依精靈本身的 skill 參照驗證。未覺醒時排除 is_advanced，is_fifth 不可配入一般技能槽。特殊習得和道具習得依圖鑑標示，不推斷玩家已解鎖。切換覺醒狀態時，若原本指定的第五技能已不可用，改回自動。更換精靈時重新配招，切回覺醒前只移除不適用技能，換皮膚保留配招。
- 還原透過共用圖鑑快照與既有備援讀取已配技能，驗證成功後才套用。無法確認合法性時中止還原，保留編輯內容。技能分頁按需載入其餘技能。PNG 不含配招，匯出不變更配置。

## 更新契約

站長已在正式資料庫確認 `public.update_training_build(uuid, integer, text, text, jsonb)` 透過公開包裝函式呼叫 `private_member.update_training_build`。回傳型別為 `user_training_builds`，`proretset = false`。前端僅呼叫 `supabase.rpc("update_training_build", args)`，禁止直接 UPDATE 或 upsert。

| 參數 | 型別 | 內容 |
| --- | --- | --- |
| p_id | uuid | 目前配置 UUID |
| p_expected_revision | integer | 上次成功讀取或儲存的版號 |
| p_name | text | 名稱，去除首尾空白後 1～30 字 |
| p_note | text | 選填備註，最多 200 字 |
| p_config | jsonb | js/training/share-config.js 的 v1、v2 或 v3 配置 |

接受單筆物件及相容的單元素陣列。空值、空陣列、多筆、會員或配置 UUID 不符、配置內容不符、版號未恰好加一都不能視為成功。比較 JSONB 時忽略物件鍵順序，保留刻印與技能槽位順序。新增版號應為 1。所有權、額度、精靈編號、版號與時間由資料庫管理。

遇到 40001 保留原版號，讓會員選擇重新讀取或另存。P0002 重新取得清單並保留編輯內容。只有明確收到 training_build_limit_reached 或新增前已確認有 100 筆時才提示額度已滿。其他 23514 表示伺服器驗證失敗，保留草稿及原版號供重試。切換會員立即捨棄舊請求結果。禁止把私人欄位寫入公開連結或本機儲存。

## 我的培養配置

清單與快速讀取共用 training-builds.js。完整清單達 100 筆時先阻止新增，資料庫仍負責最終檢查。名稱與備註編輯沿用更新 RPC，傳入開啟時的原始 config 和 revision。副本使用新增流程。只有開啟預覽才透過 resolveShareConfig 解析裝備及計算能力值，結果只供顯示。

跨頁只傳配置 UUID，模擬培養重新依目前工作階段查詢並核對 user_id、id 和 revision，再建立編輯基準。公開分享僅編碼 config，支援 v1、v2 與 v3。批次刪除在 RLS 下以本人 user_id 和所選 UUID 集合篩選，只移除回傳確認的 UUID，未確認項目保留選取。單筆刪除只影響該筆。

已由站長唯讀查證正式資料庫外鍵 `user_training_builds_user_id_fkey`，由 `public.user_training_builds.user_id` 參照 `auth.users(id) ON DELETE CASCADE`（confdeltype = c）。成功刪除會員帳號會自動移除全部配置，前端無須另行刪除。

## 本機驗證

執行 `node --test tests/training-builds.test.mjs tests/training-share.test.mjs`。設定 PLAYWRIGHT_MODULE 和 SUPABASE_SDK_PATH（與 js/supabase.js 同版 UMD）後，執行 `node tools/training-builds-smoke.cjs`。瀏覽器腳本攔截網路請求並模擬會員與資料表，涵蓋配招、v1／v2／v3 分享、指定及不攜帶第五技能、圖片提示、快速讀取、配置庫、跨頁更新、部分刪除失敗、額度、圖鑑異常及工作階段切換。登入暫時失效時清除名稱、備註和編輯綁定，保留未儲存的培養參數。主動登出或換人登入則清除原會員的培養草稿。
