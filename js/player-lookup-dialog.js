import { openDialog, closeDialog } from "./shared/dialog-motion.js";
import { enableDialogBackdropClose } from './shared/dialog-backdrop.js';
import { loadChineseConverters } from './shared/chinese.js';

const dialog = document.getElementById('player-lookup-dialog');
let lastTrigger;
document.querySelectorAll('[data-open-player-lookup]').forEach(trigger => trigger.addEventListener('click', () => {
    lastTrigger = trigger;
    openDialog(dialog);
    Promise.all([import('./player-lookup.js'), loadChineseConverters()]).then(([module, converters]) => {
        module.configurePlayerNameConverters(converters);
        if (dialog.open) dialog.dispatchEvent(new Event('player-lookup-open'));
    });
}));
document.getElementById('close-player-lookup').addEventListener('click', () => closeDialog(dialog));
enableDialogBackdropClose(dialog);
dialog.addEventListener('close', () => {
    const menu = lastTrigger?.closest('details');
    const target = menu && !menu.open ? menu.querySelector('summary') : lastTrigger;
    target?.focus({ preventScroll: true });
});

const explanation = document.getElementById('lookup-explanation');
document.getElementById('open-lookup-explanation').addEventListener('click', () => openDialog(explanation));
document.getElementById('close-lookup-explanation').addEventListener('click', () => closeDialog(explanation));
