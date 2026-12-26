import { createMap } from "./peak-scatter.js";
import { loadPublishedPetCatalog } from "../data/pet-catalog-snapshot.js";
import { loadChineseConverters } from "../shared/chinese.js";
import { toast } from "../shared/toast.js";
import { delta, duration, escapeText as esc, fmt, metrics, plot, snapshot, stamp, tiers } from "../data/peak-snapshots.js";

const fields=Object.keys(metrics);
const sorts={...metrics,gain:"新增出場",change:"出場升降",banChange:"禁用升降"};
const button=(text,attr,active=false)=>`<button ${attr} aria-pressed="${active}">${text}</button>`;
const avatar=id=>`<span class="portrait"><span>${id}</span><img loading="lazy" src="https://newseer.61.com/web/monster/head/${id}.png" alt=""></span>`;
const numeric=(n,max=99999999)=>Math.max(0,Math.min(max,Number(n)||0));
const reduced=matchMedia("(prefers-reduced-motion: reduce)");
const indexById=rows=>new Map(rows.map(r=>[r.id,r]));
const byValue=(get,desc=true)=>(a,b)=>{
    const x=get(a),y=get(b);
    return x==null||y==null?Number(x==null)-Number(y==null):(x-y)*(desc?-1:1);
};

export function initPeak({openPetInfo}){
    const root=document.querySelector("#peak-section"), $=q=>root.querySelector(q);
    const url=new URLSearchParams(location.search);
    const validId=n=>Number.isInteger(n)&&n>0&&n<=0xffffffff;
    const state={
        tier:tiers[+url.get("tier")]?+url.get("tier"):0,
        pet:validId(+url.get("pet"))?+url.get("pet"):null,
        ids:[...new Set((url.get("ids")||"").split(",").map(Number).filter(validId))].slice(0,4),
        sort:Object.hasOwn(sorts,url.get("sort"))?url.get("sort"):"appearances",
        desc:!url.has("asc"), hours:url.get("hours")==="168"?168:24,
        log:!url.has("linear"),byType:false,brush:true,bounds:{},box:null,
        base:[],rows:[],sample:null,baseline:null,other:[],metric:"win_rate",column:null,only:false,
        lists:[],index:0,playing:false,speed:1,open:true
    };
    const records=new Map(),types=new Map();
    const type=id=>records.get(id)?.type;
    const name=id=>records.get(id)?.name||"精靈 #"+id;
    const title=id=>esc(name(id));
    const head=id=>button(avatar(id)+"<span>"+title(id)+"</span>",'data-pet="'+id+'"',id===state.pet);
    const value=(r,k)=>k==="gain"?r?.recent?.[state.hours]?.appearances:
        k==="change"?r?.recent?.[state.hours]?.appearances_rank_change:
        k==="banChange"?r?.recent?.[state.hours]?.bans_rank_change:r?.[k];
    const amount=(r,k)=>["change","banChange"].includes(k)?delta(value(r,k)):fmt(value(r,k),k);
    const map=createMap($,state,{pick,add,type,title,avatar,name,filter:()=>render()});
    const timeline=()=>state.lists[state.tier]?.samples||[];
    const setPressed=(id,on)=>$("#"+id).setAttribute("aria-pressed",String(on));
    const setTier=t=>{
        $("#pk-tier").value=t;
        $("#pk-tier").dispatchEvent(new Event("change",{bubbles:true}));
    };
    const narrow=matchMedia("(max-width: 800px)");
    const panel=$("#inspect");
    $(".ladder").append(panel);
    function dock(){
        if(!panel.showPopover)return;
        const shown=panel.matches(":popover-open");
        const floating=narrow.matches&&!panel.hidden&&!$("#workspace").hidden;
        if(shown&&!floating)panel.hidePopover();
        if(floating&&!shown){
            panel.popover="manual";
            panel.showPopover();
        }
        if(!narrow.matches)panel.removeAttribute("popover");
    }
    narrow.addEventListener("change",dock);
    const catalog=Promise.all([loadPublishedPetCatalog().catch(()=>({pets:[]})),loadChineseConverters().catch(()=>({}))])
        .then(([book,conversion])=>{
            const convert=conversion.convertToTraditionalChinese||(s=>s);
            for(const record of book.pets){
                const label=convert(record.name);
                records.set(record.id,{type:record.typeId,name:label,search:[label,record.name,...(record.searchAliases||[])].join(" ").toLowerCase()});
            }
            for(const t of book.types||[])types.set(t.id,convert(t.name));
        });
    let generation=0,timer,selectedRows=new Map(),knownTypes="";
    function save(){
        const params={tier:state.tier,pet:state.pet,ids:state.ids.join(","),sort:state.sort,asc:!state.desc,
            hours:state.hours,linear:!state.log,q:$("#peak-search").value,type:+$("#rank-type").value,
            min:$("#min").value,low:$("#low").value,high:$("#high").value,
            at:state.index===timeline().length-1?null:state.sample.snapshot_id};
        for(const [k,v] of Object.entries(params))if(v)url.set(k,v);else url.delete(k);
        history.replaceState(null,"","?"+url+location.hash);
    }
    function pause(){
        clearTimeout(timer);
        state.playing=false;
        $("#play").textContent="播放";
    }
    function schedule(){
        clearTimeout(timer);
        if(state.playing)timer=setTimeout(()=>{
            if(state.index>=timeline().length-1){pause();inspect();return;}
            load(state.index+1);
        },4400/state.speed);
    }
    function clock(){
        const samples=timeline(), last=samples.length-1,i=state.index,s=state.sample;
        $("#cursor").max=last;
        $("#cursor").value=i;
        $("#prev").disabled=i===0;
        $("#next").disabled=$("#latest").disabled=i===last;
        for(const id of ["cursor","play","speed","stop","pin"])$("#"+id).disabled=last<1;
        const latest=i===last&&!s.historical;
        $("#moment").textContent=(latest?"最新 ":"歷史 ")+stamp(s.fetched_at);
        $("#moment").classList.toggle("past",!latest);
        $("#dates div").innerHTML=samples.map((v,j)=>button(stamp(v.time*1000)+(v.complete?"":" *"),'data-time="'+j+'"',i===j)).join("");
        const cfg=s.sampling;
        const reasons={round_budget:"本輪額度不足",daily_budget:"每日額度不足",short:"短頁",empty:"空頁",page_limit:"達頁深"};
        const describe=c=>Object.entries(c||{}).map(([k,v])=>metrics[k]+" "+(v.success?fmt(v.count)+" 筆":"未取得")+"（"+esc(reasons[v.reason]||v.reason||"未記錄")+(v.target_pages?" "+v.pages.length+"/"+v.target_pages+" 頁":"")+"）").join("　");
        $("#peak-status").textContent=[s.offline?"離線樣本":"台服","UTC+8",s.complete?"三榜完整":"部分資料",s.partial_failure?"採集異常":"",i===last&&s.stale?"過期":"",s.next_update_at&&i===last?"下次 "+stamp(s.next_update_at):""].filter(Boolean).join("　");
        const warning=cfg.target_requests>cfg.round_limit||cfg.target_requests*Math.ceil(86400/cfg.interval_seconds)>cfg.daily_limit;
        $("#coverage summary").textContent="採集範圍與資料限制"+(warning?"（預算可能不足）":"");
        $("#coverage div").innerHTML=`<p>${describe(s.coverage)}</p>${s.partial_failure?"<p>最近嘗試 "+stamp(s.last_attempt_at)+"　"+describe(s.last_attempt)+"</p>":""}
            <p>每 ${cfg.interval_seconds/3600} 小時，三榜目標 ${cfg.target_requests} 次，配置上限每輪 ${cfg.round_limit} 次，每日 ${cfg.daily_limit} 次。各段頁深 ${cfg.pages.join(" / ")}，總榜每頁 100 筆，分段 50 筆。${cfg.enabled?"":"目前未啟用採集。"}配置不代表已驗證的安全額度。</p>
            <p>收錄 ${s.items.length} 隻，有效勝率 ${s.items.filter(r=>r.win_rate!=null).length} 隻。各榜獨立取樣，未上榜不等於零，勝率不代表強度。</p>`;
        const base=state.baseline;
        $("#pin").textContent=base?"取消基準":"設為基準";
        const gap=base && samples.slice(Math.min(i,base.index)+1,Math.max(i,base.index)+1).some((r,j)=>r.time-samples[Math.min(i,base.index)+j].time>cfg.interval_seconds+900);
        $("#baseline").textContent=base?`基準 ${stamp(base.data.fetched_at)}　相距 ${(Math.abs(Date.parse(s.fetched_at)-Date.parse(base.data.fetched_at))/3600000).toFixed(2)} 小時　${gap?"期間有缺口，":""}${!s.complete||!base.data.complete?"覆蓋不足，":""}只比較兩端累計值`:"";
    }
    async function boot(targetId=+url.get("at"),time=null){
        pause();
        const token=++generation;
        $("#workspace").hidden=true;
        dock();
        $("#peak-status").textContent="讀取競技快照中…";
        state.baseline=null;
        try{
            const [list]=await Promise.all([snapshot("timeline",{tier:state.tier},true),catalog]);
            if(token!==generation)return;
            state.lists[state.tier]=list;
            const target=time==null?list.samples.findIndex(r=>r.id===targetId):
                list.samples.findIndex(r=>Math.abs(r.time-time)<=600);
            if((time!=null||targetId)&&target<0)toast("該段位沒有相近快照，已改看最新資料");
            await load(target<0?timeline().length-1:target,true);
        }catch(error){
            if(token===generation)$("#peak-status").textContent=error.message;
        }
    }
    async function load(index,fresh=false){
        const token=++generation,t=state.tier,list=timeline(),anchor=list[index];
        if(!anchor)return;
        $("#workspace").setAttribute("aria-busy","true");
        $("#peak-status").textContent="讀取 "+stamp(anchor.time*1000)+"…";
        try{
            const season=state.lists[t].season;
            const data=await snapshot("snapshot",{tier:t,at:anchor.id},fresh);
            if(token!==generation)return;
            if(data.season!==season || !Array.isArray(data.matrix))throw Error("快照週期或矩陣不符");
            state.other=data.matrix.map(m=>m&&({data:m,rows:indexById(m.items)}));
            state.other[t]={data,rows:indexById(data.items),index};
            state.sample=data;
            selectedRows=state.other[t].rows;
            state.index=index;
            const available=new Set(state.sample.items.map(r=>type(r.id)));
            const current=+$("#rank-type").value||+url.get("type");
            const choices=[...types].filter(([k])=>available.has(k)||k===current);
            const signature=choices.map(([k])=>k).join();
            if(signature!==knownTypes){
                knownTypes=signature;
                $("#rank-type").replaceChildren(new Option("全部屬性","0"),...choices.map(([k,v])=>new Option(v,k,false,k===current)));
            }
            $("#workspace").hidden=false;
            clock();
            render(true);
            if(state.playing)schedule();
            if(state.pet)locate(state.targetScroll===true);
            if(state.targetScroll){$(".arena").scrollIntoView({block:"start"});state.targetScroll=false;}
        }catch(error){
            if(token!==generation)return;
            pause();
            $("#workspace").hidden=true;
            dock();
            $("#peak-status").textContent=error.message+"，請重新讀取";
        }finally{
            if(token===generation)$("#workspace").removeAttribute("aria-busy");
        }
    }
    function rankList(animate){
        const list=$("#list"),positions=new Map();
        if(animate&&!reduced.matches)for(const el of list.children)positions.set(el.dataset.id,el.offsetTop);
        const {sort,desc,rows,ids,pet}=state;
        const sig=[sort,desc,state.hours].join("/");
        if(list.dataset.sort!==sig)list.scrollTop=0;
        list.dataset.sort=sig;
        $("#sort").innerHTML=Object.entries(sorts).map(([key,label])=>button(label+(key===sort?(desc?" ↓":" ↑"):""),'data-sort="'+key+'"',key===sort)).join("")+
            button(state.hours===24?"近 24 小時":"近 7 日","data-window");
        const max=Math.max(1,...rows.map(r=>Math.abs(value(r,sort)??0)));
        list.innerHTML=rows.map((r,i)=>`<div data-id="${r.id}" class="${r.id===pet?"current":""}" style="--score:${Math.abs(value(r,sort)??0)/max*100}%">
            <small>${value(r,sort)==null?"—":i+1}</small>${head(r.id)}
            <span><b>${amount(r,sort)}</b><small>${sort==="win_rate"?fmt(r.appearances)+" 場":fmt(r.win_rate,"win_rate")}</small></span>
            ${button(ids.includes(r.id)?"✓":"＋",'data-add="'+r.id+'" aria-label="比較 '+title(r.id)+'"',ids.includes(r.id))}</div>`).join("")||"<p>沒有符合的精靈，請調整篩選或段位。</p>";
        if(animate){
            list.scrollTop=0;
            for(const el of list.children){
                if(el.offsetTop>list.clientHeight)break;
                const d=positions.get(el.dataset.id)-el.offsetTop;
                if(d)el.animate([{transform:"translateY("+Math.max(-450,Math.min(450,d))+"px)"},{transform:"translateY(0)"}],{duration:540,easing:"cubic-bezier(.2,.7,.2,1)"});
            }
        }
    }
    function matrix(){
        const {metric,other,ids,rows,only,column}=state;
        const pets=only?[...ids]:rows.map(r=>r.id);
        const read=(id,t)=>other[t]?.rows.get(id)?.[metric];
        if(column!=null)pets.sort(byValue(id=>read(id,column),state.down));
        const max=metric==="win_rate"?1:Math.max(1,...pets.flatMap(id=>tiers.map((_,i)=>read(id,i)??0)));
        $("#metric").innerHTML=fields.map(k=>button(metrics[k],'data-field="'+k+'"',k===metric)).join("");
        setPressed("only",only);
        const limit=48;
        const current=Math.max(0,Math.min(state.page||0,Math.ceil(pets.length/limit)-1));
        state.page=current;
        $("#page").innerHTML=pets.length<=limit?"":button("上一頁",'data-step="-1" '+(current===0?"disabled":""))+
            (current+1)+" / "+Math.ceil(pets.length/limit)+button("下一頁",'data-step="1" '+((current+1)*limit>=pets.length?"disabled":""));
        $("#matrix").innerHTML="<header><b>精靈</b>"+tiers.map((label,i)=>{
            const s=other[i]?.data;
            return button(label+(column===i?(state.down?" ↓":" ↑"):"")+`<small>${s?stamp(s.fetched_at)+(s.complete?"":" *"):"無相近快照"}</small>`,'data-column="'+i+'"',column===i);
        }).join("")+"</header>"+pets.slice(current*limit,(current+1)*limit).map(id=>'<div class="'+(id===state.pet?"current":"")+'">'+head(id)+tiers.map((_,i)=>{
            const n=read(id,i);
            return button(fmt(n,metric),`data-cell="${i}" data-id="${id}" aria-label="${title(id)} ${tiers[i]} ${metrics[metric]} ${fmt(n,metric)}" ${n==null?"disabled":""} style="--heat:${n==null?0:8+34*Math.sqrt(n/max)}%"`,id===state.pet&&i===state.tier);
        }).join("")+"</div>").join("");
    }
    function inspect(){
        const {pet,ids,baseline,metric,hours,tier,sample}=state;
        const box=$("#inspect"),tray=$("#tray");
        tray.hidden=!ids.length;
        tray.innerHTML=ids.map(id=>button(avatar(id)+title(id)+" ×",'data-add="'+id+'"')).join("")+
            button("比較 "+ids.length,"data-open")+button("清空","data-clear");
        box.hidden=!state.open||(!pet&&!ids.length);
        dock();
        if(box.hidden)return;
        const group=[...new Set([pet,...ids].filter(Boolean))];
        const table=(row,caption)=>`<div><strong>${caption}</strong>${fields.map(k=>`<span>${metrics[k]}<b>${fmt(row?.[k],k)}</b>${row?.[k+"_rank"]?" #"+row[k+"_rank"]:""}</span>`).join("")}</div>`;
        box.innerHTML=`<div class="line"><h2>精靈分析</h2>${button("收合","data-close")}${button(hours===24?"近 24 小時":"近 7 日","data-window")}${button("跨段比較","data-heat")}</div>
            ${group.map(id=>{
                const row=selectedRows.get(id),recent=row?.recent?.[hours];
                return `<article><div class="line">${head(id)} #${id} ${esc(types.get(type(id))||"")}
                    ${button(ids.includes(id)?"移除":"＋ 比較",'data-add="'+id+'"',ids.includes(id))}
                    ${button("完整圖鑑",'data-book="'+id+'"')}</div>
                    <div class="numbers">${table(row,tiers[tier])}${baseline?table(baseline.rows.get(id),"基準"):""}
                    ${recent?table(recent,"近期"):""}</div>
                    <small>${!row?"本段未上榜":row.win_rate==null?"星圖缺少有效勝率　":""}${recent?duration(recent)+"　出場名次 "+delta(recent.appearances_rank_change)+"　禁用名次 "+delta(recent.bans_rank_change):" 暫無連續樣本"}</small></article>`;
            }).join("")}
            <div class="line"><h2>累計走勢</h2>${fields.map(k=>button(metrics[k],'data-field="'+k+'"',k===metric)).join("")}</div><div class="pk-chart"></div>`;
        box.scrollTop=0;
        const chart=$(".pk-chart"),trend=ids.length?ids:[pet];
        if(state.playing){
            chart.textContent="暫停播放可查看走勢";
            return;
        }
        snapshot("history",{tier,at:sample.snapshot_id,hours,ids:trend.join(",")}).then(h=>{
            if(chart.isConnected)plot(chart,trend.map(id=>({name:name(id),points:h.series[id]})),metric);
        }).catch(()=>{if(chart.isConnected)chart.textContent="走勢暫時無法讀取";});
    }
    function render(animate=false){
        if(!state.sample||$("#workspace").hidden)return;
        const q=$("#peak-search").value.trim().toLowerCase(),attr=+$("#rank-type").value;
        const min=numeric($("#min").value),lo=$("#low").value,hi=$("#high").value;
        state.base=state.sample.items.filter(r=>
            (!q||String(r.id)===q||records.get(r.id)?.search.includes(q))&&
            (!attr||type(r.id)===attr)&&(!min||r.appearances>=min)&&
            ((!lo&&!hi)||(r.win_rate!=null&&r.win_rate*100>=numeric(lo,100)&&r.win_rate*100<=numeric(hi||100,100))));
        state.rows=state.base.filter(r=>(!state.box||state.box.has(r.id))&&
            Object.entries(state.bounds).every(([k,[a,b]])=>r[k]!=null&&r[k]>=a&&r[k]<=b))
            .sort(byValue(r=>value(r,state.sort),state.desc));
        state.page=0;
        const valid=state.rows.filter(r=>r.win_rate!=null);
        $("#group").disabled=!state.rows.length;
        $("#only").disabled=!state.ids.length;
        $("#summary").textContent=state.rows.length+" 隻";
        $("#ranges").textContent=[state.box?"框選 "+state.box.size+" 隻":"",...Object.entries(state.bounds).map(([k,[a,b]])=>metrics[k]+" "+fmt(+a.toFixed(3),k)+"–"+fmt(+b.toFixed(3),k))].filter(Boolean).join("　");
        $("#axes").setAttribute("aria-description",$("#ranges").textContent||"尚未篩選");
        $("#legend").innerHTML=`勝率 ↑　出場 →　氣泡大小代表禁用，空心為缺值<br>${state.byType?"依屬性著色":'<i>● ≥55%</i>　<i>● 45–55%</i>　<i>● &lt;45%</i>'}　有效 ${valid.length} 隻　平均勝率 ${fmt(valid.length?valid.reduce((n,r)=>n+r.win_rate,0)/valid.length:null,"win_rate")}`;
        setPressed("brush",state.brush);setPressed("pan",!state.brush);
        $("#scale").textContent=state.log?"對數":"線性";
        $("#color").textContent=state.byType?"屬性色":"勝率色";
        rankList(animate);map.draw();matrix();inspect();save();
    }
    function pick(id){
        state.pet=id;state.open=true;
        highlight();map.draw(true);
        locate(true);
    }
    function highlight(){
        for(const el of root.querySelectorAll("#list .current,#matrix .current")){
            el.classList.remove("current");
            el.querySelectorAll('[aria-pressed=true]:not([data-add])').forEach(b=>b.setAttribute("aria-pressed","false"));
        }
        for(const el of root.querySelectorAll('#list [data-pet="'+state.pet+'"], #matrix [data-pet="'+state.pet+'"]')){
            el.parentElement.classList.add("current");
            el.setAttribute("aria-pressed","true");
            el.parentElement.querySelector('[data-cell="'+state.tier+'"]')?.setAttribute("aria-pressed","true");
        }
        inspect();save();
    }
    function locate(scroll){
        const row=$("#list .current");
        if(row)$("#list").scrollTop=row.offsetTop-$("#list").clientHeight/2;
        if(narrow.matches){
            $("#inspect").scrollTop=0;
            const chart=$("#stars").getBoundingClientRect();
            if(scroll&&(chart.top>innerHeight*.45 || chart.bottom<110))$("#stars").scrollIntoView({block:"start"});
        }
    }
    function add(id){
        if(state.ids.includes(id))state.ids=state.ids.filter(n=>n!==id);
        else if(state.ids.length===4)return toast("最多可比較 4 隻精靈","error");
        else state.ids.push(id);
        if(!state.ids.length)state.only=false;
        state.open=true;
        render();
    }
    function clearBrush(){
        state.bounds={};state.box=null;
    }
    function reset(){
        clearBrush();map.reset();
        for(const id of ["peak-search","min","low","high"])$("#"+id).value="";
        $("#rank-type").value="0";
        $("#rank-type").dispatchEvent(new Event("change"));
        state.only=false;state.column=null;state.desc=true;state.sort="appearances";
    }
    function move(index){
        pause();$("#dates").open=false;load(index);
    }
    function changeTier(t,target){
        const time=state.sample?.tier===state.tier&&state.index!==timeline().length-1?timeline()[state.index]?.time:null;
        pause();state.baseline=null;state.tier=t;
        boot(target||0,target?null:time);
    }
    const controls={
        refresh:()=>boot(0),prev:()=>move(state.index-1),next:()=>move(state.index+1),latest:()=>move(timeline().length-1),
        stop:()=>move(0),speed:()=>{
            state.speed=state.speed===4?1:state.speed*2;
            $("#speed").textContent=state.speed+"×";schedule();
        },
        play:()=>{
            if(state.playing){pause();inspect();return;}
            state.playing=true;$("#play").textContent="暫停";
            if(state.index===timeline().length-1)load(0);else schedule();
        },
        pin:()=>{state.baseline=state.baseline?null:state.other[state.tier];clock();if(!state.pet&&state.rows.length)pick(state.rows[0].id);else {state.open=true;inspect();}},
        reset:()=>{reset();render();},
        rare:()=>{
            reset();$("#min").value=10;$("#low").value=55;
            state.sort="appearances";state.desc=false;render(true);
        },
        group:()=>{state.ids=state.rows.slice(0,4).map(r=>r.id);state.pet=state.ids[0];state.open=true;render();},
        only:()=>{state.only=!state.only;matrix();},
        pan:()=>{state.brush=false;render();},brush:()=>{state.brush=true;render();},
        plus:()=>map.zoom(1.5),minus:()=>map.zoom(1/1.5),origin:()=>{map.reset();map.draw();},
        scale:()=>{state.log=!state.log;map.reset();render();},
        color:()=>{state.byType=!state.byType;render();},
        unbrush:()=>{clearBrush();render();}
    };
    root.addEventListener("click",e=>{
        const b=e.target.closest("button");
        if(!b)return;
        if(Object.hasOwn(controls,b.id))return controls[b.id]();
        const d=b.dataset;
        if(d.time!=null)return move(+d.time);
        if(d.step){state.page+=+d.step;matrix();$("#matrix").scrollTop=0;return;}
        if(d.book)return openPetInfo(+d.book);
        if(d.cell!=null){
            const t=+d.cell;
            state.pet=+d.id;state.open=true;
            if(t===state.tier){$(".arena").scrollIntoView({block:"start"});return pick(state.pet);}
            state.targetScroll=true;
            state.target=state.other[t].data.snapshot_id;setTier(t);return;
        }
        if(d.pet){
            if(b.closest("#matrix"))$(".arena").scrollIntoView({block:"start"});
            pick(+d.pet);
            if(e.detail===0)$("#stars").focus({preventScroll:true});
            return;
        }
        if(d.add){
            const listAction=b.closest("#list");
            add(+d.add);
            if(e.detail===0)(listAction?$("#list"):$("#inspect")).querySelector('[data-add="'+d.add+'"]')?.focus({preventScroll:true});
            return;
        }
        if(d.sort){
            state.desc=state.sort!==d.sort||!state.desc;state.sort=d.sort;
            render(true);
        }else if(d.column!=null){
            state.down=state.column!==+d.column||!state.down;
            state.column=+d.column;state.page=0;matrix();$("#matrix").scrollTop=0;
        }else if(d.field){state.metric=d.field;matrix();inspect();}
        else if("window" in d){state.hours=state.hours===24?168:24;render();}
        else if("close" in d){state.open=false;inspect();}
        else if("open" in d){state.open=true;inspect();$("#inspect").scrollIntoView({block:"nearest"});}
        else if("clear" in d){state.ids=[];state.only=false;render();}
        else if("heat" in d){
            state.only=!!state.ids.length;
            state.open=false;inspect();matrix();$(".heat").scrollIntoView({block:"start"});
        }else return;
        if(e.detail===0)root.querySelector("button[data-"+Object.keys(d)[0]+'="'+Object.values(d)[0]+'"]')?.focus({preventScroll:true});
    });
    root.addEventListener("input",e=>{
        if(e.target.id==="cursor"){
            pause();
            clearTimeout(timer);
            timer=setTimeout(()=>move(+e.target.value),140);
        }
        if(e.target.closest(".filters")&&e.target.tagName==="INPUT")render();
    });
    root.addEventListener("change",e=>{
        if(e.target.id==="pk-tier"){
            const target=state.target;
            delete state.target;
            changeTier(+e.target.value,target);
        }
        if(e.target.id==="rank-type")render();
    });
    root.addEventListener("error",e=>{if(e.target.matches?.(".portrait img"))e.target.remove();},true);
    root.addEventListener("keydown",e=>{
        if(e.key==="Escape"){state.open=false;inspect();$("#dates").open=false;}
    });
    $("#pk-tier").value=state.tier;
    $("#peak-search").value=url.get("q")||url.get("search")||"";
    for(const k of ["min","low","high"])$("#"+k).value=url.get(k)||"";
    if(url.has("valid")&&!$("#low").value)$("#low").value="0";
    boot();
}
