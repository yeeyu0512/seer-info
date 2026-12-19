import { element as el, button } from "../shared/action-dialog.js";
import { skinImageId } from "../seer-training-selectors.js";

export const modeName = mode => mode === "base" ? "基礎" : mode || "全部";
export const date = time => time ? new Date(time).toLocaleString("zh-Hant", {
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
}) : "未知";
export const appearance = (id, skin) => skin ? {id:skinImageId(skin), skin} : {id};

export function appendSummary(parent, row, { pets, skins, images }, open, showNote = false) {
    const { pet, skin, mode } = row.config || {};
    const card = button("", open, "build-card");
    const thumb = el("span", "", "build-thumb"), image = el("img");
    image.alt = "";
    image.loading = "lazy";
    thumb.append(image);
    const info = el("span", "", "build-info"), meta = el("span", "", "build-meta");
    const petName = pets.get(pet);
    if (petName) meta.append(el("span", petName));
    meta.append(el("span", "#" + pet, "build-number"));
    const updated = el("small", "更新於 " + date(row.updated_at), "build-updated");
    info.append(el("strong", row.name), meta, el("span", modeName(mode), "build-mode"), updated);
    if (showNote && row.note) info.append(el("small", row.note, "build-note"));
    card.title = row.name;
    card.append(thumb, info);
    parent.append(card);
    // The image loader checks isConnected before starting a request.
    if (Number.isInteger(pet)) images.set(image, appearance(pet, skins.get(skin)));
}

export function countNote(note) {
    const count = el("small", "", "note-count");
    note.after(count);
    const update = () => {
        const length = [...note.value].length;
        count.textContent = length + " / 200";
        count.classList.toggle("over-limit", length > 200);
    };
    note.addEventListener("input", update);
    update();
    return update;
}
