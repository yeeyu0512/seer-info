import { enableDialogBackdropClose } from "./dialog-backdrop.js";
import { openDialog, closeDialog } from "./dialog-motion.js";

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

export function actions(...buttons) {
    const bar = element("div", "", "dialog-actions");
    bar.append(...buttons);
    return bar;
}

export function confirmActions(cancel, confirm) {
    confirm.classList.add("dialog-danger");
    const bar = actions(cancel, confirm);
    queueMicrotask(() => { if (bar.isConnected) cancel.focus(); });
    return bar;
}

export function showActionDialog(id, title, onDismiss) {
    let dialog = document.getElementById(id);
    if (!dialog) {
        dialog = element("dialog", "", "changelog-dialog action-dialog");
        dialog.id = id;
        dialog.setAttribute("aria-labelledby", id + "-title");
        document.body.append(dialog);
        enableDialogBackdropClose(dialog, onDismiss ? () => dialog.querySelector(".security-close")?.click() : closeDialog);
        dialog.onclose = () => { if (!dialog.open) dialog.replaceChildren(); };
    }
    dialog.innerHTML = '<div class="changelog-dialog-header"><h2></h2><button class="security-close" aria-label="關閉">×</button></div><div class="changelog-dialog-body"><fieldset></fieldset><p role="status"></p></div>';
    dialog.querySelector("h2").id = id + "-title";
    dialog.querySelector("h2").textContent = title;
    dialog.querySelector(".changelog-dialog-body").scrollTop = 0;
    const close = () => closeDialog(dialog);
    dialog.querySelector("button").onclick = onDismiss || close;
    const body = dialog.querySelector("fieldset"), status = dialog.querySelector("p");
    openDialog(dialog);
    dialog.querySelector("button").focus();
    return { body, close, status };
}
