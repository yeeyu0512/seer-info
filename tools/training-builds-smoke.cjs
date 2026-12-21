const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const path = require("node:path");

(async () => {
    const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe" });
    const page = await browser.newPage({ viewport: { width: 1440, height: 850 }, reducedMotion: "reduce", serviceWorkers: "block" });
    page.setDefaultTimeout(6000);
    const user = crypto.randomUUID(), rows = [], errors = [];
    const shares = new Map(), code = "test-code_123456";
    let gemRequests = 0, traitRequests = 0;
    let sharedConfig, writes = 0;
    const api = [], slowSuit = Promise.withResolvers();
    let suitDownloads = 0, calls = 0, partial = false, expired = false, details = 0, offline = false;
    page.on("pageerror", error => { errors.push(error.message); console.error(error); });
    try {
        await page.addInitScript(id => {
            if (location.search === "?s=test-code_123456") {
                localStorage.clear();
                return;
            }
            localStorage.setItem("sb-fytveoihtxudmqxqjbqf-auth-token", JSON.stringify({
                access_token: "mock", refresh_token: "mock", expires_at: Date.now()/1000 + 3600, token_type: "bearer", user: { id }
            }));
            Object.defineProperty(navigator, "clipboard", { value: { writeText: text => window.shared = text } });
        }, user);
        await page.route("**/*", route => {
            const request = route.request(), url = new URL(request.url()), file = path.basename(url.pathname);
            if (file === "training-gems.json") gemRequests++;
            if (file === "training-traits.json") traitRequests++;
            if (file === "training-natures.json") {
                details++;
                if (offline) return route.abort();
            }
            if (file === "training-suits.json" && url.hostname === "localhost") {
                suitDownloads++;
                return slowSuit.promise.then(() => route.fulfill({path:"data/training-suits.json"}));
            }
            if (url.pathname.startsWith("/data/mintmarks/")) return route.fulfill({json:require("./training-gem-fixture.cjs")[file]});
            if (url.hostname === "localhost") return route.fulfill({ path: "." + url.pathname }).catch(() => route.abort());
            if (file === "supabase.js") return route.fulfill({ path: process.env.SUPABASE_SDK_PATH });
            if (["newseer.61.com","wsrv.nl"].includes(url.hostname)) return file === "9999999.png" ? route.abort() : route.fulfill({
                path:"assets/site/export-logo.png", headers:{"access-control-allow-origin":"*"}
            });
            if (url.pathname.includes("opencc-js")) return route.fulfill({
                contentType: "text/javascript", body: 'export const Converter = ({to}) => value => to === "cn" ? value.replaceAll("凍傷","冻伤") : value;'
            });
            if (url.hostname === "api.seerapi.com") {
                api.push(url.pathname);
                if (file === "1") return route.fulfill({ json: {id:1,name:"測試精靈",base_stats:{atk:100,def:100,sp_atk:100,sp_def:100,spd:100,hp:100}} });
                return route.fulfill({ json: {count:0,results:[]} });
            }
            if (!url.hostname.endsWith(".supabase.co")) return route.abort();
            if (file === "get_training_build_shares") return route.fulfill({json:rows.map(row => {
                if (!shares.has(row.id)) shares.set(row.id,{build_id:row.id,share_code:crypto.randomUUID().slice(0,16),visibility:"private",publication:null});
                return shares.get(row.id);
            })});
            if (file === "get_shared_training_build") {
                const requested = request.postDataJSON().p_code;
                const ok = [code,"member_link_1234"].includes(requested);
                return route.fulfill({contentType:"application/json",body:JSON.stringify(ok ? {share_code:requested,visibility:"link",config:sharedConfig} : null)});
            }
            if (file === "set_training_build_sharing") {
                const args = request.postDataJSON(), share = shares.get(args.p_id);
                assert.equal(args.p_expected_revision,rows.find(row => row.id === args.p_id).revision);
                share.visibility = args.p_visibility;
                if (share.visibility === "public") share.publication = {status:"published",public_name:args.p_public_name,description:args.p_description};
                else if (share.publication) share.publication.status = "withdrawn";
                writes++;
                if (writes === 1) return route.fulfill({status:503,json:{message:"response lost"}});
                return route.fulfill({json:share});
            }
            if (!["user_training_builds","create_training_build","update_training_build"].includes(file))
                return route.fulfill({ json: file === "is_admin" ? false : [] });
            calls++;
            if (expired) return route.fulfill({status:401,json:{code:"PGRST301"}});
            const filter = url.searchParams.get("id");
            if (request.method() === "GET") {
                if (filter) assert.equal(url.searchParams.get("user_id"),"eq." + user);
                return route.fulfill({ json: filter ? rows.find(row => filter === "eq." + row.id) : rows });
            }
            if (request.method() === "DELETE" && filter.startsWith("in.")) {
                assert.equal(url.searchParams.get("user_id"),"eq." + user);
                const deleted = [];
                for (const row of [...rows]) if (filter.includes(row.id)) {
                    deleted.push(...rows.splice(rows.indexOf(row),1));
                    if (partial) break;
                }
                return route.fulfill({json:deleted.map(({id}) => ({id}))});
            }
            if (request.method() === "DELETE") {
                const index = rows.findIndex(row => "eq." + row.id === url.searchParams.get("id"));
                return route.fulfill({ json: index < 0 ? [] : rows.splice(index,1) });
            }
            const body = request.postDataJSON();
            if (file === "update_training_build") {
                const row = rows.find(row => row.id === body.p_id);
                if (body.p_expected_revision !== row.revision) return route.fulfill({status:409,json:{code:"40001"}});
                Object.assign(row,{name:body.p_name,note:body.p_note,config:body.p_config,revision:row.revision+1});
                return route.fulfill({json:row});
            }
            assert.equal(file,"create_training_build");
            const build = {name:body.p_name,note:body.p_note,config:body.p_config,pet_id:body.p_config.pet,
                quota_slot:rows.length+1,id:crypto.randomUUID(),revision:1,user_id:user,
                created_at:new Date().toISOString(),updated_at:new Date().toISOString()};
            const share = {build_id:build.id,share_code:crypto.randomUUID().slice(0,16),visibility:body.p_visibility,publication:null};
            shares.set(build.id,share);
            rows.unshift(build);
            return route.fulfill({json:{build,share}});
        });

        const click = selector => page.locator(selector).click();
        const visible = selector => page.locator(selector).waitFor();
        const closed = selector => page.locator(selector).waitFor({state:"hidden"});
        const checkForm = async selector => {
            const form = page.locator(selector);
            await form.locator(".dialog-primary:visible").focus();
            const styles = await form.locator("input,textarea").evaluateAll(fields => fields.map(field => {
                const css = getComputedStyle(field);
                return [css.backgroundColor, css.border, css.borderRadius, css.padding, css.font, css.color];
            }));
            assert.deepEqual(styles[0], styles[1]);
            assert.equal(styles[0][2], "10px");
            assert.equal(styles[0][3], "10px 12px");
            await form.locator("textarea").focus();
            assert.equal(await form.locator("textarea").evaluate(el => getComputedStyle(el).outlineStyle), "solid");
            assert.equal(await form.locator(".dialog-primary:visible").evaluate(el => getComputedStyle(el).backgroundColor), "rgb(0, 123, 141)");
            assert.ok(await form.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        };
        const checkConfirm = async selector => {
            const bar = page.locator(selector + " .dialog-actions");
            assert.ok(await bar.evaluate(el => {
                const [cancel, confirm] = el.children;
                return document.activeElement === cancel && cancel.offsetTop === confirm.offsetTop
                    && cancel.offsetLeft < confirm.offsetLeft && confirm.offsetWidth < el.clientWidth
                    && getComputedStyle(cancel).color !== getComputedStyle(confirm).color;
            }));
        };
        const iv = page.locator("[data-iv]");
        await page.goto("http://localhost:5500/training.html?pet=1");
        await visible(".training-pet");
        await page.waitForSelector("#logout-button:not([hidden])",{state:"attached"});
        assert.equal(calls,0);
        await click('[aria-controls="training-skills"]');
        const slot = i => '[data-skill-slot="' + i + '"]';
        const option = id => '[data-skill-id="' + id + '"]';
        const equip = async (i,id) => {
            await click(slot(i));
            await click(option(id));
            await click("[data-skill-apply]");
            await closed(".training-skill-dialog");
        };
        assert.equal(await page.locator("[data-skill-slot]").count(),4);
        await equip(0,10001);
        await click(slot(1));
        await click(option(10001));
        assert.ok(await page.isDisabled("[data-skill-apply]"));
        const skillCards = page.locator(".training-skill-dialog .seer-pet-skill");
        assert.equal(await skillCards.count(),1);
        assert.equal(await skillCards.first().locator(".seer-pet-skill-stats dd").count(),4);
        assert.ok(await skillCards.evaluateAll(items =>
            items.every(item => item.scrollHeight <= item.clientHeight + 1 && item.scrollWidth <= item.clientWidth + 1)));
        const mode = page.locator(".training-skill-dialog .seer-skill-mode button").last();
        await mode.click();
        await click(option(10002));
        assert.equal(await mode.getAttribute("aria-pressed"),"true");
        assert.match(await skillCards.innerText(),/#10002/);
        await page.keyboard.press("Escape");
        await closed(".training-skill-dialog");
        assert.match(await page.innerText(slot(1)),/選擇技能/);
        await click(slot(1));
        await click(option(10002));
        assert.ok(await page.isVisible(".training-skill-dialog"));
        await click("[data-skill-apply]");
        await equip(1,10003);
        await click('[aria-label="下移技能 2"]');
        await equip(3,20001);
        await click('[aria-label="卸下技能 4"]');
        const skills = [10001,null,10003,null];
        const gems = [{id:1800010,skillId:10001},{id:1800205,skillId:null},{id:1800315,skillId:10003}];
        const gemSlot = i => '[data-gem-slot="' + i + '"]';
        const chooseMark = async (i,n) => {
            await click('[data-mint-slot="' + i + '"]');
            await page.locator(".training-dialog-mint").nth(n).click();
            await closed("dialog:has([data-mint-dialog-close])");
        };
        const gemDialog = page.locator(".gem-picker");
        const applyGem = async () => {
            await click(".gem-picker button:text-is('套用')");
            await closed(".gem-picker");
        };
        assert.equal(gemRequests,0);
        for (const [i,gem] of gems.entries()) {
            assert.ok(await page.isDisabled(gemSlot(i)));
            await chooseMark(i,i);
            const width = [1440,390,320][i];
            await page.setViewportSize({width,height:760});
            await page.evaluate(theme => document.documentElement.dataset.theme = theme,i ? "dark":"light");
            await click(gemSlot(i));
            await visible(".gem-categories button >> nth=0");
            if (i) await click(".gem-picker button:text-is('二代')");
            assert.equal(await page.locator(".gem-categories button").count(),i ? 23 : 13);
            if (!i) {
                for (const term of ["凍傷","冻伤"]) {
                    await page.fill(".gem-picker input",term);
                    assert.equal(await page.locator(".gem-categories button").count(),1);
                }
                await page.fill(".gem-picker input","");
            }
            if (i === 2) await page.fill(".gem-picker input",String(gem.id));
            else await page.locator(".gem-categories button").first().click();
            assert.equal(await page.locator(".gem-levels button").count(),i ? 5 : 10);
            await page.locator(".gem-levels button").last().click();
            assert.ok((await page.getAttribute(".gem-detail img","src")).endsWith("/" + gem.id + ".png"));
            if (i === 0) assert.match(await page.innerText(".gem-detail"),/30%/);
            assert.ok(await page.isHidden(".gem-bindings"));
            if (process.env.GEM_SHOTS) await gemDialog.screenshot({path:"tmp/gem-step1-"+width+".png"});
            await click(".gem-picker button:text-is('下一步')");
            if (i) assert.ok(await page.locator(".gem-bindings button").nth(1).isDisabled());
            if (gem.skillId) await page.locator(".gem-bindings button").nth(i ? 2 : 1).click();
            assert.ok(await gemDialog.evaluate(el => el.scrollWidth <= el.clientWidth+1));
            if (process.env.GEM_SHOTS) await gemDialog.screenshot({path:"tmp/gem-"+width+".png"});
            await click(".gem-picker button:text-is('上一步')");
            assert.equal(await page.locator(".gem-levels [aria-pressed=true]").getAttribute("value"),String(gem.id));
            await click(".gem-picker button:text-is('下一步')");
            await applyGem();
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        }
        assert.equal(gemRequests,1);
        await click('[aria-label="上移技能 3"]');
        await visible('.training-skill-row:has([data-skill-slot="1"]) .gem-effect');
        await click('[aria-label="卸下技能 2"]');
        assert.match(await page.textContent(gemSlot(2)),/未綁定/);
        await equip(2,10003);
        await click(gemSlot(2));
        await click(".gem-picker button:text-is('下一步')");
        await page.locator(".gem-bindings button").nth(2).click();
        await applyGem();
        await equip(2,10002);
        assert.match(await page.textContent(gemSlot(2)),/未綁定/);
        await equip(2,10003);
        await click(gemSlot(2));
        await click(".gem-picker button:text-is('下一步')");
        await page.locator(".gem-bindings button").nth(2).click();
        await applyGem();
        await click(slot(3));
        await click('.training-skill-sidebar button:has-text("技能石")');
        await click(option("stone-5"));
        await click("[data-skill-apply]");
        await closed(".training-skill-dialog");
        const bindStone = async () => {
            await click(gemSlot(1));
            await click(".gem-picker button:text-is('下一步')");
            await click(".gem-bindings button:has-text('石之力')");
            await applyGem();
        };
        await bindStone();
        await click('[aria-label="上移技能 4"]');
        await visible('.training-skill-row:has([data-skill-slot="2"]) .gem-effect');
        await click(slot(2));
        await click(option("stone-5"));
        await visible(".training-skill-detail .gem-effect");
        if (process.env.GEM_SHOTS) await page.locator(".training-skill-dialog").screenshot({path:"tmp/v7-detail.png"});
        await click('.training-skill-dialog .site-picker-trigger[aria-label="攻擊類型"]');
        await page.locator(".training-skill-dialog .site-picker-options:visible button").nth(1).click();
        await click("[data-skill-apply]");
        await closed(".training-skill-dialog");
        assert.match(await page.textContent(gemSlot(1)),/未綁定/);
        await bindStone();
        await click('[aria-label="下移技能 3"]');
        await click('[aria-label="卸下技能 4"]');
        assert.match(await page.textContent(gemSlot(1)),/未綁定/);
        await click(slot(3));
        await click('.training-skill-sidebar button:has-text("技能石")');
        await click(option("stone-5"));
        await click("[data-skill-apply]");
        await closed(".training-skill-dialog");
        await bindStone();
        gems[1].skillId = "stone";
        await click(gemSlot(0));
        await click(".gem-picker button:text-is('下一步')");
        assert.ok(await page.isDisabled(".gem-bindings button:has-text('石之力')"));
        await page.keyboard.press("Escape");
        await closed(".gem-picker");
        if (process.env.GEM_SHOTS) await page.locator(".training-mintmarks").first().screenshot({path:"tmp/gem-marks.png"});
        await page.setViewportSize({width:1440,height:850});
        await page.evaluate(() => document.documentElement.dataset.theme = "light");
        await click('[aria-controls="training-basics"]');
        const trait = {id:49,star:5};
        await click("[data-trait-open]");
        await visible('[data-trait-id="1"]');
        assert.equal(await page.locator("[data-trait-id]").count(),50);
        await click(".trait-types button:last-child");
        assert.equal(await page.locator("[data-trait-id]").count(),2);
        await page.fill(".trait-picker input","吸血");
        assert.equal(await page.locator("[data-trait-id]").count(),1);
        await page.fill(".trait-picker input","");
        await click('[data-trait-id="49"]');
        await visible('.trait-details:has-text("20%")');
        const beforeStar = [api.length,calls,gemRequests,traitRequests,details,writes];
        await click('[data-trait-star="5"]');
        await click('[data-trait-apply]');
        await page.hover('.trait-info');
        await visible('#training-trait-tip:has-text("110")');
        assert.deepEqual([api.length,calls,gemRequests,traitRequests,details,writes],beforeStar);
        await click("[data-save-build]");
        await page.fill("[data-build-save] input","<b>方案</b>");
        await page.fill("[data-build-save] textarea","私人備註");
        await checkForm("[data-build-save]");
        assert.equal(await page.textContent("[data-build-save] .note-count"), "4 / 200");
        for (const width of [320,390,1440]) {
            await page.setViewportSize({width,height:850});
            await page.evaluate(w => document.documentElement.dataset.theme = w === 320 ? "dark" : "light",width);
            await checkForm("[data-build-save]");
            assert.equal(await page.locator(".initial-access [aria-pressed=true]").getAttribute("value"),"link");
            if (process.env.SHARE_SHOTS) await page.screenshot({path:process.env.SHARE_SHOTS + "save-" + width + ".png"});
        }
        await click('.initial-access [value="private"]');
        const assigned = page.waitForResponse("**/rpc/create_training_build");
        await click("[data-create]");
        await assigned;
        await closed("[data-build-save]");
        assert.equal(rows.length,1);
        assert.equal(rows[0].config.v,7);
        assert.deepEqual(rows[0].config.trait,trait);
        await click('[data-trait-open]');
        await click('[data-trait-id="49"]');
        await click('[data-trait-star="0"]');
        await click('[data-trait-apply]');
        await visible("[data-build-status] .unsaved");
        await click("[data-trait-clear]");
        await visible("[data-build-status] .unsaved");
        await click("[data-trait-open]");
        await click('[data-trait-id="49"]');
        await click('[data-trait-star="5"]');
        await click('[data-trait-apply]');
        await closed("[data-build-status] .unsaved");
        assert.equal(traitRequests,1);
        assert.deepEqual(rows[0].config.gems,gems);
        assert.equal(rows[0].config.fifthSkill,"auto");
        assert.deepEqual(rows[0].config.skills,skills);
        const firstShare = shares.get(rows[0].id);
        assert.equal(firstShare.visibility,"private");
        await click("[data-share-config]");
        for (const width of [1440,390,320]) {
            await page.setViewportSize({width,height:720});
            await page.evaluate(w => document.documentElement.dataset.theme = w === 320 ? "dark" : "light",width);
            assert.ok(await page.locator("#build-share-options").evaluate(el => el.scrollWidth <= el.clientWidth+1));
            if (process.env.SHARE_SHOTS) await page.screenshot({path:process.env.SHARE_SHOTS + "private-" + width + ".png"});
        }
        await page.setViewportSize({width:1440,height:850});
        await click("#build-share-options button:has-text('複製私人短網址')");
        await closed("#build-share-options");
        assert.equal(await page.evaluate(() => window.shared),"https://seerinfo.app/training.html?s=" + firstShare.share_code);
        assert.equal(firstShare.visibility,"private");
        await click("[data-share-config]");
        assert.equal(writes,0);
        await click("#build-share-options button:has-text('開啟連結分享並複製')");
        await closed("#build-share-options");
        assert.equal(firstShare.visibility,"link");
        assert.equal(writes,1);
        writes = 0;
        const refreshed = page.waitForResponse("**/rpc/get_training_build_shares");
        await click("[data-load-build]");
        await refreshed;
        await visible("[data-build-list] .build-card");
        assert.equal(await page.locator("[data-build-list] .gem-summary").count(),0);
        await page.keyboard.press("Escape");
        await closed("[data-build-load]");
        await click("[data-share-config]");
        await page.waitForFunction(() => window.shared?.includes("?s="));
        await iv.fill("18");
        await click("[data-share-config]");
        await click("#build-share-options button:has-text('分享雲端')");
        await closed("#build-share-options");
        assert.ok((await page.evaluate(() => window.shared)).includes("?s="));
        await click("[data-share-config]");
        await click("#build-share-options button:has-text('分享目前編輯')");
        await closed("#build-share-options");
        assert.ok((await page.evaluate(() => window.shared)).includes("?build="));
        firstShare.visibility = "private";
        await visible("[data-build-status] .unsaved");
        assert.match(await page.textContent("[data-build-status] strong"), /方案/);
        assert.ok(await page.locator(".training-heading p").isVisible());
        assert.equal(await page.textContent("[data-build-status] small"), "目前配置");
        await click("[data-load-build]");
        const pick = "[data-build-list] button:first-child";
        await click(pick);
        await click("[data-build-confirm] [data-dismiss]");
        assert.equal(await iv.inputValue(),"18");
        await page.keyboard.press("Escape");
        await click("[data-save-build]");
        await page.route("**/rpc/update_training_build", route => route.fulfill({
            status:400, json:{code:"23514",message:"training_build_config_check"}
        }), {times:1});
        await click("[data-update]");
        await visible(".site-toast:has-text('未通過伺服器驗證')");
        assert.equal(await page.locator(".site-toast:has-text('100 筆')").count(),0);
        assert.equal(await page.inputValue("[data-build-save] textarea"),"私人備註");
        assert.equal(await iv.inputValue(),"18");
        assert.equal(rows[0].revision,1);
        await click("[data-update]");
        await closed("[data-build-save]");
        assert.equal(rows[0].revision,2);
        rows[0].revision++;
        await page.setViewportSize({width:320,height:720});
        assert.ok(await page.locator(".training-heading").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        await click("[data-save-build]");
        await click("[data-update]");
        await visible("[data-latest]");
        const warning = page.locator('.site-toast[data-type="warning"]').last();
        assert.equal(await warning.evaluate(node => {
            const range = document.createRange();
            range.selectNodeContents(node.lastChild);
            return new Set([...range.getClientRects()].filter(rect => rect.width).map(rect => rect.top)).size;
        }),2);
        assert.ok(await page.locator("[data-build-save]").evaluate(el => el.scrollWidth <= el.clientWidth+1));
        await click("[data-create]");
        await closed("[data-build-save]");
        assert.equal(rows.length,2);
        assert.equal(shares.get(rows[0].id).visibility,"link");
        assert.notEqual(shares.get(rows[0].id).share_code,firstShare.share_code);
        rows[0].revision++;
        rows[0].config.iv = 16;
        await click("[data-save-build]");
        await click("[data-update]");
        await click("[data-latest]");
        await checkConfirm("[data-build-confirm]");
        await click("[data-proceed]");
        await closed("[data-build-save]");
        assert.equal(await iv.inputValue(),"16");
        await iv.fill("12");
        rows[0].config.v = 8;
        await click("[data-load-build]");
        await page.locator(pick).first().click();
        await click("[data-proceed]");
        await visible('.site-toast[data-type="error"]');
        assert.equal(await iv.inputValue(),"12");
        await click("[data-build-load] [data-dismiss]");
        rows[0].config.v = 7;
        await page.evaluate(() => document.documentElement.dataset.theme = "dark");
        for (const width of [390,320]) {
            await page.setViewportSize({width,height:720});
            await click("[data-load-build]");
            await visible("[data-build-list] strong:first-of-type >> nth=0");
            await page.fill("[data-build-load] input","布布");
            await visible("[data-build-list] strong:first-of-type >> nth=0");
            await page.fill("[data-build-load] input","方案");
            assert.equal(await page.locator("[data-build-list] b").count(),0);
            assert.ok(await page.evaluate(() => [document.documentElement,document.querySelector("[data-build-load]"),document.querySelector("[data-build-list]")].every(el => el.scrollWidth <= el.clientWidth+1)));
            const summary = page.locator(pick).first();
            await summary.locator(".build-thumb img:not([hidden])").evaluate(image => image.decode());
            assert.ok(await summary.evaluate(el => {
                const image = el.querySelector("img"), title = el.querySelector("strong");
                const before = title.getBoundingClientRect();
                image.hidden = true;
                const after = title.getBoundingClientRect();
                image.hidden = false;
                return image.naturalWidth && before.x === after.x && before.width === after.width
                    && after.width > 100 && after.height < 30;
            }));
            if (width === 390) {
                await click("[data-build-load] [data-dismiss]");
                const originalPet = rows[0].config.pet;
                rows[0].config.pet = 9999999;
                await click("[data-load-build]");
                await visible("[data-build-list] .build-meta:has-text('9999999')");
                await summary.locator("img[hidden]").waitFor({state:"attached"});
                assert.ok(await summary.locator("strong").evaluate(el => el.clientWidth > 100 && el.clientHeight < 30));
                rows[0].config.pet = originalPet;
                await click("[data-build-load] [data-dismiss]");
            }
        }
        await page.locator(pick).first().click();
        await click("[data-proceed]");
        await closed("[data-build-load]");
        assert.equal(await iv.inputValue(),"16");
        await click("[data-share-config]");
        assert.equal(await page.evaluate(() => window.shared),"https://seerinfo.app/training.html?s=" + shares.get(rows[0].id).share_code);
        const config = rows[0].config;
        const link = "http://localhost:5500/training.html?build=" + Buffer.from(JSON.stringify(config)).toString("base64url");
        await click("[data-export-image]");
        assert.ok(await page.isChecked("[data-export-skills]"));
        await visible(".training-export-dialog");
        const preview = page.locator(".training-export-preview img:not([hidden])");
        const height = () => preview.evaluate(async image => { await image.decode(); return image.naturalHeight; },undefined,{timeout:25000});
        const expanded = await height();
        if (process.env.GEM_SHOTS) await preview.screenshot({path:"tmp/gem-export.png"});
        await click("[data-export-skills]");
        const compact = await height();
        if (process.env.GEM_SHOTS) await preview.screenshot({path:"tmp/gem-compact.png"});
        assert.ok(expanded >= compact + 260);
        await click("[data-export-skills]");
        assert.equal(await height(), expanded);
        await page.keyboard.press("Escape");
        await click("[data-save-build]");
        const authEvent = event => page.evaluate(event => {
            const key = "sb-fytveoihtxudmqxqjbqf-auth-token";
            const channel = new BroadcastChannel(key);
            channel.postMessage({event,session:event === "SIGNED_OUT" ? null : JSON.parse(localStorage.getItem(key))});
            channel.close();
        },event);
        await Promise.all([page.waitForResponse("**/rpc/is_admin"),authEvent("TOKEN_REFRESHED")]);
        assert.ok(await page.isVisible("[data-build-save]"));
        assert.equal(await iv.inputValue(),"16");
        await authEvent("SIGNED_OUT");
        await closed("[data-build-save]");
        await authEvent("SIGNED_OUT");
        await closed(".training-pet");
        assert.equal(await page.inputValue("[data-build-save] textarea"),"");
        assert.equal(await page.textContent("[data-build-status]"),"");
        await click("[data-load-build]");
        await visible("#login-modal");
        const legacy = {...config, v:1};
        delete legacy.trait;
        delete legacy.gems;
        delete legacy.skillStone;
        delete legacy.fifthSkill;
        const v2Link = new URL(link);
        v2Link.searchParams.set("build",Buffer.from(JSON.stringify({...legacy,v:2})).toString("base64url"));
        delete legacy.skills;
        const oldLink = new URL(link);
        oldLink.searchParams.set("build",Buffer.from(JSON.stringify(legacy)).toString("base64url"));
        for (const url of [link, v2Link.href, oldLink.href]) {
            await page.goto(url);
            await visible(".training-pet");
            await click('[aria-controls="training-skills"]');
            await visible('[data-skill-slot="0"]:enabled');
            await click("[data-share-config]");
            await page.waitForFunction(() => window.shared);
            const shared = new URL(await page.evaluate(() => window.shared));
            const saved = JSON.parse(Buffer.from(shared.searchParams.get("build"),"base64url"));
            assert.deepEqual(saved,{...config,skillStone:url === link ? config.skillStone : null,trait:url === link ? trait : null,gems:url === link ? gems : [null,null,null],skills:url === oldLink.href ? [null,null,null,null] : skills});
        }
        const v3 = {...config,v:3};
        delete v3.trait;
        delete v3.gems;
        delete v3.skillStone;
        const v3Link = new URL(link);
        v3Link.searchParams.set("build",Buffer.from(JSON.stringify(v3)).toString("base64url"));
        await page.goto(v3Link.href);
        await visible('[data-share-status][data-state="success"]');
        const v5 = {...config,v:5,gems:[gems[0],null,gems[2]]};
        delete v5.trait;
        for (sharedConfig of [legacy,{...legacy,v:2,skills},v3,{...v3,v:4,skillStone:null},v5,{...v5,v:6,trait},config]) {
            await page.goto("http://localhost:5500/training.html?s=" + code);
            await visible('[data-share-status][data-state="success"]');
            assert.equal(await page.textContent("[data-build-status] strong"),"");
            const label = await page.textContent("[data-trait-open]");
            if (sharedConfig.v >= 6) assert.match(label,/反[彈弹] 5 星/);
            else assert.equal(label,"未選擇");
        }
        sharedConfig = config;
        await page.goto("http://localhost:5500/training.html?s=member_link_1234");
        await visible("[data-build-status]:has-text('分享副本')");
        assert.equal(await page.locator("[data-build-status] .unsaved").count(),0);
        async function checkStatusLines(label) {
            const status = page.locator("[data-share-status]");
            for (const width of [1440,390,320]) {
                await page.setViewportSize({width,height:720});
                const lines = await status.evaluate(el => {
                    const css = getComputedStyle(el);
                    return Math.round((el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom)) / parseFloat(css.lineHeight));
                });
                assert.equal(lines,width === 1440 ? 1 : 2);
                if (process.env.SHARE_SHOTS) await status.screenshot({path:process.env.SHARE_SHOTS + label + width + ".png"});
            }
        }
        await checkStatusLines("copy");
        await click("[data-share-config]");
        assert.equal(await page.evaluate(() => window.shared),"https://seerinfo.app/training.html?s=member_link_1234");
        await iv.fill("19");
        await visible("[data-build-status] .unsaved");
        await click("[data-save-build]");
        await visible("[data-create]:has-text('儲存為我的配置')");
        assert.ok(await page.isHidden("[data-update]"));
        assert.equal(await page.inputValue("[data-build-save] textarea"),"");
        const beforeSave = structuredClone(rows);
        await click("[data-create]");
        await closed("[data-build-save]");
        assert.equal(rows.length,beforeSave.length + 1);
        assert.deepEqual(rows[0].config.trait,trait);
        assert.deepEqual(rows[0].config.gems,gems);
        assert.equal(rows.shift().config.iv,19);
        assert.deepEqual(rows,beforeSave);
        await click(gemSlot(0));
        await click(".gem-picker button:text-is('移除寶石')");
        await visible("[data-build-status] .unsaved");
        await chooseMark(1,3);
        await click('[data-mint-clear="2"]');
        assert.equal(await page.locator("[data-gem-slot] img").count(),0);
        assert.equal(await page.locator(".training-skill-row .gem-effect").count(),0);
        await page.goto("http://localhost:5500/training.html?s=0000000000000000");
        await visible('[data-share-status][data-state="error"]');
        assert.match(await page.innerText("[data-share-status]"),/私人或刪除/);
        await checkStatusLines("unavailable");
        await page.goto("http://localhost:5500/training.html?pet=2780");
        await visible(".training-pet");
        await click('[aria-controls="training-skills"]');
        const fifth = "[data-fifth-slot]";
        const selectFifth = async id => {
            await click(fifth);
            assert.equal(await page.locator(stoneTab).count(),0);
            await click(option(id));
            await click("[data-skill-apply]");
            await closed(".training-skill-dialog");
        };
        await page.setViewportSize({width:1440,height:850});
        const stoneTab = '.training-skill-sidebar button:has-text("技能石")';
        const stone = option("stone-5");
        const applySkill = async () => {
            await click("[data-skill-apply]");
            await closed(".training-skill-dialog");
        };
        await click(slot(0));
        await click(stoneTab);
        await visible(stone);
        assert.equal(await page.locator("[data-skill-id]").count(),21);
        await click(stone);
        const chooseOption = async (label, index) => {
            await click('.training-skill-dialog .site-picker-trigger[aria-label="' + label + '"]');
            await page.locator(".training-skill-dialog .site-picker-options:visible button").nth(index).click();
        };
        await chooseOption("攻擊類型",1);
        await chooseOption("額外效果",1);
        if (process.env.SKILL_SCREENSHOTS) await page.locator(".training-skill-dialog").screenshot({path:"tmp/stone-desktop.png"});
        await applySkill();
        await visible(slot(0) + ':has-text("特攻")');
        await click('[aria-label="下移技能 1"]');
        await click(slot(1));
        await visible(stone + '[aria-pressed=true]');
        assert.ok(await page.isDisabled("[data-skill-apply]"));
        assert.match(await page.innerText(".training-skill-detail"),/中毒/);
        await page.keyboard.press("Escape");
        await closed(".training-skill-dialog");
        await click(slot(2));
        await click(stoneTab);
        await click(option("stone-10"));
        await click("[data-skill-apply]");
        await checkConfirm("#replace-skill-stone");
        await click("#replace-skill-stone .dialog-actions button:first-child");
        await visible(slot(1) + ':has-text("特攻")');
        await click("[data-skill-apply]");
        await click("#replace-skill-stone .dialog-danger");
        await closed(".training-skill-dialog");
        await visible(slot(1) + ':has-text("選擇技能")');
        await visible(slot(2) + ':has-text("水石之力-S")');
        await page.setViewportSize({width:320,height:700});
        await page.evaluate(() => document.documentElement.dataset.theme = "dark");
        assert.equal(await page.locator(slot(2) + " small:last-child").innerText(),"物攻");
        assert.equal(await page.locator(slot(2)).evaluate(el => el.offsetHeight),
            await page.locator(slot(1)).evaluate(el => el.offsetHeight));
        if (process.env.SKILL_SCREENSHOTS) await page.locator("#training-skills").screenshot({path:"tmp/stone-panel.png"});
        await click(slot(2));
        await chooseOption("屬性",1);
        await chooseOption("等級",1);
        await visible(option("stone-4"));
        const fit = async label => {
            const dialog = page.locator(".training-skill-dialog");
            assert.ok(await dialog.evaluate(d => [d,...d.querySelectorAll(".training-skill-sidebar,.training-skill-detail,.training-skill-actions")]
                .every(el => el.scrollWidth <= el.clientWidth + 1)));
            if (process.env.SKILL_SCREENSHOTS) await dialog.screenshot({path:"tmp/stone-" + label + ".png"});
        };
        await fit("list");
        await click(option("stone-4"));
        await chooseOption("額外效果",1);
        await fit("detail");
        await click(".training-skill-actions .secondary-button");
        await click(option("stone-4"));
        await applySkill();
        await page.setViewportSize({width:1440,height:850});
        await selectFifth(17494);
        await visible(fifth + " img");
        await click("[data-save-build]");
        await page.fill("[data-build-save] input","第五技能測試");
        await click("[data-create]");
        await closed("[data-build-save]");
        assert.equal(rows[0].config.fifthSkill,17494);
        assert.deepEqual(rows[0].config.skillStone,{slot:2,id:4,attackType:"physical",effectId:1});
        await selectFifth("none");
        await visible("[data-build-status] .unsaved");
        await click("[data-share-config]");
        await click("#build-share-options button:has-text('分享目前編輯')");
        await page.waitForFunction(() => window.shared);
        const noFifth = await page.evaluate(() => window.shared);
        assert.equal(JSON.parse(Buffer.from(new URL(noFifth).searchParams.get("build"),"base64url")).fifthSkill,null);
        await page.goto(noFifth);
        await visible(".training-pet");
        await click('[aria-controls="training-skills"]');
        await visible(fifth + ':has-text("不攜帶")');
        await page.goto("http://localhost:5500/plaza.html");
        await visible("#plaza-section [data-publish]");
        await page.goto("http://localhost:5500/builds.html#publish");
        await visible("#fav-title:has-text('選擇要分享的配置')");
        await click('.build-card:has-text("第五技能測試")');
        await visible('#sharing-dialog [value="link"][aria-pressed=true]');
        await click('#sharing-dialog [value="public"]');
        await visible('#sharing-dialog textarea');
        await page.keyboard.press("Escape");
        await closed("#sharing-dialog");
        await page.route("**/rpc/get_training_build_shares",route => route.fulfill({status:503,json:{message:"offline"}}),{times:1});
        await page.goto("http://localhost:5500/builds.html");
        await visible(".build-card:has-text('第五技能測試') .build-visibility:has-text('讀取失敗')");
        await click('.build-card:has-text("第五技能測試")');
        await click("#build-dialog button:has-text('分享設定')");
        await click("#sharing-dialog button:has-text('重新讀取分享資訊')");
        await visible('#sharing-dialog [value="link"][aria-pressed=true]');
        await page.keyboard.press("Escape");
        await closed("#sharing-dialog");
        await click("#build-tab-1");
        await click('.build-preview .build-skill-open[aria-label*="#17494"]');
        await visible('#build-skill-dialog .seer-pet-skill-badge');
        await page.keyboard.press("Escape");
        await closed("#build-skill-dialog");
        if (process.env.SKILL_SCREENSHOTS) await page.locator("#build-panel-1").screenshot({path:"tmp/stone-preview.png"});
        await page.locator("#build-panel-1 .build-skill").nth(2).locator(".build-skill-open").click();
        await visible("#build-skill-dialog .seer-pet-skill");
        assert.match(await page.innerText("#build-skill-dialog"),/中毒/);
        await page.keyboard.press("Escape");
        await closed("#build-skill-dialog");
        await page.getByRole("button",{name:"載入模擬培養",exact:true}).click();
        await visible("[data-build-status]:has-text('第五技能測試')");
        await click('[aria-controls="training-skills"]');
        await visible(fifth + ':has-text("#17494")');
        assert.equal(await page.locator("[data-build-status] .unsaved").count(),0);
        await visible(slot(2) + ':has-text("草石之力-A")');
        await click(slot(2));
        await click('.training-skill-sidebar button:has-text("一般技能")');
        await page.locator("[data-skill-id]").first().click();
        await applySkill();
        assert.doesNotMatch(await page.innerText(slot(2)),/石之力/);
        rows.shift();
        await page.goto("http://localhost:5500/training.html");
        await page.waitForSelector("#logout-button:not([hidden])",{state:"attached"});
        await click("[data-load-build]");
        await page.locator("[data-build-list] button:last-child").first().click();
        await click("[data-proceed]");
        await page.getByText("1/100",{exact:true}).waitFor();
        assert.equal(rows.length,1);
        await click("[data-build-load] [data-dismiss]");
        const loader = page.locator("[data-build-load]");
        const results = loader.locator(".build-card");
        const filter = loader.locator("input");
        rows.push(...Array.from({length:99}, (_,i) => ({
            ...rows[0], id:crypto.randomUUID(), name:(i < 9 ? "測試分頁" : "多筆配置") + i
        })));
        await click("[data-load-build]");
        await loader.getByText("1 / 13",{exact:true}).waitFor();
        assert.equal(await results.count(),8);
        await loader.getByText("下一頁").click();
        await filter.fill("多筆配置98");
        assert.equal(await results.count(),1);
        assert.equal(await loader.locator("nav").isVisible(),false);
        await filter.fill("無匹配內容");
        assert.equal(await results.count(),0);
        await filter.fill("測試分頁");
        await loader.getByText("下一頁").click();
        assert.equal(await results.count(),1);
        await loader.locator(".build-remove").click();
        await click("[data-proceed]");
        await loader.getByText("99/100",{exact:true}).waitFor();
        assert.equal(await results.count(),8);
        assert.equal(await loader.locator("nav").isVisible(),false);
        await click("[data-build-load] [data-dismiss]");
        rows.splice(1);
        // Close a pending restore and reuse the in-flight suit request on the next attempt.
        assert.deepEqual(api,[]);
        rows[0].config.suit = 447;
        await click("[data-load-build]");
        assert.equal(suitDownloads,0);
        const started = page.waitForRequest("**/data/training-suits.json");
        await results.first().click();
        await started;
        await page.keyboard.press("Escape");
        await page.waitForSelector("[data-load-build]:enabled",{timeout:1500});
        await click("[data-load-build]");
        await results.first().click();
        await visible("[data-build-load] small:has-text('還原中')");
        slowSuit.resolve();
        await closed("[data-build-load]");
        assert.equal(suitDownloads,1);
        assert.deepEqual(api,[]);
        assert.match(await page.textContent("[data-suit-select]"),/#447/);
        rows[0].config.eye = 1301040;
        rows[0].config.title = 300;
        const original = rows[0];
        original.name = "Z方案" + "測".repeat(27);
        original.note = "";
        original.config.mode = "PVP";
        Object.assign(original.config.ev, {atk:252, spd:254, hp:4});
        rows.push({...original,id:crypto.randomUUID(),name:"A方案",config:{...original.config,mode:"base"}});
        await click("#admin-tools summary");
        details = 0;
        await click("#builds-link");
        await visible(".build-card:has-text('布布') >> nth=0");
        assert.equal(details,0);
        const cards = page.locator(".build-card");
        assert.equal(await cards.locator(".gem-icon").count(),0);
        const action = text => page.getByRole("button",{name:text,exact:true}).click();
        const search = page.locator(".fav-search input");
        const fits = () => page.evaluate(() => [...document.querySelectorAll("html,#builds-section,dialog[open],dialog[open] fieldset,.selection-toolbar")].every(el => el.scrollWidth <= el.clientWidth + 1));
        assert.equal(await cards.count(),2);
        await page.setViewportSize({width:1440,height:850});
        assert.ok(await fits());
        const createLink = page.locator(".fav-heading a.dialog-primary");
        for (const theme of ["dark", "light"]) {
            await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
            for (const hover of [false, true]) {
                if (hover) await createLink.hover();
                else await page.mouse.move(0, 0);
                await page.waitForFunction(() => getComputedStyle(document.querySelector(".fav-heading a.dialog-primary")).color === "rgb(255, 255, 255)");
            }
        }
        assert.ok(await cards.first().evaluate(el => el.clientHeight < 140 && el.querySelector("img").clientWidth >= 64));
        await page.locator(".fav-check").first().click();
        assert.ok(await page.getByLabel("全選", {exact:true}).evaluate(box => box.indeterminate));
        assert.equal(await page.locator("#build-dialog[open]").count(),0);
        assert.equal(await page.locator(".fav-check:checked").evaluate(node => getComputedStyle(node,"::before").backgroundColor),"rgb(37, 99, 235)");
        await search.fill("布布");
        assert.equal(await cards.count(),2);
        assert.equal(await page.locator(".fav-check:checked").count(),0);
        await page.setViewportSize({width:320,height:720});
        await search.fill("Z方案");
        assert.equal(await cards.count(),1);
        await search.fill("#1");
        await page.getByRole("checkbox", {name:"全選", exact:true}).click();
        await page.getByRole("checkbox", {name:"全選", exact:true}).click();
        await page.getByRole("checkbox", {name:"全選", exact:true}).click();
        await action("清單");
        assert.ok(await page.evaluate(() => {
            const center = selector => {
                const rect = document.querySelector(selector).getBoundingClientRect();
                return rect.left + rect.width / 2;
            };
            return Math.abs(center(".selection-toolbar input") - center(".fav-check")) < 0.1;
        }));
        await page.selectOption("#fav-sort","name",{force:true});
        assert.equal(await page.locator(".fav-check:checked").count(),2);
        assert.match(await cards.first().innerText(),/A方案/);
        await action("基礎");
        assert.equal(await cards.count(),1);
        assert.equal(await page.locator(".fav-check:checked").count(),0);
        await action("PVE");
        assert.equal(await cards.count(),0);
        await action("PVP");
        await cards.first().click();
        await visible(".build-preview output >> nth=0");
        assert.match(await page.textContent(".build-preview .build-fields > div:last-child"),/^通用特性反[彈弹] 5 星$/);
        assert.doesNotMatch(await page.textContent("#build-panel-0"),/遊戲說明|實戰補充|附體芯片|固定[傷伤]害/);
        if (process.env.GEM_SHOTS) await page.locator(".build-preview .build-fields").screenshot({path:"tmp/traits-build.png"});
        await page.locator("#build-tab-0").press("ArrowRight");
        await visible("#build-panel-1");
        assert.match(await page.innerText("#build-panel-1"),/撞[击擊]/);
        await page.locator(".build-skill-grid .build-skill-open").last().click();
        await visible("#build-skill-dialog .gem-effect");
        await page.keyboard.press("Escape");
        await closed("#build-skill-dialog");
        await page.locator(".build-skill-grid .build-skill-open").first().click();
        await visible("#build-skill-dialog .seer-pet-skill");
        await page.keyboard.press("Escape");
        await closed("#build-skill-dialog");
        await click("#build-tab-2");
        await visible(".build-gear");
        const markButton = page.locator(".build-preview .build-mark-open").first();
        await markButton.click();
        await visible(".mintmark-detail .seal-detail-table");
        await page.keyboard.press("Escape");
        await closed(".mintmark-detail");
        assert.ok(await markButton.evaluate(el => el === document.activeElement));
        assert.ok(await page.locator(".build-preview .training-mintmarks").evaluate(el => el.scrollWidth <= el.clientWidth+1));
        await page.locator("#build-tab-2").press("Home");
        await visible(".build-stats");
        assert.equal(await page.locator(".build-preview .build-mark-gem").count(),3);
        const stats = await page.locator(".build-preview output").allTextContents();
        assert.equal(stats.length,6);
        assert.deepEqual(api,[]);
        assert.equal(await page.locator("#build-dialog .build-note").count(), 0);
        for (const width of [1440, 1024, 390, 320]) {
            await page.setViewportSize({width,height:850});
            if (process.env.GEM_SHOTS) await page.locator(".build-preview .build-fields").screenshot({path:"tmp/traits-summary-"+width+".png"});
            assert.ok(await page.locator(".build-preview").evaluate((el, width) => {
                const columns = getComputedStyle(el).gridTemplateColumns.split(" ").length;
                const rows = [...el.querySelectorAll(".build-stats tbody tr")];
                if (rows.length !== 6 || rows.some(row => row.cells.length !== 4)) return false;
                for (const row of rows) {
                    for (const [i,cell] of [...row.cells].entries()) {
                        if (cell.getBoundingClientRect().right !== rows[0].cells[i].getBoundingClientRect().right) return false;
                    }
                }
                return columns === (width > 880 ? 2 : 1) && el.scrollWidth <= el.clientWidth + 1
                    && el.querySelectorAll(".training-mint-slot").length === 3;
            }, width));
            assert.ok(await fits());
        }
        for (const theme of ["light","dark"]) {
            await page.evaluate(theme => document.documentElement.dataset.theme = theme,theme);
            assert.ok(await fits());
        }
        await action("複製網址");
        await action("複製私人短網址");
        await page.waitForFunction(() => window.shared);
        const shared = new URL(await page.evaluate(() => window.shared));
        assert.deepEqual([...shared.searchParams.keys()],["s"]);
        assert.equal(shared.searchParams.get("s"),shares.get(original.id).share_code);
        await visible(".site-toast");
        if (process.env.SHARE_SHOTS) await page.locator(".site-toast").last().screenshot({path:process.env.SHARE_SHOTS + "toast.png"});
        await closed(".site-toast");
        await action("分享設定");
        const settings = page.locator("#sharing-dialog");
        await settings.locator('[value="public"]').click();
        assert.equal(await settings.locator("textarea").inputValue(),"");
        assert.equal(writes,0);
        await settings.locator("input").fill("速度優先");
        await settings.locator("textarea").fill("先手配招與速度分配");
        for (const width of [1440,320]) {
            await page.setViewportSize({width,height:850});
            await page.evaluate(width => document.documentElement.dataset.theme = width === 320 ? "dark" : "light",width);
            await checkForm("#sharing-dialog");
            if (process.env.SHARE_SHOTS) await page.screenshot({animations:"disabled",path:process.env.SHARE_SHOTS + width + ".png"});
        }
        await action("確認設定");
        await closed("#sharing-dialog");
        await page.evaluate(() => window.shared = "");
        await action("複製網址");
        await page.waitForFunction(() => window.shared.includes("?s="));
        const stable = await page.evaluate(() => window.shared);
        assert.equal(stable,"https://seerinfo.app/training.html?s=" + shares.get(original.id).share_code);
        for (const visibility of ["link","private","public","public"]) {
            await action("分享設定");
            await settings.locator('[value="' + visibility + '"]').click();
            assert.equal(await settings.locator("textarea").inputValue(),"先手配招與速度分配");
            if (writes === 4) {
                await settings.locator("input").fill("新版");
                await settings.locator("textarea").fill("<b>純文字</b>");
            }
            await action("確認設定");
            await closed("#sharing-dialog");
            assert.equal(shares.get(original.id).visibility,visibility);
        }
        assert.equal(writes,5);
        assert.equal(shares.get(original.id).publication.description,"<b>純文字</b>");
        await action("編輯名稱及備註");
        await page.fill("#build-dialog input","改名");
        await page.fill("#build-dialog textarea","新備註");
        await checkForm("#build-dialog");
        await action("儲存變更");
        await closed("#build-dialog");
        assert.equal(original.note,"新備註");
        original.revision++;
        await cards.first().click();
        await action("編輯名稱及備註");
        await page.fill("#build-dialog input","過期變更");
        await action("儲存變更");
        await action("重新讀取清單");
        await closed("#build-dialog");
        assert.equal(original.name,"改名");
        await cards.first().click();
        await action("複製配置");
        assert.match(await page.inputValue("#build-dialog input"),/副本/);
        await action("確認複製");
        await closed("#build-dialog");
        assert.equal(shares.get(rows[0].id).visibility,"link");
        assert.notEqual(shares.get(rows[0].id).share_code,shares.get(original.id).share_code);
        assert.equal(rows.length,3);
        assert.deepEqual(rows.find(row => row.name.includes("副本")).config.skills,skills);
        assert.deepEqual(rows.find(row => row.name.includes("副本")).config.gems,gems);
        assert.deepEqual(rows.find(row => row.name.includes("副本")).config.trait,trait);
        await page.getByRole("checkbox", {name:"全選", exact:true}).click();
        partial = true;
        await action("刪除配置");
        await checkConfirm("#build-dialog");
        await action("確認刪除");
        await closed("#build-dialog");
        assert.equal(rows.length,2);
        assert.equal(await page.locator(".fav-check:checked").count(),1);
        await page.getByRole("checkbox", {name:"全選", exact:true}).uncheck();
        await cards.first().click();
        const revision = original.revision;
        await action("載入模擬培養");
        await visible("[data-build-status]:has-text('改名')");
        assert.match(await page.textContent("[data-trait-open]"),/反[彈弹] 5 星/);
        assert.match(await page.textContent("#training-trait-tip"),/110/);
        assert.deepEqual(api,[]);
        assert.ok(!page.url().includes(original.id));
        assert.deepEqual(await page.locator("[data-result]").allTextContents(),stats);
        await iv.fill("17");
        await click("[data-save-build]");
        await click("[data-update]");
        await closed("[data-build-save]");
        assert.equal(original.revision,revision+1);
        assert.deepEqual(original.config.gems,gems);
        assert.deepEqual(original.config.trait,trait);
        assert.equal(original.config.iv,17);
        assert.deepEqual(original.config.skills,skills);
        await iv.fill("13");
        expired = true;
        await click("[data-load-build]");
        await visible('.site-toast[data-type="error"]');
        assert.equal(await iv.inputValue(),"13");
        assert.equal(await page.textContent("[data-build-status]"),"");
        await page.evaluate(async () => (await import("./js/account/training-builds.js")).trainingBuilds.connect(null,"other"));
        await closed(".training-pet");
        assert.equal(await page.textContent("[data-trait-open]"),"未選擇");
        expired = false;
        partial = false;
        original.config.pet = 9999999;
        await page.goto("http://localhost:5500/builds.html");
        await cards.filter({hasText:"改名"}).click();
        await visible(".build-preview:has-text('無法預覽')");
        await action("編輯名稱及備註");
        await page.fill("#build-dialog input","缺失");
        await action("儲存變更");
        await closed("#build-dialog");
        await cards.filter({hasText:"缺失"}).click();
        await page.locator("#build-dialog").getByRole("button", {name:"刪除配置"}).click();
        await action("確認刪除");
        await closed("#build-dialog");
        assert.equal(rows.length,1);
        rows.push(...Array.from({length:99},(_,i) => ({...rows[0],id:crypto.randomUUID(),name:"配置" + i})));
        offline = true;
        await page.reload();
        await visible("#fav-total:has-text('100/100')");
        await cards.first().click();
        await visible(".build-preview:has-text('無法預覽')");
        const beforeCopy = calls;
        await action("複製配置");
        await visible(".site-toast[data-type=warning]:has-text('100 筆')");
        assert.equal(calls,beforeCopy);
        await page.keyboard.press("Escape");
        await click("#admin-tools summary");
        await click("#logout-button");
        await visible(".fav-message button");
        assert.equal(await cards.count(),0);
        assert.deepEqual(errors,[]);
        console.log("Training builds smoke passed");
    } catch (error) {
        console.error(page.url(),(await page.locator("body").innerText()).slice(-650));
        throw error;
    } finally { await browser.close(); }
})();
