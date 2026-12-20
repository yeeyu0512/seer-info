import { button, element, actions, showActionDialog } from "../shared/action-dialog.js";
import { createShareUrl } from "./share-config.js";
import { appendSummary, countNote } from "./build-summary.js";
import { trainingBuilds as store, shortUrl, restricted, fingerprint } from "../account/training-builds.js";
import { requireMember, setMemberAccess } from "../account/member-access.js";
import { openDialog, closeDialog, getDialogSession } from "../shared/dialog-motion.js";
import { toast } from "../shared/toast.js";

export const buildDialogs = `

<dialog class="action-dialog build-dialog" data-build-save aria-labelledby="build-save-title">
    <div class="training-dialog-heading"><h3 id="build-save-title">儲存配置</h3><button class="security-close" aria-label="取消" data-dismiss>×</button></div>
    <div class="build-pet"><img alt="" width="48" height="48"><strong></strong></div>
    <label>配置名稱（1～30 字）<input autocomplete="off" required></label>
    <label>備註（選填，最多 200 字）<textarea rows="3" autocomplete="off"></textarea></label>
    <div class="dialog-actions"><button data-dismiss>取消</button><button data-latest>重新讀取最新版本</button><button data-update class="dialog-primary">儲存變更</button><button data-create class="dialog-primary">確認儲存</button></div>
</dialog>
<dialog class="action-dialog build-dialog" data-build-load aria-labelledby="build-load-title">
    <div class="training-dialog-heading"><h3 id="build-load-title">讀取配置 <small></small></h3><button class="security-close" aria-label="關閉" data-dismiss>×</button></div>
    <div class="build-search">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.25"/><path d="m15.2 15.2 4.2 4.2"/></svg>
        <input type="search" placeholder="搜尋精靈、編號或配置名稱" aria-label="搜尋精靈、編號或配置名稱" autocomplete="off">
    </div>
    <div data-build-list></div>
    <nav class="training-dialog-pagination" aria-label="配置分頁" hidden>
        <button type="button">上一頁</button><span aria-live="polite"></span><button type="button">下一頁</button>
    </nav>
</dialog>
<dialog class="action-dialog build-dialog" data-build-confirm aria-label="確認操作">
    <strong></strong><p data-confirm-detail hidden></p><div class="dialog-actions"><button data-dismiss autofocus>取消</button><button data-proceed class="dialog-danger"></button></div>
</dialog>`;

export const messages = {
    limit_reached: "公開配置已達 20 筆。",
    profile_required: "請先完成會員個人資料。",
    hidden: "配置已被管理員限制分享。",
    invalid_text: "公開名稱需為 1～30 字，心得最多 500 字。請確認文字格式。",
    limit: "已達 100 筆配置上限。\n請先刪除其他配置。",
    conflict: "其他裝置已更新此配置。\n請重新讀取或另存新配置。",
    missing: "配置已不存在或無法存取。\n已保留編輯內容。",
    expired: "登入已失效，請重新登入。",
    validation: "配置未通過伺服器驗證，尚未儲存。請檢查配置內容或稍後再試。",
    invalidConfig: "配置格式無效，請檢查後重試。",
    invalid: "名稱需為 1～30 字。\n備註最多 200 字。",
    pending: "分享狀態待確認，請重新讀取後核對。",
    unconfirmed: "無法確認儲存結果。\n請重新讀取清單核對。"
};

export function initialAccess() {
    const group = element("div","","initial-access");
    group.append(element("strong","新配置分享權限"));
    const options = actions();
    function choose(value) {
        group.dataset.visibility = value;
        for (const option of options.children) option.setAttribute("aria-pressed",option.value === value);
    }
    for (const [value,label] of [["link","連結分享"],["private","僅限本人"]]) {
        const option = button(label,() => choose(value));
        option.value = value;
        options.append(option);
    }
    group.append(options,element("p","連結分享讓持有連結者查看，不會發布至廣場或占用公開額度。私人備註不會公開。"));
    choose("link");
    return group;
}

