import { oauthCallbackUrl } from "./oauth-origin.js";

const marker = "seer-oauth-popup";
const channelName = id => "seer-login:" + id;
const outcomes = ["success", "cancelled", "failure", "conflict", "account_mismatch"];

export function prefersPopup(win) {
    return !win.matchMedia("(max-width: 760px), (pointer: coarse)").matches &&
        !win.navigator.userAgentData?.mobile;
}

// Open before the first await. Only the child tab stores the correlation ID.
export function openOAuthPopup(win) {
    if (!oauthCallbackUrl(win.location.origin) || !win.BroadcastChannel) return null;
    let child, channel;
    try {
        const width = Math.min(500, win.screen.availWidth);
        const height = Math.min(700, win.screen.availHeight);
        const left = Math.round(win.screenX + (win.outerWidth - width) / 2);
        const top = Math.max(win.screen.availTop ?? 0, Math.round(win.screenY + (win.outerHeight - height) / 2));
        child = win.open("about:blank", "_blank",
            `popup=yes,width=${width},height=${height},left=${left},top=${top}`);
        if (!child || child.closed) return null;
        child.opener = null;
        const id = win.crypto.randomUUID();
        child.sessionStorage.setItem(marker, id);
        child.document.title = "正在準備登入｜賽爾號資訊站";
        channel = new win.BroadcastChannel(channelName(id));
        let finish;
        const result = new Promise(resolve => { finish = resolve; });
        let closed = false;
        function settle(outcome) {
            if (closed) return;
            closed = true;
            win.clearInterval(poll);
            win.clearTimeout(timeout);
            channel.close();
            if (!child.closed) child.close();
            finish(outcome);
        }
        channel.onmessage = event => {
            if (event.origin === win.location.origin && outcomes.includes(event.data)) settle(event.data);
        };
        // Some providers isolate the window. Supabase session events still reach
        // the original page even if the browser detaches this window handle.
        const poll = win.setInterval(() => {
            if (child.closed) settle("closed");
        }, 500);
        const timeout = win.setTimeout(() => settle("timeout"), 10 * 60 * 1000);
        return {
            result,
            navigate(url, security) {
                if (security && !closed && !child.closed) child.sessionStorage.setItem("seer-security", JSON.stringify(security));
                if (!closed && !child.closed) child.location.replace(url);
            },
            cancel: () => settle("closed")
        };
    } catch {
        channel?.close();
        child?.close();
        return null;
    }
}

export function popupReporter(win) {
    try {
        const id = win.sessionStorage.getItem(marker);
        win.sessionStorage.removeItem(marker);
        if (!oauthCallbackUrl(win.location.origin) || !/^[a-f0-9-]{36}$/.test(id)) return null;
        const channel = new win.BroadcastChannel(channelName(id));
        return outcome => {
            channel.postMessage(outcome);
            channel.close();
            win.close();
        };
    } catch {
        return null;
    }
}
