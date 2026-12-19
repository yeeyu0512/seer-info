import { closeDialog } from "../shared/dialog-motion.js";
import { favorites, types } from "./favorites.js";
import { element, button, modal, login } from "./favorite-ui.js";
import { fetchSeerJson } from "../shared/http.js";
import { loadChineseConverters } from "../shared/chinese.js";
import { getSharedLookupRepository } from "../lookup/repository.js";
import { loadMonsterImage, monsterImageUrl, showImageLoading } from "../lookup/skin-image.js";
import { createPetResultButton } from "../lookup/pet-result.js";
import { findExactSkinThumbnailPet, skinImageResourceId } from "../lookup/skin-thumbnail.js";
import { createMintmarkDetail } from "../seer-mintmarks.js";
import { mintmarkSnapshot, mintmarkCategories } from "../data/mintmark-snapshot.js";
import { fetchSuitCatalog } from "../data/suit-catalog.js";
import { createSuitImageService } from "../seer-suit-images.js";
import { observeMintmarkImage, unobserveMintmarkImages } from "../seer-mintmark-images.js";

const folderPath = '<path d="M3 6a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>';
const catalogs = new Map(), suits = createSuitImageService(fetchSeerJson);
let openMintmark;
async function catalog(type) {
    const converters = await loadChineseConverters().catch(() => ({
        convertToTraditionalChinese: value => value, convertToSimplifiedChinese: value => value
    }));
    const repo = getSharedLookupRepository({ ...converters, fetchSeerJson });
    const records = await ({
        pet: () => repo.fetchSeerPetCatalog(),
        skin: () => repo.fetchSeerSkinCatalog(),
        mintmark: async () => (await mintmarkSnapshot.lists(mintmarkCategories("all", true))).records,
        suit: () => fetchSuitCatalog(fetchSeerJson)
    })[type]();
    if (type === "mintmark") openMintmark ??= createMintmarkDetail(converters.convertToTraditionalChinese);
    const pets = type === "skin" ? await repo.fetchSeerPetCatalog() : null;
    const owners = pets && new Map(pets.map(p => [+p.id, p]));
    return new Map(records.map(record => {
        const item = { ...record, name: converters.convertToTraditionalChinese(record.name) };
        if (owners) {
            item.pet = owners.get(+record.pet?.id) || record.pet || {};
            item.thumbnailFallback = () => {
                const name = record.name?.trim();
                if (!name) return null;
                const match = findExactSkinThumbnailPet(pets, name, item.pet.id)
                    || findExactSkinThumbnailPet(pets, converters.convertToSimplifiedChinese(name), item.pet.id);
                return match ? monsterImageUrl(match.id) : null;
            };
        }
        return [+record.id, item];
    }));
}

const lazySuit = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) if (isIntersecting) {
        lazySuit.unobserve(target);
        const record = catalogs.get("suit").get(+target.dataset.suit);
        suits.image(record, () => target.isConnected).then(src => {
            if (src && target.isConnected) target.replaceChildren(Object.assign(new Image(), { src, alt: "" }));
            else if (target.isConnected) target.textContent = "暫無圖片";
        }).catch(() => { target.textContent = "暫無圖片"; });
    }
});

function art(type, record) {
    const slot = element("span", "", "seer-lookup-result-thumbnail fav-art");
    if (!record && catalogs.get(type) !== null) {
        slot.textContent = "暫無圖片";
        return slot;
    }
    const img = new Image();
    img.alt = "";
    slot.append(img);
    if (record && type === "skin") {
        img.loading = "lazy";
        loadMonsterImage(img, skinImageResourceId(record), {
            fallback: record.thumbnailFallback,
            onUnavailable: () => { slot.textContent = "暫無圖片"; }
        });
    } else {
        showImageLoading(img);
        if (record && type === "mintmark") observeMintmarkImage(slot, record.id);
        if (record && type === "suit") {
            slot.dataset.suit = record.id;
            lazySuit.observe(slot);
        }
    }
    return slot;
}

