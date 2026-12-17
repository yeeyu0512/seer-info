export function createArtworkProgress(status, active = () => true) {
    const label = status.querySelector("span") || status.appendChild(document.createElement("span"));
    const percent = status.querySelector(".seer-art-percent") || status.appendChild(document.createElement("b"));
    const progress = status.querySelector("progress") || status.appendChild(document.createElement("progress"));
    status.classList.add("seer-art-status");
    status.setAttribute("role", "status");
    percent.className = "seer-art-percent";
    percent.setAttribute("aria-hidden", "true");
    progress.setAttribute("aria-label", "立繪載入預估進度");
    progress.max = 100;
    let timer;

    function stop() {
        clearInterval(timer);
        status.removeAttribute("data-art-progress-pending");
    }

    function hide() {
        stop();
        status.hidden = true;
    }

    function unavailable(message = "立繪暫時無法顯示") {
        stop();
        label.textContent = message;
        percent.hidden = progress.hidden = true;
        status.hidden = false;
    }

    function start() {
        stop();
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        label.textContent = "立繪載入中";
        status.setAttribute("data-art-progress-pending", "");
        status.hidden = progress.hidden = false;
        percent.hidden = reduced;
        if (reduced) progress.removeAttribute("value");
        const started = performance.now();
        function update() {
            if (!status.isConnected || !active()) {
                hide();
                return;
            }
            if (reduced) return;
            // The CDN does not provide byte progress. Retain the existing visual estimate.
            const elapsed = performance.now() - started;
            const estimate = Math.min(95, Math.floor(100 * elapsed / (elapsed + 1500)));
            progress.value = estimate;
            percent.textContent = estimate + "%";
            if (estimate === 95) clearInterval(timer);
        }
        update();
        if (!status.hidden) timer = setInterval(update, 250);
    }

    hide();
    return { start, hide, unavailable };
}
