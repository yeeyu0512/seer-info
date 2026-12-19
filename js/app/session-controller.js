import { takeAuthNotice, welcome, signedOut } from "../account/auth-notice.js";
import { setMemberAccess } from "../account/member-access.js";
import { toast } from "../shared/toast.js";
// Account session and administrator-only navigation.
import { favorites } from "../account/favorites.js";
import { createAccountSecurity } from "../account/account-security.js";
import { createMemberProfile } from "../account/member-profile.js";
export function createSessionController({
    document = globalThis.document,
    getSession,
    isAdmin,
    logout,
    supabaseClient,
    onSignedIn,
    onResume,
    closeLogin,
    defer = callback => setTimeout(callback, 0)
}) {
    const adminTools = document.getElementById("admin-tools");
    const avatar = adminTools.querySelector("summary");
    const profile = createMemberProfile(document, supabaseClient, adminTools, avatar);
    const security = createAccountSecurity(document, supabaseClient, adminTools, avatar, profile);
    const adminLink = document.getElementById("admin-link");
    const logoutButton = document.getElementById("logout-button");
    const staffLoginTrigger = document.getElementById("staff-login-trigger");
    let administrator = false;
    let revision = 0;
    let notice = takeAuthNotice();

    function renderAccess(allowed, signedIn = false) {
        setMemberAccess(signedIn);
        const entry = document.getElementById("favorites-link");
        if (entry) entry.hidden = !signedIn;
        if (!signedIn) { favorites.connect(supabaseClient); profile?.reset(); security?.connect(); }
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
        let signedIn = false, userId;
        try {
            const session = await getSession();
            signedIn = Boolean(session);
            userId = session?.user?.id;
            if (currentRevision !== revision) return;
            setMemberAccess(signedIn);
            void favorites.connect(supabaseClient, session?.user?.id);
            profile?.connect(session?.user);
            security?.connect(session?.user?.id);
            const allowed = signedIn && (await isAdmin()) === true;
            if (currentRevision === revision) renderAccess(allowed, signedIn);
        } catch {
            // Keep logout available when only the role lookup fails.
            if (currentRevision === revision) renderAccess(false, signedIn);
        }
        if (currentRevision === revision) {
            const login = notice?.id && notice.id === userId;
            const resume = login || notice?.id === undefined ? notice?.resume : null;
            if (login) welcome();
            if (notice?.id === null && !signedIn) signedOut();
            notice = undefined;
            if (signedIn) onSignedIn?.();
            if (resume) onResume?.(resume);
        }
        return currentRevision === revision && signedIn;
    }

    logoutButton.addEventListener("click", async () => {
        try {
            const { error } = await logout();
            if (error) throw error;
        } catch {
            toast("登出失敗，請檢查連線後重試。", "error");
            return;
        }
        signedOut();
        revision += 1;
        renderAccess(false);
        closeLogin?.();
        document.getElementById("email").value = "";
        document.getElementById("password").value = "";
        document.getElementById("login-message").textContent = "";
        avatar.focus?.();
    });

    supabaseClient.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT") {
            notice = undefined;
            revision += 1;
            renderAccess(false);
        } else if (["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].includes(event)) {
            // Query auth/RPC after the Supabase callback releases its auth lock.
            const pending = ++revision;
            profile?.invalidate(session?.user?.id);
            security?.connect(session?.user?.id);
            if (favorites.state.user !== session?.user?.id) favorites.connect(supabaseClient);
            renderAccess(false, true);
            defer(() => {
                if (pending === revision) return checkSession();
            });
        }
    });

    return { checkSession, getIsAdministrator: () => administrator };
}