function resultCard(t, id, record, name) {
    let card;
    if (t === "pet" && record) {
        card = createPetResultButton(record, new Map(), value => value);
        card.querySelector(".seer-lookup-result-type").remove();
        showImageLoading(card.querySelector("img"));
    } else {
        card = button("", null, "seer-lookup-result");
        const content = element("span", "", "seer-lookup-result-content");
        content.append(art(t, record), element("strong", name, "seer-lookup-result-name"));
        card.append(content, element("span", "#" + id, "seer-lookup-result-id"));
    }
    card.dataset.type = t;
    card.setAttribute("aria-label", types[t] + " #" + id + " " + name + (t === "suit" || !record ? "，管理收藏" : "，查看詳情"));
    card.title = types[t] + " #" + id + " " + name;
    card.append(element("small", types[t], "fav-kind"));
    return card;
}

function edit(folder) {
    const { body, run } = modal(folder ? "管理收藏夾" : "新增收藏夾");
    const input = element("input");
    input.placeholder = "收藏夾名稱（1～20 字）";
    input.setAttribute("aria-label", "收藏夾名稱");
    input.value = favorites.state.folders.get(folder) || "";
    const save = () => run(folder ? "rename" : "create", { folder, name: input.value });
    input.onkeydown = e => { if (!e.isComposing && e.key === "Enter") save(); };
    body.append(input, button(folder ? "儲存名稱" : "建立收藏夾", save));
    if (folder) body.append(button("刪除收藏夾", () => {
        const confirm = modal("刪除收藏夾");
        confirm.body.append(element("p", "刪除「" + favorites.state.folders.get(folder) + "」後，原收藏仍會保留。"),
            button("取消", confirm.close), button("確認刪除", () => confirm.run("delete", { folder }), "fav-danger"));
    }, "fav-danger"));
    input.select();
}

function manage(keys, submit, name) {
    const { body, run, close } = modal(name || "加入收藏夾");
    const chosen = new Set();
    const save = button("確認加入", () => submit("add", keys, [...chosen], { body, close }));
    save.disabled = true;
    body.append(element("strong", "將 " + keys.length + " 項加入收藏夾（可複選）"));
    function choice(folder, title) {
        const label = element("label"), box = element("input");
        box.type = "checkbox";
        box.disabled = box.checked = keys.every(key => favorites.state.links.has(folder + "/" + key));
        box.indeterminate = !box.checked && keys.some(key => favorites.state.links.has(folder + "/" + key));
        box.onchange = () => {
            if (box.checked) chosen.add(folder);
            else chosen.delete(folder);
            save.disabled = !chosen.size;
        };
        label.append(box, title);
        return label;
    }
    for (const [folder, title] of favorites.state.folders) body.append(choice(folder, title));
    if (favorites.state.folders.size < 10) {
        const row = element("div", "", "fav-create");
        const input = element("input");
        input.placeholder = "新增收藏夾";
        input.setAttribute("aria-label", input.placeholder);
        const create = async () => {
            const before = favorites.state.folders;
            await run("create", { name: input.value }, true);
            if (!body.isConnected || !body.closest("dialog")?.open) return;
            for (const [folder, title] of favorites.state.folders) {
                if (before.has(folder)) continue;
                const label = choice(folder, title);
                row.before(label);
                input.value = "";
                label.firstElementChild.click();
                label.firstElementChild.focus();
                if (favorites.state.folders.size >= 10) row.remove();
            }
        };
        input.onkeydown = e => { if (!e.isComposing && e.key === "Enter") create(); };
        row.append(input, button("新增", create));
        body.append(row);
    }
    body.append(save);
    if (name) body.append(button("取消收藏", () => confirmRemoval(keys, submit), "fav-danger"));
}

