export function initHeader() {
    const navMenus = ["admin-tools", "encyclopedia-nav", "tools-nav"].map(id => document.getElementById(id));
    navMenus.forEach(menu => {
        menu.addEventListener("click", (event) => {
            if (event.target.closest(".admin-nav-menu a, .admin-nav-menu button")) {
                menu.open = false;
                if (menu.id !== "admin-tools") menu.querySelector("summary").focus({ preventScroll: true });
            }
        });
    });
    document.addEventListener("click", (event) => {
        navMenus.forEach(menu => {
            if (!menu.contains(event.target)) menu.open = false;
        });
    });
    document.addEventListener("keydown", (event) => {
        const openMenus = navMenus.filter(menu => menu.open);
        if (event.key === "Escape" && openMenus.length) {
            const focusedMenu = openMenus.find(menu => menu.contains(event.target)) ?? openMenus[0];
            openMenus.forEach(menu => { menu.open = false; });
            focusedMenu.querySelector("summary").focus();
        }
    });
}
