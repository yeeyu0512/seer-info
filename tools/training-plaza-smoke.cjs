const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const vector = {atk:0,def:0,sp_atk:0,sp_def:0,spd:0,hp:0};
const config = {v:7,trait:{id:49,star:5},gems:[{id:1800205,skillId:"stone"},null,null],pet:1,skin:null,nature:0,iv:31,ev:vector,team:vector,hp:0,year:false,
    mint:[401,null,null],suit:null,eye:null,title:null,mode:"PVP",awakened:false,
    skills:[10001,null,null,null],fifthSkill:null,skillStone:{slot:1,id:5,attackType:"physical",effectId:null}};
const author = {id:crypto.randomUUID(),display_name:"小賽爾",avatar_type:"default",is_admin:true};
const skin = require("../data/pet-catalog.json").skins.find(row => row.resource_id && row.category.id === 3);
let description = "<script>alert(1)</script> https://example.org\n" + "公開心得".repeat(90);
const rows = Array.from({length:25}, (_,i) => ({
    share_code:String(i+1).padStart(16,"0"),pet_id:1,skin_id:null,mode:i%2 ? "PVE":"PVP",
    name:["先手控場型","主線挑戰","高速特攻","耐久反擊","試煉塔攻略","新手推薦"][i%6],
    description_excerpt:"優先提升速度與體力，搭配隊友的強化技能，讓布布種子在對戰中有更多出手機會。",
    published_at:"2026-12-18T12:00:00Z",updated_at:"2026-12-19T12:00:00Z",
    author:i === 2 ? {...author,avatar_type:"skin",avatar_id:skin.id} : i%2 ? {...author,is_admin:false,display_name:"星際探險家",avatar_type:"pet",avatar_id:1}:author
}));

const external = [crypto.randomUUID(),crypto.randomUUID()];
for (const i of [3,4,5]) rows[i].author = {...author,id:external[Number(i===5)],avatar_type:"external"};
const examples = [
    [1,"小賽爾","先手控場型","布布種子也能打先手！速度拉滿，剩下的學習力給體力。"],
    [9,"橘子汽水","烈焰猩猩速刷主線","這套拿來跑主線很順，遇到水系記得換人。"],
    [12,"星際探險家","高速偵察手",""],
    [3,"苔球","布布花的消耗戰","試了幾場才找到舒服的節奏。先用寄生種子慢慢回復，再看對方的屬性決定要不要強化。\n碰到高爆發的對手，我會留一個換人的機會，別急著把技能交完。"],
    [7,"苔球","小火猴開局","第一隻練滿的小火猴！"],
    [8,"北極光","烈火猴挑戰日記","今天終於過關了。"],
    [10,"小羽","皮皮的逆襲","先看對手速度再換人。"],
    [2,"森林車站","布布草成長紀錄",""],
    [5,"阿海","尤里安平衡型","留點防禦更穩。"],
    [11,"晴空","比波的旅行","帶著牠一路跑完任務。"]
];
for (const [i,[pet_id,display_name,name,description_excerpt]] of examples.entries()) {
    const published_at = new Date(Date.now() - (8 + i*i*35)*60000).toISOString();
    const person = {...rows[i].author};
    if (i >= 6) Object.assign(person, {avatar_type:"pet", avatar_id:pet_id});
    Object.assign(rows[i], {pet_id, name, description_excerpt, published_at, updated_at:published_at,
        author:{...person,display_name,is_admin:i===0,
            id: i===0 || person.avatar_type==="external" ? person.id : crypto.randomUUID()}});
}
const batches = [], images = [];
const firstAvatars = Promise.withResolvers();
rows[1].gems = config.gems;

