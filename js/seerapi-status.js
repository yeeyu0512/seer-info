import { checkSeerApi } from "./shared/seerapi-health.js";
import { openDialog, closeDialog, getDialogSession } from "./shared/dialog-motion.js";
import { enableDialogBackdropClose } from "./shared/dialog-backdrop.js";

async function initSeerApiStatus() {
    if (await checkSeerApi({ retryDelays: [1500, 3000] })) return;
    const dialog = document.createElement("dialog");
    dialog.id = "seerapi-status-dialog";
    dialog.setAttribute("aria-labelledby", "seerapi-status-title");
    dialog.setAttribute("aria-describedby", "seerapi-status-description");
    dialog.innerHTML = `
        <button type="button" id="seerapi-status-dismiss" aria-label="關閉服務提示">×</button>
        <p class="seerapi-status-label">第三方服務狀態</p>
        <h2 id="seerapi-status-title">SeerAPI 目前連線異常</h2>
        <p id="seerapi-status-description">本站使用的第三方資料服務 SeerAPI 目前無法正常連線，圖鑑、搜尋、模擬培養與票選等依賴此服務的功能可能無法正常使用。</p>
        <p class="seerapi-status-note">請稍後再試；你仍可關閉提示，瀏覽其他內容。服務異常或目前的網路環境都可能造成此情況。</p>
        <p id="seerapi-status-result" role="status" aria-live="polite"></p>
        <div class="seerapi-status-actions">
            <button type="button" id="seerapi-status-retry">重新檢查</button>
            <button type="button" id="seerapi-status-close" autofocus>關閉提示</button>
        </div>`;
    document.body.append(dialog);
    const retry = dialog.querySelector("#seerapi-status-retry");
    const result = dialog.querySelector("#seerapi-status-result");
    dialog.querySelector("#seerapi-status-close").addEventListener("click", () => closeDialog(dialog));
    dialog.querySelector("#seerapi-status-dismiss").addEventListener("click", () => closeDialog(dialog));
    enableDialogBackdropClose(dialog);
    retry.addEventListener("click", async () => {
        const session = getDialogSession(dialog);
        retry.disabled = true;
        result.textContent = "正在檢查連線…";
        const healthy = await checkSeerApi();
        if (session !== getDialogSession(dialog)) return;
        retry.disabled = false;
        result.textContent = healthy
            ? "連線檢查已通過，請關閉提示後重新執行原本的查詢。"
            : "目前仍無法正常連線，請稍後再試。";
        if (healthy) {
            retry.hidden = true;
            dialog.querySelector("#seerapi-status-title").textContent = "SeerAPI 連線已恢復";
            dialog.querySelector("#seerapi-status-description").textContent = "第三方資料服務已可正常回應本次檢查。";
            dialog.querySelector(".seerapi-status-note").hidden = true;
        }
    });
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    openDialog(dialog);
}

// Independent of main.js and its external imports, including direct feature links.
// Snapshot-backed pages report errors on demand.
if (!["training","builds","plaza","suit"].includes(document.body?.dataset.page)) void initSeerApiStatus();
