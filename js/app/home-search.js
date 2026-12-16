import { pageFile } from "./pages.js";
import { createSearchCatalog, createSearchMintmarkCatalog, saveSearchPreview, takeSearchPreview, withSearchDeadline } from "./home-search-data.js";
import { openDialog, closeDialog } from "../shared/dialog-motion.js";
import { enableDialogBackdropClose } from "../shared/dialog-backdrop.js";
import { loadChineseConverters } from "../shared/chinese.js";
import { loadSkinImage, monsterImageUrl } from "../lookup/skin-image.js";
import { findExactSkinThumbnailPet, skinImageResourceId } from "../lookup/skin-thumbnail.js";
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

export function homeSearchEasterEgg(query) {
    return query.normalize("NFKC").trim().toUpperCase() === "VRC" ? "請不要搜尋陰溝老鼠" : null;
}

export function findHomeTools(query, simplified = value => value) {
    const needle = simplified(query.normalize("NFKC").trim()).toLowerCase();
    return needle ? TOOLS.filter(tool => simplified(`${tool.name} ${tool.words}`).toLowerCase().includes(needle)) : [];
}

export async function searchHomeCategory(category, query, { signal, simplified = value => value, fetchImpl = fetch, limit = 4, offset = 0, catalog } = {}) {
    if (catalog) {
        const snapshot = await catalog;
        if (signal?.aborted) throw signal.reason ?? new DOMException("搜尋已取消", "AbortError");
        const page = snapshot?.search(category.key, query, { simplified, limit, offset });
        if (page) return page;
    }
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
        return { records: matches.slice(offset, offset + limit), more: matches.length > offset + limit };
    }
    const numeric = /^[1-9][0-9]{0,9}$/.test(term);
    const params = new URLSearchParams({ name: term, limit: String(limit), offset: String(offset), expand: "true" });
    const url = `https://api.seerapi.com/v1/${category.endpoint}${numeric ? `/${term}` : `?${params}`}`;
    const response = await fetchImpl(url, { signal, headers: { Accept: "application/json" } });
    if (numeric && response.status === 404) return { records: [], more: false };
    if (!response.ok) throw new Error(`搜尋失敗（${response.status}）`);
    const data = await response.json();
    if (numeric ? data?.id !== Number(term) || !data.name : !Array.isArray(data?.results)) throw new Error("搜尋資料格式無效");
    const records = (numeric ? [data] : data.results).filter(record => Number.isSafeInteger(record.id)
        && record.id > 0 && typeof record.name === "string" && !record.is_hidden);
    records.sort((a, b) => Number(simplified(b.name) === term) - Number(simplified(a.name) === term));
    return { records, more: !numeric && Boolean(data.next) };
}

