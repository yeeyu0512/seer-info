import { getWeeklyNewIds } from "../data/weekly-updates.js";

// One request per catalog, shared by all visible cards and later pages.
export function createWeeklyBadgeMarker(category, load = getWeeklyNewIds) {
    let ids;
    let pending;
    return (mount, id, { corner = true } = {}) => {
        if (!mount || !Number.isSafeInteger(Number(id)) || Number(id) <= 0) return;
        const number = Number(id);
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
        }, () => { ids = new Set(); });
        void pending.then(apply);
    };
}
