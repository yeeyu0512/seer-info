import { trainingBuilds as store, restricted } from "../account/training-builds.js";
import { element as el, button, actions, confirmActions, showActionDialog } from "../shared/action-dialog.js";
import { toast } from "../shared/toast.js";
import { messages } from "./build-dialogs.js";
import { appendGemSummary } from "./gems.js";
import { modeName } from "./build-summary.js";

export function openPlazaComposer({ pets, portrait, avatar, published }) {
    const owner = store.state;
    if (!owner.user) return;
    const { body, close, status } = showActionDialog("plaza-compose", "分享培養心得", dismiss);
    const dialog = body.closest("dialog");
    const lifetime = new AbortController();
    const { signal } = lifetime;
    let selected, child, saving = false, original = "";
    const author = el("div", "", "compose-author");
    const name = document.querySelector("#account-name");
    function syncAuthor() {
        author.replaceChildren(avatar.cloneNode(true), el("strong", name?.textContent || "新手賽爾"));
    }
    syncAuthor();
    const observer = new MutationObserver(syncAuthor);
    for (const node of [name, avatar]) {
        if (node) observer.observe(node, {childList:true, subtree:true, attributes:true});
    }
    function finish() {
        lifetime.abort();
        observer.disconnect();
        child?.close();
        close();
    }
    owner.lifetime.signal.addEventListener("abort", finish, {signal});
    dialog.addEventListener("cancel", event => {
        event.preventDefault();
        dismiss();
    }, {capture:true, signal});

    function dismiss() {
        if (saving) return;
        if (!selected && !note.value) return finish();
        const discard = child = showActionDialog("plaza-discard", "捨棄這篇草稿？");
        discard.body.append(el("p", "捨棄後無法復原草稿，已儲存的配置不受影響。"));
        discard.body.append(confirmActions(button("繼續編輯", discard.close),
            button("捨棄草稿", finish, "dialog-danger")));
    }

    const note = el("textarea");
    note.placeholder = "分享你的培養心得……";
    note.setAttribute("aria-label","培養心得（選填）");
    note.rows = 4;
    const count = el("small", "", "note-count");
    const attachment = el("div", "", "compose-attachment");
    const title = el("input");
    title.autocomplete = "off";
    title.setAttribute("aria-label", "公開名稱");
    const attach = button("＋ 附加培養配置", pick, "compose-link");
    const submit = button("發布", publish, "dialog-primary");
    const footer = actions(button("取消", dismiss), submit);
    footer.prepend(el("small","公開至配置廣場"));
    const draft = el("div", "", "compose-draft");
    draft.append(author, note, count, attachment);
    body.append(draft, footer);
    note.oninput = title.oninput = validate;
    select(null);
    note.focus();

    function validate() {
        const length = [...note.value].length;
        count.textContent = length + " / 500";
        count.classList.toggle("over-limit", length > 500);
        const invalid = !title.value.trim() || [...title.value.trim()].length > 30;
        title.setAttribute("aria-invalid", String(invalid));
        submit.disabled = !selected || invalid || length > 500;
        status.textContent = selected && invalid ? "公開名稱需為 1～30 字。" : "";
    }

    function describe(parent, row, showName = true) {
        const {pet, skin, mode} = row.config;
        const prefix = showName ? (pets.get(pet) || "精靈") + " " : "";
        const meta = el("small", prefix + "#" + pet + "　" + modeName(mode));
        appendGemSummary(meta,row.config.gems);
        parent.append(meta);
        portrait(parent, pet, skin, "#" + pet);
    }

    function select(row) {
        const share = owner.shares.get(row?.id);
        const existing = share?.visibility === "public";
        const untouched = note.value === original;
        original = share?.publication?.description || "";
        if (untouched) note.value = original;
        selected = row;
        submit.textContent = existing ? "更新貼文" : "發布";
        if (row) {
            title.value = share.publication?.public_name ?? row.name;
            const card = el("div", "", "compose-card");
            const remove = button("×", () => { select(null); attach.focus(); }, "compose-link");
            remove.setAttribute("aria-label", "移除附件");
            card.append(el("strong", pets.get(row.config.pet) || "精靈"));
            describe(card, row, false);
            const controls = el("div", "", "attachment-controls");
            controls.append(button("更換", pick, "compose-link"), remove);
            const label = el("label","公開名稱");
            label.append(title);
            card.append(controls, label);
            attachment.replaceChildren(card);
            if (existing) attachment.append(el("small","此配置已公開，更新將取代原貼文的名稱與心得。"));
        } else attachment.replaceChildren(attach);
        validate();
    }

    async function pick() {
        const picker = child = showActionDialog("plaza-attachments", "選擇培養配置");
        const search = el("input");
        search.type = "search";
        search.placeholder = "搜尋精靈、編號或配置名稱";
        search.setAttribute("aria-label",search.placeholder);
        const list = el("div","正在讀取配置…","compose-list");
        picker.body.append(search, list);
        search.focus();
        function render() {
            list.replaceChildren();
            const term = search.value.trim().toLowerCase();
            for (const row of owner.rows) {
                const share = owner.shares.get(row.id);
                if (!share || restricted(share) || !row.config) continue;
                const id = row.config.pet;
                if (!(row.name + " " + (pets.get(id) || "") + " #" + id).toLowerCase().includes(term)) continue;
                const item = button("", () => {
                    select(row);
                    picker.close();
                    note.focus();
                }, "compose-card");
                item.append(el("strong", row.name));
                describe(item, row);
                if (share.visibility === "public") item.append(el("span","已公開"));
                list.append(item);
            }
            if (!list.childElementCount) {
                list.append(el("p", term ? "找不到符合條件的配置。" : "目前沒有可附加的配置。"));
                if (!term) {
                    const link = el("a","前往模擬培養儲存配置");
                    link.href = "./training.html";
                    link.target = "_blank";
                    list.append(link);
                }
            }
        }
        try {
            if (!await store.load() || signal.aborted) return;
            if (!await store.refreshShares()) throw Error();
            if (!picker.body.isConnected || signal.aborted) return;
            search.oninput = render;
            render();
        } catch {
            list.replaceChildren("無法讀取配置。", button("重試", pick, "compose-link"));
        }
    }

    async function publish() {
        if (saving || submit.disabled || owner !== store.state) return;
        saving = body.disabled = true;
        status.textContent = "";
        try {
            const result = await store.setSharing(selected, "public", title.value, note.value);
            if (!result || signal.aborted) return;
            finish();
            toast("廣場貼文已儲存", "success");
            published();
        } catch (error) {
            if (signal.aborted) return;
            if (["hidden","conflict","missing","pending"].includes(error.kind)) {
                selected = null;
                attachment.replaceChildren(attach);
                submit.disabled = true;
            }
            status.textContent = messages[error.kind] || "發布失敗，請稍後再試。";
        } finally {
            saving = body.disabled = false;
        }
    }
}
