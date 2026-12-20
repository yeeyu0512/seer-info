import { trainingBuilds as store, shortUrl } from "../account/training-builds.js";
import { element as el, button, actions, showActionDialog } from "../shared/action-dialog.js";
import { getDialogSession } from "../shared/dialog-motion.js";
import { createTrainingPetIndex } from "./pet-search.js";
import { unobserveMintmarkImages } from "../seer-mintmark-images.js";
import { appearance, date } from "./build-summary.js";
import { createBuildPreview } from "./build-preview.js";
import { trainingResources } from "./resources.js";
import { resolveShareConfig, waitForRestore } from "./share-config.js";
import { requireMember } from "../account/member-access.js";
import { toast } from "../shared/toast.js";
import { openPlazaComposer } from "./plaza-composer.js";

const paths = {
    feed: "M3 4h18v16H3zM7 9h10M7 14h6",
    library: "M3 6h7l2 2h9v12H3zM3 6V4h7l2 2",
    all: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
    PVP: "M3 3l5 1 12 16M21 3l-5 1L4 20M3 15l6 6m6 0 6-6",
    PVE: "M12 3l8 3v6q0 5-8 9-8-4-8-9V6z",
    share: "M21 3 3 10l7 4 4 7 7-18ZM10 14 21 3",
    load: "M12 4H7a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-5M14 4h6v6M20 4 10 14",
    more: "M9 5l7 7-7 7",
    clear: "M6 6l12 12M18 6 6 18"
};

function icon(key) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("aria-hidden","true");
    svg.setAttribute("viewBox","0 0 24 24");
    const path = document.createElementNS(svg.namespaceURI,"path");
    path.setAttribute("d",paths[key]);
    svg.append(path);
    return svg;
}

function relative(value) {
    const minutes = Math.floor((Date.now() - Date.parse(value)) / 60000);
    if (minutes < 1) return "剛剛";
    if (minutes < 60) return minutes + " 分鐘前";
    if (minutes < 1440) return Math.floor(minutes / 60) + " 小時前";
    if (minutes < 43200) return Math.floor(minutes / 1440) + " 天前";
    return date(value).split(" ")[0];
}

function times(row) {
    const line = el("div", "", "build-times");
    function add(label, value) {
        const time = el("time", (label === "更新 " ? label : "") + relative(value));
        time.dateTime = value;
        time.title = label + date(value);
        line.append(time);
    }
    add("發布 ", row.published_at);
    if (Date.parse(row.updated_at) > Date.parse(row.published_at) &&
        new Date(row.updated_at).toDateString() !== new Date(row.published_at).toDateString())
        add("更新 ", row.updated_at);
    return line;
}

