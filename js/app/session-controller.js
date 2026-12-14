// Staff session and administrator-only navigation.
export function createSessionController({
    document = globalThis.document,
    getSession,
    isAdmin,
    logout,
    supabaseClient,
    activateTab,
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
        avatar.title = signedIn ? "站務選單" : "站務登入";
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
        logoutButton.hidden = !allowed;
        if (staffLoginTrigger) staffLoginTrigger.hidden = allowed;
    }

    async function checkSession() {
        const currentRevision = ++revision;
        try {
            const session = await getSession();
            const allowed = session ? (await isAdmin()) === true : false;
            if (currentRevision === revision) renderAccess(allowed, Boolean(session));
        } catch (error) {
            if (currentRevision === revision) renderAccess(false);
            console.error("Staff session error:", error);
        }
    }

    logoutButton.addEventListener("click", async () => {
        const { error } = await logout();
        if (error) {
            console.error("Logout error:", error);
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
        activateTab("home-section");
    });

    supabaseClient.auth.onAuthStateChange(event => {
        if (event === "SIGNED_OUT") {
            revision += 1;
            renderAccess(false);
        } else if (["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].includes(event)) {
            // Query auth/RPC after the Supabase callback releases its auth lock.
            defer(() => { void checkSession(); });
        }
    });

    return { checkSession, getIsAdministrator: () => administrator };
}
