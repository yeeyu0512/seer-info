import { pageFile } from "./pages.js";
import { openDialog, closeDialog } from "../shared/dialog-motion.js";
import { enableDialogBackdropClose } from "../shared/dialog-backdrop.js";
import { loadChineseConverters } from "../shared/chinese.js";
import { filterAbnormals, validateAbnormalCatalog } from "../data/abnormal-catalog.js";

export const SEARCH_CATEGORIES = [
    { key: "pet", endpoint: "pet", label: "精靈" },
    { key: "skin", endpoint: "pet_skin", label: "皮膚" },
    { key: "mintmark", endpoint: "mintmark", label: "刻印" },
    { key: "suit", endpoint: "suit", label: "套裝" },
    { key: "abnormal", label: "異常狀態" }
];

const TOOLS = [
    { name: "異常狀態圖鑑", words: "異常 控制 弱化 附屬 限制 衍化 PVP PVE", selector: '#encyclopedia-nav [data-lookup-mode="abnormal"]' },
    { name: "競技池", words: "禁池 禁止 限制 巔峰", selector: '[data-main-target="competitive"]' },
    { name: "屬性克制", words: "屬性 相剋 倍率 克制", selector: '[data-main-target="type-chart"]' },
    { name: "模擬培養", words: "培養 學習力 個體值 能力值", selector: '[data-main-target="training"]' },
    { name: "傷害計算", words: "傷害 承傷 計算器 PVE BOSS", selector: '[data-main-target="damage"]' },
    { name: "玩家查詢", words: "玩家 米米號 戰績 段位", selector: '[data-open-player-lookup]' }
];

export function findHomeTools(query, simplified = value => value) {
    const needle = simplified(query.normalize("NFKC").trim()).toLowerCase();
    return needle ? TOOLS.filter(tool => simplified(`${tool.name} ${tool.words}`).toLowerCase().includes(needle)) : [];
}

export async function searchHomeCategory(category, query, { signal, simplified = value => value, fetchImpl = fetch } = {}) {
    const term = simplified(query.normalize("NFKC").trim());
    if (category.key === "abnormal") {
        const response = await fetchImpl(new URL("../../data/abnormal.json", import.meta.url), { signal });
        if (!response.ok) throw new Error(`搜尋失敗（${response.status}）`);
        const catalog = validateAbnormalCatalog(await response.json());
        const numeric = /^(0|[1-9][0-9]*)$/.test(term);
        const matches = !term ? [] : numeric
            ? catalog.abnormals.filter(item => item.id === Number(term))
            : filterAbnormals(catalog.abnormals, term, "全部", simplified);
        matches.sort((a, b) => Number(simplified(b.name) === term) - Number(simplified(a.name) === term));
        return { records: matches.slice(0, 4), more: matches.length > 4 };
    }
    const numeric = /^[1-9][0-9]{0,9}$/.test(term);
    const params = new URLSearchParams({ name: term, limit: "4", offset: "0", expand: "true" });
    const url = `https://api.seerapi.com/v1/${category.endpoint}${numeric ? `/${term}` : `?${params}`}`;
    const response = await fetchImpl(url, { signal, headers: { Accept: "application/json" } });
    if (numeric && response.status === 404) return { records: [], more: false };
    if (!response.ok) throw new Error(`搜尋失敗（${response.status}）`);
    const data = await response.json();
    if (!numeric && !Array.isArray(data.results)) throw new Error("搜尋資料格式無效");
    const records = (numeric ? [data] : data.results).filter(record => Number.isSafeInteger(record.id)
        && record.id > 0 && typeof record.name === "string" && !record.is_hidden);
    records.sort((a, b) => Number(simplified(b.name) === term) - Number(simplified(a.name) === term));
    return { records, more: !numeric && Boolean(data.next) };
}