function confirmRemoval(keys, submit) {
    const dialog = modal("取消收藏");
    dialog.body.append(element("p", "確定取消 " + keys.length + " 項收藏？這些項目也會從所有收藏夾移除。"),
        button("保留", dialog.close), button("確認取消收藏", () => submit("unfavorite", keys, [], dialog), "fav-danger"));
}

export function initFavorites(petActions) {
    const root = document.querySelector("#favorites-section"), find = selector => root.querySelector(selector);
    const nav = find("nav"), mobile = find(".fav-mobile select"), grid = find(".fav-grid"), message = find(".fav-message");
    const query = find("input"), tabs = find("#fav-type"), sort = find("#fav-sort");
    let type = "", skins = [], updateGallery;

    const selected = new Set();
    const bar = element("div", "", "fav-batch"), count = element("strong");
    count.setAttribute("aria-live", "polite");
    const all = button("全選", () => {
        const allChecked = selected.size === grid.children.length;
        selected.clear();
        if (!allChecked) for (const row of grid.children) selected.add(row.dataset.key);
        syncSelection();
    });
    const clear = button("清除選取", () => {
        selected.clear();
        syncSelection();
        all.focus();
    });
    const assign = button("加入收藏夾", () => manage([...selected], submit));
    const cancel = button("取消收藏", () => confirmRemoval([...selected], submit), "fav-danger");
    const detach = button("從此收藏夾移除", () => submit("remove", [...selected], [folder]));
    bar.append(all, count, clear, assign, detach, cancel);
    find(".fav-tools").append(bar);

    function syncSelection() {
        const { busy, status } = favorites.state;
        const active = selected.size > 0;
        bar.hidden = status !== "ready";
        bar.classList.toggle("active", active);
        count.textContent = "已選取 " + selected.size + " 項";
        all.textContent = active && selected.size === grid.children.length ? "取消全選" : "全選";
        for (const control of bar.children) {
            control.hidden = control !== all && (!active || control === detach && !folder);
            if (control !== count) control.disabled = busy || !grid.children.length;
        }
        for (const row of grid.children) row.lastElementChild.checked = selected.has(row.dataset.key);
    }

    async function submit(action, keys, destinations, dialog) {
        if (favorites.state.busy || dialog && !dialog.body.isConnected) return;
        const owner = user, originalFolder = folder, originalType = type, term = query.value;
        if (dialog) dialog.body.disabled = true;
        const failed = await favorites.batch(action, keys, destinations);
        if (!failed || user !== owner) return;
        const sameScope = folder === originalFolder && type === originalType && query.value === term;
        const visible = new Set([...grid.children].map(row => row.dataset.key));
        for (const key of keys) {
            if (sameScope && failed.has(key) && visible.has(key)) selected.add(key);
            else selected.delete(key);
        }
        syncSelection();
        const restoreFocus = () => {
            if (user === owner && document.activeElement === document.body) {
                (all.disabled ? query : all).focus({ preventScroll: true });
            }
        };
        const modal = dialog?.body.closest("dialog");
        if (modal?.open) {
            modal.addEventListener("close", restoreFocus, { once: true });
            dialog.close();
        } else restoreFocus();
    }

    // When the opener disappears, keep keyboard navigation near its former position.
    let openerIndex = -1;
    grid.addEventListener("click", event => {
        if (event.target.matches(".fav-check")) return;
        openerIndex = [...grid.children].indexOf(event.target.closest(".fav-item"));
    }, true);
    document.addEventListener("close", event => {
        if (event.target.id === "skin-gallery" && !event.target.open) updateGallery = null;
        if (openerIndex < 0 || !event.target.matches?.("#favorite-dialog, #seer-pet-info-modal, #skin-gallery, .mintmark-detail")) return;
        if (document.querySelector("dialog[open], #seer-pet-info-modal:not([hidden])")) return;
        const row = grid.children[openerIndex] || grid.lastElementChild;
        openerIndex = -1;
        if (document.activeElement === document.body || event.target.contains(document.activeElement)) {
            (row?.firstElementChild || query).focus({ preventScroll: true });
        }
    }, true);

    function itemRow({ key, t, id, record, name }) {
        const row = element("div", "", "fav-item");
        const card = resultCard(t, id, record, name);
        const fallback = t === "suit" || !record;
        row.dataset.key = key;
        const classify = () => manage([key], submit, name);
        const box = element("input", "", "fav-check");
        box.type = "checkbox";
        box.setAttribute("aria-label", "選取" + types[t] + " #" + id + " " + name);
        box.onchange = () => {
            if (box.checked) selected.add(key);
            else selected.delete(key);
            syncSelection();
        };
        card.onclick = async () => {
            if (fallback) return classify();
            const unavailable = () => { if (card.isConnected) classify(); };
            if (t === "pet") return petActions.openPetInfo(id, unavailable);
            if (t === "mintmark") return openMintmark(record);
            const update = await petActions.openSkinGallery(skins, skins.findIndex(entry => entry.skin === record), card, unavailable);
            if (card.isConnected && update) updateGallery = update;
        };
        row.append(card, box);
        return row;
    }

    function selectType(value) {
        if (type !== value) selected.clear();
        type = value;
        for (const tab of tabs.children) tab.setAttribute("aria-pressed", String(tab.value === type));
    }
    for (const [value, label] of Object.entries({ "": "全部", ...types })) {
        const tab = button(label, () => {
            selectType(value);
            content(favorites.state);
        });
        tab.value = value;
        tabs.append(tab);
    }
    selectType("");
    const add = find("#fav-add"), editButton = find("#fav-edit");
    let folder = "", user;
    const cards = new Map();
    function choose(id) {
        if (folder !== id) selected.clear();
        folder = id;
        render(favorites.state);
    }
    add.onclick = () => edit();
    editButton.onclick = () => edit(folder);
    mobile.onchange = () => choose(mobile.value);
    query.oninput = () => { selected.clear(); content(favorites.state); };
    sort.onchange = () => content(favorites.state);
    const modes = [...root.querySelectorAll(".fav-mode button")];
    modes.forEach((b, i) => b.onclick = () => {
        root.dataset.layout = i === 1 ? "list" : "grid";
        modes.forEach(node => node.setAttribute("aria-pressed", String(node === b)));
    });

    const failed = new Set();
    async function loadCatalog(t) {
        failed.delete(t);
        catalogs.set(t, null);
        try {
            catalogs.set(t, await catalog(t));
        } catch {
            catalogs.delete(t);
            failed.add(t);
        }
        content(favorites.state);
    }

    function render(state) {
        if (user !== state.user) {
            const gallery = document.querySelector("#skin-gallery[open]");
            if (gallery) closeDialog(gallery);
            updateGallery = null;
            user = state.user;
            failed.clear();
            cards.clear();
            selected.clear();
            folder = query.value = "";
            selectType("");
            sort.value = "recent";
        }
        if (folder && !state.busy && !state.folders.has(folder)) {
            folder = "";
            selected.clear();
        }
        for (const key of cards.keys()) if (!state.items.has(key)) cards.delete(key);
        const ready = state.status === "ready";
        find("h2").textContent = state.folders.get(folder) || "全部收藏";
        find("#fav-total").textContent = ready ? state.items.size + "/250" : "";
        add.disabled = !ready || state.busy || state.folders.size >= 10;
        add.title = state.folders.size >= 10 ? "收藏夾已滿" : "新增收藏夾";
        find("#fav-quota").textContent = ready ? state.folders.size + "/10" : "";
        editButton.hidden = !folder;
        editButton.disabled = state.busy;
        nav.replaceChildren();
        mobile.disabled = state.busy;
        mobile.replaceChildren();
        for (const [id, title] of [["", "全部收藏"], ...state.folders]) {
            const b = button(title, () => choose(id));
            b.title = title;
            const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            icon.setAttribute("viewBox", "0 0 24 24");
            icon.setAttribute("aria-hidden", "true");
            icon.innerHTML = id
                ? folderPath
                : '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>';
            b.prepend(icon);
            b.disabled = state.busy;
            b.setAttribute("aria-current", String(folder === id));
            nav.append(b);
            mobile.add(new Option(title, id, false, folder === id));
        }
        for (const { item_type: t } of state.items.values()) {
            if (!catalogs.has(t) && !failed.has(t)) loadCatalog(t);
        }
        content(state);
    }

    function content(state) {
        unobserveMintmarkImages(grid);
        lazySuit.disconnect();
        const visible = new Set(grid.children);
        grid.replaceChildren();
        skins = [];
        message.replaceChildren();
        find("#fav-count").textContent = "";
        if (state.status !== "ready") syncSelection();
        if (state.status === "guest") return message.append(button("登入後查看收藏", login));
        if (state.status === "error") return message.append(state.error, button("重試", favorites.retry));
        if (state.status === "loading") return message.append(element("progress"), "正在載入收藏…");
        const term = query.value.trim().toLowerCase().replace(/^#/, "");
        const results = [];
        let pending = false;
        const unavailable = new Set();
        for (const [key, item] of state.items) {
            const { item_type: t, item_id: id } = item;
            if (folder && !state.links.has(folder + "/" + key) || type && t !== type) continue;
            if (failed.has(t)) unavailable.add(t);
            const records = catalogs.get(t);
            if (records === null) pending = true;
            const record = records?.get(+id);
            const name = record?.name || (records ? "圖鑑查無此項目" : failed.has(t) ? "圖鑑載入失敗" : "載入中…");
            if (!name.toLowerCase().includes(term) && !String(id).includes(term)) continue;
            results.push({ key, t, id, record, name, time: item.created_at || "9999" });
        }
        if (!state.busy) {
            const matches = new Set(results.map(item => item.key));
            for (const key of selected) if (!matches.has(key)) selected.delete(key);
        }
        results.sort((a,b) => sort.value === "id" ? a.id - b.id : sort.value === "name"
            ? a.name.localeCompare(b.name, "zh-Hant") : a.time.localeCompare(b.time) * (sort.value === "old" ? 1 : -1));
        find("#fav-count").textContent = results.length + " 項";
        if (unavailable.size) {
            message.append([...unavailable].map(t => types[t]).join("、") + "圖鑑載入失敗", button("重試", () => {
                for (const t of unavailable) loadCatalog(t);
                content(favorites.state);
            }));
        } else if (!results.length) {
            message.textContent = pending ? "正在載入圖鑑…" : !state.items.size ? "尚無收藏，點選圖鑑詳情的愛心即可收藏。"
                : term || type ? "找不到符合條件的收藏" : "此收藏夾尚無項目，請在全部收藏點選項目加入。";
        }
        skins = results.filter(item => item.t === "skin" && item.record)
            .map(({ record: skin }) => ({ skin, pet: skin.pet }));
        updateGallery?.(skins);
        for (const item of results) {
            const { key, t, id, record } = item;
            let cached = cards.get(key);
            // A lazy image may have finished while filtered out, without a connected load handler.
            if (cached && !visible.has(cached) && cached.querySelector("[data-seer-image-loading]")) cached = null;
            const row = cached || itemRow(item);
            row.firstElementChild.disabled = state.busy || !catalogs.get(t);
            row.lastElementChild.disabled = state.busy;
            grid.append(row);
            if (!cached && catalogs.get(t)) cards.set(key, row);
            if (!cached) continue;
            const slot = row.querySelector(".seer-lookup-result-thumbnail");
            if (!slot.querySelector("[data-seer-image-loading]")) continue;
            if (slot.dataset.suit) lazySuit.observe(slot);
            if (t === "mintmark" && record) observeMintmarkImage(slot, id);
        }
        syncSelection();
    }
    favorites.subscribe(render);
    document.addEventListener("session-unavailable", () => { message.textContent = "登入服務暫時無法使用，請重新整理。"; });
}
