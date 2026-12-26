import { element } from "../shared/action-dialog.js";

const local = ["localhost","127.0.0.1"].includes(location.hostname)
    && ["5000","5500"].includes(location.port)
    && new URLSearchParams(location.search).get("peakSource") === "local";
const base = (local ? "http://127.0.0.1:8765" : "https://seer-info-tw-api.koreacentral.cloudapp.azure.com") + "/api/tw/peak/";
export const tiers = ["全部段位","學徒","猛將","天驕","王者","聖皇及以上"];
export const metrics = { appearances:"出場", wins:"勝場", win_rate:"勝率", bans:"禁用" };
export const colors = ["#009c99","#ef9843","#8e7cea","#d45e92"];
export const fmt = (v, key) => !Number.isFinite(v) ? "—" : key === "win_rate" ? (v*100).toFixed(2)+"%" : v.toLocaleString("zh-Hant");
export const stamp = date => new Date(date).toLocaleString("zh-Hant",{timeZone:"Asia/Taipei",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false});
export const delta = v => v == null ? "—" : v > 0 ? "↑ "+v : v < 0 ? "↓ "+(-v) : "持平";
export const escapeText = value => String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const cache = new Map();

export async function snapshot(route, params, fresh = false) {
    const url = base + route + "?" + new URLSearchParams(params);
    const hit = cache.get(url);
    if (!fresh && hit?.expires > Date.now()) return hit.promise;
    const promise = (async () => {
        const res = await fetch(url,{credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(15000)});
        const data = await res.json();
        if (res.status===429) throw Error("讀取頻率過高，請稍後重新讀取");
        if (!res.ok) throw Error(({round_budget:"本輪採集額度不足，尚無此段位快照",daily_budget:"今日採集額度不足，尚無此段位快照",maintenance:"台服功能維護中",no_snapshot:"目前尚無快照",config_changed:"賽季設定更新中"})[data.code] || "暫時無法讀取榜單");
        if (route === "timeline") {
            if (data.tier !== Number(params.tier) || !Array.isArray(data.samples) || !data.samples.length ||
                data.samples.length > 84 || data.samples.some(s => !Number.isSafeInteger(s.id) || !Number.isFinite(s.time)))
                throw Error("快照時間不符");
        } else if (route === "compare") {
            if (!Array.isArray(data.tiers) || data.tiers.length !== 6 || data.id !== Number(params.id)) throw Error("段位資料不完整");
        } else if (data.server !== "tw" || data.mode !== "sport" || data.kind !== "pet" || data.period !== "total" ||
            Number(data.tier ?? 0) !== Number(params.tier ?? 0) || !Number.isFinite(Date.parse(data.fetched_at)) ||
            !Array.isArray(data.items) || data.items.some(r => !Number.isSafeInteger(r.id) || r.id <= 0)) throw Error("快照格式不符");
        if (params.at && data.snapshot_id !== Number(params.at)) throw Error("快照時間不符");
        return data;
    })();
    if (cache.size >= 48) cache.delete(cache.keys().next().value);
    cache.set(url,{promise,expires:Date.now()+60000});
    try { return await promise; }
    catch (e) { if (cache.get(url)?.promise === promise) cache.delete(url); throw e; }
}

export function duration(r) {
    if (!r) return "資料累積中";
    const mins = Math.floor(r.seconds/60);
    return (r.full===false?"未滿期間 ":"")+Math.floor(mins/60)+" 小時 "+mins%60+" 分";
}

