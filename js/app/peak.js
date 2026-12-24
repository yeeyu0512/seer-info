import { loadPublishedPetCatalog } from "../data/pet-catalog-snapshot.js";
import { loadEquipment, loadSuits } from "../data/training-snapshot.js";
import { modes, periods, metrics, remember, format, tiers, insights, endpoint } from "../data/peak-snapshots.js";
import { element, button, showActionDialog } from "../shared/action-dialog.js";
import { loadChineseConverters } from "../shared/chinese.js";

const kinds = { pet: "精靈", suit: "套裝", title: "稱號" };
const catalogs = {
    pet: async () => (await loadPublishedPetCatalog()).pets,
    suit: async () => (await loadSuits()).suit,
    title: async () => (await loadEquipment()).title,
};

async function statistics(query, signal) {
    const response = await fetch(endpoint + "?" + new URLSearchParams(query), {
        signal, credentials: "omit", cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.code === "maintenance" ? "台服功能維護中。" :
        data.code === "no_snapshot" && (query.kind !== "pet" || query.mode !== "sport" || query.period !== "total")
            ? "這項擴充榜單尚未完成線上驗證，目前沒有快照。" : data.message || "服務暫時無法使用。");
    if (data.server !== "tw" || Object.keys(query).some(key => String(data[key] ?? (key === "tier" ? 0 : "")) !== query[key])
        || !Number.isFinite(Date.parse(data.fetched_at)) || !Array.isArray(data.items)
        || !data.items.every(row => Number.isSafeInteger(row?.id) && row.id > 0)
        || !data.coverage?.appearances || !data.coverage.wins
        || (query.kind === "pet" && !data.coverage.bans)) throw Error("榜單資料不完整。");
    return data;
}

export function initPeak({ openPetInfo }) {
    const root = document.querySelector("#peak-section");
    const find = selector => root.querySelector(selector);
    const table = find("table"), search = find("#peak-search"), status = find("#peak-status");
    const range = find("#peak-range"), empty = find("#peak-empty"), retry = find("#peak-retry");
    const state = { mode: "sport", kind: "pet", period: "total", tier: "0" };
    const minimum = find("#peak-min"), pager = find("#peak-pages");
    const main = () => state.kind === "pet" && state.mode === "sport" && state.period === "total";
    let page = 0;
    const converters = loadChineseConverters().catch(() => ({}));
    const pet = new URLSearchParams(location.search).get("pet");
    if (/^[1-9][0-9]{0,9}$/.test(pet)) search.value = pet;
    let sort = "appearances", descending = true, request, items = [], fields = [];
    let traditional = value => value;

    for (const [group, options] of Object.entries({ mode: modes, kind: kinds, period: periods, tier: tiers })) {
        const container = find(`[data-group="${group}"]`);
        for (const [value, title] of Object.entries(options)) {
            const control = button(title, () => {
                if (state[group] === value) return;
                state[group] = value;
                if (group === "kind") {
                    search.value = "";
                    if (sort === "bans") sort = "appearances";
                }
                load();
            }, "secondary-button compact-button");
            control.dataset.value = value;
            container.append(control);
        }
    }

    function detail(row) {
        const { body } = showActionDialog("peak-detail", row.name + " #" + row.id);
        for (const field of fields) {
            if (field === "win_rate") continue;
            const rank = row[field + "_rank"];
            body.append(element("p", metrics[field] + "榜　" + (rank ? `第 ${rank} 名` : "—")));
        }
        if (main()) body.append(insights(row.id, Number(state.tier)));
        if (row.description) body.append(element("p", traditional(row.description)));
        if (state.kind === "suit") {
            const link = element("a", "查看套裝圖鑑");
            link.href = "suit.html?id=" + row.id;
            body.append(link);
        }
    }

    function render(next = 0) {
        page = next;
        const q = search.value.trim().toLowerCase();
        const rows = items.filter(row => !(minimum.valueAsNumber > 0) || row.appearances >= minimum.valueAsNumber).filter(row => /^\d+$/.test(q) ? String(row.id) === q : row.search.includes(q)).sort((a, b) => {
            if (a[sort] == null || b[sort] == null) return Number(a[sort] == null) - Number(b[sort] == null);
            return (a[sort] - b[sort]) * (descending ? -1 : 1);
        });
        const noMatch = state.kind === "pet" ? "目前榜單無此精靈資料" : "找不到符合的名稱或編號。";
        empty.textContent = rows.length ? "" : items.length ? noMatch : "目前榜單沒有資料。";
        table.hidden = !rows.length;
        for (const th of table.querySelectorAll("th[data-sort]")) {
            const active = th.dataset.sort === sort;
            th.setAttribute("aria-sort", active ? descending ? "descending" : "ascending" : "none");
            th.firstChild.textContent = metrics[th.dataset.sort] + (active ? descending ? "↓" : "↑" : "");
        }
        const size = 25, pages = Math.ceil(rows.length / size);
        const prev = button("上一頁", () => render(page - 1), "secondary-button compact-button");
        const nextPage = button("下一頁", () => render(page + 1), "secondary-button compact-button");
        prev.disabled = !page;
        nextPage.disabled = page >= pages - 1;
        pager.hidden = pages < 2;
        pager.replaceChildren(prev, element("span", `第 ${page + 1} / ${pages} 頁，共 ${rows.length} 筆`), nextPage);
        table.tBodies[0].replaceChildren(...rows.slice(page*size, (page+1)*size).map((row, index) => {
            const tr = element("tr"), cell = element("td");
            const name = button("", () => state.kind === "pet" ? openPetInfo(row.id) : detail(row), "peak-name");
            if (state.kind === "pet") {
                const img = element("img");
                img.alt = "";
                img.loading = "lazy";
                img.onerror = () => { img.hidden = true; };
                img.src = `https://newseer.61.com/web/monster/head/${row.id}.png`;
                name.append(img);
            }
            name.append(element("span", row.name));
            const rank = button(main() ? "原榜與趨勢" : "原榜", () => detail(row), "peak-rank");
            rank.setAttribute("aria-label", row.name + (main() ? " 原榜與趨勢" : " 原榜排名"));
            cell.append(name, rank);
            tr.append(element("td", String(page * size + index + 1)), cell);
            for (const field of fields) tr.append(element("td", format(row[field], field), field === sort ? "peak-active" : ""));
            return tr;
        }));
    }

    async function load() {
        request?.abort();
        const controller = request = new AbortController();
        const { kind } = state;
        const query = { ...state, period: kind === "pet" ? state.period : "total" };
        if (!main() || query.tier === "0") delete query.tier;
        find('[data-group="tier"]').hidden = !main();
        pager.hidden = minimum.disabled = true;
        for (const control of root.querySelectorAll("[data-value]")) {
            control.setAttribute("aria-pressed", String(state[control.parentElement.dataset.group] === control.dataset.value));
        }
        find('[data-group="period"]').hidden = kind !== "pet";
        retry.hidden = table.hidden = true;
        search.disabled = true;
        status.textContent = "正在取得台服榜單…";
        status.classList.remove("peak-stale");
        range.textContent = empty.textContent = "";
        try {
            const [data, records, conversion] = await Promise.all([
                statistics(query, AbortSignal.any([controller.signal, AbortSignal.timeout(45000)])),
                catalogs[kind]().catch(() => []), converters,
            ]);
            if (controller !== request) return;
            traditional = conversion.convertToTraditionalChinese || (value => value);
            const lookup = new Map(records.map(record => [record.id, record]));
            items = data.items.map(row => {
                const record = lookup.get(row.id);
                const name = traditional(record?.name) || kinds[kind] + " #" + row.id;
                const stats = record?.attr_bonus;
                const labels = { hp: "體力", atk: "攻擊", def: "防禦", sp_atk: "特攻", sp_def: "特防", spd: "速度" };
                const bonus = stats && Object.entries(labels).filter(([key]) => stats[key])
                    .map(([key, label]) => label + (stats[key] > 0 ? "+" : "") + stats[key] + (stats.percent ? "%" : "")).join("、");
                return { ...row, name, description: record?.ability_desc || record?.suit_desc || bonus,
                    search: [name, record?.name, row.id, ...(record?.searchAliases || [])].join(" ").toLowerCase() };
            });
            if (!query.tier) remember(data);
            fields = Object.keys(metrics).filter(field => field !== "bans" || kind === "pet");
            const header = element("tr");
            header.append(element("th", "序"), element("th", kinds[kind]));
            for (const field of fields) {
                const th = element("th");
                th.dataset.sort = field;
                th.append(button(metrics[field], () => {
                    descending = sort !== field || !descending;
                    sort = field;
                    render();
                }));
                header.append(th);
            }
            table.tHead.replaceChildren(header);
            const stamp = new Date(data.fetched_at).toLocaleString("zh-Hant", { timeZone: "Asia/Taipei", hour12: false });
            const cache = data.offline ? "離線模擬資料" : data.stale ? "過期快照" : "已保存快照";
            status.classList.toggle("peak-stale", data.stale);
            status.textContent = `台服 ${modes[state.mode]}${periods[query.period]}　${main() ? tiers[state.tier] : "擴充榜單（未驗證）"}　${cache}　擷取於 ${stamp} (UTC+8)`;
            range.textContent = Object.entries(data.coverage).map(([key, entry]) =>
                `${metrics[key]}榜 ${entry.success ? entry.count + " 筆" : "未取得"}`).join("　") + (data.complete === false ? "　部分資料，榜單覆蓋不足。" : "");
            if (!records.length) range.textContent += " 圖鑑載入失敗，暫以編號顯示。";
            if (data.stale && data.last_attempt && Object.values(data.last_attempt).every(entry => !entry.success))
                range.textContent += " 最近一次未取得資料，顯示上次快照。";
            minimum.disabled = search.disabled = false;
            render();
        } catch (error) {
            if (controller !== request) return;
            status.textContent = error instanceof TypeError || error instanceof SyntaxError ? "無法取得台服榜單，請稍後再試。" :
                error.name === "TimeoutError" ? "查詢逾時，請稍後再試。" : error.message;
            retry.hidden = false;
        }
    }
    retry.onclick = load;
    search.oninput = minimum.oninput = () => render();
    load();
}
