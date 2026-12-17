import test from "node:test";
import assert from "node:assert/strict";
import { createWeeklyBadgeMarker } from "../js/shared/weekly-badge.js";

const tick = () => new Promise(resolve => setImmediate(resolve));
function node(text = "") {
    const item = {
        children: [], isConnected: true, textContent: text,
        classList: new Set(), ownerDocument: { createElement() { return node(); } },
        append(child) { this.children.push(child); },
        prepend(child) { this.children.unshift(child); },
        querySelector(selector) { return this.children.find(child => "." + child.className === selector); }
    };
    return item;
}

test("thumbnail badge waits for one categorized request and doesn't move the image or add duplicates", async () => {
    let complete, loads = 0;
    const marker = createWeeklyBadgeMarker("pets", () => {
        loads++;
        return new Promise(resolve => { complete = resolve; });
    });
    const oldRow = node(), thumbnail = node(), replaced = node(), image = node("圖檔");
    thumbnail.append(image);
    marker(oldRow, 33);
    marker(thumbnail, "42");
    marker(replaced, 42);
    assert.deepEqual(thumbnail.children, [image], "the image renders before badge data");
    replaced.isConnected = false;
    await tick();
    assert.equal(loads, 1);
    complete({ pets: new Set([42]), skins: new Set([33]) });
    await tick();
    assert.equal(oldRow.children.length, 0);
    assert.equal(replaced.children.length, 0);
    assert.deepEqual(thumbnail.children.map(item => item.textContent), ["圖檔", "新"]);
    assert(thumbnail.classList.has("catalog-new-thumb"));
    marker(thumbnail, 42);
    await tick();
    assert.equal(thumbnail.children.length, 2);
    assert.equal(loads, 1);
});

test("a skill without thumbnail uses a leading mark, preserving both its name and ID", async () => {
    const title = node(), name = node("名稱"), id = node("#777");
    title.append(name); title.append(id);
    createWeeklyBadgeMarker("skills", async () => ({ skills: new Set([777]) }))(title, 777, { corner: false });
    await tick();
    assert.deepEqual(title.children.map(item => item.textContent), ["新", "名稱", "#777"]);
    assert(title.children[0].classList.has("catalog-new-badge-leading"));
});

test("missing badge data cannot hide the normal image", async () => {
    const image = node("圖檔"), container = node();
    container.append(image);
    createWeeklyBadgeMarker("skins", async () => { throw Error("offline"); })(container, 42);
    await tick();
    assert.deepEqual(container.children, [image]);
});
