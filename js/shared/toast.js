const paths = {
    success: "M5 12l5 5L19 7",
    info: "M12 11v5m0-10v.2",
    warning: "M12 7v6m0 3v.2",
    error: "M8 8l8 8m0-8l-8 8"
};

const folder = "M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z";
const icons = {
    login: "M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5M3 12h12m-5-5 5 5-5 5",
    logout: "M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5M9 12h12m-5-5 5 5-5 5",
    favorite: "M12 21 4 13C-2 6 7 0 12 6c5-6 14 0 8 7Z",
    unfavorite: "M21 10C22 4 15 2 12 6 7 0-2 6 4 13l8 8 3-3m0-4h7",
    create: folder + "M9 13.5h6m-3-3v6",
    rename: folder + "M9 16l.5-2.5 4-4 2 2-4 4Z",
    delete: folder + "M10 11.5l4 4m0-4-4 4",
    add: folder + "M8 13.5h8m-3-3 3 3-3 3",
    remove: folder + "M16 13.5H8m3-3-3 3 3 3",
    save: "M4 3h12l5 5v13H3V3h1m3 0v6h9V3M7 21v-8h10v8",
    link: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
    unlink: "M14 5l1-1a4 4 0 0 1 6 6l-3 3a4 4 0 0 1-5 0M10 19l-1 1a4 4 0 0 1-6-6l3-3a4 4 0 0 1 5 0M3 3l18 18"
};

let stack, observer;
const active = new Map();

// Sibling dialogs need not open in DOM order.
const modals = new Set();
globalThis.document?.addEventListener?.("beforetoggle", event => {
    const dialog = event.target;
    if (dialog.tagName !== "DIALOG") return;
    modals.delete(dialog);
    if (event.newState === "open") modals.add(dialog);
}, true);

function place() {
    // Keep the live region in the active modal's accessible subtree.
    const parent = [...modals].reverse().find(dialog => dialog.matches(":modal")) ||
        document.querySelector("dialog:modal") || document.body;
    if (stack.parentNode !== parent) parent.append(stack);
    if (stack.showPopover && !stack.matches(":popover-open")) stack.showPopover();
}

function remove(key) {
    const item = active.get(key);
    clearTimeout(item.timer);
    item.node.remove();
    active.delete(key);
    if (!active.size) {
        observer.disconnect();
        stack.remove();
    }
}

export function toast(message, type = "info", icon) {
    if (!message || !globalThis.document?.body) return;
    if (!Object.hasOwn(paths, type)) type = "info";
    const action = Object.hasOwn(icons, icon) ? icon : "";
    const key = type + ":" + action + ":" + message;
    let item = active.get(key);
    if (!stack) {
        stack = document.createElement("div");
        stack.className = "site-toasts";
        stack.setAttribute("popover", "manual");
        stack.setAttribute("role", "status");
        stack.setAttribute("aria-live", "polite");
        stack.setAttribute("aria-atomic", "false");
        observer = new MutationObserver(place);
    }
    if (!active.size) observer.observe(document.body, { subtree: true, attributeFilter: ["open"] });
    place();
    if (!item) {
        if (active.size === 3) remove(active.keys().next().value);
        const node = document.createElement("div");
        node.className = "site-toast";
        node.dataset.type = type;
        node.innerHTML = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
            (action ? "" : '<circle cx="12" cy="12" r="10"/>') +
            '<path d="' + (icons[action] || paths[type]) + '"/></svg>';
        node.append(document.createTextNode(message));
        item = { node };
        stack.append(node);
    } else {
        clearTimeout(item.timer);
        item.node.classList.remove("leaving");
        active.delete(key);
    }
    active.set(key, item);
    item.timer = setTimeout(() => {
        item.node.classList.add("leaving");
        item.timer = setTimeout(() => remove(key), 200);
    }, 3000);
}
