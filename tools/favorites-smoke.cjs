// Run after syncing local snapshots. Set PLAYWRIGHT_MODULE and SUPABASE_SDK_PATH as for member-auth-smoke.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe" });
    try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 850 }, reducedMotion: "reduce" });
        page.setDefaultTimeout(8000);
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        const user = crypto.randomUUID();
        await page.addInitScript(id => {
            localStorage.setItem("sb-fytveoihtxudmqxqjbqf-auth-token", JSON.stringify({
                access_token: "mock", refresh_token: "mock", expires_at: Date.now()/1000 + 3600, token_type: "bearer", user: { id }
            }));
        }, user);
        const tables = {
            user_favorites: [4677, 898, 895, 897, 896, 40001, 999999].map((id, i) => ({
                item_id: id, item_type: id < 1000 ? "skin" : id === 40001 ? "mintmark" : "pet",
                created_at: new Date(Date.now() - i * 1000).toISOString()
            })),
            user_collections: [{ id: "first", name: "常用" }],
            user_collection_items: []
        };
        let attempts = 0, failSkinDelete = true;
        await page.route("**/*", route => {
            const request = route.request();
            const url = new URL(request.url());
            const file = path.basename(url.pathname);
            if (url.hostname === "localhost") {
                if (url.pathname.startsWith("/data/mintmarks/")) {
                    if (file === "manifest.json" && !attempts++) return route.fulfill({ status: 503 });
                    return route.fulfill({ path: path.join("tmp/mintmarks", file) });
                }
                return route.fulfill({ path: "." + url.pathname }).catch(() => route.abort());
            }
            if (file === "supabase.js") return route.fulfill({ path: process.env.SUPABASE_SDK_PATH });
            if (url.pathname.includes("opencc-js")) return route.fulfill({
                contentType: "text/javascript", body: "export const Converter = () => value => value;"
            });
            if (url.hostname === "api.seerapi.com" && url.search === "?limit=1") return route.fulfill({ json: { count: 0, results: [] } });
            if (!url.hostname.endsWith(".supabase.co")) return route.abort();
            if (!tables[file]) return route.fulfill({ json: file === "is_admin" ? false : [] });
            if (request.method() === "DELETE" && url.searchParams.has("item_id") && url.searchParams.get("item_id").startsWith("in.")) {
                const item_type = url.searchParams.get("item_type").slice(3);
                if (item_type === "skin" && failSkinDelete) {
                    failSkinDelete = false;
                    return route.fulfill({ status: 403, json: { code: "42501" } });
                }
                const ids = url.searchParams.get("item_id").slice(4, -1).split(",");
                return route.fulfill({ json: ids.map(id => ({ item_type, item_id: +id })) });
            }
            if (request.method() !== "GET") {
                const data = request.postDataJSON();
                return route.fulfill({ json: Array.isArray(data) ? data : { ...data, id: "new" } });
            }
            const rows = url.searchParams.get("user_id") === "eq." + user ? tables[file] : [];
            return route.fulfill({ json: rows, headers: {
                "access-control-expose-headers": "Content-Range", "content-range": "*/" + rows.length
            } });
        });

        const click = selector => page.locator(selector).click();
        const visible = selector => page.locator(selector).waitFor();
        const card = id => '[title*="#' + id + ' "]';
        const close = async selector => {
            await page.keyboard.press("Escape");
            await page.locator(selector).waitFor({ state: "hidden" });
        };
        await page.goto("http://localhost:5500/favorites.html");
        await visible('.fav-message:has-text("刻印圖鑑載入失敗")');
        await visible(card(4677) + ":enabled");
        assert.ok(await page.locator(card(40001)).isDisabled());
        assert.match(await page.innerText(card(999999)), /查無/);
        await page.fill(".fav-search input", "missing");
        await click(".fav-message button");
        await page.fill(".fav-search input", "");
        await visible(card(40001) + ":enabled");
        assert.equal(attempts, 2);
        assert.equal(await page.locator(".mintmark-detail").count(), 1);
        await click("#fav-add");
        await page.fill("#favorite-dialog input", "新分類");
        await click("#favorite-dialog fieldset button");
        await click('nav button[title="新分類"]');
        await click("#fav-edit");
        await page.fill("#favorite-dialog input", "改名");
        await click("#favorite-dialog fieldset button:first-of-type");
        await visible('nav button[title="改名"]');
        await click("#fav-edit");
        await click("#favorite-dialog .fav-danger");
        assert.ok(await page.locator("#favorite-dialog .dialog-actions").evaluate(bar => {
            const [cancel, confirm] = bar.children;
            return document.activeElement === cancel && cancel.offsetTop === confirm.offsetTop
                && confirm.offsetLeft > cancel.offsetLeft && confirm.offsetWidth < bar.clientWidth;
        }));
        await click("#favorite-dialog .fav-danger");
        await visible('#favorites-section h2:text-is("全部收藏")');
        const box = id => ".fav-item:has(" + card(id) + ") .fav-check";
        const batch = text => text === "全選" ? ".selection-toolbar input" : '.selection-toolbar button:text-is("' + text + '")';
        const checked = () => page.locator(".fav-check:checked").count();
        const before = await page.locator(card(4677)).boundingBox();
        await page.locator(box(4677)).press("Space");
        assert.equal(await checked(), 1);
        assert.ok(await page.locator(batch("全選")).evaluate(box => box.indeterminate));
        await page.getByRole("button", { name: "清除選取" }).click();
        assert.equal(await checked(), 0);
        await page.locator(box(4677)).press("Space");
        assert.deepEqual(await page.locator(card(4677)).boundingBox(), before);
        await click(card(4677));
        await visible("#seer-pet-info-modal");
        await close("#seer-pet-info-modal");
        assert.equal(await checked(), 1);
        await click(box(999999));
        await click(".fav-mode button:last-child");
        assert.ok(await page.evaluate(() => {
            const center = selector => {
                const rect = document.querySelector(selector).getBoundingClientRect();
                return rect.left + rect.width / 2;
            };
            return Math.abs(center(".selection-toolbar input") - center(".fav-check")) < 0.1;
        }));
        await page.selectOption("#fav-sort", "id", { force: true });
        assert.equal(await checked(), 2);
        await click(batch("加入收藏夾"));
        await click("#favorite-dialog label");
        await page.fill(".fav-create input", "第二組");
        await click(".fav-create button");
        await visible("#favorite-dialog label:nth-of-type(2) input:checked");
        await click('#favorite-dialog button:text-is("確認加入")');
        await visible(batch("全選"));

        await click('nav button[title="常用"]');
        assert.equal(await page.locator(".fav-item").count(), 2);
        await click(box(999999));
        await click(batch("從此收藏夾移除"));
        await visible(batch("全選"));
        assert.equal(await page.locator(".fav-item").count(), 1);
        await click('nav button[title="全部收藏"]');
        await click('nav button[title="第二組"]');
        assert.equal(await page.locator(".fav-item").count(), 2);
        await click(batch("全選"));
        await click('nav button[title="全部收藏"]');
        assert.equal(await checked(), 0);
        await click(box(999999));
        await click(box(895));
        await click(batch("取消收藏"));
        await visible('#favorite-dialog p:has-text("2 項")');
        await click("#favorite-dialog .fav-danger");
        await page.locator(card(999999)).waitFor({ state: "detached" });
        await visible('.site-toast:has-text("未完成 1 項")');
        assert.equal(await checked(), 1);
        assert.ok(await page.locator(box(895)).isChecked());
        await click(batch("取消收藏"));
        await click("#favorite-dialog .fav-danger");
        await page.locator(card(895)).waitFor({ state: "detached" });
        await click(".fav-mode button:first-child");
        await click(card(4677));
        await visible("#seer-pet-info-modal .favorite-heart");
        assert.deepEqual(await page.locator("#seer-pet-info-modal .favorite-heart").evaluate(node => {
            const style = getComputedStyle(node);
            return [style.width, style.height];
        }), ["74px", "36px"]);
        assert.equal(await page.evaluate(() => [...document.styleSheets].flatMap(sheet =>
            [sheet.href, ...Array.from(sheet.cssRules, rule => rule.href)]
        ).filter(url => url?.includes("19-pet-catalog.css")).length), 1);
        await click("#seer-pet-info-modal .favorite-heart");
        await click("#favorite-dialog .fav-danger");
        await page.locator(card(4677)).waitFor({ state: "detached" });
        await page.locator("#favorite-dialog").waitFor({ state: "hidden" });
        await visible("#seer-pet-info-modal .favorite-heart[aria-pressed=false]");
        await close("#seer-pet-info-modal");
        await click(card(40001));
        await visible(".mintmark-detail-body .seal-detail-table");
        await click(".mintmark-detail .favorite-heart");
        await page.locator(card(40001)).waitFor({ state: "detached" });
        await visible(".mintmark-detail");
        await close(".mintmark-detail");

        for (const width of [1024, 390, 320]) {
            await page.setViewportSize({ width, height: 450 });
            await page.evaluate(() => document.documentElement.dataset.theme = "dark");
            await click(batch("全選"));
            await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
            const layout = await page.evaluate(() => {
                const bar = document.querySelector(".selection-actions").getBoundingClientRect();
                const last = document.querySelector(".fav-item:last-child").getBoundingClientRect();
                const box = document.querySelector(".fav-check");
                return [document.documentElement.scrollWidth <= innerWidth,
                    innerWidth > 900 || (bar.bottom === innerHeight && last.bottom <= bar.top),
                    getComputedStyle(box, "::before").borderRadius, getComputedStyle(box, "::after").borderRightColor];
            });
            assert.deepEqual(layout, [true, true, "50%", "rgb(255, 255, 255)"]);
            await click(batch("全選"));
        }
        await click(box(898));
        await click(".fav-mode button:last-child");
        await click("#fav-type button[value=skin]");
        assert.equal(await checked(), 0);
        await page.fill(".fav-search input", "89");
        await click(batch("全選"));
        assert.equal(await checked(), 3);
        assert.equal(await page.locator(".selection-actions").evaluate(el => getComputedStyle(el).position), "fixed");
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await click(batch("全選"));
        await click(box(898));
        await page.fill(".fav-search input", "896");
        assert.equal(await checked(), 0);
        await page.fill(".fav-search input", "89");
        await page.selectOption("#fav-sort", "id", { force: true });
        await page.locator(card(896)).scrollIntoViewIfNeeded();
        const y = await page.evaluate(() => scrollY);
        assert.ok(y > 0);
        await click(card(896));
        await click(".gallery-next");
        await visible('.gallery-id:text-is("#897")');
        await click("#skin-gallery .favorite-heart");
        await page.locator(card(897)).waitFor({ state: "detached" });
        await click(".gallery-next");
        await visible('.gallery-id:text-is("#898")');
        await click(".gallery-prev");
        assert.equal(await page.innerText(".gallery-id"), "#896");
        await close("#skin-gallery");
        assert.equal(await page.inputValue(".fav-search input"), "89");
        assert.equal(await page.inputValue("#fav-sort"), "id");
        await visible("#fav-type button[value=skin][aria-pressed=true]");
        assert.equal(await page.evaluate(() => scrollY), y);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await click(box(896));
        await click(card(896));
        await visible("#skin-gallery");
        await page.evaluate(async () => {
            const { favorites } = await import("/js/account/favorites.js");
            const { supabaseClient } = await import("/js/supabase.js");
            await favorites.connect(supabaseClient, crypto.randomUUID());
        });
        await visible('.fav-message:has-text("尚無收藏")');
        assert.equal(await page.locator(".selection-toolbar.active").count(), 0);
        await page.locator("#skin-gallery").waitFor({ state: "hidden" });
        assert.equal(await page.locator(".fav-item").count(), 0);
        assert.equal(await page.locator(".fav-mobile option").count(), 1);
        assert.equal(await page.inputValue(".fav-search input"), "");
        // Exercise local quota checks with a separate store and no writable client.
        await page.evaluate(async () => {
            const { createFavorites } = await import("/js/account/favorites.js");
            const store = createFavorites();
            const rows = {
                user_favorites: Array.from({ length: 250 }, (_, i) => ({ item_type: "pet", item_id: i + 1 })),
                user_collections: Array.from({ length: 10 }, (_, i) => ({ id: String(i), name: String(i) }))
            };
            rows.user_collection_items = ["0", "1", "2"].flatMap(collection_id =>
                rows.user_favorites.map(row => ({ ...row, collection_id })));
            await store.connect({ from(table) {
                return {
                    select() { return this; }, eq() { return this; }, order() { return this; },
                    range(start, end) { return { data: rows[table].slice(start, end + 1), count: rows[table].length }; }
                };
            } }, "mock");
            await store.change("favorite", { key: "skin:1" });
            await store.change("create", { name: "額外" });
            await store.change("classify", { key: "pet:1", folder: "3" });
        });
        for (const limit of [250, 10, 750]) await visible('.site-toast[data-type=warning]:has-text("' + limit + '")');
        await page.evaluate(async id => {
            const { favorites } = await import("/js/account/favorites.js");
            const { supabaseClient } = await import("/js/supabase.js");
            await favorites.connect(supabaseClient, id);
        }, user);
        await visible(card(4677));
        await page.evaluate(async () => {
            const { favorites } = await import("/js/account/favorites.js");
            await favorites.connect(null);
        });
        await visible('.fav-message:has-text("登入後查看收藏")');
        assert.equal(await page.locator(".fav-item").count(), 0);
        assert.equal(await page.locator(".fav-mobile option").count(), 1);
        assert.deepEqual(errors, []);
        console.log("Favorites smoke passed");
    } finally {
        await browser.close();
    }
})();