export function initHomeSearch() {
    const form = document.getElementById("home-search-form");
    const input = document.getElementById("home-search-input");
    const scope = document.getElementById("home-search-scope");
    const status = document.getElementById("home-search-status");
    const results = document.getElementById("home-search-results");
    const clear = document.getElementById("home-search-clear");
    const dialog = document.getElementById("home-search-dialog");
    const opener = document.getElementById("home-search-open");
    const home = document.getElementById("home-section");
    const inline = document.getElementById("portal-search");
    const matches = document.getElementById("portal-matches");
    const placeholder = input.placeholder;
    let pendingSearch;
    let controller;
    let generation = 0;
    const scopeTrigger = document.getElementById("home-search-scope-trigger");
    const scopeOptions = document.getElementById("home-search-scope-options");
    const optionButtons = Array.from(scope.options, option => {
        const button = document.createElement("button");
        button.type = "button";
        button.role = "option";
        button.tabIndex = -1;
        button.textContent = option.text;
        button.dataset.value = option.value;
        button.addEventListener("click", () => {
            scope.value = option.value;
            syncScope();
            closeScope();
            scope.dispatchEvent(new Event("change"));
        });
        scopeOptions.append(button);
        return button;
    });
    function syncScope() {
        scopeTrigger.querySelector("span").textContent = scope.selectedOptions[0].text;
        optionButtons.forEach(button => button.setAttribute("aria-selected", String(button.dataset.value === scope.value)));
    }
    function closeScope({ focus = true } = {}) {
        scopeOptions.hidePopover();
        scopeTrigger.setAttribute("aria-expanded", "false");
        if (focus) scopeTrigger.focus();
    }
    function positionScope() {
        const box = scopeTrigger.getBoundingClientRect();
        const below = innerHeight - box.bottom - 12;
        const above = box.top - 12;
        const opensBelow = below >= 240 || below >= above;
        const height = Math.min(270, opensBelow ? below : above);
        Object.assign(scopeOptions.style, {
            left: `${box.left}px`, width: `${box.width}px`, maxHeight: `${height}px`,
            top: opensBelow ? `${box.bottom + 6}px` : "auto",
            bottom: opensBelow ? "auto" : `${innerHeight - box.top + 6}px`
        });
    }
    function openScope() {
        positionScope();
        scopeOptions.showPopover();
        scopeTrigger.setAttribute("aria-expanded", "true");
        optionButtons.find(button => button.dataset.value === scope.value).focus();
    }
    scopeTrigger.addEventListener("click", () => scopeOptions.matches(":popover-open") ? closeScope() : openScope());
    scopeTrigger.addEventListener("keydown", event => {
        if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
        event.preventDefault(); openScope();
    });
    scopeOptions.addEventListener("keydown", event => {
        if (event.key === "Escape" || event.key === "Tab") {
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); }
            closeScope(); return;
        }
        const index = optionButtons.indexOf(document.activeElement);
        const next = { ArrowDown: (index + 1) % optionButtons.length, ArrowUp: (index + optionButtons.length - 1) % optionButtons.length, Home: 0, End: optionButtons.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault(); optionButtons[next].focus();
    });
    document.addEventListener("click", event => {
        if (scopeOptions.matches(":popover-open") && !event.target.closest(".home-search-scope-picker")) closeScope({ focus: false });
    });
    window.addEventListener("resize", () => { if (scopeOptions.matches(":popover-open")) closeScope({ focus: false }); });
    dialog.addEventListener("scroll", () => { if (scopeOptions.matches(":popover-open")) closeScope({ focus: false }); });
    new ResizeObserver(() => { if (scopeOptions.matches(":popover-open")) positionScope(); }).observe(dialog);
    syncScope();

    const wideHeader = window.matchMedia("(min-width: 960px)");
    function placeSearch() {
        closeScope({ focus: false });
        reset();
        inline.hidden = !home && !wideHeader.matches;
        opener.hidden = !inline.hidden;
        input.placeholder = inline.hidden ? placeholder : "搜尋名稱、ID 或工具";
        if (inline.hidden) {
            dialog.append(form, status, results);
        } else {
            if (dialog.open) closeDialog(dialog);
            inline.prepend(form);
            matches.append(status, results);
        }
    }
    placeSearch();
    wideHeader.addEventListener("change", () => { if (!home) placeSearch(); });
    document.addEventListener("pointerdown", event => {
        if (!inline.hidden && !inline.contains(event.target)) reset();
    });
    document.addEventListener("focusin", event => {
        if (!inline.hidden && !inline.contains(event.target)) reset();
    });
    window.addEventListener("scroll", () => {
        if (!inline.hidden && scopeOptions.matches(":popover-open")) positionScope();
    });
    inline.addEventListener("keydown", event => {
        if (event.isComposing || scopeOptions.matches(":popover-open")) return;
        if (event.key === "Escape") {
            event.preventDefault();
            reset();
            input.focus();
        } else if (["ArrowDown", "ArrowUp"].includes(event.key) && !matches.hidden) {
            const choices = [input, ...results.querySelectorAll("a, button")];
            const index = choices.indexOf(event.target);
            if (index < 0) return;
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            choices[(index + step + choices.length) % choices.length].focus();
        }
    });

    opener.addEventListener("click", () => {
        openDialog(dialog);
        input.focus();
    });
    document.getElementById("home-search-close").addEventListener("click", () => closeDialog(dialog));
    dialog.addEventListener("keydown", event => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        closeDialog(dialog);
    });
    dialog.addEventListener("close", () => {
        closeScope({ focus: false });
        generation++;
        controller?.abort();
        results.setAttribute("aria-busy", "false");
        if (status.textContent === "正在搜尋圖鑑…") status.textContent = "搜尋已停止，可重新搜尋。";
        opener.focus({ preventScroll: true });
    });
    enableDialogBackdropClose(dialog);

    function reset() {
        clearTimeout(pendingSearch);
        matches.hidden = true;
        generation++;
        controller?.abort();
        results.replaceChildren();
        results.hidden = true;
        results.setAttribute("aria-busy", "false");
        status.textContent = "支援名稱、ID 與繁簡中文；圖鑑資料包含陸服進度。";
    }
    function group(label) {
        const section = document.createElement("section");
        const heading = document.createElement("h3");
        const list = document.createElement("ul");
        heading.textContent = label;
        section.append(heading, list);
        results.append(section);
        return { section, list };
    }
    function scheduleSearch(event) {
        reset();
        clear.hidden = !input.value;
        if (!inline.hidden && !event.isComposing && input.value.trim()) {
            pendingSearch = setTimeout(() => form.requestSubmit(), 400);
        }
    }
    input.addEventListener("input", scheduleSearch);
    input.addEventListener("compositionend", scheduleSearch);
    scope.addEventListener("change", () => {
        syncScope();
        if (input.value.trim()) form.requestSubmit();
        else reset();
    });
    clear.addEventListener("click", () => {
        input.value = "";
        clear.hidden = true;
        reset();
        input.focus();
    });
    form.addEventListener("submit", async event => {
        event.preventDefault();
        reset();
        const query = input.value.normalize("NFKC").trim();
        if (!query) { input.focus(); return; }
        const request = generation;
        controller = new AbortController();
        const activeController = controller;
        if (!inline.hidden) {
            matches.hidden = false;
            matches.scrollTop = 0;
        }
        results.hidden = false;
        results.setAttribute("aria-busy", "true");
        status.textContent = "正在搜尋…";
        let converters;
        try {
            converters = await loadChineseConverters();
        } catch {
            if (request === generation) {
                status.textContent = "搜尋元件載入失敗，請重試。";
                results.removeAttribute("aria-busy");
            }
            return;
        }
        if (request !== generation) return;
        const { convertToSimplifiedChinese: simplified, convertToTraditionalChinese: traditional } = converters;
        const timer = setTimeout(() => activeController.abort(), 12000);
        const tools = scope.value === "all" || scope.value === "tools" ? findHomeTools(query, simplified) : [];
        if (tools.length) {
            const { list } = group("工具");
            tools.forEach(tool => {
                const li = document.createElement("li"), button = document.createElement("button");
                button.type = "button";
                button.textContent = tool.name;
                button.addEventListener("click", () => {
                    if (dialog.open) closeDialog(dialog);
                    else reset();
                    document.querySelector(`.site-header ${tool.selector}`).click();
                });
                li.append(button); list.append(li);
            });
        }
        const categories = SEARCH_CATEGORIES.filter(category => scope.value === "all" || scope.value === category.key);
        status.textContent = categories.length ? "正在搜尋圖鑑…" : tools.length ? `找到 ${tools.length} 個工具。` : "找不到符合的工具，請試試其他名稱。";
        const settled = await Promise.allSettled(categories.map(category => searchHomeCategory(category, query, {
            simplified, signal: activeController.signal
        })));
        clearTimeout(timer);
        if (request !== generation) return;
        let count = tools.length;
        const failed = [];
        let more = false;
        settled.forEach((result, index) => {
            const category = categories[index];
            if (result.status === "rejected") { failed.push(category.label); return; }
            const { records, more: hasMore } = result.value;
            more ||= hasMore;
            if (!records.length && !hasMore) return;
            const { section, list } = group(category.label);
            records.forEach(record => {
                const li = document.createElement("li"), link = document.createElement("a");
                const name = document.createElement("span"), id = document.createElement("small");
                link.href = pageFile(category.key) + (category.key === "abnormal" ? "?abnormal=" : "?id=") + encodeURIComponent(record.id);
                name.textContent = traditional(record.name);
                id.textContent = `#${record.id}`;
                if (category.key === "abnormal") {
                    const icon = document.createElement("img"), copy = document.createElement("span"), summary = document.createElement("span");
                    icon.src = record.icon; icon.alt = ""; icon.width = 32; icon.height = 32;
                    icon.className = "home-search-result-icon";
                    copy.className = "home-search-result-copy";
                    summary.className = "home-search-result-summary";
                    summary.textContent = record.summary;
                    copy.append(name, summary);
                    link.append(icon, copy, id);
                } else link.append(name, id);
                li.append(link); list.append(li);
            });
            count += records.length;
            if (hasMore) {
                const hint = document.createElement("p");
                hint.textContent = "還有其他結果，請輸入更完整的名稱縮小範圍。";
                section.append(hint);
            }
        });
        results.setAttribute("aria-busy", "false");
        status.textContent = `${count ? `顯示 ${count} 筆結果${more ? "（各圖鑑最多 4 筆）" : ""}。` : failed.length ? "目前無法取得完整搜尋結果。" : "找不到符合的結果，請確認名稱或 ID。"}${failed.length ? ` ${failed.join("、")}暫時無法查詢，請重新搜尋。` : ""}`;
        if (!count) {
            const empty = document.createElement("div");
            empty.className = "home-search-empty";
            if (!failed.length) empty.classList.add("home-search-no-match");
            const heading = document.createElement("strong"), hint = document.createElement("p");
            const label = scope.selectedOptions[0].text;
            heading.textContent = failed.length ? "暫時無法完成搜尋" : `找不到「${query}」${scope.value === "all" ? "的搜尋結果" : `的${label}結果`}`;
            hint.textContent = failed.length ? "資料來源暫時無法連線，請稍後重新搜尋。" : "請試試其他名稱或 ID，也可以調整搜尋分類。";
            empty.append(heading, hint);
            if (failed.length || scope.value !== "all") {
                const retry = document.createElement("button");
                retry.type = "button";
                retry.textContent = failed.length ? "重新搜尋" : "搜尋全部分類";
                retry.addEventListener("click", () => {
                    if (!failed.length) { scope.value = "all"; syncScope(); }
                    form.requestSubmit();
                });
                empty.append(retry);
            }
            results.append(empty);
        }
    });
}