export function plot(container, lines, field = "win_rate") {
    const times = [...new Set(lines.flatMap(line => line.points.map(p => p.time)))].sort((a,b)=>a-b);
    const valid = lines.flatMap(line => line.points.map(p => p[field])).filter(Number.isFinite);
    container.replaceChildren();
    const legend = element("div","","pk-legend");
    lines.forEach(({name},i) => {
        const label = element("span",name);
        label.style.setProperty("--series",colors[i]);
        legend.append(label);
    });
    container.append(legend);
    if (times.length < 2 || !lines.some(l => l.points.filter(p => Number.isFinite(p[field])).length > 1)) {
        container.append(element("p", "資料累積中，至少需要兩次有效取樣才能顯示走勢。","pk-empty"));
        return;
    }
    const width = Math.max(260,container.clientWidth || 560), height = width < 480 ? 190 : 226;
    const start = times[0], end = times.at(-1), rate = field === "win_rate";
    const step = rate ? .05 : Math.max(1, Math.ceil((Math.max(...valid)-Math.min(...valid))/4));
    const lo = Math.max(0, Math.floor(Math.min(...valid)/step)*step-step);
    const hi = Math.min(rate ? 1 : Infinity, Math.ceil(Math.max(...valid)/step)*step+step);
    const x = t => 45 + (width-58)*(t-start)/(end-start);
    const y = v => 12 + (height-48)*(hi-v)/(hi-lo);
    const axis = rate ? v => +(v*100).toFixed(1)+"%" : v => +v.toFixed(2);
    let markup = "";
    for(let i=0;i<=4;i++){
        const v = lo+(hi-lo)*i/4;
        markup += `<path d="M45 ${y(v)}H${width-12}" stroke="currentColor" opacity=".16"/><text x="40" y="${y(v)+4}" text-anchor="end">${axis(v)}</text>`;
    }
    const ticks = width < 320 ? 1 : width < 540 ? 2 : 4;
    for(let i=0;i<=ticks;i++){
        const t = start+(end-start)*i/ticks;
        const label = stamp(t*1000);
        markup += `<text x="${x(t)}" y="${height-10}" text-anchor="${i===0?"start":i===ticks?"end":"middle"}">${ticks===2 && i===1 ? label.slice(-5) : label}</text>`;
    }
    const gap=(p,prev)=>p.time-prev.time>(p.interval_seconds||14400)+900;
    lines.forEach(({points},i)=>{
        let d="", prev;
        for (const p of points) {
            if(Number.isFinite(p[field])) {
                d += (prev && !gap(p,prev) ? "L" : "M")+x(p.time)+" "+y(p[field]);
                markup += `<circle cx="${x(p.time)}" cy="${y(p[field])}" r="${points.length>50?1.6:3}" fill="${colors[i]}"/>`;
                prev=p;
            } else prev=null;
        }
        markup += `<path d="${d}" fill="none" stroke="${colors[i]}" stroke-width="2.5" stroke-linejoin="round"/>`;
    });
    const chart = element("div","","pk-plot");
    chart.innerHTML = `<svg tabindex="0" role="img" aria-label="累計${metrics[field]}，使用左右鍵查看各時間數值" viewBox="0 0 ${width} ${height}">${markup}<path stroke="currentColor" stroke-dasharray="3 3"/></svg>`;
    const tip = element("output");
    let index = times.length-1;
    const inspect = i => {
        index = i;
        const t = times[i];
        chart.querySelector("path:last-child").setAttribute("d",`M${x(t)} 10V${height-36}`);
        tip.textContent = [stamp(t*1000), ...lines.map(l => l.name+" "+fmt(l.points.find(p => p.time===t)?.[field],field))].join("　");
    };
    chart.onpointermove = chart.onpointerdown = e => {
        const rect = chart.getBoundingClientRect(), pos = (e.clientX-rect.left)*width/rect.width;
        inspect(times.reduce((best,t,i)=>Math.abs(x(t)-pos)<Math.abs(x(times[best])-pos)?i:best,0));
    };
    chart.onkeydown = e => {
        if(!["ArrowLeft","ArrowRight"].includes(e.key)) return;
        e.preventDefault();
        inspect(Math.min(times.length-1,Math.max(0,index+(e.key==="ArrowLeft"?-1:1))));
    };
    container.append(chart,tip);
    if (lines.some(({points})=>points.some((p,i)=>i && gap(p,points[i-1])))) {
        container.append(element("small","取樣間隔超過排程週期加 15 分鐘，僅標記實際觀測值，缺口不連線也不計算近期差值。","pk-gap"));
    }
    inspect(index);
}

