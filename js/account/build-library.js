import { appendSkillIcon, skillCategoryName } from "../lookup/skill-card.js";
import { createSelectionToolbar } from "../shared/selection-toolbar.js";
import { trainingBuilds as store } from "./training-builds.js";
import { requireMember, setMemberAccess } from "./member-access.js";
import { element as el, button, actions, confirmActions, showActionDialog } from "../shared/action-dialog.js";
import { appendSummary, countNote, appearance, date, modeName } from "../training/build-summary.js";
import { messages } from "../training/build-dialogs.js";
import { trainingResources } from "../training/resources.js";
import { skillRecords } from "../training/skill-loadout.js";
import { resolveShareConfig, waitForRestore, createShareUrl } from "../training/share-config.js";
import { observeMintmarkImage, unobserveMintmarkImages } from "../seer-mintmark-images.js";
import { createSuitImageService } from "../seer-suit-images.js";
import { TRAINING_STATS } from "../seer-training-core.js";
import { toast } from "../shared/toast.js";
import { closeDialog } from "../shared/dialog-motion.js";

// Slot symbols remain visible when a thumbnail is unavailable.
const gearIcons = {
    suit: "M8 3 2 6l2 6 2-1v10h12V11l2 1 2-6-6-3a4 4 0 0 1-8 0Z",
    eye: "M2 14 5 6l2-1m15 9-3-8-2-1M10 15q2-3 4 0M2 15a4 4 0 1 0 8 0 4 4 0 1 0-8 0m12 0a4 4 0 1 0 8 0 4 4 0 1 0-8 0",
    title: "M6 8a6 6 0 1 0 12 0A6 6 0 1 0 6 8m2 5-2 9 6-3 6 3-2-9"
};

function modal(title) {
    const previous = document.querySelector("#build-dialog .build-preview");
    if (previous) unobserveMintmarkImages(previous);
    return showActionDialog("build-dialog", title);
}