const snapshotHint = "長網址是獨立快照，日後變更雲端權限也不會使它失效。";

export function shareBuild({row,source,changed,read,feedback = message => toast(message,"success")}) {
    const owner = store.state;
    const share = row ? owner.shares.get(row.id) : source;
    async function copy(item) {
        try {
            const url = item ? shortUrl(item) : createShareUrl(location.href,read());
            if (!url || owner !== store.state) return;
            await navigator.clipboard.writeText(url);
            if (owner !== store.state) return;
            closeDialogIfOpen();
            feedback(!item ? "已複製快照。" + snapshotHint : item.visibility === "private" ?
                "已複製私人短網址，僅限本人登入後開啟。" : "已複製專屬短網址。");
        } catch { if (owner === store.state) toast("無法複製分享連結，\n請確認配置及剪貼簿權限。","error"); }
    }
    function closeDialogIfOpen() {
        const dialog = document.getElementById("build-share-options");
        if (dialog?.open) closeDialog(dialog);
    }
    if (restricted(share)) {
        closeDialogIfOpen();
        return toast(messages.hidden,"warning");
    }
    if (!row && !source) return copy();
    if (shortUrl(share) && !changed && share.visibility !== "private") return copy(share);
    const {body,status} = showActionDialog("build-share-options","分享配置");
    const dialog = body.closest("dialog");
    const clear = () => { dialog.replaceChildren(); closeDialog(dialog); };
    owner.lifetime.signal.addEventListener("abort",clear,{once:true});
    dialog.addEventListener("close",() => owner.lifetime.signal.removeEventListener("abort",clear),{once:true});
    const options = actions();
    body.append(options);
    const retry = () => retryShares(body,status,() => shareBuild({row,source,changed,read,feedback}));
    if (!shortUrl(share)) return retry();
    if (changed) options.append(element("p","雲端短網址只顯示已儲存版本，不含目前未儲存的變更。"));
    if (share.visibility === "private") {
        options.append(element("p","私人短網址僅限本人登入後開啟。"));
        if (row) {
            options.append(element("p","開啟連結分享後，任何持有短網址的人都能查看雲端版本。"));
            options.append(button("開啟連結分享並複製短網址",async () => {
                body.disabled = true;
                try {
                    const result = await store.setSharing(row,"link");
                    if (result && body.isConnected && dialog.open) await copy(result);
                } catch (error) {
                    if (error.kind === "pending") retry();
                    else status.textContent = messages[error.kind] || "請稍後重試。";
                } finally { body.disabled = false; }
            },"dialog-primary"));
        }
        options.append(button("複製私人短網址",() => copy(share)));
    } else options.append(button("分享雲端已儲存版本（短網址）",() => copy(share),"dialog-primary"));
    options.append(element("p",snapshotHint),button(changed ? "分享目前編輯內容（長網址快照）" : "分享目前配置快照",() => copy()));
}

export function retryShares(body,status,resume) {
    const loading = store.state.shareStatus === "loading";
    status.textContent = loading ? "正在讀取分享資訊…" : store.state.error === "pending" ? messages.pending : "分享資訊讀取失敗，請重試。";
    const retry = button("重新讀取分享資訊",async () => {
        retry.disabled = true;
        status.textContent = "正在讀取分享資訊…";
        const ok = await store.refreshShares();
        if (!body.isConnected || !body.closest("dialog").open) return;
        if (ok) resume();
        else {
            status.textContent = "分享資訊讀取失敗，請重試。";
            retry.disabled = false;
        }
    });
    body.replaceChildren(actions(retry));
    if (loading) retry.click();
}

