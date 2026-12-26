const {chromium}=require(process.env.PLAYWRIGHT_MODULE || "playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const dir="tmp/peak-v3";
fs.mkdirSync(dir,{recursive:true});
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH});
 try {
 for(const width of process.argv.includes("--mobile")?[390,320,1024]:[1440,390,320,1024]){
 const context=await browser.newContext({viewport:{width,height:width>800?1020:844},hasTouch:width<800,

    reducedMotion:width===320?"reduce":"no-preference",colorScheme:[390,1024].includes(width)?"dark":"light"});
 const p=await context.newPage();
 p.setDefaultTimeout(9000);
 const errors=[];
 p.on("response",r=>{if(!r.ok()&&r.url().includes("/peak/"))console.log(r.status(),r.url())});
 p.on("pageerror",e=>errors.push(e.message));
 p.on("console",m=>{if(m.type()==="error"&&!m.text().includes("Failed to load resource"))console.log(m.text().slice(0,180))});
 await p.addLocatorHandler(p.locator("#seerapi-status-dialog[open]"),()=>p.click("#seerapi-status-dismiss"));
 if(process.env.PEAK_PORT)await p.route("http://127.0.0.1:8765/**",async r=>r.fulfill({response:await p.request.get(r.request().url().replace(":8765",":"+process.env.PEAK_PORT),{headers:{Origin:new URL(p.url()).origin}})}));
 await p.goto("http://127.0.0.1:"+(process.env.SITE_PORT||5500)+"/peak.html?peakSource=local",{waitUntil:"domcontentloaded"});
 const wait=ms=>p.waitForTimeout(ms), click=s=>p.locator(s).first().click();
 const shot=async name=>p.screenshot({path:dir+"/"+width+"-"+name+".png"});
 await wait(2000);
 console.log(width,await p.locator("#peak-status").textContent(),errors);

 await p.waitForSelector("#list [data-pet]");
 await p.waitForFunction(()=>document.querySelector("#workspace:not([aria-busy])"));
 const present=await p.locator("#cursor").getAttribute("max");
 if(present==="0")assert.ok(await p.locator("#play").isDisabled());
 await wait(800);
 console.log(await p.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.dataset.theme,document.querySelector("#cursor").max,getComputedStyle(document.querySelector("#min")).backgroundColor]));
 await shot("map");
 if(process.argv.includes("--preview")){await context.close();continue}
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
 const count=()=>p.locator("#list [data-pet]").count();
 const total=await count();
 assert.equal(await p.isVisible("#stars"),false);
 await click("#list [data-add]");
 assert.equal(await p.isVisible("#inspect"),false);
 await p.locator("#list [data-add]").nth(1).click();
 await click("#tray [data-open]");await wait(350);
 assert.equal(await p.locator("#inspect article").count(),2);
 await shot("pair");
 await p.keyboard.press("Escape");await wait(350);
 await click("#tray [data-add]");
 assert.equal(await p.locator("#tray [data-add]").count(),1);
 await click("#tray [data-clear]");
 await click("#filter");await wait(300);
 if(width===320||width===1024){
    await click("#rare");assert.ok(await count()<total);
    await click("#list [data-pet]");await shot("detail");
    assert.deepEqual(errors,[]);
    await context.close();continue;
 }
 const drag=async(sel,x,y,a,b)=>{
    const el=p.locator(sel);
    await el.scrollIntoViewIfNeeded();
    const r=await el.boundingBox();
    await p.mouse.move(r.x+x*r.width,r.y+y*r.height);
    await p.mouse.down();
    await p.mouse.move(r.x+a*r.width,r.y+b*r.height,{steps:14});
    await wait(450);await p.mouse.up();await wait(500);
 };
 await click("#advanced>summary");
 await p.locator(".sky").evaluate(el=>el.scrollIntoView({block:"center"}));
 await wait(500);
 await shot("sky");
 await drag("#stars",.33,.24,.72,.54);
 console.log("brush",total,await count());
 assert.ok(await count()>0&&await count()<total);
 await shot("brush");
 await click("#clear-map");assert.equal(await count(),total);
 await click("#columns [data-sort=win_rate]");await wait(720);
 await click("#rare");await wait(700);
 assert.ok(await count()>0&&await count()<total);
 await shot("rare");

 await p.locator("#stars").focus();
 await p.keyboard.press("ArrowRight");await wait(450);
 assert.equal(await p.locator("#list .current").count(),1);
 assert.ok(await p.locator("#inspect").evaluate(el=>el.getBoundingClientRect().top<innerHeight));
 await shot("detail");
 await click("#inspect [data-add]");
 await click("[data-close]");await wait(300);
 await click("#reset");
 await click("#group");await wait(600);
 assert.equal(await p.locator("#tray [data-add]").count(),4);
 await shot("compare");
 await click("[data-heat]");await wait(450);await shot("matrix");
 const cell=p.locator("#matrix [data-cell='1']:enabled").first();
 const id=await cell.getAttribute("data-id");
 await cell.click();
 await p.waitForFunction(()=>document.querySelector("#pk-tier").value==="1"&&document.querySelector("#workspace:not([hidden]):not([aria-busy])"));
 assert.equal(await p.locator("#inspect [data-pet]").first().getAttribute("data-pet"),id);
 await wait(600);await shot("tier");
 await click("[data-close]");await wait(300);
 await p.evaluate(()=>window.scrollTo(0,0));await wait(400);
 if(+present>0 && await p.locator("#cursor").getAttribute("max")!=="0"){
 await click("#dates summary");await click("#pin");await click("[data-close]");await wait(350);if(!await p.isVisible("#speed"))await click("#dates summary");await click("#speed");await click("#speed");
 await click("#play");
 await p.waitForSelector("#moment.past");
 await shot("past");
 await p.waitForSelector("#moment:not(.past)");
 await wait(700);await shot("latest");
 assert.ok((await p.locator("#baseline").textContent()).includes("相距"));
 await click("#stop");await p.waitForSelector("#moment.past");if(!await p.isVisible("#latest"))await click("#dates summary");
 await click("#latest");await p.waitForSelector("#moment:not(.past)");
 }
 if(width<800 && await p.locator("[data-close]").isVisible())await click("[data-close]");
 await click("#parallel summary");await wait(300);
 await drag("#axes",.66,.24,.66,.52);
 assert.ok((await p.locator("#ranges").textContent()).includes("勝率"));
 await click("#unbrush");
 await p.locator("#axes").focus();
 await p.keyboard.press("ArrowUp");
 assert.ok((await p.locator("#ranges").textContent()).includes("出場"));
 await p.keyboard.press("Delete");
 await click("#plus");await click("#pan");await drag("#stars",.45,.5,.66,.5);await click("#origin");
 await click("#scale");await click("#color");
 await p.fill("#peak-search","9999999999");
 assert.equal(await count(),0);
 await p.fill("#peak-search",id);
 assert.equal(await count(),1);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
 assert.deepEqual(errors,[]);
 console.log("passed",width);

 await context.close();
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
