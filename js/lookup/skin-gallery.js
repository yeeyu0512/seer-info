import { createArtworkProgress } from "../shared/art-progress.js";
import { openDialog, closeDialog } from "../shared/dialog-motion.js";
import { mountHeart } from "../account/favorite-ui.js";
import { loadSkinImage, cancelSkinImage, monsterImageUrl } from "./skin-image.js";
import { typeIconUrl, skinCategoryIconUrl } from "../shared/assets.js";

export function createSkinGallery({ convertToTraditionalChinese, getSeerSkinImageResourceId,
    findSeerPetForSkinThumbnailFallback, showPet, getTypeName, getCategoryName }) {
    const dialog = document.createElement("dialog");
    dialog.id = "skin-gallery";
    dialog.setAttribute("aria-labelledby", "skin-gallery-title");
    dialog.innerHTML = `
        <div class="gallery-shell">
            <header class="gallery-header">
                <span class="gallery-thumb" aria-hidden="true"><img alt="" hidden></span>
                <div class="gallery-caption" aria-live="polite">
                    <div class="gallery-kicker"><span class="gallery-id"></span></div>
                    <div class="gallery-title-row"><span class="gallery-category" hidden></span><strong id="skin-gallery-title"></strong></div>
                    <div class="gallery-meta"><span class="gallery-type" hidden><img alt=""><span></span></span><span class="gallery-owner"></span></div>
                </div>
                <div class="gallery-header-actions">
                    <button type="button" class="gallery-close" aria-label="關閉立繪預覽" autofocus>×</button>
                </div>
            </header>
            <div class="gallery-stage">
                <div class="gallery-viewport" role="region" aria-label="立繪畫面"><img alt="" draggable="false"></div>
                <span class="gallery-status" role="status"></span>
            </div>
            <footer class="gallery-controls">
                <div class="gallery-navigation">
                    <button type="button" class="gallery-prev" aria-label="上一款皮膚">‹</button>
                    <span class="gallery-count"></span>
                    <button type="button" class="gallery-next" aria-label="下一款皮膚">›</button>
                </div>
                <div class="gallery-actions">
                    <button type="button" class="gallery-zoom" aria-pressed="false">放大</button>
                    <button type="button" class="gallery-full" aria-pressed="false">全螢幕</button>
                    <a class="gallery-original" target="_blank" rel="noopener noreferrer" hidden>開啟原圖</a>
                    <button type="button" class="gallery-pet">精靈資訊</button>
                </div>
            </footer>
        </div>`;
    const select = selector => dialog.querySelector(selector);
    const shell = select(".gallery-shell");
    const image = select(".gallery-viewport img");
    const viewport = image.parentElement;
    const thumbSlot = select(".gallery-thumb");
    const thumb = thumbSlot.querySelector("img");
    const title = select("#skin-gallery-title");
    const category = select(".gallery-category");
    const owner = select(".gallery-owner");
    const type = select(".gallery-type");
    const artworkProgress = createArtworkProgress(select(".gallery-status"), () => dialog.open);
    const original = select(".gallery-original");
    const full = select(".gallery-full");
    const zoomButton = select(".gallery-zoom");
    const count = select(".gallery-count");
    const close = select(".gallery-close");
    const prev = select(".gallery-prev");
    const next = select(".gallery-next");
    let entries, index, current, opener, touch, zoom = 1, fullscreenVersion = 0;
    let frame = 0;
    let drag = null;
    let suppressImageClick = false;
    let categoryRequest = 0;

    function originalLink(url) {
        if (!url && document.activeElement === original) full.focus({ preventScroll: true });
        original.hidden = !url;
        if (url) original.href = url;
        else original.removeAttribute("href");
    }

    function resize(value) {
        zoom = Math.max(1, Math.min(3, value));
        image.style.width = image.style.height = zoom * 100 + "%";
        viewport.classList.toggle("is-zoomed", zoom > 1);
        if (zoom > 1) viewport.tabIndex = 0;
        else viewport.removeAttribute("tabindex");
        zoomButton.textContent = zoom > 1 ? "還原大小" : "放大";
        zoomButton.setAttribute("aria-pressed", String(zoom > 1));
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
            if (!dialog.open) return;
            viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) / 2;
            viewport.scrollTop = (viewport.scrollHeight - viewport.clientHeight) / 2;
        });
    }

    function setFullscreen(active, nativeExit = true) {
        const hadFullscreen = shell.hasAttribute("data-fullscreen");
        const version = ++fullscreenVersion;
        shell.toggleAttribute("data-fullscreen", active);
        full.setAttribute("aria-pressed", String(active));
        full.textContent = active ? "退出全螢幕" : "全螢幕";
        if (!active) {
            if (nativeExit && document.fullscreenElement === shell) {
                document.exitFullscreen?.().catch(() => {});
            }
            if (hadFullscreen && dialog.open) full.focus({ preventScroll: true });
            return;
        }
        resize(1);
        if (!document.fullscreenEnabled || !shell.requestFullscreen || document.fullscreenElement) return;
        try {
            Promise.resolve(shell.requestFullscreen()).then(() => {
                if ((version !== fullscreenVersion || !dialog.open) && document.fullscreenElement === shell) {
                    return document.exitFullscreen();
                }
            }).catch(() => {}); // The viewport layout remains available when native fullscreen is denied.
        } catch { /* The viewport layout is already active. */ }
    }

    document.addEventListener("fullscreenchange", () => {
        if (!dialog.open) return;
        if (document.fullscreenElement === shell) shell.dataset.nativeFullscreen = "";
        else if (shell.hasAttribute("data-native-fullscreen")) {
            delete shell.dataset.nativeFullscreen;
            if (shell.hasAttribute("data-fullscreen")) setFullscreen(false, false);
        }
    });
    function leaveFullscreen(event) {
        if (!shell.hasAttribute("data-fullscreen")) return false;
        event?.preventDefault();
        setFullscreen(false);
        return true;
    }

    function updateNavigation() {
        count.textContent = entries[index] === current ? (index + 1) + " / " + entries.length : "";
        prev.hidden = next.hidden = entries.length < (entries[index] === current ? 2 : 1);
    }

    function display(step) {
        if (!entries?.length) return;
        // A removed favorite stays visible until navigation. Its successor now occupies its slot.
        if (step > 0 && entries[index] !== current) step--;
        index = (index + step + entries.length) % entries.length;
        current = entries[index];
        const { skin, pet } = current;
        const name = convertToTraditionalChinese(skin.name || "未命名皮膚");
        select(".gallery-id").textContent = "#" + skin.id;
        mountHeart(close, "skin", skin.id);
        title.textContent = name;
        const badgeVersion = ++categoryRequest;
        const categoryId = skin.category?.id;
        const categoryName = getCategoryName(categoryId);
        category.textContent = categoryName || "";
        category.hidden = !categoryName;
        category.classList.add("is-text");
        if (categoryName) {
            const badge = new Image();
            badge.alt = categoryName;
            badge.onload = () => {
                if (badgeVersion !== categoryRequest || !dialog.open) return;
                category.classList.remove("is-text");
                category.replaceChildren(badge);
            };
            badge.src = skinCategoryIconUrl(categoryId);
        }
        const typeId = pet.type?.id || pet.typeId;
        const typeName = getTypeName(pet);
        type.hidden = !typeName;
        type.querySelector("span").textContent = typeName || "";
        const typeIcon = type.querySelector("img");
        const typeUrl = typeIconUrl(typeId);
        typeIcon.hidden = !typeUrl;
        if (typeUrl) typeIcon.src = typeUrl;
        else typeIcon.removeAttribute("src");
        const ownerName = pet.name ? convertToTraditionalChinese(pet.name) : "";
        const ownerId = Number(pet.id);
        const ownerNumber = Number.isSafeInteger(ownerId) && ownerId > 0 ? "(#" + ownerId + ")" : "";
        owner.hidden = !ownerName && !ownerNumber;
        owner.textContent = "綁定精靈：" + [ownerName, ownerNumber].filter(Boolean).join(" ");
        updateNavigation();

        const headId = getSeerSkinImageResourceId(skin);
        const linkedId = Number(pet.id);
        const linkedUrl = Number.isSafeInteger(linkedId) && linkedId > 0 ? monsterImageUrl(linkedId) : null;
        const primaryHead = headId ? monsterImageUrl(headId) : linkedUrl;
        const sameSkin = () => dialog.open && badgeVersion === categoryRequest;
        const revealThumb = () => {
            thumbSlot.classList.add("has-art");
            thumbSlot.removeAttribute("data-loading");
        };
        const usePlaceholder = () => {
            thumb.hidden = true;
            thumbSlot.removeAttribute("data-loading");
        };
        cancelSkinImage(thumb);
        thumbSlot.classList.remove("has-art");
        thumbSlot.toggleAttribute("data-loading", Boolean(primaryHead));
        thumb.hidden = true;
        thumb.removeAttribute("src");
        if (primaryHead) {
            let checkedLinked = primaryHead === linkedUrl;
            loadSkinImage(thumb, primaryHead, {
                isCurrent: sameSkin,
                loadingIndicator: false, // The stable header slot owns its spinner and terminal placeholder.
                fallback: async () => {
                    // Match the catalog's exact-name fallback first, then try the bound pet.
                    const match = await findSeerPetForSkinThumbnailFallback(skin, pet).catch(() => null);
                    if (!sameSkin()) return null;
                    const matchUrl = match?.id ? monsterImageUrl(match.id) : null;
                    const nextUrl = matchUrl && matchUrl !== primaryHead ? matchUrl : linkedUrl;
                    checkedLinked ||= nextUrl === linkedUrl;
                    return nextUrl;
                },
                onLoaded: revealThumb,
                onUnavailable() {
                    if (checkedLinked || !linkedUrl) {
                        usePlaceholder();
                        return;
                    }
                    loadSkinImage(thumb, linkedUrl, { isCurrent: sameSkin, onLoaded: revealThumb, onUnavailable: usePlaceholder });
                }
            });
        }
        image.alt = name + "立繪";
        image.hidden = true;
        zoomButton.disabled = true;
        originalLink(null);
        resize(1);
        artworkProgress.start();
        const bodyId = getSeerSkinImageResourceId(skin, "body");
        if (!bodyId) {
            cancelSkinImage(image);
            image.removeAttribute("src");
            artworkProgress.unavailable("暫無立繪");
            return;
        }
        const bodyUrl = monsterImageUrl(bodyId, "body");
        loadSkinImage(image, bodyUrl, {
            loadingIndicator: false,
            fallback: async () => {
                const match = await findSeerPetForSkinThumbnailFallback(skin, pet);
                return match?.id ? monsterImageUrl(match.id, "body") : null;
            },
            onLoaded() {
                zoomButton.disabled = false;
                const loaded = new URL(image.currentSrc || image.src);
                // Only link the active skin's original. A retry query or fallback must not become the link.
                const direct = loaded.origin === "https://newseer.61.com" && loaded.pathname === new URL(bodyUrl).pathname;
                artworkProgress.hide();
                originalLink(direct ? bodyUrl : null);
            },
            onUnavailable() {
                image.hidden = true;
                artworkProgress.unavailable("暫無立繪");
            }
        });
    }
    prev.onclick = () => display(-1);
    next.onclick = () => display(1);
    full.onclick = () => setFullscreen(!shell.hasAttribute("data-fullscreen"));
    close.onclick = () => { if (!leaveFullscreen()) closeDialog(dialog); };
    select(".gallery-pet").onclick = () => closeDialog(dialog, "pet");
    dialog.addEventListener("cancel", leaveFullscreen);
    dialog.onclose = () => {
        if (dialog.open) return;
        setFullscreen(false);
        ++categoryRequest;
        artworkProgress.hide();
        delete shell.dataset.nativeFullscreen;
        [image, thumb].forEach(item => {
            cancelSkinImage(item);
            item.removeAttribute("src");
        });
        originalLink(null);
        thumbSlot.removeAttribute("data-loading");
        const selected = current;
        const button = opener;
        entries = current = opener = touch = null;
        button?.focus({ preventScroll: true });
        if (dialog.returnValue === "pet" && selected && button) showPet(selected.pet, button);
    };
    dialog.onclick = event => {
        if (event.target === dialog && !shell.hasAttribute("data-fullscreen")) closeDialog(dialog);
    };
    dialog.onkeydown = event => {
        if (event.key === "Escape" && leaveFullscreen(event)) return;
        if (!next.hidden && (event.key === "ArrowLeft" || event.key === "ArrowRight")
            && !(zoom > 1 && viewport.contains(event.target))) {
            event.preventDefault();
            display(event.key === "ArrowLeft" ? -1 : 1);
        }
    };
    const toggleZoom = () => { if (!image.hidden) resize(zoom === 1 ? 2 : 1); };
    zoomButton.onclick = toggleZoom;
    image.onclick = () => { if (!suppressImageClick) toggleZoom(); };
    viewport.addEventListener("pointerdown", event => {
        if (zoom <= 1 || event.pointerType !== "mouse" || event.button !== 0 || event.target !== image) return;
        suppressImageClick = false;
        drag = {
            id: event.pointerId, x: event.clientX, y: event.clientY,
            left: viewport.scrollLeft, top: viewport.scrollTop, moved: false
        };
    });
    viewport.addEventListener("pointermove", event => {
        if (drag?.id !== event.pointerId) return;
        if (zoom <= 1 || event.buttons !== 1) {
            finishDrag(event);
            return;
        }
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 4) return;
        if (!drag.moved) {
            drag.moved = suppressImageClick = true;
            viewport.setPointerCapture(event.pointerId);
            viewport.classList.add("is-dragging");
        }
        event.preventDefault();
        viewport.scrollLeft = drag.left - dx;
        viewport.scrollTop = drag.top - dy;
    });
    function finishDrag(event) {
        if (drag?.id !== event.pointerId) return;
        drag = null;
        viewport.classList.remove("is-dragging");
        if (suppressImageClick) setTimeout(() => { suppressImageClick = false; }, 0);
    }
    ["pointerup", "pointercancel", "lostpointercapture", "pointerleave"].forEach(type => {
        viewport.addEventListener(type, event => {
            if (type !== "pointerleave" || !drag?.moved) finishDrag(event);
        });
    });
    viewport.onwheel = event => {
        if (event.ctrlKey || image.hidden || !event.deltaY) return;
        event.preventDefault();
        resize(zoom - Math.sign(event.deltaY) * .25);
    };
    viewport.ontouchstart = event => {
        touch = zoom === 1 && event.touches.length === 1 ? event.touches[0] : null;
    };
    viewport.ontouchcancel = () => { touch = null; };
    viewport.ontouchend = event => {
        const start = touch;
        touch = null;
        if (!start || next.hidden) return;
        const end = event.changedTouches[0];
        const dx = end.clientX - start.clientX;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(end.clientY - start.clientY)) {
            event.preventDefault();
            display(dx < 0 ? 1 : -1);
        }
    };
    function openGallery(results, start, button) {
        if (!dialog.isConnected) document.body.append(dialog);
        entries = results;
        index = start;
        opener = button;
        dialog.returnValue = "";
        openDialog(dialog);
        display(0);
        return updated => {
            if (!dialog.open || opener !== button) return;
            const position = updated.findIndex(entry => entry.skin.id === current.skin.id);
            entries = updated;
            if (position >= 0) {
                index = position;
                current = entries[index];
            } else index = Math.min(index, entries.length);
            updateNavigation();
        };
    }
    return openGallery;
}
