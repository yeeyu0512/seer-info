import { enableDialogBackdropClose } from "../shared/dialog-backdrop.js";
import { requireMember } from "./member-access.js";
import { toast } from "../shared/toast.js";
import { favorites, types } from "./favorites.js";
import { openDialog, closeDialog } from "../shared/dialog-motion.js";

export function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
}
export function button(text, action, style) {
    const node = element("button", text, style);
    node.type = "button";
    node.onclick = action;
    return node;
}

let dialog, owner;
export function modal(title) {
    if (!dialog) {
        dialog = element("dialog", "", "changelog-dialog");
        dialog.id = "favorite-dialog";
        dialog.setAttribute("aria-labelledby", "favorite-title");
        document.body.append(dialog);
        enableDialogBackdropClose(dialog);
        dialog.onclose = () => { if (!dialog.open) dialog.replaceChildren(); };
    }
    dialog.innerHTML = '<div class="changelog-dialog-header"><h2 id="favorite-title"></h2><button class="security-close" aria-label="關閉">×</button></div><div class="changelog-dialog-body"><fieldset></fieldset><p role="status"></p></div>';
    dialog.querySelector("h2").textContent = title;
    dialog.querySelector(".changelog-dialog-body").scrollTop = 0;
    const close = () => closeDialog(dialog);
    dialog.querySelector("button").onclick = close;
    const body = dialog.querySelector("fieldset"), status = dialog.querySelector("p");
    const run = async (action, args, stay = false) => {
        if (favorites.state.busy) return;
        body.disabled = true;
        const error = await favorites.change(action, args);
        if (!body.isConnected) return;
        body.disabled = false;
        status.textContent = error || "";
        if (!error && !stay) close();
    };
    openDialog(dialog);
    dialog.querySelector("button").focus();
    return { body, close, run };
}

export async function removeFavorite(key, label) {
    const count = favorites.memberships(key).length;
    if (count) {
        const { body, run, close } = modal("取消收藏");
        body.append(element("p", label + " 將同時從 " + count + " 個收藏夾移除。"),
            button("保留", close), button("確認取消收藏", () => run("favorite", { key, confirmed: true }), "fav-danger"));
        return;
    }
    await favorites.change("favorite", { key });
}

function syncHeart(node, state) {
    const saved = state.items.has(node.dataset.key);
    node.setAttribute("aria-pressed", String(saved));
    // Keep keyboard focus in the gallery during an optimistic update.
    node.setAttribute("aria-disabled", String(state.busy || state.status === "loading"));
    node.title = state.status === "error" ? "重試載入收藏" : saved ? "取消收藏" : "加入收藏";
    node.lastElementChild.textContent = saved ? "已收藏" : "收藏";
    node.setAttribute("aria-label", node.title + types[node.dataset.key.split(":")[0]]);
}

if (typeof document !== "undefined") {
    favorites.subscribe(state => {
        if (owner !== state.user && dialog?.open) {
            dialog.replaceChildren();
            closeDialog(dialog);
        }
        owner = state.user;
        document.querySelectorAll(".favorite-heart").forEach(node => syncHeart(node, state));
    });
    document.addEventListener("session-unavailable", () => favorites.connect(null));
}

export function login(event) {
    return requireMember(event.currentTarget, "收藏");
}
async function toggleHeart(event) {
    const node = event.currentTarget;
    const { status, items, busy } = favorites.state;
    if (busy || status === "loading" || !requireMember(node, "收藏")) return;
    const key = node.dataset.key;
    if (status === "error") {
        await favorites.retry();
        if (favorites.state.error) toast(favorites.state.error, "error");
    } else if (items.has(key)) await removeFavorite(key, "這項收藏");
    else await favorites.change("favorite", { key });
}

export function mountHeart(anchor, type, id) {
    const existing = anchor.parentElement.querySelector(":scope > .favorite-heart");
    if (!id) {
        existing?.remove();
        return;
    }
    const node = existing || button("", toggleHeart, "favorite-heart");
    node.dataset.key = type + ":" + id;
    // Lucide Heart, see lucide-license.txt.
    if (!existing) node.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/></svg><span></span>';
    if (!existing) anchor.before(node);
    syncHeart(node, favorites.state);
}
