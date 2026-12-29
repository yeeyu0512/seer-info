# 會員培養配置介接

模擬培養透過現有會員 Session 按需存取 `public.user_training_builds`。清單依 `updated_at` 降冪排列，每人上限 100 筆。同一精靈可以有多個方案，識別時使用配置 UUID。新增使用有效會員工作階段呼叫 `create_training_build`。刪除依 UUID 篩選並取回 id，必須恰好一筆且符合原 UUID。

## 培養配置 v1 至 v7

v1 的 15 個欄位為 `v、pet、skin、nature、iv、ev、team、hp、year、mint、suit、eye、title、mode、awakened`。v2 將 `v` 設為 2，只新增 `skills`，共 16 個欄位。各版都拒絕未知欄位，其他欄位限制和大小上限不變。分享連結的 build 參數使用無填充的 Base64URL，最多 2048 字元。

`"skills": [12345, 12346, null, null]` 代表依序裝備兩招，第三、四欄空白。陣列長度必須為 4，每格僅限 null 或 1～99999999 的整數。非空 ID 不得重複。允許全空或中間留空，不排序或壓縮，不在此陣列儲存技能名稱、描述、物件或第五技能。

v3 保留 v2 全部欄位，將 `v` 改為 3，只新增必填欄位 `fifthSkill`，共 17 個欄位。以下為 JSON 值，缺少鍵與明確的 null 意義不同。

| fifthSkill | 意義 |
| --- | --- |
| `"auto"` | 依目前狀態列出可用第五技能，不指定 ID |
| `null` | 不攜帶 |
| 1～99999999 的整數 | 指定第五技能，不得與 skills 內的 ID 重複 |

前端透過精靈和技能快照檢查指定 ID 是否具有 is_fifth 且符合覺醒狀態。指定技能失效或載入失敗時中止還原，不降級為自動。

v4 新增必填欄位 `skillStone`，共 18 個欄位。配置上限 2048 bytes。未攜帶時填 null。v1 至 v3 禁止此欄位，讀取與比對時視同 null。

例如 `{"slot":3,"id":5,"attackType":"physical","effectId":1}` 將草石之力-S 放在第四欄。物件僅接受這四個鍵。slot 為 0～3 的整數，skills 同位置必須是 null。attackType 接受 physical 或 special。id 與非空的 effectId 都是 1～99999999 的整數。技能石和技能可使用相同編號。effectId 為 null 時無額外效果。

執行 `node tools/prepare-training-stones.mjs` 依圖鑑版本讀取 SeerAPI 的 skill_stone 與 skill_stone_category，核對分類並產生 data/training-stones.json。選項以各石頭的外層 inner_id 為鍵，顯示內層戰鬥效果 info。prob 只代表取得機率，快照省略此欄位。前端依快照驗證屬性、技能石和效果，無法確認時中止還原。自動第五技能候選僅於開啟配置詳情的技能分頁時查詢。

v5 保留 v4 欄位並新增必填的 `gems`，共 19 個欄位。三格按刻印位置排列，例如 `[{"id":1800001,"skillId":12345},{"id":1800201,"skillId":null},null]`。未裝備刻印的格子只能為 null。每顆寶石只存完整道具 ID 和普通技能 ID，未綁定時 skillId 為 null。同一技能限綁一顆，不接受第五技能或技能石。舊版還原和比對時視為三格全空。

v6 繼承 v5 並新增必填的 `trait`，共 20 個欄位。未選為 null，已選例如 `{"id":49,"star":0}`。前端核對群組和可選星級，按 JSONB 文字格式計算 UTF-8 大小，最多 2048 bytes。舊版讀取時視為未選。詳見[通用特性整合](training-traits-integration.md)。

v7 沿用 v6 全部 20 欄與 2048 bytes 上限，保留通用特性。寶石的 `skillId` 可為 null（未綁定）、已裝備的普通技能正整數 ID，或僅限 v7 且已裝備技能石時使用的 `"stone"`，例如 `{"id":1800205,"skillId":"stone"}`。每個目標限一顆，不含第五技能。技能石移位保留綁定，卸下、更換 ID、攻擊類型或額外效果時僅解除綁定。舊版先按原契約驗證，指紋補齊至 v7 再比對。

