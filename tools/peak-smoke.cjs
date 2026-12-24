const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const preview = process.argv.includes("--preview");
const fixtures = process.env.PEAK_FIXTURES ? JSON.parse(fs.readFileSync(process.env.PEAK_FIXTURES,"utf8")) : null;
function fixture(query) {
    if (fixtures) {
        const snapshot = structuredClone(fixtures[query.toString()]);
        assert.ok(snapshot, query.toString());
        if (!preview && snapshot.mode === "expert") {
            snapshot.cached = snapshot.stale = true;
            snapshot.stale_reason = "query_failed";
        }
        return snapshot;
    }
    const { mode, kind, period } = Object.fromEntries(query);
    const pet = kind === "pet";
    const ids = pet ? [3613,3673,4676,4599,3516,4797,4766,4643,3954,4732,3524,3414,4677] :
        kind === "suit" ? [447,462,365] : [300,572,494];
    const items = ids.map((id, i) => {
        const appearances = pet && i === 12 ? null : 74678 - i*4753;
        const wins = !appearances ? null : i === 11 ? 0 : Math.floor(appearances*(.5+i*.01));
        return { id, appearances, wins, win_rate: appearances ? wins/appearances : null,
            appearances_rank: appearances ? i+1 : null, wins_rank: appearances ? i+1 : null,
            ...(pet ? { bans: i ? 13200-i*360 : null, bans_rank: i || null } : {}) };
    });
    const coverage = Object.fromEntries((pet ? ["appearances","wins","bans"] : ["appearances","wins"]).map(field => {
        const count = items.filter(item => item[field] != null).length;
        return [field, { success:true, count, start:0, end:pet ? 49 : 4, actual_end:count-1 }];
    }));
    return { mode, kind, period, server:"tw", subkey:11, config_version:"20260101000000",
        cached:true, stale:mode==="expert", fetched_at:new Date().toISOString(), cache_seconds:3600, coverage, items };
}

