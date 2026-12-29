import { toast } from "../shared/toast.js";
import { openDialog, closeDialog, getDialogSession } from "../shared/dialog-motion.js";
import { enableDialogBackdropClose } from "../shared/dialog-backdrop.js";
import { oauthCallbackUrl } from "./oauth-origin.js";
import { openOAuthPopup, prefersPopup } from "./oauth-popup.js";

import { consumeSecurityState } from "./security-state.js";

const names = { google: "Google", discord: "Discord" };
const messages = {
    admin_protected: "管理員無法自行刪除帳號。",
    reauth_required: "驗證已過期，請重新登入驗證。",
    invalid_session: "登入已失效，請重新登入。",
    account_mismatch: "帳號不符，請使用原本綁定的帳號。",
    signout_failed: "無法結束登入，請稍後重新驗證並重試。",
    delete_failed: "刪除失敗，請重新登入確認或聯絡站長。",
    cancelled: "已取消授權。",
    closed: "已關閉授權視窗。若無法完成，請改用本頁驗證。",
    timeout: "授權逾時，請重新操作。",
    conflict: "這個身分已綁定其他會員，請改用其他帳號。",
    failure: "無法完成操作，請檢查連線後重試。"
};
function value({ data, error }) {
    if (error) throw error;
    return data;
}

