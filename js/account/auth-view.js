import { openDialog, closeDialog } from "../shared/dialog-motion.js";
import { registerMemberLogin } from "./member-access.js";
import { welcome, prepareMemberReturn } from "./auth-notice.js";
import { toast } from "../shared/toast.js";
import { openOAuthPopup, prefersPopup } from "./oauth-popup.js";
import { oauthCallbackUrl } from "./oauth-origin.js";

export function createAuthView({ startOAuth, login, onAuthenticated, document = globalThis.document, window = globalThis.window }) {
    const loginModal = document.getElementById("login-modal");
    const emailInput = document.getElementById("email");
    const passwordInput = document.getElementById("password");
    const loginMessage = document.getElementById("login-message");
    const loginButton = document.getElementById("login-button");
    let modalPointerStartedOnBackdrop = false;
    let opener;
    const providers = loginModal.querySelectorAll?.("[data-provider]") ?? [];
    const tabs = [...(loginModal.querySelectorAll?.('[role="tab"]') ?? [])];
    const redirect = loginModal.querySelector?.("#login-redirect");
    let popup, retryProvider;
    let busy = false;
    function showMessage(text, pending = false) {
        busy = pending;
        loginMessage.classList.remove("is-notice");
        if (redirect) redirect.hidden = true;
        loginMessage.classList[pending ? "add" : "remove"]("is-pending");
        loginMessage.textContent = text;
        for (const tab of tabs) tab.setAttribute("aria-disabled", String(pending));
    }
    function selectTab(selected) {
        if (busy) return;
        for (const tab of tabs) {
            const active = tab === selected;
            tab.tabIndex = active ? 0 : -1;
            tab.setAttribute("aria-selected", String(active));
            document.getElementById(tab.getAttribute("aria-controls")).hidden = !active;
        }
        passwordInput.value = "";
        showMessage("");
    }
    tabs.forEach((tab, index) => {
        tab.addEventListener("click", () => {
            if (tab.tabIndex !== 0) selectTab(tab);
        });
        tab.addEventListener("keydown", event => {
            if (busy) return;
            const next = { ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length,
                Home: 0, End: tabs.length - 1 }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            if (next !== index) selectTab(tabs[next]);
            tabs[next].focus();
        });
    });
    passwordInput.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.isComposing && !busy) loginButton.click();
    });
    function resetOAuth() {
        popup?.cancel();
        popup = null;
        providers.forEach(item => { item.disabled = false; });
        showMessage("");
    }
    function finishOAuth() {
        if (!retryProvider || popup) return;
        retryProvider = null;
        resetOAuth();
        closeLoginModal();
    }
    function offerRedirect(text, notice = text) {
        toast(notice, "error");
        showMessage(text);
        loginMessage.classList.add("is-notice");
        redirect.hidden = false;
    }
    async function authorize(provider, forceRedirect = false) {
        if (busy) return;
        if (!oauthCallbackUrl(window.location.origin)) {
            showMessage("請從正式站或本機 Live Server（連接埠 5500）登入。");
            toast(loginMessage.textContent, "warning");
            return;
        }
        retryProvider = provider;
        const desktop = !forceRedirect && prefersPopup(window);
        const attempt = desktop ? openOAuthPopup(window) : null;
        if (desktop && !attempt) {
            offerRedirect("無法開啟登入視窗。請允許彈出式視窗，或改用此頁登入。");
            return;
        }
        popup = attempt;
        showMessage(desktop ? "請在新視窗完成登入…" : "正在前往授權頁面…", true);
        providers.forEach(item => { item.disabled = true; });
        try {
            if (!desktop) prepareMemberReturn(memberPrompt ? opener : null);
            const url = await startOAuth(provider, desktop);
            if (!attempt || popup !== attempt) return;
            attempt.navigate(url);
            const outcome = await attempt.result;
            if (popup !== attempt) return;
            if (outcome === "success" || outcome === "closed") {
                // Only a session read by the parent can complete login.
                let signedIn = await onAuthenticated();
                // A simultaneous auth event may supersede the parent's first check.
                if (!signedIn && popup === attempt && outcome === "success") signedIn = await onAuthenticated();
                if (popup !== attempt) return;
                if (signedIn) {
                    if (outcome === "success") welcome();
                    popup = null;
                    finishOAuth();
                    return;
                }
            }
            resetOAuth();
            if (outcome === "cancelled") {
                showMessage("已取消授權，可以重新選擇登入方式。");
                loginMessage.classList.add("is-notice");
            } else if (outcome === "closed") {
                offerRedirect("登入視窗已關閉或中斷連線。若尚未登入，請重試。", "登入視窗已關閉或中斷連線。");
            } else {
                offerRedirect(outcome === "timeout" ? "登入逾時，請重新登入。" : "登入未完成，請重試或改用此頁登入。");
            }
        } catch {
            if (popup !== attempt) return;
            resetOAuth();
            if (desktop) offerRedirect("無法完成彈窗登入，請重試或改用此頁登入。");
            else {
                showMessage("無法開始登入，請稍後重試。");
                toast(loginMessage.textContent, "error");
            }
        }
    }
    for (const button of providers) {
        button.addEventListener("click", () => authorize(button.dataset.provider));
    }
    redirect?.addEventListener("click", () => authorize(retryProvider, true));
    window.addEventListener?.("pagehide", () => {
        if (popup) resetOAuth();
    });

    // Back navigation can restore the page as it was just before OAuth redirected.
    window.addEventListener?.("pageshow", event => {
        if (event.persisted && providers[0]?.disabled) {
            providers.forEach(item => { item.disabled = false; });
            showMessage("");
        }
    });

    let memberPrompt = false;
    function openLoginModal(focusReturn = document.activeElement, gated = false) {
        if (loginModal.open && !loginModal.classList.contains("is-closing")) return false;
        memberPrompt = gated;
        opener = focusReturn;
        loginModal.hidden = false;
        if (tabs.length) selectTab(tabs[0]);
        openDialog(loginModal);
        (tabs.find(tab => tab.tabIndex === 0) ?? providers[0] ?? emailInput).focus({ preventScroll: true });
        return true;
    }
    registerMemberLogin(openLoginModal);
    function closeLoginModal() {
        if (!loginModal.open || loginModal.classList.contains("is-closing")) return;
        if (popup) resetOAuth();
        retryProvider = null;
        memberPrompt = false;
        passwordInput.value = "";
        loginMessage.textContent = "";
        closeDialog(loginModal);
    }
    loginModal.addEventListener("cancel", event => {
        event.preventDefault();
        closeLoginModal();
    });
    loginModal.addEventListener("close", () => {
        if (loginModal.open) return;
        loginModal.hidden = true;
        const target = opener?.isConnected === false ? avatar : opener;
        if (!target?.hidden) target?.focus?.({ preventScroll: true });
        opener = null;
    });
    const avatar = document.getElementById("admin-tools").querySelector("summary");
    avatar.addEventListener("click", event => {
        if (avatar.getAttribute("aria-haspopup") !== "dialog") return;
        event.preventDefault();
        openLoginModal(avatar);
    });
    document.getElementById("staff-login-trigger")?.addEventListener("click", () => openLoginModal(avatar));
    loginModal.addEventListener("keydown", event => {
        if (event.key === "Tab") {
            const last = loginModal.querySelector(".account-policy a");
            const first = document.getElementById("login-close");
            if (event.target === (event.shiftKey ? first : last)) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
            }
        }
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            closeLoginModal();
        }
    });
    document.getElementById("login-close").addEventListener("click", closeLoginModal);
    loginModal.addEventListener("pointerdown", event => { modalPointerStartedOnBackdrop = event.target === loginModal; });
    loginModal.addEventListener("click", event => {
        if (modalPointerStartedOnBackdrop && event.target === loginModal) closeLoginModal();
        modalPointerStartedOnBackdrop = false;
    });
    loginButton.addEventListener("click", async () => {
        const email = emailInput.value.trim();
        const password = passwordInput.value;
        if (!email || !password) {
            showMessage("請輸入 Email 和密碼");
            return;
        }
        loginButton.disabled = true;
        loginButton.textContent = "登入中…";
        showMessage("正在驗證帳號…", true);
        try {
            const { data, error } = await login(email, password);
            if (error || !data?.session) throw error;
            await onAuthenticated();
            welcome();
            closeLoginModal();
            passwordInput.value = "";
            showMessage("");
        } catch (error) {
            showMessage(getChineseAuthError(error));
            toast(loginMessage.textContent, "error");
        } finally {
            loginButton.disabled = false;
            loginButton.textContent = "登入";
        }
    });
    function getChineseAuthError(error) {
        const message = String(error?.message || "").toLowerCase();
        const code = String(error?.code || "").toLowerCase();

        if (/invalid login credentials|invalid credentials/.test(message)) {
            return "Email 或密碼錯誤，請重新輸入。";
        }
        if (/email not confirmed|email_not_confirmed/.test(message) || code === "email_not_confirmed") {
            return "Email 尚未完成驗證，請先到信箱點擊驗證連結。";
        }
        if (/rate limit|over_email_send_rate_limit|over_request_rate_limit/.test(message) || /rate_limit/.test(code)) {
            return "嘗試次數過於頻繁，請稍後再試。";
        }
        if (/invalid.*email|email.*invalid/.test(message)) {
            return "Email 格式不正確，請重新輸入。";
        }
        if (/network|fetch/.test(message)) {
            return "網路連線異常，請確認網路後再試。";
        }

        return "登入失敗，請稍後再試。";
    }
    return { openLoginModal, closeLoginModal, finishOAuth };
}
