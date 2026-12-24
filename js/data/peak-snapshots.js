const localTest = ["http://localhost:5000", "http://127.0.0.1:5000", "http://localhost:5500", "http://127.0.0.1:5500"].includes(location.origin);
const host = localTest ? "http://127.0.0.1:8765" : "https://seer-info-tw-api.koreacentral.cloudapp.azure.com";
export const endpoint = host + "/api/tw/peak/statistics";
export const modes = { sport: "競技", wild: "狂野", expert: "專家" };
export const periods = { month: "賽月", total: "總榜" };
export const metrics = { appearances: "出場", wins: "勝場", win_rate: "勝率", bans: "禁用" };

export function format(value, field) {
    if (!Number.isFinite(value)) return "—";
    return field === "win_rate" ? (100 * value).toFixed(2) + "%" : value.toLocaleString("zh-Hant");
}

const key = (mode, period) => `peak.pet.${mode}.${period}`;
export function remember(data) {
    try {
        if (sessionStorage.getItem("peak.version") !== data.config_version) {
            for (const mode of Object.keys(modes)) {
                for (const period of Object.keys(periods)) sessionStorage.removeItem(key(mode, period));
            }
            sessionStorage.setItem("peak.version", data.config_version);
        }
        if (data.kind !== "pet") return;
        sessionStorage.setItem(key(data.mode, data.period), JSON.stringify(data));
    } catch { /* Private browsing may disable storage. */ }
}

export function peakSummary(id) {
    const block = document.createElement("details");
    block.className = "peak-summary";
    const heading = document.createElement("summary");
    heading.textContent = "巔峰統計";
    block.append(heading);
    for (const [mode, label] of Object.entries(modes)) {
        for (const [period, name] of Object.entries(periods)) {
            if (mode === "sport" && period === "total") continue;
            let snapshot;
            try { snapshot = JSON.parse(sessionStorage.getItem(key(mode, period))); } catch { continue; }
            if (!Array.isArray(snapshot?.items)) continue;
            const row = snapshot.items.find(item => item?.id === Number(id));
            const line = document.createElement("p");
            const date = Date.parse(snapshot.fetched_at);
            const expired = snapshot.stale || !(Date.now() - date < 3600000);
            const counts = row ? Object.entries(metrics).map(([field, title]) =>
                title + " " + format(row[field], field)).join("　") : "目前榜單無此精靈資料";
            line.textContent = `${label}${name}（${expired ? "已過期，" : ""}${new Date(date).toLocaleString("zh-Hant")} 擷取） ${counts}`;
            block.append(line);
        }
    }
    block.addEventListener("toggle", () => {
        if (block.open && !block.querySelector(".peak-insights")) block.insertBefore(insights(id, 0), link);
    });
    const link = document.createElement("a");
    link.href = "peak.html?pet=" + encodeURIComponent(id);
    link.textContent = "前往巔峰數據中心";
    block.append(link);
    return block;
}

export const tiers = ["全部段位", "學徒", "猛將", "天驕", "王者", "聖皇及以上"];
const saved = new Map();

async function read(path) {
    const cached = saved.get(path);
    if (cached?.until > Date.now()) return cached.value;
    const response = await fetch(endpoint.replace("statistics", path), {
        credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(12000),
    });
    const value = await response.json();
    if (!response.ok) throw Error(value.code === "maintenance" ? "功能維護中" :
        value.code === "no_snapshot" ? "資料累積中" : "暫時無法取得統計");
    if (saved.size >= 48) saved.delete(saved.keys().next().value);
    saved.set(path, { value, until: Date.now() + 60000 });
    return value;
}

function node(tag, text) {
    const el = document.createElement(tag);
    el.textContent = text;
    return el;
}

function curve(series) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 300 64");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "累計勝率，縱軸由 0% 至 100%，缺值處斷線");
    let d = "", last;
    for (const p of series) {
        if (p.win_rate != null) {
            const x = 2 + 296*(p.time-series[0].time)/(series.at(-1).time-series[0].time);
            d += (last?.win_rate != null && p.time-last.time <= 7200 ? "L" : "M") + x + " " + (62-60*p.win_rate) + "l0.1 0";
        }
        last = p;
    }
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", d);
    svg.append(path);
    return svg;
}

export function insights(id, tier) {
    const root = node("section", "");
    root.className = "peak-insights";
    const compare = node("div", "讀取競技快照中…"), trend = node("div", "");
    root.append(compare, trend);
    const fail = target => error => { target.textContent = error.name === "Error" ? error.message : "暫時無法取得統計"; };
    read("compare?id=" + encodeURIComponent(id)).then(({ tiers: samples }) => {
        if (!samples.some(s => s?.items?.length)) {
            compare.textContent = "目前未取得此精靈的統計資料";
            return;
        }
        compare.replaceChildren(node("strong", "競技總榜　跨段位比較"));
        if (samples[0]?.fetched_at) compare.append(node("small", "總榜更新於 " +
            new Date(samples[0].fetched_at).toLocaleString("zh-Hant", {timeZone:"Asia/Taipei"}) + " (UTC+8)"));
        const grid = node("div", "");
        grid.className = "peak-grid";
        for (const title of ["段位", ...Object.values(metrics)]) grid.append(node("b", title));
        samples.forEach((sample, i) => {
            grid.append(node("span", tiers[i] + (sample?.stale ? "（過期）" : sample?.complete === false ? "*" : "")));
            for (const key of Object.keys(metrics)) grid.append(node("span", format(sample?.items[0]?.[key], key)));
        });
        compare.append(grid, node("small", "* 部分榜單　— 未取得或無法計算"));
    }).catch(error => {
        if (error.message === "資料累積中") compare.textContent = "目前未取得此精靈的統計資料";
        else fail(compare)(error);
    });
    read("history?id=" + encodeURIComponent(id) + "&tier=" + tier).then(data => {
        const row = data.items[0], points = data.series;
        const stamp = p => new Date(p.time*1000).toLocaleString("zh-Hant", {
            timeZone:"Asia/Taipei", month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit", hour12:false,
        });
        trend.append(node("strong", tiers[tier] + "　累計勝率" + (data.stale ? "（過期）" : "")));
        if (points.filter(p => p.win_rate != null).length > 1) {
            trend.append(curve(points), node("small", stamp(points[0]) + " 至 " + stamp(points.at(-1)) + "（UTC+8，0–100%）"));
        } else trend.append(node("p", "資料累積中"));
        for (const h of [24,168]) {
            const r = row?.recent?.[h];
            const title = h === 24 ? "近 24 小時" : "近 7 日";
            if (!r) {
                trend.append(node("p", title + "　資料累積中或不可計算"));
                continue;
            }
            const period = r.full ? title : title + "（累積 " + Math.floor(r.seconds/3600) + " 小時 " + Math.floor(r.seconds%3600/60) + " 分）";
            const change = n => n > 0 ? "+" + n : format(n);
            trend.append(node("b", period), node("p", "新增出場 " + format(r.appearances) + "　勝場 " + format(r.wins)
                + "　禁用 " + format(r.bans) + "　勝率 " + format(r.win_rate,"win_rate")),
                node("small", "原榜名次變化　出場 " + change(r.appearances_rank_change) + "　禁用 " + change(r.bans_rank_change)));
        }
    }).catch(fail(trend));
    return root;
}
