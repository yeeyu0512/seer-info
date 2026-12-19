import { fetchSeerJson } from "../shared/http.js";

let request;
function loadGlossary() {
    request ??= fetchSeerJson("./data/glossary.json").then(data => data.entries).catch(() => {
        request = null;
        return [];
    });
    return request;
}

export function glossaryForPet(entries, petId, convert) {
    const terms = new Map();
    for (const entry of entries) {
        const specific = entry.pets.includes(Number(petId));
        if (entry.pets.length && !specific) continue;
        // Avoid turning common timing phrases and pronouns into links throughout a card.
        if (!specific && (entry.kind === 5 || (entry.kind === 4 && entry.name.length < 3))) continue;
        const name = convert(entry.name.trim());
        if (!name || (!specific && name.length < 2) || /待[補补]/.test(entry.desc)) continue;
        const previous = terms.get(name);
        if (previous?.specific && !specific) continue;
        if (!previous || specific !== previous.specific) terms.set(name, { specific, explanations: new Set() });
        terms.get(name).explanations.add(convert(entry.desc.trim()));
    }
    const names = [...terms.keys()].sort((a,b) => b.length - a.length);
    const pattern = names.length ? new RegExp(names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "gu") : null;
    return { terms, pattern };
}

function bindTerm(button, explanations) {
    let tip, timer, pinned = false;
    function dismiss() {
        clearTimeout(timer);
        tip?.hidePopover();
    }
    function delayDismiss() {
        if (!pinned) timer = setTimeout(dismiss, 180);
    }
    function open() {
        clearTimeout(timer);
        if (tip) return;
        const host = button.closest("#seer-pet-info-modal, #effect-lookup-section, .training-skill-dialog");
        if (!host) return;
        const popup = document.createElement("div");
        tip = popup;
        popup.popover = "auto";
        popup.className = "seer-glossary-popup";
        popup.id = "seer-glossary-definition";
        popup.setAttribute("role", "tooltip");
        const heading = document.createElement("strong");
        heading.textContent = button.textContent;
        popup.append(heading);
        for (const explanation of explanations) {
            const detail = document.createElement("p");
            detail.textContent = explanation;
            popup.append(detail);
        }
        const controller = new AbortController();
        const options = { signal: controller.signal, capture: true };
        const observer = new MutationObserver(() => {
            if (!button.isConnected || button.closest("details:not([open])") ||
                !button.getClientRects().length || host.classList.contains("is-closing")) dismiss();
        });
        observer.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class", "open"] });
        popup.addEventListener("beforetoggle", event => {
            if (event.newState !== "closed") return;
            observer.disconnect();
            controller.abort();
            button.removeAttribute("aria-describedby");
            button.setAttribute("aria-expanded", "false");
            pinned = false;
            tip = null;
            queueMicrotask(() => popup.remove());
        });
        popup.addEventListener("pointerenter", () => clearTimeout(timer));
        popup.addEventListener("pointerleave", delayDismiss);
        host.append(popup);
        popup.showPopover();
        button.setAttribute("aria-describedby", popup.id);
        button.setAttribute("aria-expanded", "true");
        const rect = button.getBoundingClientRect();
        const { width, height } = popup.getBoundingClientRect();
        const left = Math.max(12, Math.min(innerWidth - width - 12, rect.left + (rect.width - width) / 2));
        const top = rect.bottom + height + 20 < innerHeight ? rect.bottom + 8 : rect.top - height - 8;
        popup.style.left = left + "px";
        popup.style.top = Math.max(12, top) + "px";
        window.addEventListener("resize", dismiss, options);
        document.addEventListener("scroll", event => {
            if (!popup.contains(event.target) && Math.abs(button.getBoundingClientRect().top - rect.top) > 1) dismiss();
        }, options);
        document.addEventListener("keydown", event => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            event.stopPropagation();
            dismiss();
        }, options);
    }
    button.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") open(); });
    button.addEventListener("pointerleave", delayDismiss);
    button.addEventListener("focus", () => { if (button.matches(":focus-visible")) open(); });
    button.addEventListener("blur", dismiss);
    button.addEventListener("click", () => {
        if (pinned) return dismiss();
        open();
        pinned = true;
    });
}

export function createTermRenderer(petId, convert) {
    let dictionary;
    return (element, text) => {
        element.textContent = text;
        if (!element.ownerDocument || !text) return;
        dictionary ??= loadGlossary().then(entries => glossaryForPet(entries, petId, convert));
        dictionary.then(({ pattern, terms }) => {
            if (!pattern || !element.isConnected || element.textContent !== text) return;
            const parts = [];
            let start = 0;
            for (const match of text.matchAll(pattern)) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "seer-glossary-term";
                button.textContent = match[0];
                button.setAttribute("aria-expanded", "false");
                bindTerm(button, terms.get(match[0]).explanations);
                parts.push(text.slice(start, match.index), button);
                start = match.index + match[0].length;
            }
            if (parts.length) element.replaceChildren(...parts, text.slice(start));
        });
    };
}