站長已套用 `support_training_build_v7_stone_gems`。發布前執行 `npm run build:html`，將各頁 import map 與模組一起更新，確認模擬培養、我的配置及配置廣場使用相同的版本化解析器。舊分頁需重新整理才能讀取 v7，重新整理前先保留草稿。

執行 `node tools/prepare-training-gems.mjs` 依圖鑑版本讀取 SeerAPI 的 gem 和 gem_category。各級使用自己的 effect.info、效果 ID 和參數，圖片取自 assets/icons/gems。資料不全或缺圖時保留已驗證快照。寶石效果僅供顯示，不加入能力值。

- 讀取 v1 時，編輯器將配招初始化為四個空欄。比較未儲存變更時，v1 等同四格全空的 v2。v1 與 v2 的第五技能視為自動，只有明確變更才標示未儲存。新建、更新、複製及產生新分享快照時輸出 v7。既有配置不批次遷移，短網址仍指向已儲存版本。
- 依精靈本身的 skill 參照驗證。未覺醒時排除 is_advanced，is_fifth 不可配入一般技能槽。特殊習得和道具習得依圖鑑標示，不推斷玩家已解鎖。切換覺醒狀態時，若原本指定的第五技能已不可用，改回自動。更換精靈時重新配招，切回覺醒前只移除不適用技能，換皮膚保留配招。
- 還原透過共用圖鑑快照與既有備援讀取已配技能，驗證成功後才套用。無法確認合法性時中止還原，保留編輯內容。技能分頁按需載入其餘技能。
- PNG 匯出預覽預設勾選「包含技能配置」，顯示四個一般技能欄位（支援技能石）與第五技能。已配置的技能會列出名稱、類別、威力與 PP。第五技能未配置時，依狀態顯示「不攜帶」、「未指定」或「無第五技能」。
- 取消勾選即可產生不含配招的預覽。複製圖片與下載圖片均使用當前預覽，匯出不會變更培養配置。

## 更新契約

站長已在正式資料庫確認 `public.update_training_build(uuid, integer, text, text, jsonb)` 透過公開包裝函式呼叫 `private_member.update_training_build`。回傳型別為 `user_training_builds`，`proretset = false`。前端僅呼叫 `supabase.rpc("update_training_build", args)`，禁止直接 UPDATE 或 upsert。

| 參數 | 型別 | 內容 |
| --- | --- | --- |
| p_id | uuid | 目前配置 UUID |
| p_expected_revision | integer | 上次成功讀取或儲存的版號 |
| p_name | text | 名稱，去除首尾空白後 1～30 字 |
| p_note | text | 選填備註，最多 200 字 |
| p_config | jsonb | js/training/share-config.js 的 v1 至 v7 配置 |

接受單筆物件及相容的單元素陣列。空值、空陣列、多筆、會員或配置 UUID 不符、配置內容不符、版號未恰好加一都不能視為成功。比較 JSONB 時忽略物件鍵順序，保留刻印與技能槽位順序。新增版號應為 1。所有權、額度、精靈編號、版號與時間由資料庫管理。

遇到 40001 保留原版號，讓會員選擇重新讀取或另存。P0002 重新取得清單並保留編輯內容。只有明確收到 training_build_limit_reached 或新增前已確認有 100 筆時才提示額度已滿。其他 23514 表示伺服器驗證失敗，保留草稿及原版號供重試。切換會員立即捨棄舊請求結果。禁止把私人欄位寫入公開連結或本機儲存。

## 我的培養配置

清單與快速讀取共用 training-builds.js。完整清單達 100 筆時先阻止新增，資料庫仍負責最終檢查。名稱與備註編輯沿用更新 RPC，傳入開啟時的原始 config 和 revision。副本使用新增流程。只有開啟預覽才透過 resolveShareConfig 解析裝備及計算能力值，結果只供顯示。

跨頁只傳配置 UUID，模擬培養重新依目前工作階段查詢並核對 user_id、id 和 revision，再建立編輯基準。公開分享僅編碼 config，支援 v1 至 v7。批次刪除在 RLS 下以本人 user_id 和所選 UUID 集合篩選，只移除回傳確認的 UUID，未確認項目保留選取。單筆刪除只影響該筆。

