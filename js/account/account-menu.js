export function renderAccountMenu(document, allowed, signedIn, { inAdmin = false } = {}) {
    const avatar = document.getElementById("admin-tools").querySelector("summary");
    const staffLoginTrigger = document.getElementById("staff-login-trigger");
    for (const id of ["favorites-link","builds-link"]) {
        const entry = document.getElementById(id);
        if (entry) entry.hidden = !signedIn;
    }
    avatar.title = signedIn ? (allowed ? "管理員選單" : "會員選單") : "帳號登入";
    avatar.setAttribute("aria-label", avatar.title);
    if (signedIn) {
        avatar.removeAttribute("aria-haspopup");
        avatar.removeAttribute("aria-controls");
    } else {
        avatar.setAttribute("aria-haspopup", "dialog");
        avatar.setAttribute("aria-controls", "login-modal");
    }
    document.getElementById("admin-link").hidden = inAdmin || !allowed;
    document.getElementById("logout-button").hidden = !signedIn;
    document.getElementById("account-role").textContent = allowed ? "管理員" : signedIn ? "一般會員" : "";
    if (staffLoginTrigger) staffLoginTrigger.hidden = signedIn;
}
