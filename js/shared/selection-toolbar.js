import { element, button } from "./action-dialog.js";

export function createSelectionToolbar(grid, selected, keyOf, actions) {
    const slot = element("div", "", "selection-slot");
    const bar = element("div", "", "selection-toolbar");
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "批次操作");
    const label = element("label", "全選");
    const all = element("input");
    all.type = "checkbox";
    label.prepend(all);
    const count = element("strong");
    count.setAttribute("aria-live", "polite");
    const clear = button("", () => {
        selected.clear();
        sync();
        all.focus({ preventScroll: true });
    }, "selection-clear");
    clear.title = "清除選取";
    clear.setAttribute("aria-label", clear.title);
    clear.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    const controls = element("div", "", "selection-actions");
    controls.append(...actions);
    bar.append(label, count, clear, controls);
    slot.hidden = true;
    slot.append(bar);
    grid.before(slot);

    all.onchange = () => {
        selected.clear();
        if (all.checked) for (const item of grid.children) selected.add(keyOf(item));
        sync();
    };

    function sync(busy = false) {
        const size = selected.size;
        slot.hidden = !grid.childElementCount;
        all.checked = size > 0 && size === grid.childElementCount;
        all.indeterminate = size > 0 && !all.checked;
        all.disabled = clear.disabled = busy || slot.hidden;
        clear.hidden = !all.indeterminate;
        count.textContent = "已選取 " + size + " 項";
        bar.classList.toggle("active", size > 0);
        for (const action of actions) action.disabled = busy || !size;
        for (const item of grid.children) item.lastElementChild.checked = selected.has(keyOf(item));
    }
    return { all, sync };
}