export function initBuildDialogs({ query, read, capture, restore, cancel, reset, repository, images, name, selected }) {
    const save = query("[data-build-save]"), load = query("[data-build-load]");
    const confirm = query("[data-build-confirm]"), status = query("[data-build-status]");
    const context = status.querySelector("small");
    const buildName = status.querySelector("strong"), badge = status.querySelector("span");
    const title = save.querySelector("input"), note = save.querySelector("textarea");
    const search = load.querySelector("input"), list = query("[data-build-list]");
    const pager = load.querySelector("nav");
    const [previous, pageLabel, next] = pager.children;
    const pageSize = 8;
    let page = 1;
    const update = query("[data-update]"), create = query("[data-create]"), latest = query("[data-latest]");
    let session = store.state, current, conflict, proceeding, restoring = false;
    let draftOwner, sharedBaseline, source;
    const url = new URL(location.href);
    let incoming = url.searchParams.get("privateBuild");
    if (incoming) {
        url.searchParams.delete("privateBuild");
        history.replaceState(history.state, "", url);
        if (url.searchParams.has("s") || url.searchParams.has("build") || url.searchParams.has("pet")) incoming = null;
    }
    const access = initialAccess();
    create.closest(".dialog-actions").before(access);
    const updateCount = countNote(note);
    let pets = new Map(), skins = new Map();
    const initial = fingerprint(capture());
    const dirty = () => fingerprint(capture()) !== (current ? fingerprint(current.config) : initial);

    function refresh() {
        if (session.user && selected.has("pet")) draftOwner = session.user;
        const changed = sharedBaseline ? fingerprint(capture()) !== sharedBaseline
            : session.user && (current || selected.has("pet")) && dirty();
        access.inert = !!session.busy;
        access.querySelector("strong").textContent = current ? "另存新配置的權限（儲存變更時不適用）" : "新配置分享權限";
        update.hidden = !current || !!conflict;
        latest.hidden = conflict !== "conflict";
        create.classList.toggle("dialog-primary", update.hidden);
        create.textContent = sharedBaseline ? "儲存為我的配置" : current ? "另存新配置" : "確認儲存";
        const progress = restoring || session.busy === "read" ? "正在讀取配置…" : session.busy === "save" ? "正在儲存…" : "";
        status.hidden = !progress && !current && !changed && !sharedBaseline;
        const label = current?.name || "";
        const state = progress || (changed ? "尚未儲存" : sharedBaseline ? "分享副本" : "");
        context.hidden = !label;
        context.textContent = label ? "目前配置" : "";
        if (buildName.textContent !== label) buildName.textContent = buildName.title = label;
        if (badge.textContent !== state) badge.textContent = state;
        badge.classList.toggle("unsaved", !!changed && !progress);
        save.querySelector("h3").textContent = progress || "儲存配置";
        load.querySelector("small").textContent = restoring ? "還原中…" : session.loaded ? session.rows.length + "/100" : "";
        for (const button of [update, create, latest, query("[data-save-build]"), query("[data-load-build]"), query("[data-reset-training]")])
            button.disabled = !!session.busy || restoring;
        for (const field of [title, note]) field.readOnly = session.busy === "save" || restoring;
        pager.inert = list.inert = !!session.busy || restoring;
    }

    function forget(shared = false, origin) {
        source = origin;
        sharedBaseline = shared ? fingerprint(capture()) : null;
        draftOwner = session.user;
        current = conflict = null;
        refresh();
    }

    store.subscribe(next => {
        if (next !== session) {
            // Expiry detaches the revision. Keep only the owner guard until logout or a different account.
            const clearEditor = draftOwner && (next.reason === "logout" || (next.user && next.user !== draftOwner));
            if (clearEditor) draftOwner = sharedBaseline = null;
            else if (sharedBaseline && next.user) draftOwner = next.user;
            source = null;
            session = next;
            if (restoring || clearEditor || next.reason === "logout") cancel();
            if (next.reason === "logout") incoming = null;
            restoring = false;
            current = conflict = proceeding = null;
            for (const dialog of [confirm, save, load]) closeDialog(dialog);
            title.value = note.value = search.value = "";
            list.replaceChildren();
            load.querySelector("small").textContent = confirm.querySelector("strong").textContent = "";
            save.querySelector("strong").textContent = "";
            images.clear(save.querySelector("img"));
            if (clearEditor) reset();
            if (next.user && incoming) queueMicrotask(() => openIncoming(next));
        }
        refresh();
    });

    for (const dialog of [save, load, confirm]) {
        for (const button of dialog.querySelectorAll("[data-dismiss]"))
            button.onclick = () => closeDialog(dialog);
    }
    function ask(message, label, action, detail = "") {
        const description = confirm.querySelector("[data-confirm-detail]");
        description.textContent = detail;
        description.hidden = !detail;
        confirm.querySelector("strong").textContent = message;
        query("[data-proceed]").textContent = label;
        proceeding = action;
        openDialog(confirm);
    }
    query("[data-reset-training]").onclick = () => {
        ask("清空目前配置？", "確認清空", () => {
            incoming = null;
            cancel();
            reset();
            forget();
            const url = new URL(location.href);
            for (const key of ["build", "s", "pet", "privateBuild"]) url.searchParams.delete(key);
            history.replaceState(history.state, "", url);
            toast("已清空目前配置", "success");
        }, "將清除目前選擇的精靈與所有培養設定，\n尚未儲存的變更將會遺失，已儲存的雲端配置不受影響。");
    };
    query("[data-proceed]").onclick = () => {
        closeDialog(confirm);
        const action = proceeding;
        proceeding = null;
        action?.();
    };
    function report(error) {
        if (error.kind === "expired") setMemberAccess(false);
        toast(messages[error.kind] || "操作失敗，請檢查連線後重試。", ["limit","conflict","invalid"].includes(error.kind) ? "warning" : "error");
    }
    function valid() {
        try { return read(); }
        catch (error) { toast(error.message.length > 15 ? "配置尚未就緒。\n請檢查培養欄位與裝備。" : error.message, "warning"); }
    }

    query("[data-save-build]").onclick = event => {
        if (!requireMember(event.currentTarget, "儲存配置") || !valid()) return;
        const pet = selected.get("pet");
        images.set(save.querySelector("img"), { id: pet.id });
        save.querySelector("strong").textContent = name(pet);
        access.querySelector("button").click();
        title.value = current?.name ?? [...name(pet)].slice(0,30).join("");
        note.value = current?.note ?? "";
        updateCount();
        refresh();
        openDialog(save);
        title.select();
    };

    async function submit(target) {
        const config = valid();
        if (!config) return;
        try {
            const row = await store.save({ name: title.value, note: note.value, visibility:access.dataset.visibility, config }, target);
            if (!row) return;
            current = row;
            source = sharedBaseline = null;
            draftOwner = session.user;
            conflict = null;
            refresh();
            closeDialog(save);
            toast("配置已儲存。", "success");
        } catch (error) {
            if (target && ["conflict","missing"].includes(error.kind)) conflict = error.kind;
            report(error);
            refresh();
            if (error.kind === "limit") await reload();
        }
    }
    update.onclick = () => submit(current);
    create.onclick = () => submit();

    async function openIncoming(owner) {
        if (!incoming || owner !== session) return;
        const id = incoming;
        incoming = null;
        try {
            const row = await store.readOne(id);
            if (!row || owner !== session) return;
            if (dirty() && capture().pet) ask("讀取後會取代目前內容，確定繼續？", "確認讀取", () => apply(row));
            else await apply(row);
        } catch (error) { report(error); }
    }
    async function apply(row, dialog) {
        const owner = session;
        const opening = dialog ? getDialogSession(dialog) : true;
        if (!opening || restoring) return;
        restoring = true;
        refresh();
        const result = typeof row.config === "string" || !Number.isSafeInteger(row.revision) || row.revision < 1 ? "error"
            : await restore(row.config, () => owner === session && (!dialog || getDialogSession(dialog) === opening));
        if (owner !== session) return;
        restoring = false;
        if (result === "success") {
            source = sharedBaseline = null;
            current = row;
            draftOwner = session.user;
            conflict = null;
            closeDialog(load);
            closeDialog(save);
            toast("配置已讀取。", "success");
        } else if (result === "error") toast("配置無效或圖鑑載入失敗。\n請稍後重試。", "error");
        refresh();
    }
    function replace(row, force = false) {
        if (force || dirty()) ask("讀取後會取代尚未儲存的內容，確定繼續？", "確認讀取", () => apply(row, force ? save : load));
        else void apply(row, load);
    }
    latest.onclick = async () => {
        const id = current.id, opening = getDialogSession(save);
        try {
            const row = await store.readOne(id);
            if (row && opening === getDialogSession(save)) replace(row, true);
        } catch (error) {
            if (opening !== getDialogSession(save)) return;
            if (error.kind === "missing") { conflict = "missing"; refresh(); }
            report(error);
        }
    };

    async function remove(row) {
        try {
            if (!await store.remove(row.id)) return;
            if (current?.id === row.id) forget();
            render();
            toast("配置已刪除。", "success");
        } catch (error) {
            report(error);
            if (error.kind === "missing") await reload();
        }
    }

    function render() {
        list.replaceChildren();
        load.querySelector("small").textContent = session.rows.length + "/100";
        const term = search.value.trim().toLowerCase();
        const matches = session.rows.filter(row => {
            const id = row.config?.pet;
            return [pets.get(id), "#" + id, row.name].join(" ").toLowerCase().includes(term);
        });
        const pages = Math.max(1, Math.ceil(matches.length / pageSize));
        page = Math.min(page, pages);
        load.classList.toggle("build-wide", session.rows.length > 1);
        pager.hidden = pages === 1;
        previous.disabled = page === 1;
        next.disabled = page === pages;
        pageLabel.textContent = page + " / " + pages;
        list.scrollTop = 0;
        for (const row of matches.slice((page - 1) * pageSize, page * pageSize)) {
            const line = document.createElement("div"), del = document.createElement("button");
            list.append(line);
            appendSummary(line, row, { pets, skins, images }, () => replace(row));
            del.className = "build-remove";
            del.textContent = "刪除";
            del.setAttribute("aria-label", "刪除 " + row.name);
            del.onclick = () => ask("確定刪除「" + row.name + "」？", "確認刪除", () => remove(row));
            line.append(del);
        }
        if (!list.childElementCount) list.textContent = session.rows.length ? "沒有符合的配置。" : "尚未儲存配置。";
    }
    async function reload() {
        try {
            const rows = await store.load();
            if (rows && load.open) render();
            return rows;
        } catch (error) { report(error); }
    }
    query("[data-load-build]").onclick = async event => {
        if (!requireMember(event.currentTarget, "讀取配置")) return;
        const owner = session;
        search.value = "";
        page = 1;
        pager.hidden = true;
        list.textContent = "載入中…";
        load.querySelector("small").textContent = "";
        openDialog(load);
        const opening = getDialogSession(load);
        const snapshot = pets.size ? null : repository.getPetCatalogSnapshot().catch(() => null);
        const rows = await reload();
        if (owner !== session || getDialogSession(load) !== opening) return;
        if (!rows) { closeDialog(load); return; }
        if (!snapshot) return;
        const catalog = await snapshot;
        if (owner !== session || getDialogSession(load) !== opening) return;
        pets = new Map(catalog?.pets?.map(pet => [pet.id, name(pet)]));
        skins = new Map(catalog?.skins?.map(skin => [skin.id, skin]));
        render();
    };
    search.oninput = () => { page = 1; render(); };
    previous.onclick = () => { page--; render(); };
    next.onclick = () => { page++; render(); };
    for (const dialog of [load, save]) dialog.addEventListener("close", () => {
        if (dialog.open) return;
        if (restoring) cancel();
        if ((dialog === load && session.busy === "load") || (dialog === save && session.busy === "read")) store.cancelRead();
    });
    refresh();
    if (session.user && incoming) void openIncoming(session);
    return { refresh, forget, shared:store.shared,
        share(feedback) {
            const changed = current ? dirty() || conflict || session.rows.some(row => row.id === current.id && row.revision !== current.revision)
                : fingerprint(capture()) !== sharedBaseline;
            return shareBuild({row:current,source,changed,read,feedback});
        },
        cancelIncoming() {
            incoming = null;
            if (session.busy === "read" && !save.open) store.cancelRead();
        }
    };
}
