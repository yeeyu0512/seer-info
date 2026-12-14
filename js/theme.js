(() => {
    const key = 'seer-theme';
    const system = matchMedia('(prefers-color-scheme: dark)');
    let preference;
    let button;

    function applyTheme() {
        const dark = preference === 'dark' || (preference !== 'light' && system.matches);
        document.documentElement.dataset.theme = dark ? 'dark' : 'light';
        if (button) {
            button.setAttribute('aria-pressed', String(dark));
            button.title = dark ? '切換至明亮模式' : '切換至黑暗模式';
        }
    }

    function loadTheme() {
        try {
            preference = localStorage.getItem(key);
        } catch {
            // Keep the in-memory choice when storage is blocked.
        }
        applyTheme();
    }

    loadTheme();
    system.addEventListener('change', applyTheme);
    window.addEventListener('storage', event => {
        if (event.key === key || event.key === null) loadTheme();
    });
    window.addEventListener('pageshow', loadTheme);
    document.addEventListener('DOMContentLoaded', () => {
        button = document.getElementById('theme-toggle');
        applyTheme();
        button?.addEventListener('click', () => {
            preference = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
            applyTheme();
            try {
                localStorage.setItem(key, preference);
            } catch {
                // Switching still works on this page.
            }
        });
    });
})();
