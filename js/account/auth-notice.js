import { toast } from "../shared/toast.js";
import { pages, pageFile } from "../app/pages.js";

const returnKey = "seer-member-return";
export function prepareMemberReturn(trigger) {
    try {
        sessionStorage.removeItem(returnKey);
        if (!trigger) return;
        sessionStorage.setItem(returnKey, JSON.stringify({
            page: document.body.dataset.page, search: location.search,
            selection: trigger.dataset.key, scroll: window.scrollY, time: Date.now()
        }));
    } catch { /* The callback can always return to the homepage. */ }
}

export function consumeMemberReturn() {
    try {
        const raw = sessionStorage.getItem(returnKey);
        sessionStorage.removeItem(returnKey);
        if (!raw) return;
        const state = JSON.parse(raw);
        const age = Date.now() - state.time;
        if (!(age >= 0 && age < 600000) || typeof state.page !== "string" || !Object.hasOwn(pages, state.page)) return;
        const url = new URL("/" + pageFile(state.page), location.origin);
        url.search = state.search;
        url.searchParams.delete("tab");
        const selection = /^(pet|skin|mintmark):[1-9][0-9]{0,9}$/.test(state.selection) ? state.selection : null;
        return { path: url.pathname + url.search, selection, scroll: Number(state.scroll) || 0 };
    } catch { /* Ignore missing or malformed state. */ }
}

const key = "seer-auth-notice";
export const welcome = () => toast("登入成功，歡迎回來！", "success", "login");
export const signedOut = () => toast("已成功登出", "success", "logout");

// A cancelled member prompt has no id. A logout has an explicit null id.
export function saveAuthNotice(id, resume) {
    try {
        sessionStorage.setItem(key, JSON.stringify({ id, resume, time: Date.now() }));
    } catch { /* Storage is optional. */ }
}

export function takeAuthNotice() {
    try {
        const raw = sessionStorage.getItem(key);
        sessionStorage.removeItem(key);
        if (raw && performance.getEntriesByType("navigation")[0]?.type === "navigate") {
            const { id, resume, time } = JSON.parse(raw);
            const age = Date.now() - time;
            if (age >= 0 && age < 60000 && (id === null || typeof id === "string" || (id === undefined && resume))) return { id, resume };
        }
    } catch { /* Ignore unavailable storage and invalid receipts. */ }
}