export function createAccountSecurity(doc, client, menu, avatar, profile) {
    const trigger = doc.getElementById("security-settings");
    if (!trigger || !profile) return;
    const dialog = doc.createElement("dialog");
    dialog.id = "account-security";
    dialog.className = "changelog-dialog";
    dialog.setAttribute("aria-labelledby", "security-title");
    dialog.innerHTML = `
        <div class="changelog-dialog-header">
            <h2 id="security-title">帳號安全</h2>
            <button class="security-close" aria-label="關閉帳號安全">×</button>
        </div>
        <div class="changelog-dialog-body">
            <p role="status" tabindex="-1"></p>
            <fieldset></fieldset>
        </div>`;
    dialog.querySelector("h2").prepend(trigger.querySelector("svg").cloneNode(true));
    doc.body.append(dialog);
    enableDialogBackdropClose(dialog);
    const panel = dialog.querySelector("fieldset");
    const status = dialog.querySelector("p");
    let member, popup, timer;
    dialog.querySelector("button").onclick = () => closeDialog(dialog);
    function clear() {
        clearTimeout(timer);
        popup?.cancel();
        popup = null;
        panel.replaceChildren();
        status.textContent = "";
    }
    dialog.onclose = () => { if (!dialog.open) clear(); };
    trigger.onclick = () => open();
    profile.requestAvatarSync = () => open(null, true);
    window.addEventListener("pageshow", event => {
        if (event.persisted && dialog.open) {
            sessionStorage.removeItem("seer-security");
            open();
        }
    });

    function connect(id) {
        if (id === member) return;
        member = id;
        trigger.hidden = !id;
        clear();
        closeDialog(dialog);
        const result = consumeSecurityState(true);
        if (id && result?.id === id) open(result);
    }

    function open(result, syncAvatar = false) {
        clear();
        menu.open = false;
        avatar.focus();
        openDialog(dialog);
        const token = getDialogSession(dialog);
        const id = member;
        const active = () => id === member && token === getDialogSession(dialog);
        const check = () => { if (!active()) throw new Error(); };
        const session = async () => {
            const { session } = value(await client.auth.getSession());
            check();
            if (session?.user.id !== id) throw "account_mismatch";
            return session;
        };
        let rows, regular;
        const find = provider => rows.find(row => row.provider === provider);
        const other = provider => Object.keys(names).some(key => key !== provider && find(key));
        function show(text = "") {
            check();
            clearTimeout(timer);
            panel.replaceChildren();
            status.textContent = text;
            if (text) status.focus();
        }
        function add(parent, tag, label, action) {
            const node = doc.createElement(tag);
            node.textContent = label;
            if (action) node.onclick = () => run(action);
            parent.append(node);
            return node;
        }
        async function run(action) {
            if (!active() || panel.disabled) return;
            panel.disabled = true;
            clearTimeout(timer);
            status.textContent = "處理中…";
            try {
                await action();
            } catch (error) {
                if (!active()) return;
                popup?.cancel();
                popup = null;
                const code = error?.code === "identity_already_exists" ? "conflict" : error;
                show(messages[code] || messages.failure);
                toast(status.textContent, code === "cancelled" ? "info" : "error");
                add(panel, "button", "返回帳號安全", () => refresh());
            } finally {
                if (active()) panel.disabled = false;
            }
        }
        async function identities() {
            const { identities } = value(await client.auth.getUserIdentities());
            const current = await session();
            if (identities.some(row => row.user_id && row.user_id !== id)) throw "account_mismatch";
            rows = identities;
            profile.connect({ ...current.user, identities });
            return current;
        }
        async function verifyRole() {
            const allowed = value(await client.rpc("is_admin")) === false;
            await session();
            return allowed;
        }
        async function refresh(text) {
            await identities();
            regular = await verifyRole();
            render(text);
        }
        function heading(title, detail, step, parent = panel) {
            const line = add(parent, "div", "");
            line.className = "security-heading";
            add(line, "h3", title);
            if (step) add(line, "span", "步驟 " + step + " / 2");
            add(parent, "p", detail);
        }
        function actions() {
            const bar = add(panel, "div", "");
            bar.className = "security-actions";
            add(bar, "button", "取消", () => render());
            return bar;
        }
        function providerRow(parent, provider, name, state) {
            const row = add(parent, "div", "");
            row.className = "security-row";
            const icon = add(row, "span", "");
            const logo = doc.querySelector(`[data-provider="${provider}"] svg`);
            if (logo) icon.append(logo.cloneNode(true));
            const label = add(row, "strong", name);
            if (state) add(label, "small", state);
            return row;
        }
        function render(text) {
            show(text);
            const methods = add(panel, "section", "");
            methods.setAttribute("aria-label", "登入方式");
            heading("登入方式", "請至少保留一種登入方式。", null, methods);
            for (const [provider, name] of Object.entries(names)) {
                const linked = find(provider);
                const row = providerRow(methods, provider, name, linked ? "已綁定" : "未綁定");
                if (linked) row.classList.add("linked");
                if (linked) {
                    add(row, "button", "解除綁定", () => {
                        show();
                        heading(`解除 ${name} 綁定？`, "解除後，將無法用此身分登入或使用其頭像。");
                        add(actions(), "button", "確認解除", async () => {
                            await identities();
                            if (!other(provider) || !linked.identity_id || find(provider)?.identity_id !== linked.identity_id) throw "account_mismatch";
                            value(await client.auth.unlinkIdentity(linked));
                            await session();
                            value(await client.auth.refreshSession());
                            await refresh("已解除綁定。");
                            if (active()) toast("已解除綁定", "success", "unlink");
                        });
                    }).disabled = !other(provider);
                } else add(row, "button", "綁定", () => authorize("link", provider));
            }
            const management = add(panel, "section", "");
            management.className = "security-delete";
            management.setAttribute("aria-label", "帳號管理");
            heading("帳號管理", regular ? "刪除前需重新驗證身分。" : messages.admin_protected, null, management);
            if (!regular) return;
            const danger = add(management, "div", "");
            danger.className = "security-row";
            const icon = add(danger, "span", "");
            icon.innerHTML = `<svg width="21" height="21" viewBox="0 0 24 24" fill="none"
                stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>
            </svg>`;
            const label = add(danger, "strong", "永久刪除");
            add(label, "small", "帳號與設定無法復原");
            add(danger, "button", "刪除帳號", () => {
                show();
                heading("重新驗證身分", "請用已綁定的帳號登入，再確認刪除。", 1);
                for (const [provider, name] of Object.entries(names)) {
                    if (!find(provider)) continue;
                    const row = providerRow(panel, provider, name);
                    const button = add(row, "button", "重新登入", () => authorize("reauth", provider));
                    button.setAttribute("aria-label", name + " 重新登入");
                }
                actions();
            }).disabled = !Object.keys(names).some(find);
        }
        async function authorize(action, provider, redirect = false) {
            const redirectTo = oauthCallbackUrl(location.origin);
            if (!redirectTo) throw "failure";
            const attempt = popup = !redirect && prefersPopup(window) ? openOAuthPopup(window) : null;
            const current = await identities();
            const identity = find(provider)?.identity_id;
            if (action === "link" ? find(provider) : !identity || (action === "reauth" && !await verifyRole())) throw "account_mismatch";
            const { securityAuth } = await import("../supabase.js");
            const isolated = await securityAuth(action === "link" ? current : null);
            check();
            const options = { redirectTo, skipBrowserRedirect: true,
                queryParams: { prompt: provider === "google" ? "select_account" : "consent" } };
            const { url } = value(action === "link"
                ? await isolated.auth.linkIdentity({ provider, options })
                : await isolated.auth.signInWithOAuth({ provider, options }));
            await session();
            const task = { id, action, provider, identity, verifier: isolated.verifier(), start: Date.now() };
            if (!task.verifier || new URL(url).protocol !== "https:") throw "failure";
            if (!attempt) {
                sessionStorage.setItem("seer-security", JSON.stringify(task));
                location.assign(url);
                return;
            }
            attempt.navigate(url, task);
            const outcome = await attempt.result;
            check();
            popup = null;
            if (["closed", "timeout"].includes(outcome)) {
                show(messages[outcome]);
                toast(messages[outcome], "warning");
                add(actions(), "button", "改用本頁驗證", () => authorize(action, provider, true));
                return;
            }
            await finish({ ...task, outcome });
        }
        async function finish(task) {
            if (task.outcome !== "success") throw task.outcome;
            const current = await identities();
            if (!find(task.provider)) throw "account_mismatch";
            if (task.action === "avatar") {
                if (task.identity !== find("discord")?.identity_id) throw "account_mismatch";
                const text = profile.hasDiscordAvatar()
                    ? "已重新取得 Discord 頭像，公開作品可能稍後才更新。"
                    : "未取得 Discord 頭像，請稍後重試。";
                show(text);
                add(panel, "button", "關閉", () => closeDialog(dialog));
                return;
            }
            regular = await verifyRole();
            if (task.action === "link") {
                toast("已完成綁定", "success", "link");
                return render("已完成綁定。");
            }
            if (task.action !== "reauth" || !regular) throw "admin_protected";
            const signed = current.user.last_sign_in_at;
            const deadline = Date.parse(signed) + 300000;
            function verify(next) {
                if (!task.identity || task.identity !== find(task.provider)?.identity_id ||
                    next.user.last_sign_in_at !== signed || !(Date.now() < deadline)) throw "reauth_required";
            }
            verify(current);
            show();
            heading("確認刪除帳號", "本站帳號與個人設定將永久刪除。", 2);
            add(panel, "p", "Google 與 Discord 帳號不受影響。");
            const verified = add(panel, "div", "");
            verified.className = "security-verified";
            const success = add(verified, "span", names[task.provider] + " 驗證成功");
            success.insertAdjacentHTML("afterbegin", `<svg viewBox="0 0 20 20" aria-hidden="true">
                <circle cx="10" cy="10" r="8.5"/><path d="m6 10 2.7 2.7 5.3-5.4"/>
            </svg>`);
            const clock = add(verified, "strong", "");
            clock.className = "security-clock";
            clock.setAttribute("role", "timer");
            function tick() {
                if (!active()) return;
                const seconds = Math.ceil((deadline - Date.now()) / 1000);
                if (seconds <= 0) return render(messages.reauth_required);
                clock.textContent = "剩餘時間 " + Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
                timer = setTimeout(tick, 1000);
            }
            tick();
            const confirm = add(actions(), "button", "確認永久刪除", async () => {
                if (!await verifyRole()) throw "admin_protected";
                verify(await identities());
                const { data, error } = await client.functions.invoke("delete-my-account", {
                    body: { confirm: "DELETE_MY_ACCOUNT", expected_user_id: id }
                });
                if (error || data?.error || data?.success === false || data?.ok !== true) {
                    const body = error?.context?.json ? await error.context.json().catch(() => null) : data;
                    throw body?.code || body?.error?.code || body?.error || "delete_failed";
                }
                if ((await client.auth.getSession()).data.session?.user.id !== id) return;
                profile.reset();
                try { await client.auth.signOut({ scope: "local" }); }
                finally {
                    const key = client.auth.storageKey;
                    try {
                        const stored = JSON.parse(localStorage.getItem(key));
                        if (stored?.user?.id === id) localStorage.removeItem(key);
                    } catch { /* Never remove an unidentified session. */ }
                    location.replace("/");
                }
            });
            confirm.className = "security-destructive";
        }
        panel.disabled = false;
        if (syncAvatar) {
            show();
            heading("同步 Discord 頭像", "請登入原本綁定的 Discord 帳號。選錯帳號可能會建立新會員。");
            const bar = add(panel, "div", "");
            bar.className = "security-actions";
            add(bar, "button", "取消", () => closeDialog(dialog));
            add(bar, "button", "前往 Discord", () => {
                const key = "seer-avatar-attempt:" + id;
                const now = Date.now();
                const elapsed = now - Number(sessionStorage.getItem(key));
                if (elapsed >= 0 && elapsed < 60000) {
                    status.textContent = "請等 " + Math.ceil((60000 - elapsed) / 1000) + " 秒後再試。";
                    return;
                }
                sessionStorage.setItem(key, String(now));
                return authorize("avatar", "discord");
            });
        } else run(() => result ? finish(result) : refresh());
    }
    return { connect };
}
