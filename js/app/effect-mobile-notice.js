import { openDialog, closeDialog } from "../shared/dialog-motion.js";
import { enableDialogBackdropClose } from "../shared/dialog-backdrop.js";

const dialog = document.getElementById("skill-mobile-notice");
const phoneLayout = "(max-width: 760px) and (pointer: coarse), (max-width: 960px) and (max-height: 500px) and (pointer: coarse)";
if (dialog && matchMedia(phoneLayout).matches) {
    enableDialogBackdropClose(dialog);
    dialog.querySelector("button").addEventListener("click", () => closeDialog(dialog));
    openDialog(dialog);
}
