import { syncPublicAvatar } from "./public-avatars.js";
import { isSiteAuthor, refreshSiteAuthor } from "./site-author.js";
import { toast } from "../shared/toast.js";
import { cancelSkinImage, loadSkinImage, showImageLoading } from "../lookup/skin-image.js";
import { createSelectionPicker } from "../shared/selection-picker.js";
import { openDialog, closeDialog, getDialogSession } from "../shared/dialog-motion.js";
import { enableDialogBackdropClose } from "../shared/dialog-backdrop.js";

const initial = { display_name: "新手賽爾", avatar_type: "default", avatar_id: null };
const labels = { google: "Google", discord: "Discord", email: "Email" };
const fromCatalog = type => type === "pet" || type === "skin";
const catalog = () => import("./avatar-catalog.js").then(module => module.avatarCatalog());

export function validName(name) {
    return typeof name === "string" && /[^\s\p{White_Space}]/u.test(name) &&
        !/\p{Cc}|\p{Cs}/u.test(name) && [...name.trim()].length <= 20;
}

export function identityAvatar(user, type) {
    const data = user.identities?.find(item => item.provider === type)?.identity_data;
    for (const value of [data?.avatar_url, data?.picture]) {
        if (typeof value !== "string") continue;
        try {
            const url = new URL(value);
            if (url.protocol !== "https:" || url.port || url.username || url.password) continue;
            if (type === "google" && /^lh[0-9]+\.googleusercontent\.com$/.test(url.hostname)) return url.href;
            if (type === "discord" && url.hostname === "cdn.discordapp.com" &&
                /^\/(avatars|embed\/avatars)\//.test(url.pathname)) return url.href;
        } catch { /* Ignore malformed identity data. */ }
    }
}

function image(url) {
    const img = new Image();
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.src = url;
    return img;
}

async function resolveAvatar(user, type, id) {
    if (!fromCatalog(type)) return identityAvatar(user, type);
    if (!Number.isSafeInteger(id) || id <= 0) return;
    return (await catalog()).find(type, id);
}

function paint(host, source) {
    const old = host.querySelector("img");
    if (old) { cancelSkinImage(old); old.remove(); }
    if (!source) return;
    const img = new Image();
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    host.append(img);
    showImageLoading(img);
    if (source === "loading") return;
    if (typeof source === "string") {
        // Provider URLs must stay unmodified.
        img.onload = () => img.removeAttribute("data-seer-image-loading");
        img.onerror = () => img.remove();
        img.src = source;
    } else if (source.url) {
        loadSkinImage(img, source.url, {
            fallback: source.fallback, loadingIndicator: true, onUnavailable: () => img.remove()
        });
    } else img.remove();
}

export function createMemberProfile(doc, client, menu, avatar) {
    const trigger = doc.getElementById("profile-settings");
    if (!trigger || !client.from) return;
    const name = doc.getElementById("account-name");
    let current, editor;

    function reset() {
        current = undefined;
        editor?.clear();
        name.hidden = trigger.hidden = true;
        name.textContent = "";
        paint(avatar);
    }

    function display(state, profile) {
        state.profile = profile;
        name.textContent = profile.display_name;
        name.hidden = false;
        const version = ++state.version;
        if (fromCatalog(profile.avatar_type)) paint(avatar, "loading");
        resolveAvatar(state.user, profile.avatar_type, profile.avatar_id).catch(() => null).then(source => {
            if (current === state && version === state.version) paint(avatar, source);
        });
    }

    async function read(state) {
        try {
            const { data, error } = await client.from("user_profiles")
                .select("display_name,avatar_type,avatar_id").eq("user_id", state.user.id).maybeSingle();
            if (error) throw error;
            if (current === state) {
                display(state, data ?? initial);
                if (["google","discord"].includes(data?.avatar_type)) syncAvatar(state);
            }
        } catch {
            if (current === state) {
                name.hidden = false;
                name.textContent = initial.display_name;
            }
        }
    }

    function syncAvatar(state, changed = false) {
        const { id, last_sign_in_at } = state.user;
        void syncPublicAvatar(client, id, changed, state.profile.avatar_type === "discord" ? last_sign_in_at : null);
    }

    function connect(user) {
        if (!user?.id) return reset();
        const discord = identityAvatar(user, "discord");
        if (discord && (!current || discord !== identityAvatar(current.user, "discord"))) {
            refreshSiteAuthor(user, discord);
        }
        if (current?.user.id === user.id) {
            const previous = current.user;
            current.user = user;
            if (["google", "discord"].some(type => identityAvatar(previous, type) !== identityAvatar(user, type))) {
                editor?.clear();
                if (current.profile) {
                    const type = current.profile.avatar_type;
                    display(current, current.profile);
                    if (identityAvatar(previous, type) !== identityAvatar(user, type)) syncAvatar(current, true);
                }
            } else if (current.profile?.avatar_type === "discord" && previous.last_sign_in_at !== user.last_sign_in_at) {
                syncAvatar(current);
            }
            return;
        }
        reset();
        current = { user, version: 0 };
        trigger.hidden = false;
        load(current);
    }

    function load(state) {
        state.loading = read(state).finally(() => { state.loading = null; });
    }

    trigger.addEventListener("click", () => {
        if (!current) return;
        menu.open = false;
        avatar.focus();
        editor ??= createEditor(avatar, async (state, draft) => {
            if (current !== state) return;
            const { error } = await client.from("user_profiles")
                .upsert({ user_id: state.user.id, ...draft }, { onConflict: "user_id" });
            if (error) throw error;
            if (current === state) {
                const changed = state.profile.avatar_type !== draft.avatar_type;
                display(state, draft);
                if (changed || draft.avatar_type !== "discord") syncAvatar(state, changed);
            }
        }, () => api.requestAvatarSync?.());
        if (!current.loading && !current.profile) load(current);
        editor.open(current);
    });
    const api = { connect, reset, hasDiscordAvatar: () => !!current && !!identityAvatar(current.user, "discord"),
        invalidate(id) { if (current && current.user.id !== id) reset(); } };
    return api;
}

function createEditor(avatar, save, syncDiscord) {
    const dialog = document.createElement("dialog");
    dialog.id = "member-profile";
    dialog.className = "changelog-dialog";
    dialog.setAttribute("aria-labelledby", "profile-title");
    dialog.innerHTML = `
        <div class="changelog-dialog-header">
            <h2 id="profile-title">個人設定</h2>
            <button id="profile-close" type="button" aria-label="關閉個人設定">×</button>
        </div>
        <div class="changelog-dialog-body">
        <fieldset disabled>
            <div class="profile-intro">
                <div class="profile-photo"></div>
                <label>暱稱 <small></small><input name="nickname" autocomplete="off" autofocus></label>
            </div>
            <label for="avatar-source">頭像來源</label>
            <select id="avatar-source">
                <option value="default">本站預設</option>
                <option value="google" disabled>Google</option>
                <option value="discord" disabled>Discord</option>
                <option value="pet">精靈</option>
                <option value="skin">皮膚</option>
            </select>
            <button type="button" id="profile-choose" aria-haspopup="dialog" hidden></button>
            <button type="button" id="profile-sync" aria-haspopup="dialog" hidden>重新同步 Discord 頭像</button>
            <dl><dt>Email</dt><dd></dd><dt>建立日期</dt><dd></dd><dt>登入方式</dt><dd></dd></dl>
        </fieldset>
        </div>
        <footer><p role="status"></p>
            <button type="button" id="profile-cancel">取消</button><button type="button" disabled>儲存</button></footer>`;
    document.body.append(dialog);
    const get = selector => dialog.querySelector(selector);
    const photo = get(".profile-photo"), source = get("select"), input = get("[name=nickname]");
    const choose = get("#profile-choose"), status = get("p");
    const [cancel, submit] = dialog.querySelectorAll("footer button");
    photo.append(avatar.querySelector("svg").cloneNode(true));
    const picker = createSelectionPicker(source, { label: "頭像來源" });
    enableDialogBackdropClose(dialog);
    let state, selected, index, busy, avatarPicker, draftType, revision = 0;
    const active = session => session && session === getDialogSession(dialog);
    function message(text) {
        status.textContent = text;
        if (text.endsWith("中…") || text === "正在載入圖鑑…") {
            const spinner = new Image(20, 20);
            spinner.alt = "";
            showImageLoading(spinner);
            status.prepend(spinner);
        }
    }

    function clear() {
        revision++;
        state = index = selected = null;
        input.value = "";
        avatarPicker?.reset();
        dialog.querySelectorAll("dd").forEach(el => el.textContent = "");
        paint(photo);
        message("");
        picker.menu.hidePopover();
        if (dialog.open) dialog.close();
    }
    dialog.addEventListener("close", () => { if (!dialog.open) clear(); });
    get("#profile-close").onclick = cancel.onclick = () => closeDialog(dialog);
    get("#profile-sync").onclick = () => {
        if (!state || busy) return;
        if (input.value !== state.profile.display_name || selected !== state.profile.avatar_id)
            return message("請先儲存個人設定，再同步頭像。");
        closeDialog(dialog);
        syncDiscord();
    };

    async function preview() {
        const version = ++revision;
        const type = draftType = source.value;
        choose.hidden = !fromCatalog(type);
        get("#profile-sync").hidden = type !== state.profile.avatar_type ||
            !(isSiteAuthor(state.user) || (type === "discord" && state.user.identities?.some(row => row.provider === "discord")));
        cancel.textContent = "取消";
        message("");
        if (choose.hidden) return paint(photo, identityAvatar(state.user, type));
        const label = type === "pet" ? "精靈" : "皮膚";
        choose.textContent = "選擇" + label;
        paint(photo, "loading");
        try {
            const loaded = index ?? await catalog();
            if (revision !== version) return;
            index = loaded;
            const item = selected && index.find(type, selected);
            if (item) {
                choose.textContent = item.name + " #" + selected + "　更換" + label;
                paint(photo, item);
            } else { paint(photo); message("找不到原頭像，暫用預設頭像。"); }
        } catch {
            if (revision === version) { paint(photo); message("圖鑑載入失敗，請重新選擇。"); }
        }
    }

    async function pick(type) {
        const session = getDialogSession(dialog);
        if (!active(session) || busy) return;
        const target = choose.hidden ? picker.trigger : choose;
        lock(true);
        message("正在載入圖鑑…");
        try {
            avatarPicker ??= await import("./avatar-catalog.js").then(module => module.createAvatarPicker());
            if (!active(session)) return;
            lock(false);
            message("");
            target.focus({ preventScroll: true });
            avatarPicker.open(type, type === draftType ? selected : null, target, (id, data) => {
                if (!active(session)) return;
                index = data;
                selected = id;
                source.value = type;
                preview();
            });
        } catch {
            if (active(session)) { lock(false); message("圖鑑載入失敗，請重新選擇。"); }
        }
    }
    source.onchange = () => {
        const type = source.value;
        if (fromCatalog(type)) {
            source.value = draftType;
            pick(type);
        } else {
            selected = null;
            preview();
        }
    };
    choose.onclick = () => pick(draftType);
    input.oninput = () => {
        cancel.textContent = "取消";
        get("small").textContent = [...input.value.trim()].length + " / 20";
        message(validName(input.value) ? "" : "暱稱需為 1～20 字，不可全空白或含控制字元。");
    };

    function lock(value) {
        busy = value;
        get("fieldset").disabled = submit.disabled = source.disabled = value;
        picker.sync();
    }

    async function open(next) {
        state = next;
        get(".changelog-dialog-body").scrollTop = 0;
        lock(true);
        cancel.textContent = "取消";
        get("fieldset").hidden = true;
        message("載入中…");
        openDialog(dialog);
        const session = getDialogSession(dialog);
        await (state.loading ?? state.saving);
        if (!active(session)) return;
        if (!state.profile) return message("載入失敗，請關閉後重試。");
        const { user, profile } = state;
        const methods = [...new Set(user.identities?.map(row => labels[row.provider]).filter(Boolean))];
        const date = new Date(user.created_at);
        const values = [user.email, Number.isFinite(+date) && date.toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei" }), methods.join("、")];
        dialog.querySelectorAll("dd").forEach((el, i) => el.textContent = values[i] || "—");
        input.value = profile.display_name;
        input.oninput();
        selected = profile.avatar_id;
        source.value = profile.avatar_type;
        for (const type of ["google", "discord"]) {
            const option = source.querySelector('[value="' + type + '"]');
            option.disabled = true;
            const url = identityAvatar(user, type);
            if (url) image(url).decode().then(() => {
                if (active(session) && identityAvatar(state.user, type) === url) option.disabled = false;
            }).catch(() => {});
        }
        get("fieldset").hidden = false;
        lock(false);
        preview();
    }

    submit.onclick = async () => {
        const session = getDialogSession(dialog);
        if (busy || !active(session)) return;
        input.value = input.value.trim();
        if (!validName(input.value)) { input.oninput(); input.focus(); return; }
        const type = source.value;
        const unchanged = type === state.profile.avatar_type && selected === state.profile.avatar_id;
        if (!unchanged && (source.selectedOptions[0]?.disabled ||
            (fromCatalog(type) && (!Number.isSafeInteger(selected) || selected <= 0 || !index?.find(type, selected))) ||
            (["google", "discord"].includes(type) && !identityAvatar(state.user, type)))) {
            return message("請選擇可用的頭像。");
        }
        const draft = { display_name: input.value, avatar_type: type, avatar_id: fromCatalog(type) ? selected : null };
        lock(true);
        message("儲存中…");
        try {
            // Reopening during a write must wait for the committed draft.
            const owner = state;
            const pending = save(owner, draft);
            owner.saving = pending.catch(() => {}).finally(() => { owner.saving = null; });
            await pending;
            if (active(session)) { toast("個人設定已儲存", "success", "save"); message("儲存成功"); cancel.textContent = "完成"; }
        } catch {
            if (active(session)) {
                toast("無法儲存個人設定", "error");
                message("儲存失敗，請稍後重試。");
            }
        } finally {
            if (active(session)) lock(false);
        }
    };
    return { open, clear };
}