export function homeSearchThumbnail(category, record) {
    if (category === "abnormal") return record.icon;
    if (category === "skin") {
        const id = skinImageResourceId(record);
        return id ? monsterImageUrl(id) : null;
    }
    return category === "pet" && Number.isSafeInteger(record.id) && record.id > 0
        ? monsterImageUrl(record.id) : null;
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
    const resultPage = document.getElementById("search-page");
    const limit = resultPage ? 12 : 4;
    let composing = false;

    function resultHref(query, category = scope.value) {
        const params = new URLSearchParams({ q: query });
        if (category !== "all") params.set("scope", category);
        return pageFile("result") + "?" + params;
    }
    let pendingSearch;
    let controller;
    let generation = 0;
    let handoff;
    const getCatalog = createSearchCatalog();
    const getMintmarkCatalog = createSearchMintmarkCatalog();
    async function findSkinThumbnailFallback(skin, isCurrent) {
        if (!isCurrent()) return null;
        const catalog = await getCatalog();
        if (!catalog || !isCurrent()) return null;
        const pet = findExactSkinThumbnailPet(catalog.pets, skin.name.trim(), skin.pet?.id);
        return pet ? monsterImageUrl(pet.id) : null;
    }
    const scopeTrigger = document.getElementById("home-search-scope-trigger");
    const scopeOptions = document.getElementById("home-search-scope-options");
    if (resultPage) {
        scopeTrigger.classList.add("secondary-button", "compact-button");
        form.querySelector(".home-search-submit").classList.add("primary-button", "compact-button");
    }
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
        if (resultPage) {
            inline.hidden = true;
            opener.hidden = false;
            document.getElementById("search-page-form").append(form);
            document.getElementById("search-page-matches").append(status, results);
            return;
        }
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
        if ((!inline.hidden || resultPage) && scopeOptions.matches(":popover-open")) positionScope();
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
        if (!resultPage) openDialog(dialog);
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
        handoff = undefined;
        matches.hidden = true;
        generation++;
        controller?.abort();
        results.replaceChildren();
        results.hidden = true;
        results.setAttribute("aria-busy", "false");
        status.classList.remove("home-search-sr");
        status.textContent = "支援名稱、ID 與繁簡中文；圖鑑資料包含陸服進度。";
    }
    function createEmptyState(title, { noMatch = true } = {}) {
        const empty = document.createElement("div");
        empty.className = "home-search-empty";
        if (noMatch) empty.classList.add("home-search-no-match");
        const heading = document.createElement("strong");
        heading.textContent = title;
        empty.append(heading);
        return empty;
    }
    function group(label, before = null) {
        const section = document.createElement("section");
        const heading = document.createElement(resultPage ? "h2" : "h3");
        const list = document.createElement("ul");
        heading.textContent = label;
        section.append(heading, list);
        results.insertBefore(section, before);
        const badge = resultPage ? document.createElement("span") : null;
        if (badge) heading.append(badge);
        function updateCount() {
            if (badge) badge.textContent = list.children.length + " 筆";
        }
        return { section, list, updateCount };
    }
    function scheduleSearch(event) {
        clear.hidden = !input.value;
        if (!composing && !event.isComposing && homeSearchEasterEgg(input.value)) {
            void runSearch();
            return;
        }
        if (resultPage) return;
        reset();
        if (!inline.hidden && !composing && !event.isComposing && input.value.trim()) {
            pendingSearch = setTimeout(runSearch, 300);
        }
    }
    input.addEventListener("input", scheduleSearch);
    input.addEventListener("compositionstart", () => { composing = true; });
    input.addEventListener("compositionend", event => {
        composing = false;
        scheduleSearch(event);
    });
    input.addEventListener("keydown", event => {
        if (event.key === "Enter" && (event.isComposing || event.keyCode === 229)) event.preventDefault();
    });
    scope.addEventListener("change", () => {
        syncScope();
        if (input.value.trim()) {
            if (resultPage) form.requestSubmit();
            else runSearch();
        } else if (!resultPage) reset();
    });
    clear.addEventListener("click", () => {
        input.value = "";
        clear.hidden = true;
        if (!resultPage) reset();
        input.focus();
    });
    form.addEventListener("submit", event => {
        event.preventDefault();
        if (composing) return;
        const query = input.value.normalize("NFKC").trim();
        if (!query) { input.focus(); return; }
        if (homeSearchEasterEgg(query)) void runSearch();
        else {
            clearTimeout(pendingSearch);
            handoff?.();
            location.assign(resultHref(query));
        }
    });

    async function runSearch() {
        reset();
        const query = input.value.normalize("NFKC").trim();
        if (!query) { input.focus(); return; }
        const egg = homeSearchEasterEgg(query);
        if (egg) {
            if (!inline.hidden) {
                matches.hidden = false;
                matches.scrollTop = 0;
            }
            const empty = createEmptyState(egg);
            const art = document.createElement("img");
            art.className = "home-search-easter-egg-art";
            art.alt = "";
            art.width = art.height = 104;
            art.decoding = "async";
            art.addEventListener("error", () => art.remove(), { once: true });
            art.src = new URL("../../assets/site/vrc.gif", import.meta.url).href;
            empty.prepend(art);
            empty.setAttribute("aria-hidden", "true");
            status.classList.add("home-search-sr");
            status.textContent = egg;
            results.append(empty);
            results.hidden = false;
            return;
        }
        const request = generation;
        controller = new AbortController();
        const activeController = controller;
        const selectedScope = scope.value;
        const categories = SEARCH_CATEGORIES.filter(category => selectedScope === "all" || selectedScope === category.key);
        const pages = resultPage ? takeSearchPreview(query, selectedScope) : new Map();
        if (!resultPage) handoff = () => saveSearchPreview(query, selectedScope, pages);
        // Start the shared local download alongside OpenCC, never on an idle page.
        function catalogFor(category) {
            if (pages.has(category.key)) return null;
            if (category.key === "mintmark") return getMintmarkCatalog();
            return category.key === "pet" || category.key === "skin" ? getCatalog() : null;
        }
        const catalogs = categories.map(catalogFor);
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
                results.setAttribute("aria-busy", "false");
            }
            return;
        }
        if (request !== generation) return;
        const { convertToSimplifiedChinese: simplified, convertToTraditionalChinese: traditional } = converters;
        const tools = selectedScope === "all" || selectedScope === "tools" ? findHomeTools(query, simplified) : [];
        if (tools.length) {
            const { list, updateCount } = group("工具");
            tools.forEach(tool => {
                const li = document.createElement("li"), button = document.createElement("button");
                button.type = "button";
                button.textContent = tool.name;
                if (resultPage) button.classList.add("seer-lookup-result");
                button.addEventListener("click", () => {
                    if (dialog.open) closeDialog(dialog);
                    else if (!resultPage) reset();
                    document.querySelector(`.site-header ${tool.selector}`).click();
                });
                li.append(button); list.append(li);
            });
            updateCount();
        }
        let count = tools.length;
        let more = false;
        let pending = categories.length;
        let full;
        const sections = [];
        const failed = new Set();

        function report() {
            results.setAttribute("aria-busy", String(pending > 0));
            if (!resultPage && !full && (count > 1 || more)) {
                full = document.createElement("a");
                full.className = "home-search-all-results";
                full.href = resultHref(query, selectedScope);
                full.textContent = "查看全部搜尋結果";
                full.addEventListener("click", handoff);
                results.append(full);
            }
            if (pending) {
                status.textContent = count ? `已找到 ${count} 筆結果，仍在搜尋其他分類…` : "正在搜尋圖鑑…";
                return;
            }
            const unavailable = categories.filter(category => failed.has(category)).map(category => category.label);
            const summary = count ? `顯示 ${count} 筆結果${more && !resultPage ? "（各圖鑑最多 4 筆）" : ""}。`
                : failed.size ? "目前無法取得完整搜尋結果。" : more ? "請載入更多結果。" : "找不到符合的結果，請確認名稱或 ID。";
            status.textContent = summary + (failed.size ? ` ${unavailable.join("、")}暫時無法查詢，可單獨重試。` : "");
            if (count || failed.size || more) return;
            const label = scope.selectedOptions[0].text;
            const empty = createEmptyState(`找不到「${query}」${selectedScope === "all" ? "的搜尋結果" : `的${label}結果`}`);
            const hint = document.createElement("p");
            hint.textContent = "請試試其他名稱或 ID，也可以調整搜尋分類。";
            empty.append(hint);
            if (selectedScope !== "all") {
                const all = document.createElement("button");
                all.type = "button";
                all.textContent = "搜尋全部分類";
                all.addEventListener("click", () => {
                    scope.value = "all";
                    syncScope();
                    if (resultPage) location.assign(resultHref(query));
                    else runSearch();
                });
                empty.append(all);
            }
            results.append(empty);
        }

        function showFailure(category, index, error) {
            const message = error?.name === "TimeoutError" ? "查詢逾時" : "暫時無法查詢";
            const empty = createEmptyState(category.label + message, { noMatch: false });
            const retry = document.createElement("button");
            retry.type = "button";
            retry.className = "home-search-retry secondary-button compact-button";
            retry.textContent = "重試" + category.label;
            retry.addEventListener("click", async () => {
                retry.disabled = true;
                retry.textContent = "重試中…";
                pending++;
                report();
                await searchCategory(category, index, catalogFor(category));
                if (request === generation && document.activeElement === document.body) {
                    (sections[index]?.querySelector("a, button") || input).focus({ preventScroll: true });
                }
            });
            empty.append(retry);
            results.insertBefore(empty, sections.slice(index + 1).find(Boolean) || full || null);
            sections[index] = empty;
            failed.add(category);
        }

        async function searchCategory(category, index, source) {
            // Superseding the query cancels every request. Timing out a single
            // request must not invalidate another category's pagination or retries.
            const getPage = offset => withSearchDeadline(
                signal => searchHomeCategory(category, query, { simplified, limit, offset, catalog: source, signal }),
                { signal: activeController.signal }
            );
            let response, error;
            try {
                response = pages.get(category.key) ?? await getPage(0);
            } catch (cause) {
                error = cause;
            }
            if (request !== generation) return;
            pending--;
            if (failed.delete(category)) {
                sections[index].remove();
                sections[index] = null;
            }
            if (response) {
                if (!resultPage) pages.set(category.key, response);
                renderCategory(category, index, response, getPage);
            } else showFailure(category, index, error);
            report();
        }

        function renderCategory(category, index, { records, more: hasMore }, getPage) {
            more ||= hasMore;
            if (!records.length && !hasMore) return;
            const nextSection = sections.slice(index + 1).find(Boolean) || full;
            const { section, list, updateCount } = group(category.label, nextSection);
            sections[index] = section;
            const renderedIds = new Set();
            function appendRecords(items) {
                items.forEach(record => {
                    if (renderedIds.has(record.id)) return;
                    renderedIds.add(record.id);
                    count++;
                    const li = document.createElement("li"), link = document.createElement("a");
                    const name = document.createElement(resultPage ? "strong" : "span"), id = document.createElement("small");
                    const content = resultPage ? document.createElement("span") : link;
                    if (resultPage) {
                        link.className = "seer-lookup-result";
                        content.className = "seer-lookup-result-content";
                        name.className = "seer-lookup-result-name";
                        id.className = "seer-lookup-result-id";
                    }
                    link.href = pageFile(category.key) + (category.key === "abnormal" ? "?abnormal=" : "?id=") + encodeURIComponent(record.id);
                    name.textContent = traditional(record.name);
                    id.textContent = `#${record.id}`;
                    const thumbnail = homeSearchThumbnail(category.key, record);
                    if (thumbnail) {
                        const icon = document.createElement("img");
                        icon.alt = ""; icon.width = icon.height = 32;
                        icon.loading = "lazy"; icon.decoding = "async"; icon.fetchPriority = "low";
                        icon.className = "home-search-result-icon";
                        const hide = () => {
                            if (resultPage) icon.parentElement?.replaceChildren(Array.from(name.textContent)[0] || "");
                            else icon.style.visibility = "hidden";
                        };
                        if (resultPage) {
                            const frame = document.createElement("span");
                            frame.className = "seer-lookup-result-thumbnail";
                            frame.setAttribute("aria-hidden", "true");
                            icon.style.opacity = "0";
                            icon.addEventListener("load", () => { icon.style.opacity = ""; });
                            frame.append(icon);
                            content.append(frame);
                        } else content.append(icon);
                        if (category.key === "skin") {
                            const isCurrent = () => request === generation && icon.isConnected;
                            loadSkinImage(icon, thumbnail, {
                                isCurrent,
                                fallback: () => findSkinThumbnailFallback(record, isCurrent),
                                onUnavailable: hide
                            });
                        } else {
                            icon.addEventListener("error", hide, { once: true });
                            icon.src = thumbnail;
                        }
                    }
                    const copy = document.createElement("span");
                    copy.className = resultPage ? "seer-lookup-result-details" : "home-search-result-copy";
                    copy.append(name);
                    if (category.key === "abnormal") {
                        const summary = document.createElement("span");
                        summary.className = "home-search-result-summary";
                        summary.textContent = record.summary;
                        copy.append(summary);
                    }
                    content.append(copy);
                    if (resultPage) link.append(content);
                    link.append(id);
                    li.append(link); list.append(li);
                });
                updateCount();
            }
            appendRecords(records);
            if (hasMore && resultPage) {
                let offset = limit;
                const button = document.createElement("button");
                button.className = "home-search-more secondary-button compact-button";
                button.type = "button";
                button.textContent = "載入更多" + category.label;
                section.append(button);
                button.addEventListener("click", async () => {
                    button.disabled = true;
                    const before = list.children.length;
                    try {
                        const next = await getPage(offset);
                        if (request !== generation) return;
                        offset += limit;
                        appendRecords(next.records);
                        report();
                        if (!next.more) button.remove();
                        else button.textContent = "載入更多" + category.label;
                        if (before < list.children.length) list.children[before].querySelector("a").focus();
                        else if (!button.isConnected) list.lastElementChild?.querySelector("a").focus();
                    } catch {
                        if (request === generation) button.textContent = "重新載入" + category.label;
                    } finally {
                        if (request === generation) button.disabled = false;
                    }
                });
            }
        }
        report();
        await Promise.all(categories.map((category, index) => searchCategory(category, index, catalogs[index])));
    }

    if (resultPage) {
        const params = new URLSearchParams(location.search);
        input.value = (params.get("q") || "").slice(0, 80);
        const category = params.get("scope");
        if (optionButtons.some(option => option.dataset.value === category)) scope.value = category;
        syncScope();
        clear.hidden = !input.value;
        if (input.value.trim()) {
            document.getElementById("search-page-description").hidden = true;
            void runSearch();
        }
    }
}
