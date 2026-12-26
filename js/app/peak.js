import { scatter } from "./peak-scatter.js";
import { loadPublishedPetCatalog } from "../data/pet-catalog-snapshot.js";
import { loadChineseConverters } from "../shared/chinese.js";
import { toast } from "../shared/toast.js";
import { analysis, bar, colors, delta, duration, escapeText as esc, fmt, metrics, plot, snapshot, stamp, tiers } from "../data/peak-snapshots.js";

const names = {...metrics, gain:"新增出場", change:"出場升降", banChange:"禁用升降"};
const fields = Object.keys(metrics);
const label = hours => hours===24?"近 24 小時":"近 7 日";
const btn = (text,attr,css="")=>`<button type="button" class="${css}" ${attr}>${text}</button>`;
const choice = (text,attr,active)=>btn(text,attr+` aria-pressed="${active}"`,"choice");
const img = id=>`<span class="portrait"><span>${id}</span><img loading="lazy" src="https://newseer.61.com/web/monster/head/${id}.png" alt=""></span>`;
const number = (id,value,max,aria)=>`<input id="${id}" type="number" value="${value}" aria-label="${aria}" min="0" max="${max}" step="1">`;

export function initPeak({openPetInfo}) {
    const root=document.querySelector("#peak-section");
    const $=q=>root.querySelector(q);
    const view=$("#pk-view"), status=$("#peak-status"), select=$("#pk-tier");
    const catalog=Promise.all([loadPublishedPetCatalog().catch(()=>({pets:[]})),loadChineseConverters().catch(()=>({}))]);
    const url=new URLSearchParams(location.search);
    let tab="home", detail=/^[1-9][0-9]{0,9}$/.test(url.get("pet"))?Number(url.get("pet")):null, tier=0, hours=24, revision=0;
    let stats, items=[], records=new Map(), threshold=30, historyField="win_rate", tierField="win_rate";
    const types=new Map();
    const selected=[...new Set((url.get("ids")||"").split(",").map(Number)
        .filter(n=>Number.isInteger(n)&&n>0&&n<=0xffffffff))].slice(0,4);
    const tray=document.createElement("aside");
    tray.className="surface pk-tray";
    view.before(tray);
    if(["home","rank","compare","history"].includes(url.get("tab"))) tab=url.get("tab");
    tier=tiers[+url.get("tier")] ? +url.get("tier") : 0;
    select.value=tier;
    hours=url.get("hours")==="168"?168:24;
    const rank={q:"",min:0,valid:false,sort:"appearances",desc:true,page:1,size:25};
    const readNumber=k=>Math.min(99999999,Math.max(0,Math.floor(+url.get(k)||0)));
    Object.assign(rank,{q:url.get("q")||"",min:readNumber("min"),type:readNumber("type"),
        valid:url.has("valid"),desc:!url.has("asc"),sort:Object.hasOwn(names,url.get("sort"))?url.get("sort"):"appearances",
        board:Object.hasOwn(names,url.get("board"))?url.get("board"):"",direction:url.get("direction")});
    const chart={q:url.get("search")||"",type:readNumber("element"),min:readNumber("limit"),log:!url.has("linear")};
    function save(){
        const state={tab,tier,hours,pet:detail,ids:selected.join(","),q:rank.q,min:rank.min,type:rank.type,
            valid:rank.valid,asc:!rank.desc,sort:rank.sort,board:rank.board,direction:rank.direction,
            search:chart.q,element:chart.type,limit:chart.min,linear:!chart.log};
        for(const [key,v] of Object.entries(state)) if(v)url.set(key,v);else url.delete(key);
        if(location.search!=="?"+url)history.replaceState(null,"","?"+url+location.hash);
    }
    const typePicker=(id,current)=>`<label>屬性<select id="${id}" aria-label="精靈屬性"><option value="0">全部屬性</option>
        ${[...types].map(([id,title])=>`<option value="${id}" ${current===id?"selected":""}>${esc(title)}</option>`).join("")}</select></label>`;
    const find=id=>items.find(r=>r.id===id);
    const name=id=>records.get(id)?.name || "精靈 #"+id;
    function showStatus(){
        if(!stats)return;
        const {offline,partial_failure,complete,fetched_at,next_update_at,interval_seconds=14400}=stats;
        const stale=stats.stale || Date.now()-Date.parse(fetched_at)>(interval_seconds+300)*1000;
        const next=Date.parse(next_update_at)>Date.now()?stamp(next_update_at):"待排程";
        status.innerHTML=`<span>${offline?"離線樣本":"台服"}</span> ${stale?"過期 / ":""}${partial_failure?"採集異常 / ":""}${complete?(items.length?"三榜已取至尾頁":"三榜皆空"):"部分資料"}<br>擷取 ${stamp(fetched_at)}　每 ${interval_seconds/3600} 小時更新<br>預計下次 ${next}（UTC+8）`;
    }
    setInterval(showStatus,60000);
    const value=(r,k)=>k==="gain"?r.recent?.[hours]?.appearances:k==="change"?r.recent?.[hours]?.appearances_rank_change:
        k==="banChange"?r.recent?.[hours]?.bans_rank_change:r[k];
    const sorted=(rows,key,desc=true)=>[...rows].sort((a,b)=>{
        const x=value(a,key),y=value(b,key);
        return x==null || y==null ? Number(x==null)-Number(y==null) : (x-y)*(desc?-1:1);
    });
    const head=(id,sub="")=>btn(img(id)+`<span>${esc(name(id))}${sub?`<small>${sub}</small>`:""}</span>`,`data-pet="${id}"`,"pk-name");
    const windows=()=>`<div class="switch">${[24,168].map(h=>choice(label(h),`data-hours="${h}"`,hours===h)).join("")}</div>`;
    const add=id=>choice(selected.includes(id)?"✓ 已加入":"＋ 比較",`data-add="${id}" aria-label="${esc(name(id))} 比較"`,selected.includes(id));
    function sync(){
        save();
        tray.hidden=!selected.length || (!detail && ["compare","history"].includes(tab));
        tray.innerHTML=selected.map(id=>btn(img(id)+`<span>${esc(name(id))}</span> ×`,`data-remove="${id}" aria-label="移除${esc(name(id))}"`,"suggestion")).join("")+
            btn("清空","data-clear","link")+btn("比較 ("+selected.length+")",'data-go="compare"',"choice");
        root.querySelectorAll("[data-tab]").forEach(b=>b.setAttribute("aria-current",String(b.dataset.tab===tab)));
        $("#pk-count").textContent=selected.length?" "+selected.length:"";
        root.querySelectorAll("[data-add]").forEach(b=>{
            const active=selected.includes(+b.dataset.add);
            b.textContent=active?"✓ 已加入":"＋ 比較";
            b.setAttribute("aria-pressed",String(active));
        });
    }
    const empty=message=>`<p class="pk-empty">${message}</p>`;
    const amount=(r,k)=>k==="change"||k==="banChange"?delta(value(r,k)):fmt(value(r,k),k);
    function span(){
        const recent=items.find(r=>r.recent?.[hours])?.recent[hours];
        return recent?"實際 "+duration(recent):"尚無連續取樣";
    }
    function draw(){
        save();
        scatter($("#pk-scatter"),items.filter(r=>Number.isFinite(r.win_rate)&&r.appearances>0&&r.appearances>=chart.min&&matches(r.id,chart.q,chart.type)),name,chart.log);
    }
    function board(title,key,limit=10,descending=true) {
        const rows=sorted(items.filter(r=>value(r,key)!=null && (key!=="win_rate" || r.appearances>=threshold)
            && (key!=="change" || (descending?value(r,key)>0:value(r,key)<0))),key,descending).slice(0,limit);
        const max=key==="win_rate"?1:Math.max(...rows.map(r=>Math.abs(value(r,key))));
        return `<article class="surface board ${key}"><div class="line"><h2>${title}</h2>${btn("看全部 →",`data-all="${key}" data-desc="${descending}"`,"link")}</div>
        ${rows.map((r,i)=>`<div class="leader"><b>${i+1}</b>${head(r.id)}<span class="score">${amount(r,key)}<i><b style="width:${max?Math.abs(value(r,key))*100/max:0}%"></b></i></span></div>`).join("") || empty(key==="win_rate"?"沒有符合門檻的精靈":"暫無可比較的資料")}</article>`;
    }
    function home(){
        const count=items.filter(r=>r.win_rate!=null).length;
        view.innerHTML=`<div class="surface kpis">${[["收錄精靈",items.length,"appearances"],...["appearances","wins","bans"].map(k=>[metrics[k]+"榜",stats.coverage[k]?.success?stats.coverage[k].count:null,k]),["有效勝率",count,"win_rate"]].map(([title,n,k],i)=>
            btn(`<span>${title}</span><strong>${fmt(n)}</strong><small>${i===0||i===4?"隻":"筆"}</small>`,`data-all="${k}" data-min="0" data-union="${i===0}"`)).join("")}</div>
        ${!items.length?empty("目前這個段位沒有上榜資料，可切換其他段位查看。"):""}<div class="surface toolbar"><h2>本季焦點 <small>TOP 10</small></h2><label>勝率榜最低出場 ${number("pk-threshold",threshold,99999999,"勝率榜最低出場")} 場</label></div>
        <div class="boards">${board("熱門出場","appearances")}${board("熱門禁用","bans")}${board("高勝率","win_rate")}</div>
        <section class="surface distribution">
            <div class="line"><h2>出場與勝率分布</h2><div class="switch">${choice("線性",'data-scale="linear"',!chart.log)}${choice("對數",'data-scale="log"',chart.log)}</div></div>
            <div class="rank-tools"><input type="search" id="plot-search" aria-label="分布搜尋" placeholder="搜尋精靈名稱或 ID" value="${esc(chart.q)}">
            ${typePicker("plot-type",chart.type)}<label>最低出場 ${number("plot-min",chart.min,99999999,"分布最低出場")}</label></div>
            <div id="pk-scatter"></div><small>橫軸為出場次數，縱軸為勝率。虛線為 50% 勝率，只列有有效勝率的精靈。</small>
        </section>
        <div class="surface toolbar"><h2>近期動向 <small>${span()}</small></h2>${windows()}</div>
        ${items.some(r=>r.recent?.[hours])?`<div class="boards">${board("新增出場","gain",5)}${board("出場名次上升","change",5)}${board("出場名次下降","change",5,false)}</div>`:
          `<div class="surface notice">尚無連續取樣可計算增量與升降。${btn("查看取樣時間 →",'data-go="history"',"link")}</div>`}`;
        draw();
        let width=$("#pk-scatter").clientWidth;
        observer=new ResizeObserver(()=>{if($("#pk-scatter") && width!==$("#pk-scatter").clientWidth){width=$("#pk-scatter").clientWidth;draw();}});
        observer.observe($("#pk-scatter"));
    }
    function matches(id,q,type) {
        if(type && records.get(id)?.type!==type)return false;
        const search=q.trim().toLowerCase();
        return !search || (/^\d+$/.test(search)?String(id)===search:records.get(id)?.search.includes(search));
    }
    function ranking(){
        view.innerHTML=`<div class="surface pk-rank">
        <div class="rank-tools"><input id="peak-search" type="search" placeholder="搜尋精靈名稱或 ID" value="${esc(rank.q)}" aria-label="搜尋精靈">
        ${typePicker("rank-type",rank.type)}
        ${rank.board?btn(names[rank.board]+"榜 ×","data-unfilter","choice"):""}
        <label>最低出場 ${number("peak-min",rank.min,99999999,"最低出場")}</label>
        <div class="switch">${[0,30,100].map(n=>choice(n||"不限",`data-minimum="${n}"`,rank.min===n)).join("")}</div>
        <label><input id="valid-only" type="checkbox" ${rank.valid?"checked":""}> 僅有效勝率</label>
        ${btn("重設","data-reset","link")}</div>
        <div class="line"><span id="rank-total"></span>${windows()}</div>
        <div id="rank-body"></div>
        <div class="pager"><label>每頁<select id="pk-size" aria-label="每頁筆數">${[25,50,100].map(n=>`<option ${rank.size===n?"selected":""}>${n}</option>`).join("")}</select></label><div id="page-buttons"></div>
        <form id="pk-jump"><label>跳至 ${number("pk-page",rank.page,999,"頁碼")}</label><button type="submit" class="choice">前往</button></form></div>
        <small>序號依目前排序，數字下方的 # 為原榜名次。— 表示未取得或無法計算。</small></div>
        <div class="surface extensions">其他排行榜　<span>套裝（未開放）</span>　<span>稱號（未開放）</span></div>`;
        list();
    }
    function list(){
        const rows=sorted(items.filter(r=>matches(r.id,rank.q,rank.type)&&(!rank.board||value(r,rank.board)!=null)
            &&(rank.board!=="change"||(rank.direction==="up"?value(r,"change")>0:value(r,"change")<0))&&(!rank.min||r.appearances>=rank.min)&&(!rank.valid||r.win_rate!=null)),rank.sort,rank.desc);
        const pages=Math.max(1,Math.ceil(rows.length/rank.size));
        rank.page=Math.max(1,Math.min(rank.page,pages));
        const start=(rank.page-1)*rank.size;
        const columns=[...fields,"gain","change","banChange"];
        save();
        $("#rank-total").textContent=`${rows.length} 隻精靈　依${names[rank.sort]}${rank.desc?"由高到低":"由低到高"}　${span()}`;
        $("#rank-body").innerHTML=`<div class="rank-head"><span>序</span><span>精靈 / 分析</span>${columns.map(k=>btn(names[k]+(rank.sort===k?(rank.desc?" ↓":" ↑"):""),`data-sort="${k}" aria-pressed="${rank.sort===k}"`)).join("")}<span>操作</span></div>`+
            (rows.slice(start,start+rank.size).map((r,i)=>`<div class="rank-row"><span>${start+i+1}</span>${head(r.id,"#"+r.id)}
            ${columns.map(k=>`<div class="metric ${value(r,k)>0&&k.endsWith("hange")?"up":value(r,k)<0?"down":""}"><small>${names[k]}</small>
            ${k==="win_rate"?bar(r[k],1,k):amount(r,k)}${fields.includes(k)&&k!=="win_rate"?`<small>${r[k+"_rank"]?"#"+r[k+"_rank"]:"—"}</small>`:""}</div>`).join("")}
            <div class="row-actions">${add(r.id)}${btn("圖鑑",`data-book="${r.id}"`,"link")}</div></div>`).join("")||empty("沒有符合條件的精靈"));
        $("#pk-page").value=rank.page;
        $("#pk-page").min=1;
        $("#pk-page").max=pages;
        const left=Math.max(1,Math.min(rank.page-2,pages-4));
        $("#page-buttons").innerHTML=btn("‹",`aria-label="上一頁" data-page="${rank.page-1}" ${rank.page===1?"disabled":""}`)+
            Array.from({length:Math.min(5,pages)},(_,i)=>choice(left+i,`data-page="${left+i}"`,left+i===rank.page)).join("")+
            btn("›",`aria-label="下一頁" data-page="${rank.page+1}" ${rank.page===pages?"disabled":""}`)+`<small>共 ${pages} 頁</small>`;
        root.querySelectorAll("[data-minimum]").forEach(b=>b.setAttribute("aria-pressed",String(+b.dataset.minimum===rank.min)));
    }

    function pet(){
        const r=find(detail);
        view.innerHTML=`<div class="surface profile"><div class="line">${btn("← 返回"+$('[data-tab="'+tab+'"]').firstChild.textContent,"data-back","link")}<div>${add(detail)} ${btn("完整圖鑑",`data-book="${detail}"`,"secondary-button compact-button")}</div></div>
        <div class="profile-name">${img(detail)}<div><h2>${esc(name(detail))}</h2><small>#${detail}　競技 / ${tiers[tier]}</small></div></div>
        ${r?`<div class="pk-recent">${fields.map(k=>`<span>${metrics[k]}<b>${fmt(r[k],k)}</b>${r[k+"_rank"]?"原榜 #"+r[k+"_rank"]:""}</span>`).join("")}</div>`:empty("目前未取得此精靈的統計資料")}
        <div class="line"><h2>精靈分析</h2>${windows()}</div></div><div id="pk-analysis"></div>`;
        analysis($("#pk-analysis"),detail,tier,hours);
    }
    function suggestions(){
        const q=$("#pk-choose").value;
        const ids=q.trim()?[...records.keys()]:items.map(r=>r.id);
        $("#pk-suggestions").innerHTML=selected.length===4?"已選滿 4 隻":ids.filter(id=>!selected.includes(id)&&matches(id,q)).slice(0,5)
            .map(id=>btn(img(id)+esc(name(id)),`data-pick="${id}"`,"suggestion")).join("")||"無符合結果";
    }
    function matrix(title,labels,rows,tools="") {
        return `<section class="surface matrix"><header class="line"><h2>${title}</h2>${tools}</header><div class="matrix-grid" style="--cols:${labels.length}"><b>項目</b>${labels.map(id=>btn(esc(name(id)),`data-pet="${id}"`,"link")).join("")}
        ${rows.map(([label,...cells])=>`<strong>${label}</strong>${cells.map((cell,i)=>`<div style="--series:${colors[i]}">${cell}</div>`).join("")}`).join("")}</div></section>`;
    }
    function comparison(title,ids,rows,keys=fields){
        return matrix(title,ids,keys.map(k=>{
            const max=k==="win_rate"?1:Math.max(...rows.map(r=>r?.[k]||0));
            return [names[k],...rows.map(r=>bar(r?.[k],max,k))];
        }));
    }
    async function explore(token){
        const compare=tab==="compare";
        const ids=selected.length?[...selected]:compare?[]:items.slice(0,1).map(r=>r.id);
        sync();
        view.innerHTML=`<section class="surface chooser">
            <div class="line"><h2>${compare?"精靈比較":"歷史趨勢"} <small>${compare?"選擇 2 至 4 隻":"最多 4 隻"}</small></h2>${windows()}</div>
            <div class="picks">${ids.map((id,i)=>`<div style="--series:${colors[i]}">${head(id)}${selected.length?btn("×",`data-remove="${id}" aria-label="移除${esc(name(id))}"`):btn("保留",`data-pick="${id}"`,"link")}</div>`).join("")}
            <input type="search" id="pk-choose" placeholder="輸入精靈名稱或 ID" aria-label="新增精靈"></div>
            <div class="line"><div id="pk-suggestions"></div>${selected.length?btn("清空","data-clear","link"):""}</div></section><div id="pk-results"></div>`;
        suggestions();
        const target=$("#pk-results");
        if(ids.length<(compare?2:1)){
            target.innerHTML=`<div class="surface notice">${compare?"選取精靈後，可比較六個段位與近期表現。":"目前沒有歷史樣本。"}${btn("從排行選取 →",'data-go="rank"',"link")}</div>`;
            return;
        }
        target.innerHTML=empty("讀取分析資料中…");
        const multi=snapshot("history",{ids:ids.join(","),tier,hours});
        const cross=compare?Promise.all(ids.map(id=>snapshot("compare",{id}))):Promise.resolve([]);
        const [hist,comp]=await Promise.allSettled([multi,cross]);
        if(token!==revision) return;
        const h=hist.value, c=comp.value;
        const samples=ids.map(id=>h?.items.find(r=>r.id===id) || find(id));
        const recent=samples.map(r=>r?.recent?.[hours]);
        const series=ids.map(id=>({name:name(id),points:h?.series?.[id]||[]}));
        const points=series[0].points;
        const range=points.length===1?"目前僅有一份快照　"+stamp(points[0].time*1000)+"（UTC+8）":points.length?stamp(points[0].time*1000)+" 至 "+stamp(points.at(-1).time*1000)+"（UTC+8）":"尚無可用時間";
        const keys=["appearances","wins","win_rate","bans"];
        const all=compare&&c?comparison("全部段位累計",ids,c.map(v=>v.tiers[0]?.items[0])):"";
        const byTier=compare&&c?matrix("分段表現",ids,tiers.map((t,i)=>{
            const slots=c.map(v=>v.tiers[i]);
            const vals=slots.map(s=>s?.items[0]?.[tierField]);
            const max=tierField==="win_rate"?1:Math.max(...vals.map(n=>n??0));
            const same=slots.every(s=>s?.fetched_at===slots[0]?.fetched_at);
            const when=s=>s?stamp(s.fetched_at)+(s.stale?" 過期":s.complete?"":" *"):"未取樣";
            return [t+(same?`<small>${when(slots[0])}</small>`:""),...vals.map((v,j)=>bar(v,max,tierField)+(same?"":`<small>${when(slots[j])}</small>`))];
        }),`<div class="switch">${keys.map(k=>choice(metrics[k],`data-tier-field="${k}"`,tierField===k)).join("")}</div>`).replace("</section>","<small>UTC+8　* 部分榜單　— 未取得或無法計算</small></section>"):"";
        const changes=recent.some(Boolean)?matrix(label(hours)+"增量與名次",ids,[
            ["實際期間",...recent.map(duration)],
            ...keys.map(k=>[k==="win_rate"?"近期勝率":"新增"+metrics[k],...recent.map(r=>fmt(r?.[k],k))]),
            ...["appearances","bans"].map(k=>[metrics[k]+"升降",...recent.map(r=>delta(r?.[k+"_rank_change"]))])
        ]):"";
        const ranks=!compare && points.length?matrix("原榜名次對照",ids,
            [...new Set([0,points.length-1])].flatMap(i=>["appearances","bans"].map(k=>[
                metrics[k]+`<small>${stamp(points[i].time*1000)}</small>`,
                ...series.map(line=>line.points[i]?.[k+"_rank"]?"#"+line.points[i][k+"_rank"]:"—")
            ]))):"";
        const graph=`<section class="surface graph"><div class="line"><h2>${tiers[tier]}累計走勢</h2><div class="switch">${keys.map(k=>choice(metrics[k],`data-field="${k}"`,historyField===k)).join("")}</div></div>
            <p>${range}</p><div class="pk-chart"></div></section>`;
        target.innerHTML=(comp.status==="rejected"?empty("跨段位資料暫時無法讀取"):"")+all+
            (compare&&tier?comparison(tiers[tier]+"累計",ids,samples):"")+
            byTier+(hist.status==="rejected"?empty("暫時無法取得歷史資料"):graph)+changes+ranks+
            (!compare?comparison(tiers[tier]+"目前累計",ids,samples):"");
        const chart=target.querySelector(".pk-chart");
        if(chart){
            const draw=()=>plot(chart,series,historyField);
            draw();
            let width=chart.clientWidth;
            observer?.disconnect();
            observer=new ResizeObserver(()=>{if(chart.clientWidth!==width){ width=chart.clientWidth; draw(); }});
            observer.observe(chart);
        }
    }
    let observer, returnY=0, lastFocus;
    function render(){
        observer?.disconnect();
        const token=++revision;
        sync();
        if(!stats) return;
        if(detail) pet();
        else if(tab==="home") home();
        else if(tab==="rank") ranking();
        else explore(token);
    }
    function toggle(id){
        const at=selected.indexOf(id);
        if(at>=0) selected.splice(at,1);
        else if(selected.length===4) return toast("最多可比較 4 隻精靈","error");
        else selected.push(id);
        if(!detail&&["compare","history"].includes(tab)) render();
        else { sync(); toast(at<0?"已加入精靈比較":"已移除精靈"); }
    }
    const top=()=>root.scrollIntoView({block:"start"});
    root.addEventListener("click",e=>{
        const control=e.target.closest("button");
        if(!control) return;
        const d=control.dataset;
        if(d.clear!=null){selected.length=0;render();return;}
        if(d.unfilter!=null){rank.board="";rank.direction=null;rank.page=1;render();return;}
        if(d.scale){
            chart.log=d.scale==="log";
            root.querySelectorAll("[data-scale]").forEach(b=>b.setAttribute("aria-pressed",String(b===control)));
            draw();return;
        }
        if(d.book) return openPetInfo(+d.book);
        if(d.add||d.pick||d.remove) {
            if(d.pick && tab==="history" && !selected.length && items.length && +d.pick!==items[0].id)selected.push(items[0].id);
            return toggle(+(d.add||d.pick||d.remove));
        }
        if(d.retry!=null) return load();
        if(d.back!=null){
            detail=null;
            render();
            requestAnimationFrame(()=>{window.scrollTo(0,returnY); $(lastFocus||"[data-tab=home]")?.focus({preventScroll:true});});
            return;
        }
        if(d.pet){
            returnY=scrollY;
            lastFocus='[data-pet="'+d.pet+'"]';
            detail=+d.pet;
        } else if(d.tab||d.go){
            tab=d.tab||d.go;
            detail=null;
        } else if(d.all){
            Object.assign(rank,{q:"",type:0,board:d.union==="true"||d.all==="win_rate"?"":d.all,direction:d.all==="change"?(d.desc==="false"?"down":"up"):null,page:1,sort:d.all,desc:d.desc!=="false",min:d.min==="0"?0:d.all==="win_rate"?threshold:0,valid:d.all==="win_rate"});
            tab="rank";
        } else if(d.hours){hours=+d.hours;render();return;}
        else if(d.tierField){tierField=d.tierField;render();return;}
        else if(d.field){historyField=d.field;render();return;}
        else if(d.minimum!=null){rank.min=+d.minimum;$("#peak-min").value=rank.min;rank.page=1;list();return;}
        else if(d.sort){
            rank.desc=rank.sort===d.sort?!rank.desc:true;
            rank.sort=d.sort;rank.page=1;list();return;
        } else if(d.page){rank.page=+d.page;list();top();return;}
        else if(d.reset!=null){Object.assign(rank,{q:"",type:0,board:"",direction:null,min:0,valid:false,page:1,sort:"appearances",desc:true});}
        else return;
        render();top();
    });
    root.addEventListener("input",({target:t})=>{
        if(["plot-search","plot-min"].includes(t.id)){
            chart.q=$("#plot-search").value;
            chart.min=Math.max(0,Math.floor($("#plot-min").valueAsNumber||0));
            draw();return;
        }
        if(t.id==="pk-choose") return suggestions();
        if(t.id==="pk-threshold"){
            threshold=Math.max(0,Math.floor(t.valueAsNumber||0));
            $(".board.win_rate").outerHTML=board("高勝率","win_rate");
            return;
        }
        if(!["peak-search","peak-min","valid-only"].includes(t.id))return;
        Object.assign(rank,{page:1,q:$("#peak-search").value,min:Math.max(0,Math.floor($("#peak-min").valueAsNumber||0)),valid:$("#valid-only").checked});
        list();
    });
    root.addEventListener("change",({target:t})=>{
        if(t.id==="plot-type"){chart.type=+t.value;draw();}
        if(t.id==="rank-type"){rank.type=+t.value;rank.page=1;list();}
        if(t===select){tier=+select.value;rank.page=1;load();}
        if(t.id==="pk-size"){rank.size=+t.value;rank.page=1;list();}
    });
    root.addEventListener("submit",e=>{
        if(e.target.id==="pk-jump"){e.preventDefault();rank.page=+$("#pk-page").value;list();top();}
    });
    root.addEventListener("error",e=>{if(e.target.matches?.(".portrait img"))e.target.remove();},true);
    let request=0;
    async function load(){
        const current=++request;
        ++revision;
        stats=null;
        sync();
        view.innerHTML="";
        status.textContent="讀取競技快照中…";
        try{
            const [data,[book,conversion]]=await Promise.all([snapshot("statistics",{mode:"sport",kind:"pet",period:"total",tier},true),catalog]);
            if(current!==request)return;
            const convert=conversion.convertToTraditionalChinese || (s=>s);
            if(!records.size)for(const record of book.pets){
                const title=convert(record.name);
                records.set(record.id,{type:record.typeId,name:title,search:[title,record.name,...(record.searchAliases||[])].join(" ").toLowerCase()});
            }
            const present=new Set(data.items.map(r=>records.get(r.id)?.type));
            types.clear();
            for(const type of book.types||[])if(present.has(type.id))types.set(type.id,convert(type.name));
            if(!types.has(rank.type))rank.type=0;
            if(!types.has(chart.type))chart.type=0;
            stats=data;
            items=data.items;
            showStatus();
            render();
        }catch(error){
            if(current!==request)return;
            status.textContent=error.name==="Error"?error.message:"快照服務暫時無法連線";
            view.innerHTML=`<div class="surface notice">尚無法顯示這個段位的統計。${btn("重新讀取","data-retry","link")}</div>`;
        }
    }
    load();
}
