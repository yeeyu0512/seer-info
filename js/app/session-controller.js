// Account session and administrator-only navigation.
export function createSessionController({
    document = globalThis.document,
    getSession,
    isAdmin,
    logout,
    supabaseClient,
    onSignedIn,
    defer = callback => setTimeout(callback, 0)
}) {
    const adminTools = document.getElementById("admin-tools");
    const avatar = adminTools.querySelector("summary");
    const adminLink = document.getElementById("admin-link");
    const logoutButton = document.getElementById("logout-button");
    const staffLoginTrigger = document.getElementById("staff-login-trigger");
    let administrator = false;
    let revision = 0;

    function renderAccess(allowed, signedIn = false) {
        if (!signedIn || administrator !== allowed) adminTools.open = false;
        avatar.title = signedIn ? (allowed ? "管理員選單" : "會員選單") : "帳號登入";
        avatar.setAttribute("aria-label", avatar.title);
        if (signedIn) {
            avatar.removeAttribute("aria-haspopup");
            avatar.removeAttribute("aria-controls");
        } else {
            avatar.setAttribute("aria-haspopup", "dialog");
            avatar.setAttribute("aria-controls", "login-modal");
        }
        administrator = allowed;
        adminLink.hidden = !allowed;
        logoutButton.hidden = !signedIn;
        document.getElementById("account-role").textContent = allowed ? "管理員" : signedIn ? "一般會員" : "";
        if (staffLoginTrigger) staffLoginTrigger.hidden = signedIn;
    }

    async function checkSession() {
        const currentRevision = ++revision;
        let signedIn = false;
        try {
            signedIn = Boolean(await getSession());
            if (currentRevision !== revision) return;
            const allowed = signedIn && (await isAdmin()) === true;
            if (currentRevision === revision) renderAccess(allowed, signedIn);
        } catch {
            // Keep logout available when only the role lookup fails.
            if (currentRevision === revision) renderAccess(false, signedIn);
        }
        if (currentRevision === revision && signedIn) onSignedIn?.();
        return currentRevision === revision && signedIn;
    }

    logoutButton.addEventListener("click", async () => {
        try {
            const { error } = await logout();
            if (error) throw error;
        } catch {
            globalThis.alert("登出失敗，請檢查連線後重試。");
            return;
        }
        revision += 1;
        renderAccess(false);
        const modal = document.getElementById("login-modal");
        if (!modal.hidden) {
            modal.classList.add("is-closing");
            setTimeout(() => {
                if (!modal.classList.contains("is-closing")) return;
                modal.hidden = true;
                modal.classList.remove("is-closing");
            }, globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? 0 : 180);
        }
        document.getElementById("email").value = "";
        document.getElementById("password").value = "";
        document.getElementById("login-message").textContent = "";
        avatar.focus?.();
    });

    supabaseClient.auth.onAuthStateChange(event => {
        if (event === "SIGNED_OUT") {
            revision += 1;
            renderAccess(false);
        } else if (["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].includes(event)) {
            // Query auth/RPC after the Supabase callback releases its auth lock.
            const pending = ++revision;
            renderAccess(false, true);
            defer(() => {
                if (pending === revision) return checkSession();
            });
        }
    });

    return { checkSession, getIsAdministrator: () => administrator };
}
