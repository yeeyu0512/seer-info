import { popupReporter } from "../js/account/oauth-popup.js";
import { oauthCallbackUrl } from "../js/account/oauth-origin.js";

const query = new URLSearchParams(location.search);
const fragment = new URLSearchParams(location.hash.slice(1));
history.replaceState(null, "", location.pathname);

const report = popupReporter(window);
const status = document.querySelector('[role="status"]');
function showStatus(state, title, message) {
    document.querySelector("main").dataset.state = state;
    status.querySelector("h1").textContent = title;
    status.querySelector("p").textContent = message;
    document.querySelector("main a").hidden = state !== "failure";
}

if (report) status.querySelector("p").textContent = "驗證完成後，這個視窗會自動關閉。";
const error = query.get("error") || fragment.get("error");
const code = query.get("code");
if (error === "access_denied") {
    showStatus("failure", "未完成登入", "已取消授權或未取得存取權。你仍可繼續瀏覽本站。");
} else if (error || !code || query.getAll("code").length !== 1 || !oauthCallbackUrl(location.origin)) {
    showStatus("failure", "登入失敗", "登入連結無效，請回首頁重新登入。");
} else {
    try {
        const { supabaseClient } = await import("../js/supabase.js");
        const result = await supabaseClient.auth.exchangeCodeForSession(code);
        if (result.error || !result.data.session) throw new Error();
        showStatus("success", "登入成功", report ? "已完成登入，可以關閉此視窗。" : "正在返回首頁…");
        if (report) report("success");
        else location.replace("/");
    } catch {
        showStatus("failure", "登入失敗", "無法完成驗證，連結可能已過期。\n請使用原本的瀏覽器重新登入。");
    }
}
if (report && document.querySelector("main").dataset.state === "failure") {
    report(error === "access_denied" ? "cancelled" : "failure");
}