(async () => {
    const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe"});
    const page = await browser.newPage({reducedMotion:"reduce",serviceWorkers:"block"});
    page.setDefaultTimeout(6000);
    const errors = [], calls = [];
    let unavailable = false, summaries = 0, summaryError = false;
    let total = 25, fail = false, visibility = "public", details = 0, snapshots = 0, delay = false;
    const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
    const visible = selector => page.locator(selector).first().waitFor();
    const cards = page.locator(".plaza-open");
    page.on("pageerror", e => errors.push(e.message));
    try {
        await page.addInitScript(() => Object.defineProperty(navigator,"clipboard",{value:{writeText:text => window.copied = text}}));
        await page.route("**/*", async route => {
            const req = route.request(), url = new URL(req.url()), file = path.basename(url.pathname);
            if (file === "public-author-avatars") {
                const body = req.postDataJSON();
                batches.push(body);
                await firstAvatars.promise;
                return route.fulfill({json:{expires_in:300,items:body.author_ids.map(author_id => ({
                    author_id,url:url.origin+"/storage/v1/object/sign/public-author-avatars/"+author_id+".png?token=test"
                }))}});
            }
            if (url.pathname.includes("/storage/v1/")) {
                images.push(req.headers().referer);
                if (file.startsWith(external[1])) return route.abort();
                if (process.env.PLAZA_HEADS) return route.fulfill({path:path.join(process.env.PLAZA_HEADS,"53-6.png")});
            }
            if (file === "pet-catalog.json") {
                snapshots++;
                if (unavailable) return route.abort();
            }
            if (url.pathname.startsWith("/data/mintmarks/")) return route.fulfill({json:require("./training-gem-fixture.cjs")[file]});
            if (url.hostname === "localhost") return route.fulfill({path:"."+url.pathname}).catch(() => route.abort());
            if (file === "supabase.js") return route.fulfill({path:process.env.SUPABASE_SDK_PATH});
            if (url.pathname.includes("opencc-js")) return route.fulfill({contentType:"text/javascript",
                body:'export const Converter = ({to}) => text => to === "cn" ? text.replaceAll("種","种") : text.replaceAll("种","種");'});
            if (req.resourceType() === "image" && unavailable) return route.abort();
            if (process.env.PLAZA_HEADS && /\/monster\/head\/([1-9]|1[012])\.png$/.test(url.pathname))
                return route.fulfill({path:path.join(process.env.PLAZA_HEADS,"53-"+file)});
            if (req.resourceType() === "image") return route.fulfill({path:"assets/seer/head.png"});
            if (file === "get_training_plaza_summary") {
                summaries++;
                if (summaryError) return route.fulfill({status:400,json:{message:"offline"}});
                const recent = total > 1 ? [0,1,2,3,5] : total ? [0] : [];
                return route.fulfill({json:{total_builds:total,total_authors:total > 1 ? 9 : total,window_days:7,
                    recent_pets:recent.map((i,j)=>({pet_id:rows[i].pet_id,count:total > 1 ? 5-j : 1})),
                    active_authors:recent.map((i,j)=>({author:rows[i].author,count:total > 1 ? 5-j : 1}))}});
            }
            if (file === "list_public_training_builds") {
                const args = req.postDataJSON();
                calls.push(args);
                if (fail) return route.fulfill({status:400,json:{message:"offline"}});
                if (args.p_query === "slow") await wait(800);
                const matches = args.p_author_id ? rows.slice(0,total).filter(row => row.author.id === args.p_author_id) : rows.slice(0,total);
                const n = ["slow","none"].includes(args.p_query) ? 0 : matches.length;
                const start = (args.p_page-1)*24;
                return route.fulfill({json:{page:args.p_page,page_size:24,total:n,items:matches.slice(start,Math.min(n,start+24))}});
            }
            if (file === "get_shared_training_build") {
                details++;
                const row = rows.find(r => r.share_code === req.postDataJSON().p_code);
                if (delay) await wait(700);
                return route.fulfill({json:{...row,visibility,config,description,note:"PRIVATE_NOTE"}});
            }
            if (url.hostname === "api.seerapi.com" && file === "1") return route.fulfill({json:{
                id:1,name:"布布種子",base_stats:{atk:100,def:100,sp_atk:100,sp_def:100,spd:100,hp:100}
            }});
            return route.abort();
        });
        async function testComposer() {
            const user = crypto.randomUUID();
            const saved = [1,9].map((pet,i)=>({user_id:user,id:crypto.randomUUID(),revision:3,
                name:examples[i][2],config:{...config,pet},note:"PRIVATE_NOTE"}));
            const shares = saved.map((row,i)=>({build_id:row.id,share_code:rows[i].share_code,visibility:"link",publication:null}));
            const writes = [];
            await page.addInitScript(id => localStorage.setItem("sb-fytveoihtxudmqxqjbqf-auth-token",JSON.stringify({
                access_token:"mock",refresh_token:"mock",expires_at:Date.now()/1000+3600,token_type:"bearer",user:{id}
            })),user);
            await page.route("**/*.supabase.co/**",route => {
                const req = route.request(), file = path.basename(new URL(req.url()).pathname);
                if (["list_public_training_builds","get_training_plaza_summary"].includes(file)) return route.fallback();
                if (file === "user_profiles") return route.fulfill({json:{display_name:"星際探險家",avatar_type:"default"}});
                if (file === "user_training_builds") return route.fulfill({json:saved});
                if (file === "get_training_build_shares") return route.fulfill({json:shares});
                if (file === "set_training_build_sharing") {
                    const args = req.postDataJSON();
                    writes.push(args);
                    const share = shares.find(item => item.build_id === args.p_id);
                    Object.assign(share,{visibility:"public",publication:{status:"published",public_name:args.p_public_name,description:args.p_description}});
                    return route.fulfill({json:share});
                }
                return route.fulfill({json:file === "is_admin" ? false : []});
            });
            await page.goto("http://localhost:5500/plaza.html");
            await visible(".plaza-open");
            await page.click("[data-publish]");
            const modal = page.locator("#plaza-compose");
            const note = modal.locator("textarea"), submit = modal.locator(".dialog-primary");
            await note.waitFor();
            assert(await note.evaluate(n => n === document.activeElement));
            assert(await submit.isDisabled());
            const text = "這套主要追求先手控場，速度拉滿，剩下的學習力給體力。";
            await note.fill(text);
            await page.keyboard.press("Escape");
            await page.click("#plaza-discard >> text=繼續編輯");
            await modal.getByText("附加培養配置",{exact:false}).click();
            const picker = page.locator("#plaza-attachments");
            await picker.locator("input").fill("#9");
            await picker.locator(".compose-card").click();
            assert.equal(await note.inputValue(),text);
            await modal.getByText("更換").click();
            await picker.locator(".compose-card").first().click();
            assert.equal(await modal.locator("input").inputValue(),saved[0].name);
            await note.fill("字".repeat(501));
            assert(await submit.isDisabled());
            await note.fill(text);
            for (const [width,theme] of [[1440,"light"],[320,"dark"]]) {
                await page.setViewportSize({width,height:800});
                await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
                assert(await modal.evaluate(d=>d.scrollWidth<=d.clientWidth));
                assert(await note.evaluate(n=>getComputedStyle(n).fontSize==="16px"));
                await modal.locator(".compose-card .plaza-image img").waitFor();
                await modal.locator(".compose-card .gem-icon").evaluate(img => img.decode());
                await modal.locator(".compose-card .plaza-image img").evaluate(img => img.decode());
                if (process.env.PLAZA_SHOTS) await page.screenshot({path:path.join(process.env.PLAZA_SHOTS,"compose-"+width+".png")});
            }
            const before = summaries;
            await submit.click();
            await modal.waitFor({state:"hidden"});
            await visible(".plaza-open");
            assert.equal(summaries,before+1);
            assert.deepEqual(writes,[{p_id:saved[0].id,p_expected_revision:3,p_visibility:"public",p_public_name:saved[0].name,p_description:text}]);
            await page.click("[data-publish]");
            await modal.locator(".compose-link").click();
            await picker.locator(".compose-card").first().click();
            assert.equal(await note.inputValue(),text);
            assert.equal(await submit.textContent(),"更新貼文");
            await page.mouse.click(2,2);
            await page.click("#plaza-discard >> text=捨棄草稿");
            await modal.waitFor({state:"hidden"});
            assert.equal(writes.length,1);
            assert.deepEqual(errors,[]);
            console.log("Mock member composer passed");
        }
        if (process.env.PLAZA_COMPOSER_ONLY) { firstAvatars.resolve(); return await testComposer(); }
        await page.goto("http://localhost:5500/index.html");
        await page.click('[data-home-target="plaza-section"]');
        await visible(".plaza-open");
        const loading = page.locator(".plaza-author").nth(3);
        assert.equal(await loading.locator("[aria-busy]").count(),1);
        assert(await loading.locator("svg").isHidden());
        firstAvatars.resolve();
        assert.equal(await page.locator(".plaza-info .gem-icon").count(),0);
        assert.equal(await cards.count(),24);
        assert.equal(calls.length,1);
        const initialSnapshots = snapshots;
        assert(initialSnapshots > 0);
        await visible(".plaza-author svg");
        await visible(".plaza-author img");
        await visible('.plaza-author img[src*="/'+skin.resource_id+'.png"]');
        await visible('.plaza-author img[src*="token=test"]');
        assert.deepEqual(batches,[{author_ids:external}]);
        assert.equal(await page.locator('article .plaza-author img[src*="token=test"]').count(),2);
        await page.locator(".plaza-author").nth(5).locator("svg").waitFor();
        assert(images.length >= 2 && images.every(value => !value));
        assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes("token=test")),false);
        assert.equal(calls[0].p_sort,"latest");
        const sidebarAuthors = page.locator(".plaza-sidebar .plaza-author");
        await sidebarAuthors.nth(4).locator("svg").waitFor();
        await sidebarAuthors.nth(3).locator("img").waitFor();
        assert.equal(await page.textContent("#plaza-authors"),"9");
        await page.click(".plaza-sidebar section button");
        await visible(".plaza-open");
        assert.deepEqual(calls.at(-1).p_pet_ids,[1]);
        assert.equal(calls.at(-1).p_query,"#1");
        await page.fill(".fav-search input","");
        await visible(".plaza-open");
        await sidebarAuthors.nth(3).click();
        await visible(".plaza-open");
        assert.equal(calls.at(-1).p_author_id,external[0]);
        assert.equal(await cards.count(),2);
        assert.equal(await page.textContent(".fav-tools .plaza-filter strong"),rows[3].author.display_name);
        for (const [width,theme] of [[320,"dark"],[1440,"light"]]) {
            await page.setViewportSize({width,height:850});
            await page.evaluate(t => document.documentElement.dataset.theme=t, theme);
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
            if (process.env.PLAZA_SHOTS) await page.screenshot({animations:"disabled",
                path:path.join(process.env.PLAZA_SHOTS,"filter-"+width+".png")});
        }
        await page.click(".plaza-filter button");
        await visible(".plaza-open");
        assert(await page.locator(".fav-search input").evaluate(node => document.activeElement === node));
        const account = page.locator("#admin-tools summary");
        await account.evaluate(node => node.append(document.querySelector(".plaza-author img").cloneNode()));
        await visible("[data-publish] img");
        await account.evaluate(node => node.querySelector("img").remove());
        await visible("[data-publish] svg");
        for (const [width,cols] of [[1920,1],[1440,1],[1280,1],[1265,1],[1180,1],[1100,1],[960,1],[820,1],[390,1],[320,1]]) {
            await page.setViewportSize({width,height:850});
            for (const theme of ["light","dark"]) {
                await page.evaluate(t => document.documentElement.dataset.theme=t, theme);
                const layout = await page.evaluate(() => [
                    getComputedStyle(document.querySelector(".fav-grid")).gridTemplateColumns.split(" ").length,
                    document.documentElement.scrollWidth <= innerWidth,
                    getComputedStyle(document.querySelector(".plaza-open")).fontSize
                ]);
                assert.deepEqual(layout,[cols,true,"17px"],String(width)+JSON.stringify(layout));
                assert.equal(await page.locator("#plaza-section nav").isVisible(),width>=960);
                assert.equal(await page.locator("#plaza-section").evaluate(node=>getComputedStyle(node).backgroundColor),"rgba(0, 0, 0, 0)");
                assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundImage), "none");
                const feed = await page.locator(".fav-content").boundingBox();
                const sidebar = page.locator(".plaza-sidebar");
                assert.equal(await sidebar.isVisible(), width >= 1180);
                if (width >= 960) assert.equal(feed.width,676);
                if (width >= 1180) {
                    const nav = await page.locator("#plaza-section nav").boundingBox();
                    const right = await sidebar.boundingBox();
                    assert(Math.abs(nav.x - (width - right.x - right.width)) < 1);
                    assert.equal(feed.x - nav.x - nav.width, 22);
                    assert.equal(right.x - feed.x - feed.width, 22);
                } else {
                    assert(Math.abs(feed.x + feed.width/2 - width/2) <= (width === 960 ? 61 : 1));
                }
                if (width <= 390) assert.equal(feed.width, width);
                const left = await page.locator("article").first().evaluate(node =>
                    [".plaza-author","p",".plaza-head",".plaza-actions"].map(s=>node.querySelector(s).getBoundingClientRect().left));
                assert.equal(new Set(left).size,1);
                if (process.env.PLAZA_SHOTS) await page.screenshot({animations:"disabled",path:path.join(process.env.PLAZA_SHOTS, "plaza-"+width+"-"+theme+".png")});
            }
        }
        if (process.env.PLAZA_SHOTS) {
            for (const width of [1440,390]) {
                await page.setViewportSize({width,height:2900});
                await page.evaluate(() => document.documentElement.dataset.theme = "light");
                await page.evaluate(() => Promise.all(Array.from(document.querySelectorAll("article:nth-child(-n+10) img"), img => img.decode().catch(() => {}))));
                const last = await page.locator("article").nth(9).boundingBox();
                await page.screenshot({path:path.join(process.env.PLAZA_SHOTS,"feed-"+width+".png"),
                    clip:{x:0,y:0,width,height:Math.ceil(last.y+last.height)}});
            }
            await page.setViewportSize({width:320,height:850});
            await page.evaluate(() => document.documentElement.dataset.theme = "dark");
        }
        await page.click(".plaza-more");
        await cards.nth(24).waitFor();
        assert.equal(await cards.count(),25);
        await page.click("text=上一頁");
        await visible(".plaza-open");
        await page.locator(".plaza-actions button").first().click();
        assert.equal(await page.evaluate(()=>window.copied),"https://seerinfo.app/training.html?s="+rows[0].share_code);
        await page.click("text=下一頁");
        await visible(".plaza-open");
        assert.equal(await cards.count(),1);
        assert(await page.getByText("下一頁").isDisabled());
        await page.click("#fav-type >> text=PVE");
        await visible(".plaza-open");
        assert.equal(calls.at(-1).p_page,1);
        assert.equal(calls.at(-1).p_mode,"PVE");
        await visible('.plaza-author img[src*="token=test"]');
        assert.equal(batches.length,1);
        assert.equal(images.length,2);
        if (process.env.PLAZA_SHOTS) {
            await loading.scrollIntoViewIfNeeded();
            await page.screenshot({path:path.join(process.env.PLAZA_SHOTS,"plaza-avatars.png")});
        }
        await page.click("#fav-type >> text=PVP");
        await visible(".plaza-open");
        assert.equal(calls.at(-1).p_mode,"PVP");
        await page.click(".plaza-author");
        await visible(".plaza-open");
        assert.equal(calls.at(-1).p_author_id,author.id);
        await page.click(".plaza-filter button");
        await visible(".plaza-open");
        assert.equal(calls.at(-1).p_author_id,null);
        await page.click(".plaza-sort >> text=最近更新");
        await visible(".plaza-open");
        assert.equal(calls.at(-1).p_sort,"updated");
        const search = async text => {
            const input = page.locator(".fav-search input");
            await input.click();
            await input.press("ControlOrMeta+a");
            if (text) await page.keyboard.insertText(text);
            else await input.press("Backspace");
            assert.equal(await input.inputValue(),text);
        };
        for (const term of ["小賽爾","先手","#1","布布種子","布布种子"]) {
            await search(term);
            await visible(".plaza-open");
            assert.equal(calls.at(-1).p_query,term);
            if (term.startsWith("布")) assert(calls.at(-1).p_pet_ids.includes(1));
        }
        assert.equal(snapshots,initialSnapshots);
        await search("slow");
        await wait(400);
        await search("先手");
        await wait(900);
        assert.equal(await cards.count(),24);
        await search("none");
        await visible("text=找不到符合條件");
        assert.equal(await page.textContent("#plaza-total"),"25");
        total = 0;
        await search("");
        await page.click("#fav-type >> text=全部");
        const footerAtBottom = () => page.locator(".site-footer").evaluate(node => node.getBoundingClientRect().bottom >= innerHeight - 1);
        await visible("text=目前尚無公開");
        await page.setViewportSize({width:1440,height:850});
        await page.evaluate(()=>document.documentElement.dataset.theme="light");
        assert(await footerAtBottom());
        async function captureState(state) {
            for (const theme of ["dark","light"]) {
                await page.evaluate(t => document.documentElement.dataset.theme=t, theme);
                assert(await footerAtBottom());
                if (process.env.PLAZA_SHOTS) await page.screenshot({animations:"disabled",
                    path:path.join(process.env.PLAZA_SHOTS, "plaza-"+state+"-"+theme+".png")});
            }
        }
        assert.equal(summaries,1);
        await page.reload();
        await visible("text=目前尚無公開");
        await visible("#plaza-total");
        assert.equal(await sidebarAuthors.count(),0);
        await captureState("empty");
        await page.click("#plaza-section [data-publish]");
        await visible("text=請先登入會員");
        await page.keyboard.press("Escape");
        assert.equal(await page.textContent("#plaza-total"),"0");
        await page.click(".plaza-links button");
        await visible("#plaza-rules p");
        await page.keyboard.press("Escape");
        total = 1;
        await page.reload();
        await page.waitForFunction(() => document.querySelector("#plaza-total").textContent === "1");
        await visible(".plaza-open");
        assert.equal(await cards.count(),1);
        assert(await footerAtBottom());
        assert.equal(await page.locator("article time").count(),1);
        await page.locator(".site-toast").first().waitFor({state:"hidden"});
        assert.equal(await sidebarAuthors.count(),1);
        await captureState("single");
        summaryError = true;
        await page.reload();
        await visible(".plaza-open");
        assert.equal(summaries,4);
        assert(await page.locator("#plaza-total").isHidden());
        summaryError = false;
        await page.setViewportSize({width:320,height:850});
        fail = true;
        await search("1");
        await visible(".fav-message button");
        fail = false;
        total = 25;
        await page.click(".fav-message button");
        await visible(".plaza-open");
        total = 24;
        await page.click("text=下一頁");
        await visible(".plaza-open");
        assert.deepEqual(calls.slice(-2).map(c=>c.p_page),[2,1]);
        assert.equal(details,0);
        visibility = "link";
        await cards.first().click();
        await page.getByRole("button",{name:"重新整理廣場"}).click();
        visibility = "public";
        delay = true;
        await cards.nth(1).click();
        await page.click("#build-dialog >> text=取消");
        delay = false;
        // Shorten only the share restore deadline to simulate a stalled detail RPC.
        await page.evaluate(() => {
            const original = window.setTimeout;
            window.setTimeout = (fn, ms, ...args) => original(fn, ms === 20000 ? 150 : ms, ...args);
            window.restoreTimer = () => { window.setTimeout = original; };
        });
        delay = true;
        await cards.first().click();
        await visible("#build-dialog >> text=無法載入配置");
        await page.evaluate(() => window.restoreTimer());
        delay = false;
        await page.click("#build-dialog >> text=重試");
        await visible(".build-stats");
        await wait(750);
        assert.equal(await page.textContent("#build-dialog h2"),rows[0].name);
        assert.equal(await page.textContent(".plaza-description"),description);
        assert.equal(await page.locator(".plaza-info .gem-icon").count(),0);
        assert.match(await page.textContent(".build-preview .build-mark-gem"),/Ⅴ/);
        assert.match(await page.textContent(".build-preview .build-mark-gem"),/石之力/);
        assert.match(await page.textContent(".build-preview .build-gem-tip"),/25%/);
        assert.match(await page.textContent(".build-preview .build-fields > div:last-child"),/^通用特性反[彈弹] 5 星$/);
        assert.doesNotMatch(await page.textContent("#build-panel-0"),/遊戲說明|實戰補充|附體芯片|固定[傷伤]害/);
        assert(await page.evaluate(() => {
            const dialog = document.querySelector("#build-dialog");
            return dialog.scrollWidth <= dialog.clientWidth;
        }));
        if (process.env.PLAZA_SHOTS) await page.screenshot({animations:"disabled",path:path.join(process.env.PLAZA_SHOTS,"plaza-detail.png")});
        if (process.env.PLAZA_SHOTS) await page.locator(".build-preview .build-fields").screenshot({path:path.join(process.env.PLAZA_SHOTS,"plaza-trait.png")});
        assert.equal(await page.locator(".plaza-description *").count(),0);
        assert(!/PRIVATE_NOTE|刪除配置|分享設定|編輯名稱/.test(await page.textContent("#build-dialog")));
        const toggle = page.locator(".plaza-expand");
        const note = page.locator(".plaza-description");
        const height = await note.evaluate(n => n.clientHeight);
        await toggle.click();
        assert(await note.evaluate(n => n.clientHeight) > height);
        await toggle.click();
        assert.equal(await note.evaluate(n => n.clientHeight),height);
        await page.keyboard.press("Escape");
        await page.setViewportSize({width:1440,height:850});
        const paragraph = "這套配置主要是讓布布種子搶先出手。我把速度拉滿，再把剩下的學習力分給體力。遇到比自己快的對手，可以先換隊友上場，等對方的強化效果結束再回來。";
        description = [paragraph, "配隊心得\n" + paragraph.repeat(2),
            "實戰紀錄\nhttps://example.org/" + "a".repeat(100), paragraph.repeat(3)].join("\n\n").slice(0,500);
        assert.equal(description.length,500);
        await cards.first().click();
        await visible(".build-stats");
        for (const [width,theme] of [[1440,"light"],[320,"dark"]]) {
            await page.setViewportSize({width,height:850});
            await page.evaluate(t => document.documentElement.dataset.theme=t,theme);
            await toggle.waitFor();
            const scroll = page.locator("#build-dialog .changelog-dialog-body");
            const byline = page.locator("#build-dialog .plaza-byline");
            assert.ok(await byline.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
            if (process.env.GEM_SHOTS) await byline.screenshot({path:"tmp/gem-copy"+width+".png"});
            assert(await note.evaluate(n => Math.round(n.clientHeight / parseFloat(getComputedStyle(n).lineHeight)) === 4));
            for (const state of ["collapsed","expanded"]) {
                if (state === "expanded") await toggle.click();
                assert(await scroll.evaluate(n => n.scrollWidth <= n.clientWidth));
                if (process.env.PLAZA_SHOTS) await page.screenshot({animations:"disabled",
                    path:path.join(process.env.PLAZA_SHOTS,"note-"+width+"-"+state+".png")});
            }
            await toggle.click();
            assert.equal(await scroll.evaluate(n => n.scrollTop),0);
        }
        await page.keyboard.press("Escape");
        await page.setViewportSize({width:1440,height:850});
        for (description of ["","速度拉滿，剩下的學習力給體力。"]) {
            await cards.first().click();
            await visible(".build-stats");
            assert.equal(await note.count(),Number(Boolean(description)));
            assert(await toggle.isHidden());
            if (!description) await page.keyboard.press("Escape");
        }
        if (process.env.PLAZA_SHOTS) await page.screenshot({animations:"disabled",path:path.join(process.env.PLAZA_SHOTS,"detail-short.png")});
        await page.locator("#build-dialog .plaza-byline").getByRole("button",{name:"複製連結",exact:true}).click();
        await visible('#build-dialog .site-toast[data-type="success"]:has-text("已複製配置連結")');
        assert.equal(await page.evaluate(()=>window.copied),"https://seerinfo.app/training.html?s="+rows[0].share_code);
        await page.click("#build-dialog >> text=載入模擬培養");
        await visible("[data-build-status]:has-text('分享副本')");
        unavailable = true;
        rows[0].name = "長".repeat(30);
        rows[0].author = {...author,display_name:"x".repeat(20)};
        await page.click("#tools-nav summary");
        await page.click('[data-main-target="plaza"]');
        await visible(".plaza-warning button");
        await visible(".plaza-open");
        await visible(".plaza-head .plaza-image:text-is('#1')");
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        unavailable = false;
        await page.click(".plaza-warning button");
        await visible(".plaza-open");
        assert.equal(await page.locator(".plaza-warning button").count(),0);
        assert.deepEqual(errors,[]);
        console.log("Anonymous plaza smoke passed");
        await testComposer();
    } catch (error) {
        if (process.env.PLAZA_SHOTS) await page.screenshot({path:path.join(process.env.PLAZA_SHOTS,"plaza-error.png")});
        console.error(page.url(),errors, (await page.locator("body").innerText()).slice(0,320));
        throw error;
    } finally { await browser.close(); }
})();