export function initLibrary(options) {
    const resources = trainingResources(options);
    const renderPreview = createBuildPreview(resources, options);
    let searchPets = () => [];
    const root = document.querySelector("#plaza-section");
    const find = selector => root.querySelector(selector);
    const search = find("input"), sort = find(".plaza-sort"), tabs = find("#fav-type");
    const grid = find(".fav-grid"), message = find(".fav-message"), pager = find(".plaza-pages");
    const filter = find(".plaza-filter"), warning = find(".plaza-warning");
    const pets = new Map(), skins = new Map();
    let catalog, mode = null, author = null, timer, request, detail;

    async function indexCatalog() {
        try {
            const snapshot = await waitForRestore(resources.repository.getPetCatalogSnapshot(), undefined, 8000);
            searchPets = createTrainingPetIndex(snapshot.pets, options.convertToSimplifiedChinese);
            for (const pet of snapshot.pets) pets.set(pet.id, options.convertToTraditionalChinese(pet.name));
            for (const skin of snapshot.skins || []) skins.set(skin.id, skin);
            warning.replaceChildren();
        } catch {
            warning.replaceChildren("圖鑑暫時無法載入，請改用編號搜尋。", button("重試圖鑑", () => {
                catalog = indexCatalog();
                catalog.then(renderSummary);
                refresh();
            }));
        }
    }

    function portrait(parent, id, skinId, fallback) {
        const frame = el("span", "", "plaza-image");
        frame.append(fallback);
        parent.prepend(frame);
        const skin = skins.get(skinId);
        if (!skin && !Number.isInteger(id)) return;
        const image = el("img");
        image.loading = parent.classList.contains("plaza-author") ? "eager" : "lazy";
        image.alt = "";
        frame.replaceChildren(image);
        // The image loader checks isConnected, including for dialog fragments.
        queueMicrotask(() => {
            if (image.isConnected) resources.images.set(image, {...appearance(id, skin), onUnavailable: () => frame.replaceChildren(fallback)});
        });
    }

    function selectAuthor(value) {
        author = value;
        filter.replaceChildren();
        if (author) {
            const name = author.display_name || "新手賽爾";
            const label = el("strong", name);
            label.title = name;
            const clear = button("", () => {
                selectAuthor(null);
                search.focus({preventScroll:true});
            });
            clear.title = "清除作者篩選";
            clear.setAttribute("aria-label", "清除作者篩選（" + name + "）");
            clear.append(icon("clear"));
            filter.append("作者", label, clear);
        }
        refresh();
    }

    const portraits = new WeakMap();
    function loadPortrait(entry) {
        if (!portraits.has(entry)) {
            const image = new Image();
            image.alt = "";
            image.referrerPolicy = "no-referrer";
            image.fetchPriority = "high";
            portraits.set(entry, new Promise(resolve => {
                image.onload = () => resolve(image);
                image.onerror = () => resolve(null);
                image.src = entry.url;
            }));
        }
        return portraits.get(entry);
    }

    async function externalPortrait(frame, id) {
        const fallback = frame.firstElementChild;
        frame.setAttribute("aria-busy", "true");
        try {
            for (let attempt = 0; attempt < 2; attempt++) {
                const entry = await store.readAvatar(id);
                if (!entry || !frame.isConnected) return;
                const source = await loadPortrait(entry);
                if (!frame.isConnected) return;
                if (source) {
                    const image = source.cloneNode();
                    image.onerror = () => frame.replaceChildren(fallback);
                    frame.replaceChildren(image);
                    return;
                }
                if (Date.now() < entry.expires) return;
            }
        } finally {
            frame.removeAttribute("aria-busy");
        }
    }

    function byline(parent, person, close) {
        if (!person) return;
        const line = button("", () => {
            close?.();
            selectAuthor(person);
            root.scrollIntoView({block:"start"});
        }, "plaza-author");
        line.append(el("span", person.display_name || "新手賽爾"));
        if (person.is_admin === true) line.append(el("b", "管理員"));
        parent.append(line);
        portrait(line, person.avatar_type === "pet" ? person.avatar_id : null,
            person.avatar_type === "skin" ? person.avatar_id : null,
            document.querySelector("#admin-tools summary svg").cloneNode(true));
        if (person.avatar_type === "external") void externalPortrait(line.firstElementChild, person.id);
        return line;
    }

    const panel = find(".plaza-sidebar > div");
    let summary;
    function renderSummary() {
        if (!summary) return;
        const {total_builds, total_authors, window_days, recent_pets, active_authors} = summary;
        find("#plaza-total").textContent = total_builds.toLocaleString();
        find("#plaza-authors").textContent = total_authors.toLocaleString();
        panel.querySelectorAll("section").forEach(node => node.remove());
        function group(title, rows, createRow) {
            if (!rows?.length) return;
            const section = el("section");
            const heading = el("h2", title);
            heading.append(el("small", "近 " + window_days + " 天"));
            section.append(heading);
            panel.append(section);
            for (const row of rows) {
                const line = createRow(section, row);
                line.append(el("small", row.count.toLocaleString() + " 筆"));
            }
        }
        group("近期分享的精靈", recent_pets, (section, {pet_id}) => {
            const line = button("", () => {
                search.value = "#" + pet_id;
                refresh();
                root.scrollIntoView({block:"start"});
            });
            line.append(el("span", pets.get(pet_id) || "精靈 #" + pet_id));
            section.append(line);
            portrait(line, pet_id, null, "#" + pet_id);
            return line;
        });
        group("活躍作者", active_authors, (section, row) => byline(section, row.author));
        panel.hidden = false;
    }

    let summaryRequest = 0;
    async function loadSummary() {
        const version = ++summaryRequest;
        try {
            const data = await store.plazaSummary();
            await catalog;
            if (version !== summaryRequest) return;
            summary = data;
            renderSummary();
        } catch {
            if (version !== summaryRequest) return;
            summary = null;
            panel.hidden = true;
        }
    }

    for (const node of root.querySelectorAll("[data-icon]")) node.prepend(icon(node.dataset.icon));
    const composer = find("[data-publish]");
    composer.onclick = () => {
        if (!requireMember(composer,"分享配置")) return;
        openPlazaComposer({ pets, portrait, avatar:composer.firstElementChild, published() {
            refresh();
            void loadSummary();
        }});
    };
    find(".plaza-links button").onclick = () => {
        const {body} = showActionDialog("plaza-rules", "使用規範");
        body.append(el("p", "請友善交流，勿發布不當內容。"));
    };
    const account = document.querySelector("#admin-tools summary");
    function syncAvatar() {
        const source = account.querySelector("img[src]") || account.querySelector("svg");
        composer.firstElementChild.replaceChildren(source.cloneNode(true));
    }
    new MutationObserver(syncAvatar).observe(account, {
        childList: true, subtree: true, attributeFilter: ["src", "data-seer-image-loading"]
    });
    syncAvatar();
    const compact = matchMedia("(max-width: 959px)");
    function placeModes() {
        find(compact.matches ? ".fav-tools" : "nav").append(tabs);
    }
    compact.addEventListener("change", placeModes);
    placeModes();

    function card(row) {
        const item = el("article");
        const open = button(row.name, () => preview(row), "plaza-open");
        const info = el("div", "", "plaza-info");
        const meta = el("div", (pets.get(row.pet_id) || "精靈") + " #" + row.pet_id);
        meta.append(el("span", row.mode, "build-mode"));
        info.append(open, meta);
        const head = el("div", "", "plaza-head");
        const hint = el("span", "", "plaza-hint");
        hint.append(el("span", "詳細預覽"), icon("more"));
        head.append(info, hint);
        open.setAttribute("aria-label", "詳細預覽 " + row.name);
        grid.append(item);

        const excerpt = (row.description_excerpt || "") + (row.description_truncated ? "…" : "");
        const header = el("div", "", "plaza-byline");
        item.append(header);
        byline(header, row.author);
        header.append(times(row));
        if (excerpt) item.append(el("p", excerpt));
        const bar = el("div", "", "plaza-actions");
        const share = button("分享", async () => {
            const url = shortUrl({...row, visibility:"public"});
            if (!url) return toast("無法取得配置連結", "error");
            try {
                await navigator.clipboard.writeText(url);
                toast("已複製配置連結", "success");
            } catch {
                const {body} = showActionDialog("build-dialog", "請手動複製配置連結");
                body.append(el("p", url, "build-note"));
            }
        });
        share.setAttribute("aria-label", share.title = "分享配置（複製連結）");
        share.prepend(icon("share"));
        const load = el("a", "載入培養");
        load.setAttribute("aria-label", load.title = "載入模擬培養");
        load.href = "./training.html?s=" + encodeURIComponent(row.share_code);
        load.prepend(icon("load"));
        bar.append(share, load);
        item.append(head, bar);
        portrait(head, row.pet_id, row.skin_id, "#" + row.pet_id);
    }

    function refresh(page = 1, delay = 0) {
        clearTimeout(timer);
        request?.abort();
        request = new AbortController();
        const {signal} = request;
        grid.replaceChildren();
        pager.replaceChildren();
        message.textContent = delay ? "搜尋中…" : "正在載入配置…";
        timer = setTimeout(() => load(page, signal), delay);
    }

    async function load(page, signal, append = false) {
        try {
            await catalog;
            signal.throwIfAborted();
            const query = Array.from(search.value.trim()).slice(0,80).join("");
            const exact = /^#(\d{1,9})$/.exec(query);
            const ids = exact ? [Number(exact[1])] : query ? searchPets(query).slice(0,10000).map(pet => pet.id) : [];
            const data = await waitForRestore(store.listPublic({
                p_query: query, p_pet_ids: ids, p_mode: mode, p_author_id: author?.id ?? null,
                p_sort: sort.querySelector("[aria-pressed=true]").value, p_page: page
            }, signal), signal);
            signal.throwIfAborted();
            const last = Math.max(1, Math.min(10000, Math.ceil(data.total / 24)));
            if (page > last || (append && !data.items.length)) return refresh(last);
            if (!data.items.length) {
                if (query || mode || author) message.textContent = "找不到符合條件的配置。";
                else message.textContent = "目前尚無公開配置。";
                return;
            }
            message.replaceChildren();
            pager.replaceChildren();
            data.items.forEach(card);
            if (last > 1) {
                const go = next => {
                    refresh(next);
                    root.scrollIntoView({block:"start"});
                };
                const prev = button("上一頁", () => go(page - 1)), next = button("下一頁", () => go(page + 1));
                prev.disabled = page === 1;
                next.disabled = page === last;
                if (!next.disabled) {
                    const more = button("載入更多", () => {
                        more.disabled = true;
                        more.textContent = "載入中…";
                        void load(page + 1, signal, true);
                    }, "plaza-more");
                    pager.append(more);
                }
                pager.append(prev, el("span", page + " / " + last), next);
            }
        } catch {
            if (signal.aborted) return;
            if (append) {
                const more = pager.querySelector(".plaza-more");
                more.disabled = false;
                more.textContent = "載入失敗，重試";
                return;
            }
            request.abort();
            grid.replaceChildren();
            message.replaceChildren("配置載入失敗，請檢查連線。", button("重試", () => refresh(page)));
        }
    }

    function previewIntro(row, close, signal, copy) {
        const intro = el("div", "", "plaza-intro");
        const header = el("div", "", "plaza-byline");
        byline(header, row.author, close);
        header.append(times(row),copy);
        intro.append(header);
        if (!row.description?.trim()) return intro;

        const note = el("p", row.description, "plaza-description");
        note.id = "plaza-description";
        const toggle = button("展開全文", () => {
            const expanded = note.classList.toggle("expanded");
            toggle.textContent = expanded ? "收合" : "展開全文";
            toggle.setAttribute("aria-expanded", String(expanded));
            if (!expanded) intro.closest(".changelog-dialog-body").scrollTop = 0;
        }, "plaza-expand");
        toggle.setAttribute("aria-controls", note.id);
        toggle.setAttribute("aria-expanded", "false");
        toggle.hidden = true;
        intro.append(note, toggle);
        const observer = new ResizeObserver(() => {
            toggle.hidden = !note.classList.contains("expanded") && note.scrollHeight <= note.clientHeight;
        });
        observer.observe(note);
        signal.addEventListener("abort", () => observer.disconnect(), {once:true});
        return intro;
    }

    async function preview(item) {
        detail?.abort();
        const controller = detail = new AbortController();
        const {signal} = controller;
        const {body, close, status} = showActionDialog("build-dialog", "正在載入配置…");
        const dialog = body.closest("dialog"), session = getDialogSession(dialog);
        const current = () => !signal.aborted && session === getDialogSession(dialog) && body.isConnected;
        signal.onabort = () => unobserveMintmarkImages(body);
        dialog.addEventListener("close", () => {
            if (!dialog.open) controller.abort();
        }, {signal});
        body.append(actions(button("取消", close)));
        try {
            const row = await waitForRestore(store.shared(item.share_code, signal, true), signal);
            if (!current()) return;
            dialog.querySelector("h2").textContent = row.name;
            const content = el("div", "正在計算能力值…", "build-preview");
            const loadBuild = button("載入模擬培養", () => location.assign("./training.html?s=" + row.share_code), "dialog-primary");
            const copy = button("複製連結", async () => {
                try {
                    await navigator.clipboard.writeText(shortUrl(row));
                    if (!current()) return;
                    status.textContent = "";
                    toast("已複製配置連結", "success");
                } catch { status.textContent = "請手動複製 " + shortUrl(row); }
            });
            copy.className = "plaza-copy";
            body.replaceChildren(previewIntro(row, close, signal, copy), content, actions(loadBuild));
            const data = await waitForRestore(resolveShareConfig(row.config, resources), signal);
            if (current()) renderPreview(content, row.config, data, loadBuild);
        } catch (error) {
            if (!current()) return;
            controller.abort();
            const removed = error.kind === "unavailable";
            dialog.querySelector("h2").textContent = removed ? "此配置已不再公開" : "無法載入配置";
            body.replaceChildren(el("p", removed ? "請重新整理廣場查看其他配置。" : "連線逾時或配置資料不完整，請稍後再試。"),
                actions(removed ? button("重新整理廣場", () => { close(); refresh(); }) : button("重試", () => preview(item))));
        }
    }

    for (const value of [null,"PVP","PVE"]) {
        const tab = button(value || "全部", () => {
            mode = value;
            for (const child of tabs.children) child.setAttribute("aria-pressed", String(child === tab));
            refresh();
        });
        tab.setAttribute("aria-pressed", String(value === null));
        tab.prepend(icon(value || "all"));
        tabs.append(tab);
    }
    search.oninput = () => refresh(1, 300);
    for (const tab of sort.children) {
        tab.onclick = () => {
            if (tab.getAttribute("aria-pressed") === "true") return;
            for (const child of sort.children) child.setAttribute("aria-pressed", String(child === tab));
            refresh();
        };
    }
    catalog = indexCatalog();
    refresh();
    void loadSummary();
}
