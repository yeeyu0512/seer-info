import { initSiteAuthor } from "../account/site-author.js";

export function initAbout(root = document.getElementById('about-section')) {
    if (!root) return;
    initSiteAuthor(root.querySelector(".house-author img"));
    const list = root.querySelector('[role="tablist"]');
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    const mobile = matchMedia('(max-width: 840px)');
    function orient() {
        list.setAttribute('aria-orientation', mobile.matches ? 'horizontal' : 'vertical');
    }
    orient();
    mobile.addEventListener('change', orient);

    function selectTab(selected) {
        for (const tab of tabs) {
            const active = tab === selected;
            tab.setAttribute('aria-selected', String(active));
            tab.tabIndex = active ? 0 : -1;
            document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
        }
    }
    for (const [index, tab] of tabs.entries()) {
        tab.addEventListener('click', () => selectTab(tab));
        tab.addEventListener('keydown', event => {
            const [prev, next] = mobile.matches ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
            const target = { [prev]: index - 1, [next]: index + 1, Home: 0, End: tabs.length - 1 }[event.key];
            if (target === undefined) return;
            event.preventDefault();
            const selected = tabs[(target + tabs.length) % tabs.length];
            selectTab(selected);
            selected.focus();
        });
    }
    const fromHash = tabs.find(tab => tab.getAttribute('aria-controls') === location.hash.slice(1));
    if (fromHash) selectTab(fromHash);

    const copyStatus = root.querySelector('.about-copy-status');
    root.querySelectorAll('[data-copy-contact]').forEach(button => {
        button.addEventListener('click', async () => {
            try {
                await navigator.clipboard.writeText(button.dataset.copyContact);
                copyStatus.textContent = 'Discord 帳號已複製。';
            } catch {
                copyStatus.textContent = '無法自動複製，請手動複製 @zerof0512。';
            }
        });
    });
}