已由站長唯讀查證正式資料庫外鍵 `user_training_builds_user_id_fkey`，由 `public.user_training_builds.user_id` 參照 `auth.users(id) ON DELETE CASCADE`（confdeltype = c）。成功刪除會員帳號會自動移除全部配置，前端無須另行刪除。

## 固定短網址與公開發布

資料庫為每筆配置分配固定短碼，舊配置保留原碼與權限。新配置預設 link，持有連結者可讀取，不列入廣場也不占公開額度。另可選 private（僅本人），public 另公開名稱、心得與作者。會員最多儲存 100 筆，其中最多公開 20 筆。修改配置、改名、撤下和重新發布都沿用原碼。

| RPC | 參數與結果 |
| --- | --- |
| create_training_build | 傳 p_name、p_note、p_config、p_visibility（預設 link，亦可選 private）。同一交易建立配置、分配短碼及權限，回傳 { build, share }。 |
| get_training_build_shares() | 登入後一次取得陣列，以 build_id 對應清單。每筆含 build_id、share_code、visibility、publication。清單與跨頁讀取共用進行中的查詢。 |
| set_training_build_sharing | 明確確認後送 p_id、p_expected_revision、p_visibility、p_public_name、p_description。公開需會員資料、1～30 字名稱及 0～500 字心得，其餘模式後兩項傳 null。回傳單筆分享資訊，不寫 config 或增加 revision。 |
| get_shared_training_build | 匿名或登入傳 p_code，回傳 share_code、visibility、name、config、description、published_at、updated_at、author。author 為 null 或含 id、display_name、avatar_type、avatar_id、is_admin。無法存取一律回傳 null。 |
| moderate_training_publication | 管理員以 p_code、p_hidden=true 隱藏發布。本階段前端不呼叫。 |

首次儲存、另存、儲存分享副本與配置庫複製均使用建立 RPC。核對會員、配置欄位、版號 1、配置 UUID、短碼、初始權限及空 publication 後，直接更新本機配置與分享資訊。建立結果不明時先重新讀取清單，不自動重送、不退回 INSERT。既有配置更新只呼叫 update_training_build，不傳分享權限。公開發布另由分享設定確認。

分享寫入逾時、斷線或回應不符時，捨棄舊查詢並以 get_training_build_shares 重新核對配置、短碼與權限。公開時還須符合 published、公開名稱和心得。無法確認時顯示待確認，可手動重新讀取，不重送寫入。讀取失敗不影響配置增刪改查。建立、變更權限及刪除後作廢過期批次，部分刪除只移除已確認項目。

publication 為 null 或含 status、public_name、description、published_at、updated_at。published 表示已發布，withdrawn 保留上次公開文字以供重新發布，hidden 禁止切換至 link 或 public。私人備註不帶入心得。23514 依訊息區分額度、文字與其他驗證失敗。分享資料獨立載入，登出或換人時清除並中止請求。

短址格式為 `https://seerinfo.app/training.html?s={share_code}`，短碼須符合 `^[A-Za-z0-9_-]{16}$`。靜態頁等待會員初始化，再透過 RPC 取得 config，沿用 v1～v7 驗證、快照及還原流程。成功後顯示「分享副本」，即使本人開啟也解除編輯綁定。儲存只會新增到目前會員名下。要更新原配置，須從本人的配置庫讀取。無效、無權限及不存在共用同一提示。原有 `?build=` 優先，未修改的 link 或 public 配置直接複製短址。私人配置可確認開啟連結分享、複製僅限本人登入的短址或分享快照。編輯中可選雲端已儲存版本的短址，或僅含目前 config 的長網址，不自動儲存。長網址是獨立快照，撤回短址權限不會使它失效。

## 配置廣場（Phase 5.3）

訪客與會員都能透過首頁、工具選單、模擬培養及配置庫開啟 `plaza.html`。河道以作者和心得為主，配置以附件呈現。列表摘要呼叫 `list_public_training_builds`。每次 24 筆，p_page 限 1 至 10000。p_sort 用 latest 或 updated，p_mode 用 null、PVP 或 PVE，p_author_id 只傳公開作者識別碼或 null。篩選變更回到第一頁，末頁縮減時重取最後有效頁。

