const {chromium}=require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const url="http://127.0.0.1:5500";
const demo=process.argv.includes("--history");
const dir="tmp/peak-v2";
fs.mkdirSync(dir,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try {
 const p=await browser.newPage();
 await p.addLocatorHandler(p.locator("#seerapi-status-dialog[open]"),()=>p.click("#seerapi-status-dismiss"));
 const errors=[], images=new Map();
 p.on("response",async r=>{
    if(r.ok() && r.url().includes("/monster/head/"))try{images.set(r.url(),await r.body())}catch{}
 });
 p.on("pageerror",e=>{errors.push(e.message); console.log(e.message)});
 p.setDefaultTimeout(8500);
 await p.route("**/*",async route=>{
    const u=new URL(route.request().url());
    if(u.origin===url)return route.continue();
    if(u.port==="8765"){
        assert.match(u.pathname,/^\/api\/tw\/peak\/(history|statistics|compare)$/);
        if(demo && u.pathname.endsWith("history")){
            const res=await route.fetch({headers:{...route.request().headers(),origin:url}});
            const data=await res.json();
            const series=Array.isArray(data.series)?{one:data.series}:data.series;
            for(const [i,pts] of Object.values(series).entries()){
                const last=pts.at(-1);if(!last?.id)continue;
                const hours=Number(u.searchParams.get("hours"));
                pts.splice(0,pts.length,...Array.from({length:hours+1},(_,n)=>{
                    const t=n/hours;
                    const appearances=last.appearances-Math.round((1-t)*120);
                    const wins=last.wins-Math.round((1-t)*(52+15*i)+Math.sin(t*6.28)*9+Math.sin(t*12.56)*4);
                    return {...last,time:last.time-(hours-n)*3600,appearances,wins,win_rate:n===7&&i===0?null:wins/appearances,bans:last.bans==null?null:last.bans-Math.round((1-t)*3)};
                }));
                const r=data.items.find(v=>v.id===last.id);
                if(r) r.recent[hours]={seconds:hours*3600,appearances:120,wins:52+15*i,bans:last.bans==null?null:3,win_rate:(52+15*i)/120,appearances_rank_change:2-i,bans_rank_change:-1};
            }
            return route.fulfill({response:res,json:data});
        }
        return route.continue();
    }
    if(u.hostname==="newseer.61.com"&&u.pathname.includes("/monster/head/")){
        if(images.has(u.href))return route.fulfill({contentType:"image/png",body:images.get(u.href)});
        return route.continue();
    }
    if(u.hostname==="api.seerapi.com")return route.fulfill({json:{results:[],count:0,next:null}});
    if(u.href.includes("opencc-js")){
        const body=fs.existsSync("tmp/fav-opencc.js")?fs.readFileSync("tmp/fav-opencc.js","utf8")+"\nexport const Converter=globalThis.OpenCC.Converter;":"export const Converter=()=>v=>v;";
        return route.fulfill({contentType:"text/javascript",body});
    }
    if(u.href.includes("@supabase/supabase-js"))return route.fulfill({contentType:"text/javascript",body:"window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange(){}},from(){const q=new Proxy({},{get:(_,k)=>k==='then'?Promise.resolve({data:[],error:null}).then.bind(Promise.resolve({data:[],error:null})):()=>q});return q}})}"});
    return route.fulfill({json:{}});
 });
 const $=s=>p.locator(s).first();
 const tab=t=>$('button[data-tab="'+t+'"]').click();
 const shot=async(name)=>{
    await p.evaluate(async()=>{const imgs=[...document.querySelectorAll(".portrait img")];imgs.forEach(img=>img.loading="eager");await Promise.race([Promise.allSettled(imgs.map(i=>i.decode())),new Promise(resolve=>setTimeout(resolve,4500))])});
    await p.waitForTimeout(500); if(await p.locator("#seerapi-status-dialog[open]").count())await p.keyboard.press("Escape");
    const sizes=await p.evaluate(()=>[innerWidth,document.documentElement.scrollWidth,document.querySelectorAll(".portrait img").length]);
    console.log(name,sizes);
    await p.screenshot({path:dir+"/"+name+".png",fullPage:true});
    assert.equal(sizes[0],sizes[1]);
 };
 for(const [width,theme] of (demo?[[1440,"light"],[390,"dark"]]:[[1440,"light"],[390,"dark"],[320,"light"]])){
    await p.setViewportSize({width,height:940});
    await p.goto(url+"/peak.html?peakSource=local",{waitUntil:"domcontentloaded"});
    await p.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    await $(".leader").waitFor();
    if(!demo&&width===1440) {
        await $("#pk-threshold").fill("1000000");
        assert.equal(await p.locator(".win_rate .leader").count(),0);
        await $("#pk-threshold").fill("30");
        const picker=$("#pk-tier + button");
        await picker.click();
        await p.locator(".site-picker-options:popover-open button").nth(4).click();
        await p.waitForFunction(()=>document.querySelector(".kpis strong")?.textContent==="27");
        await picker.click();
        await p.locator(".site-picker-options:popover-open button").nth(5).click();
        await p.waitForFunction(()=>document.querySelector(".kpis strong")?.textContent==="0");
        await picker.click();
        await p.locator(".site-picker-options:popover-open button").first().click();
        await p.waitForFunction(()=>Number(document.querySelector(".kpis strong")?.textContent)>100);
    }
    if(demo)await p.evaluate(()=>{const tag=document.createElement("b");tag.textContent="合成歷史測試　僅供介面驗收";tag.style="display:block;text-align:center;background:#ffd886;color:#382200;padding:6px";document.querySelector("#peak-section").prepend(tag)});
    const prefix=(demo?"synthetic-":"")+width+"-";
    await p.waitForTimeout(800);
    if(!demo)await shot(prefix+"home");
    await tab("rank");
    assert.equal(await p.locator(".rank-row").count(),25);
    if(!demo&&width===1440){
        await $("#peak-search").fill("3613");
        assert.equal(await p.locator(".rank-row").count(),1);
        await $("#peak-search").fill("芳馨");
        assert.ok(await p.locator(".rank-row").count());
        await $("#peak-search").fill("");
        await $("#valid-only").check();
        await $("#peak-min").fill("100");
        await $('[data-sort="win_rate"]').click();
        await $('[data-sort="win_rate"]').click();
        await $("[data-reset]").click();
        await $("#pk-size + button").click();
        await p.locator(".site-picker-options:popover-open button").last().click();
        assert.equal(await p.locator(".rank-row").count(),100);
        await $("#pk-size + button").click();
        await p.locator(".site-picker-options:popover-open button").first().click();
    }
    await $('[data-page="2"]').click();
    await tab("home");await tab("rank");
    assert.equal(await $("#pk-page").inputValue(),"2");
    await $("#pk-page").fill("1");await $("#pk-jump button").click();
    if(!demo) await shot(prefix+"rank");
    for(const j of [0,1,2])await p.locator(".rank-row [data-add]").nth(j).click();
    await p.evaluate(()=>scrollTo(0,0));
    await p.locator(".site-toast").first().waitFor({state:"detached",timeout:6500});
    await $(".rank-row .pk-name").click();
    await $(".pk-tier-list").waitFor();
    await p.evaluate(()=>scrollTo(0,0));
    if(!demo)await shot(prefix+"detail");
    await $("[data-back]").click();
    await tab("compare");
    await $(".matrix").waitFor();
    if(!demo){
        await shot(prefix+"compare");
        await $("#pk-choose").fill("4677");
        await $(".suggestion").click();
        assert.equal(await p.locator(".picks [data-remove]").count(),4);
        await $('[data-tier-field="bans"]').click();
        await p.locator(".picks [data-remove]").last().click();
    }
    await tab("history");await $(".graph").waitFor();
    await shot(prefix+"history");
    if(demo){await $(".pk-plot svg").focus();await p.keyboard.press("ArrowLeft");await $('[data-hours="168"]').click();await $(".pk-plot").waitFor();}
    else assert.ok(await p.locator(".pk-chart").count());
 }
 assert.deepEqual(errors,[]);
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