(async () => {
    const browser = await chromium.launch({ headless:!preview, executablePath:process.env.CHROME_PATH });
    try {
        const page = await browser.newPage({viewport:{width:1440,height:940}});
        page.setDefaultTimeout(5500);
        const errors = [], calls = [];
        page.on("pageerror", error => errors.push(error.message));
        let scenario = "";
        await page.context().route("**/*", async route => {
            const url = new URL(route.request().url());
            if (/peak\/(history|compare)$/.test(url.pathname)) {
                if (scenario==="replay") return route.fulfill({json:JSON.parse(fs.readFileSync(process.env.PEAK_REPLAY,"utf8"))[url.pathname.split("/").at(-1)]});
                const item = {id:Number(url.searchParams.get("id")), appearances:74678,wins:37339,bans:23,win_rate:.5,
                    recent:{24:{seconds:86400,full:true,appearances:20,wins:8,bans:1,win_rate:.4,appearances_rank_change:1,bans_rank_change:-2}}};
                const sample = {items:scenario==="missing" ? [] : [item],complete:true};
                return route.fulfill({json:url.pathname.endsWith("compare") ? {tiers:[sample,sample,null,null,null,null]} :
                    {...sample,series:[.45,.54,.5].map((win_rate,i)=>({win_rate,time:1760000000+i*3600}))}});
            }
            if (url.pathname === "/api/tw/peak/statistics") {
                calls.push(url.search);
                if (scenario==="replay") return route.fulfill({json:JSON.parse(fs.readFileSync(process.env.PEAK_REPLAY,"utf8")).statistics});
                const json = fixture(url.searchParams);
                if (url.searchParams.has("tier")) {
                    json.tier = Number(url.searchParams.get("tier"));
                    json.complete = false;
                    json.items.push(...Array.from({length:20},(_,i)=>({...json.items[0],id:9000+i})));
                }
                if (scenario === "empty") {
                    json.items = [];
                    for (const v of Object.values(json.coverage)) { v.count = 0; v.actual_end = null; }
                }
                if (scenario === "error" || scenario === "maintenance")
                    return route.fulfill({status:503,json:{code:scenario,message:"測試失敗"}});
                if (json.mode === "wild") await new Promise(resolve => setTimeout(resolve, 450));
                return route.fulfill({json});
            }
            if (url.origin === "https://seerinfo.app") {
                const file = path.resolve("." + url.pathname);
                if (file.startsWith(process.cwd()+path.sep) && fs.existsSync(file) && fs.statSync(file).isFile())
                    return route.fulfill({path:file});
            }
            if (url.href.includes("opencc-js")) {
                const body = fs.existsSync("tmp/fav-opencc.js") ?
                    fs.readFileSync("tmp/fav-opencc.js","utf8")+"\nexport const Converter=globalThis.OpenCC.Converter;" :
                    "export const Converter=()=>v=>v;";
                return route.fulfill({contentType:"text/javascript", body});
            }
            if (url.href.includes("@supabase/supabase-js"))
                return route.fulfill({contentType:"text/javascript",body:`window.supabase={createClient:()=>({
                    auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){}},
                    from(){const q=new Proxy({},{get:(_,k)=>k==='then'?Promise.resolve({data:[],error:null}).then.bind(Promise.resolve({data:[],error:null})):()=>q});return q}
                })}`});
            if (url.hostname==="api.seerapi.com") {
                if (url.pathname === "/v1/suit") {
                    const results = require("../data/training-suits.json").suit;
                    return route.fulfill({json:{results,count:results.length,next:null}});
                }
                const id = Number(url.pathname.split("/")[3]);
                return route.fulfill({json:id ? {id,name:"測試精靈",type:{id:1},base_stats:{hp:100,atk:100,def:100,sp_atk:100,sp_def:100,spd:100,total:600},skill:[],soulmark:[]} : {results:[],next:null,count:0}});
            }
            if (url.pathname.endsWith("/head/4677.png")) return route.fulfill({status:404});
            if (route.request().resourceType()==="image") return route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><circle cx="20" cy="20" r="16" fill="#83c2cb"/><path d="M12 24L20 10L28 24Z" fill="white"/></svg>'});
            return route.fulfill({json:{}});
        });
        const click = value => page.click(`#peak-section [data-value="${value}"]`);
        const wait = text => page.locator("#peak-status").filter({hasText:text}).waitFor();
        if (preview) {
            await page.addInitScript(() => addEventListener("DOMContentLoaded", () => {
                const label = document.createElement("strong");
                label.textContent = "離線驗收（模擬資料）";
                label.style.cssText = "display:block;background:#ffe193;color:#432a00;text-align:center;padding:5px";
                document.body.prepend(label);
            }));
            await page.goto("https://seerinfo.app/peak.html");
            await new Promise(resolve => browser.on("disconnected", resolve));
            return;
        }
        await page.goto("https://seerinfo.app/about.html");
        await page.click("#tools-nav summary");
        await page.click('[data-main-target="peak"]');
        await wait("競技總榜");
        const rows = page.locator("#peak-table tbody tr");
        assert.equal(await rows.count(),13);
        assert.match(await rows.first().textContent(),/—/);
        fs.mkdirSync("tmp",{recursive:true});
        for (const [width,theme] of [[1440,"light"],[390,"dark"],[320,"light"],[1024,"dark"]]) {
            await page.setViewportSize({width,height:920});
            await page.evaluate(theme => document.documentElement.dataset.theme=theme,theme);
            await page.waitForTimeout(250);
            const sizes = await page.evaluate(() => {
                const fields = ["#peak-search","#peak-min"].map(selector=>{
                    const s = getComputedStyle(document.querySelector(selector));
                    return [s.height,s.font,s.backgroundColor,s.borderRadius,s.padding,s.border].join("|");
                });
                if (fields[0] !== fields[1]) throw Error(fields.join(" vs "));
                const style = getComputedStyle(document.querySelector("#peak-search"));
                return [document.documentElement.scrollWidth,style.height,style.backgroundColor,style.borderRadius];
            });
            console.log(width,sizes);
            await page.screenshot({path:`tmp/peak-center-${width}.png`});
            assert.ok(sizes[0]<=width);
        }
        await click("1"); await page.getByText(/部分資料/).waitFor();
        assert.equal(await rows.count(),25);
        await page.click("#peak-pages button:last-child");
        assert.equal(await rows.count(),8);
        await page.fill("#peak-min","74000");
        assert.equal(await rows.count(),21);
        await page.fill("#peak-min","");
        await click("0"); await wait("競技總榜");
        await rows.first().locator(".peak-rank").click();
        await page.locator("#peak-detail svg[role=img]").waitFor();
        await page.waitForTimeout(400);
        await page.screenshot({path:"tmp/peak-history-dark.png"});
        await page.keyboard.press("Escape");
        await page.click('[data-sort="win_rate"] button');
        assert.match(await rows.first().textContent(),/60.00%/);
        await page.click('[data-sort="win_rate"] button');
        assert.match(await rows.last().locator("td").nth(4).textContent(),/—/);
        await page.fill("#peak-search","DS-001");
        assert.equal(await rows.count(),1);
        await page.fill("#peak-search","999999");
        await page.getByText("目前榜單無此精靈資料").waitFor();
        await page.fill("#peak-search","3613");
        assert.equal(await rows.count(),1);
        await page.click(".peak-name");
        await page.click(".peak-summary summary");
        await page.locator(".peak-summary .peak-grid").waitFor();
        assert.match(await page.locator(".peak-summary").textContent(),/全部段位.*74,678/);
        await page.screenshot({path:"tmp/peak-center-detail.png"});
        assert.equal(calls.length,3);
        await page.keyboard.press("Escape");
        await click("month"); await wait("競技賽月");
        await click("total"); await wait("競技總榜");
        await click("wild"); await click("expert"); await wait("過期");
        await page.waitForTimeout(500);
        await wait("專家總榜");
        await page.screenshot({path:"tmp/peak-center-stale.png"});
        await click("suit"); await wait("專家總榜");
        assert.match(calls.at(-1), /kind=suit&period=total/);
        assert.ok(await page.locator('[data-group="period"]').isHidden());
        assert.equal(await page.locator('[data-sort="bans"]').count(),0);
        await rows.first().locator("button").first().click();
        await page.locator('#peak-detail a[href^="suit.html?id="]').waitFor();
        await page.waitForTimeout(300);
        await page.screenshot({path:"tmp/peak-center-suit.png"});
        await page.keyboard.press("Escape");
        await click("title"); await wait("專家總榜");
        await rows.first().locator("button").first().click();
        await page.locator("#peak-detail[open]").waitFor();
        await page.waitForTimeout(350);
        await page.screenshot({path:"tmp/peak-center-title.png"});
        await page.keyboard.press("Escape");
        scenario="empty"; await click("pet"); await page.getByText("目前榜單沒有資料。").waitFor();
        scenario="error"; await click("sport"); await wait("測試失敗");
        scenario="maintenance"; await page.click("#peak-retry"); await wait("維護中");
        await page.screenshot({path:"tmp/peak-center-maintenance.png"});
        scenario="";
        await page.click("#peak-retry"); await wait("競技總榜");
        for (const key of ["bans","wins","appearances"]) {
            await page.click('[data-sort="'+key+'"] button');
            assert.equal(await page.locator('[data-sort="'+key+'"]').getAttribute("aria-sort"), "descending");
        }
        await page.evaluate(() => {
            const fixture = JSON.parse(sessionStorage.getItem("peak.pet.sport.total"));
            fixture.items = [];
            sessionStorage.setItem("peak.pet.sport.total",JSON.stringify(fixture));
        });
        scenario="missing";
        await rows.nth(1).locator(".peak-name").click();
        await page.click(".peak-summary summary");
        await page.getByText("目前未取得此精靈的統計資料").waitFor();
        await page.keyboard.press("Escape");
        await click("suit"); await wait("競技總榜");
        await rows.first().locator("button").first().click();
        await page.click("#peak-detail a");
        await page.locator(".suit-detail-info:visible").waitFor();
        if (process.env.PEAK_REPLAY) {
            scenario="replay";
            await page.setViewportSize({width:1440,height:960});
            await page.goto("https://seerinfo.app/peak.html");
            await wait("競技總榜");
            await page.locator("#peak-pages").filter({hasText:"395"}).waitFor();
            await page.evaluate(()=>document.documentElement.dataset.theme="light");
            await page.waitForTimeout(400);
            await page.screenshot({path:"tmp/peak-replay.png"});
            await page.setViewportSize({width:320,height:900});
            await rows.first().locator(".peak-rank").click();
            await page.locator("#peak-detail .peak-grid").waitFor();
            await page.waitForTimeout(400);
            await page.screenshot({path:"tmp/peak-mobile-dialog.png"});
        }
        assert.deepEqual(errors,[]);
        console.log("Peak UI OK",calls.length);
    } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
