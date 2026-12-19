import { saveAuthNotice, consumeMemberReturn } from "../js/account/auth-notice.js";
import { toast } from "../js/shared/toast.js";
import { popupReporter } from "../js/account/oauth-popup.js";
import { oauthCallbackUrl } from "../js/account/oauth-origin.js";

import { consumeSecurityState } from "../js/account/security-state.js";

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
const task = consumeSecurityState();
if (task === null || !oauthCallbackUrl(location.origin)) {
    showStatus("failure", "登入失敗", "登入連結無效，請回首頁重新登入。");
} else if (task) {
    let outcome = "failure";
    const reason = query.get("error_code") || fragment.get("error_code");
    if (["identity_already_exists", "identity_already_linked", "email_exists"].includes(reason)) {
        outcome = "conflict";
    } else if (error === "access_denied") outcome = "cancelled";
    else if (!error && code && query.getAll("code").length === 1) {
        try {
            const { securityAuth, supabaseClient } = await import("../js/supabase.js");
            const { auth } = await securityAuth(null, task.verifier);
            const { data, error } = await auth.exchangeCodeForSession(code);
            if (error || !data.session) throw error;
            const user = data.session.user;
            const current = (await supabaseClient.auth.getSession()).data.session;
            if (user.id !== task.id || current?.user.id !== task.id ||
                !user.identities?.some(row => row.provider === task.provider &&
                    (task.action === "link" || row.identity_id === task.identity))) {
                outcome = "account_mismatch";
            } else {
                const applied = await supabaseClient.auth.setSession(data.session);
                if (!applied.error && applied.data.user?.id === task.id) outcome = "success";
            }
        } catch { /* Never expose provider errors or credentials. */ }
    }
    if (report) report(outcome);
    else {
        const { id, action, provider, identity, start } = task;
        sessionStorage.setItem("seer-security-result", JSON.stringify({ id, action, provider, identity, start, outcome }));
        location.replace("/");
    }
} else if (error === "access_denied") {
    const resume = !report && consumeMemberReturn();
    if (resume) {
        saveAuthNotice(undefined, resume);
        location.replace(resume.path);
    }
    showStatus("failure", "未完成登入", "已取消授權或未取得存取權。你仍可繼續瀏覽本站。");
} else if (error || !code || query.getAll("code").length !== 1) {
    showStatus("failure", "登入失敗", "登入連結無效，請回首頁重新登入。");
} else {
    try {
        const { supabaseClient } = await import("../js/supabase.js");
        const result = await supabaseClient.auth.exchangeCodeForSession(code);
        if (result.error || !result.data.session) throw new Error();
        showStatus("success", "登入成功", report ? "已完成登入，可以關閉此視窗。" : "正在返回網站…");
        if (report) report("success");
        else {
            const resume = consumeMemberReturn();
            saveAuthNotice(result.data.session.user.id, resume);
            location.replace(resume?.path || "/");
        }
    } catch {
        showStatus("failure", "登入失敗", "無法完成驗證，連結可能已過期。\n請使用原本的瀏覽器重新登入。");
    }
}
if (!report && document.querySelector("main").dataset.state === "failure") {
    toast(status.querySelector("h1").textContent, "error");
}
if (report && document.querySelector("main").dataset.state === "failure") {
    report(error === "access_denied" ? "cancelled" : "failure");
}
