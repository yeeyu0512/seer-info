import { loadTraits, resolveTrait, availableStars } from "../data/training-traits.js";
import { actions, button, element as el } from "../shared/action-dialog.js";
import { openDialog, closeDialog, getDialogSession } from "../shared/dialog-motion.js";

export function renderTraitDetails(container,record,traditional,showName = true) {
    container.classList.add("trait-details");
    container.replaceChildren();
    if (showName) container.append(el("strong", record ? traditional(record.name) + " " + record.star + " 星" : "未選擇"));
    if (!record) return;
    function row(label,value,secondary = false) {
        const line = el("div","","trait-detail-row" + (secondary ? " trait-note" : ""));
        line.append(el("span",label),el("span",value));
        container.append(line);
    }
    row("遊戲說明",traditional(record.description));
    if (record.special) row("取得方式","僅能透過對應附體芯片取得。",true);
    if (record.note) row("實戰補充",record.note,true);
}

export function createTraitPicker({root,traditional,simplified,changed}) {
    const field = root.querySelector("[data-training-trait]");
    const trigger = button("未選擇",open,"secondary-button");
    trigger.dataset.traitOpen = "";
    trigger.setAttribute("aria-haspopup","dialog");
    const clear = button("×",() => {
        restore(null);
        changed();
        trigger.focus();
    },"secondary-button");
    clear.dataset.traitClear = "";
    clear.setAttribute("aria-label","清除通用特性");
    const row = el("div","","trait-selection");
    const label = el("label","通用特性");
    label.htmlFor = trigger.id = "training-trait-open";
    const info = button("",() => { tip.hidden = false; },"trait-info");
    info.append(root.querySelector(".training-team-help svg").cloneNode(true),"效果");
    info.setAttribute("aria-label","查看通用特性效果");
    info.setAttribute("aria-describedby","training-trait-tip");
    const tip = el("div");
    tip.id = "training-trait-tip";
    tip.setAttribute("role","tooltip");
    info.addEventListener("pointerenter",event => {
        if (event.pointerType === "mouse") tip.hidden = false;
    });
    info.addEventListener("pointerleave",() => {
        if (!info.matches(":focus-visible")) tip.hidden = true;
    });
    info.addEventListener("focus",() => { tip.hidden = false; });
    info.addEventListener("blur",() => { tip.hidden = true; });
    info.addEventListener("keydown",event => { if (event.key === "Escape") tip.hidden = true; });
    document.addEventListener("pointerdown",event => {
        if (!info.contains(event.target) && !tip.contains(event.target)) tip.hidden = true;
    });
    const controls = el("div","","trait-controls");
    controls.append(trigger,clear);
    row.append(controls,info,tip);
    field.append(label,row);

    const dialog = el("dialog","","training-mint-dialog trait-picker");
    dialog.setAttribute("aria-label","選擇通用特性");
    const title = el("div","","training-dialog-heading");
    const close = button("×",() => closeDialog(dialog),"seer-pet-info-close");
    close.setAttribute("aria-label","關閉特性選擇");
    const caption = el("h3");
    title.append(caption,close);
    const filters = el("div","","training-choice-filters");
    const search = el("input");
    search.type = "search";
    search.placeholder = "搜尋特性名稱或 ID";
    search.setAttribute("aria-label","搜尋通用特性");
    filters.append(search);
    const types = el("div","","trait-types");
    const status = el("div","","trait-note");
    status.setAttribute("role","status");
    const list = el("div","","trait-list");
    const stars = el("div","","trait-stars");
    const details = el("div");
    details.setAttribute("aria-live","polite");
    const back = button("上一步",() => {
        const previous = draft?.id;
        revision++;
        stepOne();
        (list.querySelector('[data-trait-id="'+previous+'"]') ?? search).focus();
    },"secondary-button");
    const apply = button("確認",() => {
        if (!draft || apply.disabled) return;
        restore(draft);
        closeDialog(dialog);
        changed();
    },"dialog-primary");
    apply.dataset.traitApply = "";
    const second = el("div","","trait-confirm");
    second.append(stars,details,actions(back,apply));
    dialog.append(title,filters,types,status,list,second);
    root.append(dialog);

    let current = null, draft = null, rows, revision = 0, filter = "";
    function stepOne() {
        draft = null;
        status.textContent = "";
        caption.textContent = "選擇通用特性（1/2）";
        filters.hidden = types.hidden = list.hidden = false;
        second.hidden = true;
    }
    function restore(record) {
        revision++;
        current = record;
        trigger.textContent = record ? traditional(record.name) + " " + record.star + " 星" : "未選擇";
        trigger.setAttribute("aria-label","通用特性 " + trigger.textContent);
        clear.hidden = info.hidden = !record;
        tip.hidden = true;
        renderTraitDetails(tip,record,traditional,false);
    }
    async function select(id,star,session) {
        const token = ++revision;
        const stale = () => token !== revision || session !== getDialogSession(dialog);
        apply.disabled = true;
        let result;
        try {
            result = await resolveTrait({id,star});
        } catch {
            if (!stale()) status.textContent = "特性載入失敗，請重試。";
            return;
        }
        if (stale()) return;
        status.textContent = "";
        draft = result;
        if (second.hidden) {
            caption.textContent = "選擇星級（2/2）";
            filters.hidden = types.hidden = list.hidden = true;
            second.hidden = false;
            stars.replaceChildren();
            for (const level of result.stars) {
                const item = button(level+" 星",() => select(id,level,session),"secondary-button");
                item.dataset.traitStar = level;
                stars.append(item);
            }
            stars.querySelector('[data-trait-star="'+star+'"]').focus();
        }
        for (const item of stars.children)
            item.setAttribute("aria-pressed",String(Number(item.dataset.traitStar) === star));
        renderTraitDetails(details,result,traditional);
        apply.disabled = false;
    }
    function render() {
        if (!rows) return;
        status.textContent = "";
        list.replaceChildren();
        const key = simplified(search.value.trim());
        for (const row of rows) {
            if (filter && filter !== row.kind) continue;
            if (key && !simplified(row.name).includes(key) && !traditional(row.name).includes(search.value.trim()) && !String(row.id).includes(key)) continue;
            const active = current?.id === row.id;
            const allowed = availableStars(row);
            const option = button(traditional(row.name),() => {
                const session = getDialogSession(dialog);
                if (session) select(row.id,active ? current.star : allowed.includes(0) ? 0 : allowed[0],session);
            },"secondary-button");
            option.dataset.traitId = row.id;
            option.disabled = !allowed.length;
            option.setAttribute("aria-pressed",String(active));
            list.append(option);
        }
        if (!list.childElementCount) status.textContent = "找不到符合的特性。";
        list.scrollTop = 0;
    }
    for (const [kind,label] of [["","全部"],["standard","一般"],["chipOnly","特殊"]]) {
        const item = button(label,() => {
            filter = kind;
            for (const node of types.children) node.setAttribute("aria-pressed",String(node === item));
            render();
        },"secondary-button");
        types.append(item);
    }
    search.addEventListener("input",render);
    async function open() {
        stepOne();
        rows = null;
        search.value = "";
        list.replaceChildren();
        status.textContent = "載入中…";
        types.firstChild.click();
        openDialog(dialog);
        search.focus();
        const session = getDialogSession(dialog);
        try {
            const data = await loadTraits();
            if (session !== getDialogSession(dialog)) return;
            rows = data;
            render();
        } catch {
            if (session === getDialogSession(dialog)) status.textContent = "特性載入失敗，請關閉後重試。";
        }
    }
    restore(null);
    return {
        current:() => current,
        capture:() => current && ({id:current.id,star:current.star}),
        restore
    };
}