export function initLibrary(options) {
    const resources = trainingResources(options);
    const { repository, images, fetchCached } = resources;
    const suits = createSuitImageService(fetchCached);
    const name = item => item ? options.convertToTraditionalChinese(item.name) : "未裝備";
    const root = document.querySelector("#builds-section");
    const find = selector => root.querySelector(selector);
    const grid = find(".fav-grid"), search = find("input"), sort = find("select");
    const message = find(".fav-message"), tabs = find("#fav-type");
    const selected = new Set();
    let session, mode = "", pets = new Map(), skins = new Map();
    const petLabel = id => [pets.get(id), "#" + id].filter(Boolean).join(" ");
    const remove = button("刪除配置", () => confirmDelete([...selected]), "dialog-danger");
    const { sync } = createSelectionToolbar(grid, selected, item => item.dataset.id, [remove]);

    function filter(value) {
        mode = value;
        selected.clear();
        for (const tab of tabs.children) tab.setAttribute("aria-pressed", tab.dataset.mode === mode);
        render();
    }
    for (const value of ["","base","PVE","PVP"]) {
        const tab = button(modeName(value), () => filter(value));
        tab.dataset.mode = value;
        tabs.append(tab);
    }
    search.oninput = () => filter(mode);
    sort.onchange = render;
    const views = [...find(".fav-mode").children];
    views.forEach((view,i) => view.onclick = () => {
        root.dataset.layout = i ? "list" : "grid";
        for (const option of views) option.setAttribute("aria-pressed", option === view);
    });

    function render() {
        grid.replaceChildren();
        find("#fav-total").textContent = session.loaded ? session.rows.length + "/100" : "";
        find(".fav-heading a").hidden = find(".fav-tools").hidden = !session.loaded;
        message.replaceChildren();
        if (!session.user) {
            message.append(button("登入後查看我的培養配置", event => requireMember(event.currentTarget,"我的培養配置")));
        } else if (!session.loaded) {
            if (session.error) message.append(button("載入失敗，點此重試", load));
            else message.textContent = "載入中…";
        } else {
            const term = search.value.trim().toLowerCase();
            const rows = session.rows.filter(row => (!mode || row.config?.mode === mode)
                && (row.name + " " + petLabel(row.config?.pet)).toLowerCase().includes(term));
            rows.sort((a,b) => {
                if (sort.value === "name") return a.name.localeCompare(b.name,"zh-Hant",{numeric:true});
                if (sort.value === "id") return a.config?.pet - b.config?.pet;
                const key = sort.value === "old" ? "created_at" : "updated_at";
                return Date.parse(b[key]) - Date.parse(a[key]);
            });
            const visible = new Set(rows.map(row => row.id));
            for (const id of selected) if (!visible.has(id)) selected.delete(id);
            for (const row of rows) {
                const item = el("div","","fav-item");
                const box = el("input","","fav-check");
                item.dataset.id = row.id;
                box.type = "checkbox";
                box.setAttribute("aria-label","選取 " + row.name);
                box.onchange = () => { selected[box.checked ? "add" : "delete"](row.id); sync(); };
                grid.append(item);
                appendSummary(item, row, { pets, skins, images }, () => preview(row), true);
                item.append(box);
            }
            if (!rows.length) message.textContent = session.rows.length ? "沒有符合的配置。" : "尚未儲存配置。";
        }
        sync();
    }

    function report(error) {
        if (error.kind === "expired") setMemberAccess(false);
        toast(messages[error.kind] || "操作失敗，請稍後重試。", ["limit","invalid","conflict"].includes(error.kind) ? "warning" : "error");
    }
    async function load() {
        const owner = session;
        try {
            const snapshot = repository.getPetCatalogSnapshot().catch(() => null);
            if (!await store.load() || owner !== session) return;
            if (!session.rows.length || pets.size) return render();
            const catalog = await snapshot;
            if (owner !== session) return;
            if (!catalog) return render();
            pets = new Map(catalog.pets.map(pet => [pet.id,name(pet)]));
            skins = new Map(catalog.skins?.map(skin => [skin.id,skin]));
            render();
        } catch (error) { report(error); render(); }
    }
    function connect(next) {
        root.inert = !!next.busy;
        if (next === session) return;
        session = next;
        const dialog = document.querySelector("#build-dialog");
        if (dialog) { dialog.replaceChildren(); closeDialog(dialog); }
        search.value = "";
        filter("");
        if (next.user) queueMicrotask(() => { if (session === next) void load(); });
    }
    store.subscribe(connect);
    connect(store.state);

    function confirmDelete(ids, row) {
        const {body,close} = modal("刪除配置");
        const cancel = button("取消",row ? () => preview(row) : close);
        body.append(el("p","確定永久刪除" + (row ? "「" + row.name + "」" : "所選的 " + ids.length + " 筆配置") + "？"),
            confirmActions(cancel, button("確認刪除",async () => {
                if (session.busy) return;
                body.disabled = true;
                const owner = session;
                let removed;
                try { removed = await store.removeMany(ids); }
                catch (error) {
                    if (owner !== session) return report(error);
                    removed = new Set();
                }
                if (!removed || owner !== session) return;
                for (const id of ids) selected[removed.has(id) ? "delete" : "add"](id);
                const failed = ids.length - removed.size;
                if (body.isConnected) close();
                render();
                toast("已刪除 " + removed.size + " 筆配置" + (failed ? "，" + failed + " 筆未確認，已保留選取。" : "。"), failed ? "warning" : "success");
            })));
    }

    function edit(row, copy) {
        if (copy && session.rows.length >= 100) return report({kind:"limit"});
        const {body,close} = modal(copy ? "複製配置" : "編輯名稱及備註");
        const title = el("input"), note = el("textarea");
        title.value = copy ? [...row.name].slice(0,26).join("") + "（副本）" : row.name;
        note.value = row.note || "";
        note.rows = 4;
        title.autocomplete = note.autocomplete = "off";
        const label = el("label","配置名稱（1～30 字）"), memo = el("label","備註（選填，最多 200 字）");
        label.append(title);
        memo.append(note);
        const save = button(copy ? "確認複製" : "儲存變更", async () => {
            if (session.busy) return;
            body.disabled = true;
            try {
                const saved = await store.save({name:title.value,note:note.value,config:row.config},copy ? null : row);
                if (!saved) return;
                if (body.isConnected) close();
                render();
                toast(copy ? "已建立副本。" : "配置已更新。","success");
            } catch (error) {
                if (error.kind === "conflict") toast("其他裝置已更新此配置，請重新讀取清單。","warning");
                else report(error);
                if (["conflict","missing"].includes(error.kind) && body.isConnected) {
                    save.replaceWith(button("重新讀取清單", () => { close(); selected.clear(); void load(); }));
                }
            } finally { body.disabled = false; }
        });
        countNote(note);
        save.className = "dialog-primary";
        body.append(label, memo, actions(button("取消", () => preview(row)), save));
        title.select();
    }

    async function preview(row) {
        const {body} = modal(row.name);
        const config = row.config, content = el("div","正在計算能力值…","build-preview");
        const loadBuild = button("載入模擬培養", () => location.assign("./training.html?privateBuild=" + encodeURIComponent(row.id)), "dialog-primary");
        const toolbar = actions(loadBuild);
        toolbar.append(
            button("編輯名稱及備註", () => edit(row,false)),button("複製配置", () => edit(row,true)),
            button("分享配置", async () => {
                try {
                    await navigator.clipboard.writeText(createShareUrl(location.href,config));
                    toast("公開分享連結已複製。","success");
                } catch { toast("無法複製分享連結。","error"); }
            }),button("刪除配置", () => confirmDelete([row.id],row),"dialog-danger"));
        const times = el("div", "", "build-times");
        times.append(el("span", "建立於 " + date(row.created_at)), el("span", "最後更新 " + date(row.updated_at)));
        body.append(content, toolbar);
        if (row.note) body.append(el("p", row.note, "build-note"));
        body.append(times);
        try {
            const owner = session;
            const data = await waitForRestore(resolveShareConfig(config,resources));
            if (owner !== session || !content.isConnected) return;
            renderPreview(content, config, data, loadBuild);
        } catch {
            content.textContent = "配置或圖鑑資料不完整，暫時無法預覽。仍可編輯名稱及備註或刪除。";
        }
    }

    function renderPreview(content, config, data, loadBuild) {
        const { pet, skin, mint, stats } = data;
        const stage = el("section", "", "training-card");
        const identity = el("div", "", "training-section-heading");
        identity.append(el("h3", name(pet)), el("small", "#" + pet.id));
        const frame = el("div", "", "training-art"), art = el("img");
        art.alt = name(skin || pet);
        frame.append(art);
        const slots = el("div", "", "training-mintmarks");
        stage.classList.add("build-identity");
        stage.append(identity, el("p", skin ? name(skin) : "原始外觀"), frame);
        mint.forEach((item, index) => {
            const slot = el("div", "", "training-mint-slot");
            const icon = el("span", item ? "" : "—", "training-mint-icon");
            slot.append(icon, el("strong", name(item)), el("small", "刻印 " + (index + 1)));
            slots.append(slot);
            if (item) observeMintmarkImage(icon, item.id);
        });

        const results = el("section", "", "training-card build-results");
        const overview = el("div"), skills = el("div"), equipment = el("div");
        const tabs = el("div", "", "build-tabs");
        tabs.setAttribute("role", "tablist");
        tabs.setAttribute("aria-label", "配置詳情");
        const panels = [overview, skills, equipment];
        let loadFifth;
        function activate(index) {
            if (index === 1) loadFifth?.();
            panels.forEach((panel, i) => {
                panel.hidden = i !== index;
                tabs.children[i].tabIndex = i === index ? 0 : -1;
                tabs.children[i].setAttribute("aria-selected", String(i === index));
            });
        }
        ["培養總覽", "技能配置", "裝備刻印"].forEach((label, i) => {
            const tab = button(label, () => activate(i));
            const panel = panels[i];
            tab.id = "build-tab-" + i;
            panel.id = "build-panel-" + i;
            tab.setAttribute("role", "tab");
            tab.setAttribute("aria-controls", panel.id);
            panel.setAttribute("role", "tabpanel");
            panel.setAttribute("aria-labelledby", tab.id);
            panel.tabIndex = 0;
            tab.onkeydown = event => {
                const last = panels.length - 1;
                const next = {ArrowLeft:i ? i-1 : last, ArrowRight:i === last ? 0 : i+1, Home:0, End:last}[event.key];
                if (next === undefined) return;
                event.preventDefault();
                activate(next);
                tabs.children[next].focus();
            };
            tabs.append(tab);
        });
        results.append(tabs, ...panels);
        activate(0);

        const table = el("table", "", "build-stats");
        const head = table.createTHead().insertRow();
        for (const text of ["能力", "能力值", "學習力", "戰隊加成"]) head.append(el("th", text));
        head.cells[1].prepend(el("span", modeName(config.mode), "build-mode"));
        const body = table.createTBody();
        for (const [key, label] of TRAINING_STATS) {
            const row = body.insertRow();
            row.append(el("th", label));
            row.insertCell().append(el("output", String(stats[config.mode][key])));
            row.insertCell().textContent = config.ev[key];
            row.insertCell().textContent = "+" + config.team[key];
        }
        const fields = el("div", "", "build-fields");
        for (const [label, value] of [["個性", name(data.nature)], ["天賦", config.iv], ["覺醒", config.awakened ? "已覺醒" : "未覺醒"],
            ["體力培養", "+" + config.hp], ["年費加成", config.year ? "開啟" : "關閉"]]) {
            const field = el("div");
            field.append(el("small", label), el("strong", String(value)));
            fields.append(field);
        }
        overview.append(table, fields);

        function skillRow(label, skill, fallback) {
            const row = el("div", "", "build-skill");
            row.append(el("small", label));
            if (skill) {
                appendSkillIcon(row, skill);
                const info = el("div");
                info.append(el("strong", name(skill) + " #" + skill.id),
                    el("small", [skillCategoryName(skill), "PP " + (skill.max_pp ?? "—"), "威力 " + (skill.power ?? "—")].join("　")));
                if (skill.stoneChoice) info.append(el("small", options.convertToTraditionalChinese(skill.info)));
                row.append(info);
            } else row.append(el("span", fallback));
            skills.append(row);
        }
        data.skills.slots.forEach((skill, i) => skillRow("技能 " + (i + 1), skill, "未選擇"));
        const { choice, selectedFifth, fifth } = data.skills;
        skills.append(el("h4", choice === "auto" && fifth.size > 1 ? "第五技能（未指定）" : "第五技能"));
        if (choice === "auto" && fifth.size) {
            loadFifth = async () => {
                loadFifth = null;
                const loading = el("p", "載入第五技能中…", "training-hint");
                skills.append(loading);
                const records = await waitForRestore(skillRecords(repository, [...fifth.values()])).catch(() => null);
                if (!loading.isConnected) return;
                loading.remove();
                for (const id of fifth.keys()) skillRow("自動", records?.get(id), "#" + id);
            };
        } else skillRow("技能 5", selectedFifth, choice === null ? "不攜帶" : pet.skill ? "無第五技能" : "資料不足");

        const gear = el("div", "", "build-gear");
        equipment.append(el("h4", "裝備與稱號"), gear, el("h4", "刻印"), slots);
        stage.append(actions(loadBuild));
        content.replaceChildren(stage, results);
        images.set(art, {...appearance(pet.id, skin), kind:"body", onUnavailable: () => frame.replaceChildren("暫無立繪")});
        for (const [key, label] of [["suit", "套裝"], ["eye", "目鏡"], ["title", "稱號"]]) {
            const item = data[key];
            const entry = el("div"), icon = el("span");
            icon.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="' + gearIcons[key] + '"/></svg>';
            icon.setAttribute("aria-hidden", "true");
            const included = key === "eye" && data.includedEye;
            entry.append(icon, el("small", label), el("strong", included ? "套裝內含" : name(item)));
            gear.append(entry);
            if (!item || key === "title") continue;
            // Separate cache keys for standalone eye pieces and complete suits.
            const record = key === "eye" ? { id: -item.id, equips: [item] } : item;
            suits.image(record, () => icon.isConnected).then(src => {
                if (src && icon.isConnected) icon.replaceChildren(Object.assign(new Image(), { src, alt: "" }));
            }).catch(() => {}); // Keep the slot label when a preview is unavailable.
        }
    }
}