export function bar(value,max,field) {
    if (!Number.isFinite(value)) return '<span class="pk-bar">—</span>';
    const pct = !max ? 0 : Math.min(100,100*value/max);
    return `<span class="pk-bar">${fmt(value,field)}<i><b style="width:${pct}%"></b></i></span>`;
}

export function tierTable(sample) {
    const max = Math.max(...sample.tiers.map(s=>s?.items[0]?.appearances || 0));
    return `<div class="pk-tier-list"><div><b>段位 / 取樣</b><b>出場</b><b>勝場</b><b>勝率</b><b>禁用</b></div>${sample.tiers.map((s,i)=>{
        const r=s?.items[0];
        return `<div><span>${tiers[i]}${s?.complete===false?"*":""}<small>${s ? stamp(s.fetched_at)+(s.stale?" 過期":"") : "未取樣"}</small></span>${bar(r?.appearances,max)}<span>${fmt(r?.wins)}</span>${bar(r?.win_rate,1,"win_rate")}<span>${fmt(r?.bans)}</span></div>`;
    }).join("")}</div><small>UTC+8　* 部分資料　— 缺值或無法計算</small>`;
}

export function recentLine(r) {
    if (!r) return '<p class="pk-empty">尚無連續樣本可計算近期增量與勝率。</p>';
    return `<div class="pk-recent">${Object.keys(metrics).map(k=>`<span>${k==="win_rate"?"近期":"新增"}${metrics[k]}<b>${fmt(r[k],k)}</b></span>`).join("")}</div>
        <small>實際 ${duration(r)}　出場名次 ${delta(r.appearances_rank_change)}　禁用名次 ${delta(r.bans_rank_change)}</small>`;
}

export async function analysis(target,id,tier,hours,compact=false) {
    target.classList.add("peak-insights");
    target.textContent="讀取快照中…";
    const [comparison,history]=await Promise.allSettled([
        snapshot("compare",{id}),snapshot("history",{id,tier,hours}),
    ]);
    if (!target.isConnected) return;
    const c=comparison.value, h=history.value;
    if (!c && !h) {
        target.textContent=comparison.reason.message==="目前尚無快照"?"目前未取得此精靈的統計資料":"暫時無法讀取巔峰統計";
        return;
    }
    if (c && !c.tiers.some(s=>s?.items?.length) && !h?.items.length) {
        target.textContent="目前未取得此精靈的統計資料";
        return;
    }
    const row=h?.items[0];
    target.innerHTML=`<section><h3>各段位表現</h3>${c?tierTable(c):"暫時無法取得各段位資料"}</section>
        <section><h3>${tiers[tier]}　近 ${hours===24?"24 小時":"7 日"}</h3>${recentLine(row?.recent?.[hours])}
        <h3>累計勝率</h3><div class="pk-chart"></div></section>`;
    if(compact && h?.offline) target.prepend(element("small","離線樣本"));
    if(h && h.series.length===1) target.querySelector(".pk-chart").textContent="目前僅有一份快照，尚無法繪製趨勢。";
    else if(h) plot(target.querySelector(".pk-chart"),[{name:"勝率",points:h.series}]);
    else target.querySelector(".pk-chart").textContent="暫無歷史快照";
}

export function peakSummary(id) {
    const block=element("details","","peak-summary");
    const link=element("a","前往巔峰數據中心分析");
    link.href="peak.html?pet="+encodeURIComponent(id);
    const body=element("div");
    block.append(element("summary","巔峰統計"),body,link);
    block.ontoggle=()=>{ if(block.open && !body.childNodes.length) analysis(body,Number(id),0,24,true); };
    return block;
}
