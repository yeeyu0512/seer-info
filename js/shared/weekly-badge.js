import { getWeeklyNewIds, nextBadgeRefresh } from "../data/weekly-updates.js";

// One request per catalog, shared by all visible cards and later pages.
export function createWeeklyBadgeMarker(category, load = getWeeklyNewIds) {
    let ids;
    let pending, timer;
    const selector = '[data-weekly-category="' + category + '"]';
    function refresh() {
        ids = pending = undefined;
        for (const mount of document.querySelectorAll(selector)) {
            mount.querySelector(".catalog-new-badge")?.remove();
            mount.classList.remove("catalog-new-thumb");
            mark(mount, mount.dataset.weeklyId, { corner: mount.dataset.weeklyCorner === "true" });
        }
    }
    function schedule() {
        if (typeof document === "undefined") return;
        clearTimeout(timer);
        timer = setTimeout(refresh, Math.max(0, nextBadgeRefresh() - Date.now()));
    }
    return mark;
    function mark(mount, id, { corner = true } = {}) {
        if (!mount || !Number.isSafeInteger(Number(id)) || Number(id) <= 0) return;
        const number = Number(id);
        if (mount.dataset) {
            mount.dataset.weeklyCategory = category;
            mount.dataset.weeklyId = String(number);
            mount.dataset.weeklyCorner = String(corner);
        }
        const apply = () => {
            if (!ids.has(number) || !mount.isConnected || mount.querySelector(".catalog-new-badge")) return;
            const badge = mount.ownerDocument.createElement("span");
            badge.className = "catalog-new-badge";
            badge.textContent = "新";
            if (corner) {
                mount.classList.add("catalog-new-thumb");
                mount.append(badge);
            } else {
                badge.classList.add("catalog-new-badge-leading");
                mount.prepend(badge);
            }
        };
        if (ids) {
            if (ids.has(number)) queueMicrotask(apply);
            return;
        }
        pending ??= Promise.resolve().then(load).then(result => {
            ids = result?.[category] ?? new Set();
            schedule();
        }, () => { ids = new Set(); });
        void pending.then(apply);
    }
}
