export function createAuthView({ login, onAuthenticated, document = globalThis.document, window = globalThis.window }) {
    const loginModal = document.getElementById("login-modal");
    const emailInput = document.getElementById("email");
    const passwordInput = document.getElementById("password");
    const loginMessage = document.getElementById("login-message");
    const loginButton = document.getElementById("login-button");
    let modalPointerStartedOnBackdrop = false;
    let opener;

    function openLoginModal(focusReturn = document.activeElement) {
        opener = focusReturn;
        loginModal.classList.remove("is-closing");
        loginModal.hidden = false;
        emailInput.focus();
    }
    function closeLoginModal() {
        if (loginModal.hidden || loginModal.classList.contains("is-closing")) return;
        loginModal.classList.add("is-closing");
        loginMessage.textContent = "";
        window.setTimeout(() => {
            if (!loginModal.classList.contains("is-closing")) return;
            loginModal.hidden = true;
            loginModal.classList.remove("is-closing");
            if (!opener?.hidden) opener?.focus?.({ preventScroll: true });
        }, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180);
    }
    const avatar = document.getElementById("admin-tools").querySelector("summary");
    avatar.addEventListener("click", event => {
        if (avatar.getAttribute("aria-haspopup") !== "dialog") return;
        event.preventDefault();
        openLoginModal(avatar);
    });
    document.getElementById("staff-login-trigger")?.addEventListener("click", () => openLoginModal(avatar));
    loginModal.addEventListener("keydown", event => {
        if (event.key === "Escape") closeLoginModal();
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
            loginMessage.textContent = "請輸入 Email 和密碼";
            return;
        }
        loginButton.disabled = true;
        loginButton.textContent = "登入中…";
        loginMessage.textContent = "正在驗證帳號…";
        try {
            const { error } = await login(email, password);
            if (error) throw error;
            await onAuthenticated();
            closeLoginModal();
            passwordInput.value = "";
            loginMessage.textContent = "";
        } catch (error) {
            loginMessage.textContent = getChineseAuthError(error);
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
    return { openLoginModal, closeLoginModal };
}