廣場初始化時獨立呼叫一次無參數的 `get_training_plaza_summary`，匿名與登入共用。右欄顯示有效公開配置及作者總數，兩組探索清單各取最近 7 天發布且仍公開的配置數量前五名，空組省略。統計失敗只保留底部連結。搜尋、排序和翻頁不重查，重新進入廣場或發布成功後更新。精靈名稱沿用圖鑑快照，點選帶入 #編號及單一 p_pet_ids。作者沿用河道的頭像批次與快取，點選套用 p_author_id。

會員從河道開啟 `js/training/plaza-composer.js` 撰寫心得。開啟附件選擇器時才讀取本人配置和分享狀態，排除受限制的配置。每篇須附加一筆配置，沿用 `setSharing` 與版本檢查，已公開配置會更新原貼文。草稿只留在本次視窗，關閉前確認捨棄，切換帳號時清除。詳情頁在作者下方顯示公開心得，超過四行可展開。設定 `PLAZA_COMPOSER_ONLY=1` 可單獨執行廣場腳本中的模擬會員測試。

搜尋等待 300 毫秒。p_query 最多 80 個 Unicode 碼點，另用模擬培養的精靈索引從共用快照比對繁簡名稱與別名，p_pet_ids 最多 10000 筆。快照讀取失敗仍可用編號、作者或配置名稱搜尋。廣場貼文卡片不顯示寶石，開啟詳細預覽後可查看寶石與綁定技能。清單只讀摘要，切換條件會中止前一次請求。

點配置附件以短碼呼叫 `get_shared_training_build`，只接受相符短碼與 public 權限。失效時可重新整理。共用 `js/training/build-preview.js` 呈現能力、技能及裝備，廣場只顯示公開文字。作者頭像分為 default、pet、skin 和 external。前三種沿用本站圖示或圖鑑，只有 external 需要取得簽名網址。

匿名訪客和會員都能呼叫 Edge Function `public-author-avatars`。請求只帶 author_ids，每批最多 24 個不重複的公開作者 UUID。回應含 items（author_id、url、updated_at）和 expires_in（300 秒）。只接受本站 HTTPS Storage 私有桶 `public-author-avatars` 的簽名路徑。網址僅在記憶體快取，預留 5 秒，過期後按需合併重取。圖片使用 no-referrer，下載失敗保留本站圖示，過期失敗最多補取一次。

第三方頭像在登入初始化、變更來源和公開發布時，以空物件呼叫 `sync-public-avatar`。後端驗證身分、取得圖片並按需清理，結果可為 synced、fresh、not_applicable 或 profile_changed。同步失敗不阻擋會員操作。後端限制 64 KiB，每 24 小時刷新，資料庫只存路徑與中繼資料。公開介面不接收第三方帳號或原圖網址。

已選用 Discord 頭像的會員可從個人設定重新授權。站內核對原會員與綁定身分後更新頭像，同一分頁每 60 秒可發起一次。公開頭像收到 synced 或 fresh 後，同一分頁、同一次登入的頁面初始化在 24 小時內略過重複同步。頭像來源變更會重新請求，公開圖片仍依後端刷新時間更新。只改暱稱時不重傳 Discord 頭像。

載入模擬培養沿用 s 參數及分享副本流程，不帶配置 UUID。

## 本機驗證

以相同的 Playwright 與 SDK 環境執行 `node tools/training-plaza-smoke.cjs`。腳本攔截網路，以匿名訪客測試入口、列表參數、競態、失效、純文字預覽及分享副本。設定 PLAZA_SHOTS 可輸出明暗主題及各寬度的測試截圖。測試資料只存在於瀏覽器腳本。

執行 `node --test tests/training-builds.test.mjs tests/training-share.test.mjs`。設定 PLAYWRIGHT_MODULE 和 SUPABASE_SDK_PATH（與 js/supabase.js 同版 UMD）後，執行 `node tools/training-builds-smoke.cjs`。瀏覽器腳本攔截網路請求並模擬會員與資料表，涵蓋配招、v1 至 v7 分享、技能石替換與效果還原、指定及不攜帶第五技能、圖片提示、快速讀取、配置庫、跨頁更新、部分刪除失敗、額度、圖鑑異常及工作階段切換。登入暫時失效時清除名稱、備註和編輯綁定，保留未儲存的培養參數。主動登出、跨分頁 SIGNED_OUT 或換人登入則清除原會員的培養草稿。同帳號更新 token 保留編輯內容。
