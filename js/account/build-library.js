import { createBuildPreview } from "../training/build-preview.js";
import { createSelectionToolbar } from "../shared/selection-toolbar.js";
import { trainingBuilds as store, shortUrl, restricted } from "./training-builds.js";
import { requireMember, setMemberAccess } from "./member-access.js";
import { element as el, button, actions, confirmActions, showActionDialog } from "../shared/action-dialog.js";
import { appendSummary, countNote, date, modeName } from "../training/build-summary.js";
import { messages, shareBuild, initialAccess, retryShares } from "../training/build-dialogs.js";
import { trainingResources } from "../training/resources.js";
import { resolveShareConfig, waitForRestore } from "../training/share-config.js";
import { unobserveMintmarkImages } from "../seer-mintmark-images.js";
import { toast } from "../shared/toast.js";
import { closeDialog } from "../shared/dialog-motion.js";

function modal(title) {
    const previous = document.querySelector("#build-dialog .build-preview");
    if (previous) unobserveMintmarkImages(previous);
    return showActionDialog("build-dialog", title);
}

export function initLibrary(options) {
    const resources = trainingResources(options);
    const { repository, images } = resources;
    const renderPreview = createBuildPreview(resources, options);
    const name = item => item ? options.convertToTraditionalChinese(item.name) : "未裝備";
    const root = document.querySelector("#builds-section");
    const find = selector => root.querySelector(selector);
    const grid = find(".fav-grid"), search = find("input"), sort = find("select");
    const message = find(".fav-message"), tabs = find("#fav-type");
    const publishing = location.hash === "#publish";
    if (publishing) find("#fav-title").textContent = "選擇要分享的配置";
    const selected = new Set();
    let shares, shareStatus;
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
        shares = session.shares;
        shareStatus = session.shareStatus;
        grid.replaceChildren();
        const count = session.rows.filter(row => shortUrl(shares.get(row.id)) && shares.get(row.id).visibility === "public").length;
        const complete = session.rows.every(row => shares.has(row.id));
        find("#fav-total").textContent = session.loaded ? session.rows.length + "/100　公開 " + (complete ? count : "—") + "/20" : "";
        find(".fav-heading a.dialog-primary").hidden = find(".fav-tools").hidden = !session.loaded;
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
                appendSummary(item, row, { pets, skins, images }, () => publishing ? sharing(row) : preview(row), true);
                const share = shares.get(row.id);
                const label = restricted(share) ? "限制分享" : {private:"私人",link:"連結分享",public:"公開"}[share?.visibility];
                item.querySelector(".build-meta").append(el("span", label || (shareStatus === "loading" ? "讀取中" : "讀取失敗"), "build-visibility"));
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
        if (next === session) {
            if ((shares !== next.shares || shareStatus !== next.shareStatus) && next.loaded) render();
            return;
        }
        const settings = document.querySelector("#sharing-dialog");
        if (settings) { settings.replaceChildren(); closeDialog(settings); }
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
        const access = copy ? initialAccess() : null;
        const save = button(copy ? "確認複製" : "儲存變更", async () => {
            if (session.busy) return;
            body.disabled = true;
            try {
                const saved = await store.save({name:title.value,note:note.value,config:row.config,visibility:access?.dataset.visibility},copy ? null : row);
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
        body.append(label, memo, ...(copy ? [access] : []), actions(button("取消", () => preview(row)), save));
        title.select();
    }

    function sharing(row) {
        const share = session.shares.get(row.id);
        const {body,close,status} = showActionDialog("sharing-dialog","分享設定");
        if (!share) return retryShares(body,status,() => sharing(row));
        const hidden = restricted(share);
        let value = hidden ? "private" : share.visibility;
        const choices = el("div","","sharing-options");
        const fields = el("div","","sharing-fields");
        const title = el("input"), description = el("textarea");
        title.value = share.publication?.public_name ?? row.name;
        description.value = share.publication?.description ?? "";
        for (const [field,label,max] of [[title,"公開名稱",30],[description,"配置心得（選填）",500]]) {
            const wrapper = el("label",label), count = el("small","","note-count");
            field.autocomplete = "off";
            field.oninput = () => {
                const length = [...field.value].length;
                count.textContent = length + " / " + max;
                count.classList.toggle("over-limit",length > max);
            };
            field.oninput();
            wrapper.append(field,count);
            fields.append(wrapper);
        }
        const hint = el("small","","sharing-hint");
        function choose(next) {
            value = next;
            for (const option of choices.children) option.setAttribute("aria-pressed",option.value === value);
            fields.hidden = value !== "public";
            hint.textContent = hidden ? messages.hidden : {
                private:"只有你登入後才能開啟短網址。",
                link:"持有短網址的人可讀取最新配置。\n配置不會列入廣場。",
                public:"公開配置、名稱、心得與作者資料。\n私人備註不會公開。"
            }[value];
        }
        for (const [key,label] of [["private","僅限本人"],["link","知道連結的任何人"],["public","發布至配置廣場"]]) {
            const option = button(label,() => choose(key));
            option.value = key;
            option.disabled = hidden && key !== "private";
            choices.append(option);
        }
        choose(value);
        const save = button("確認設定",async () => {
            if (session.busy) return;
            body.disabled = true;
            status.textContent = "正在儲存…";
            try {
                if (!await store.setSharing(row,value,title.value,description.value) || !body.isConnected) return;
                close();
                toast("分享設定已更新。","success");
            } catch (error) {
                if (error.kind === "expired") return report(error);
                if (!body.isConnected) return;
                if (error.kind === "pending") return retryShares(body,status,() => sharing(row));
                status.textContent = messages[error.kind] || "無法確認分享設定，請重新讀取。";
                if (["hidden","conflict","missing"].includes(error.kind)) {
                    save.disabled = true;
                    void load();
                }
            } finally { body.disabled = false; }
        },"dialog-primary");
        save.disabled = hidden && share.visibility === "private";
        body.append(el("strong",row.name),choices,hint,fields,el("small","專屬短碼　" + share.share_code),
            actions(button("取消",close),save));
    }

    async function preview(row) {
        const {body} = modal(row.name);
        const config = row.config, content = el("div","正在計算能力值…","build-preview");
        const loadBuild = button("載入模擬培養", () => location.assign("./training.html?privateBuild=" + encodeURIComponent(row.id)), "dialog-primary");
        const toolbar = actions(loadBuild);
        const copy = button("複製網址", () => shareBuild({row,read:() => config}));
        toolbar.append(
            button("編輯名稱及備註", () => edit(row,false)),button("複製配置", () => edit(row,true)),
            button("分享設定", () => sharing(row)),copy,
            button("刪除配置", () => confirmDelete([row.id],row),"dialog-danger"));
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
}
