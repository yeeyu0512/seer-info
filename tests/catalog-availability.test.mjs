import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCatalogExclusions, normalizeCatalogExclusions, isCatalogExcluded, matchesEditionPetProgress, matchesEditionSkinProgress, matchesEditionSuitProgress } from "../js/shared/catalog-availability.js";
import { bindEditionProgressToggle, setEditionProgressOnly } from "../js/shared/edition-progress-toggle.js";

test("range input keeps inclusive ranges compact and accepts notes and full-width input", () => {
    const ranges = parseCatalogExclusions("# 合作內容\n４１００１－４１０２０ ＃ 合作 A\n41308\n42000 至 43000\n");
    assert.deepEqual(ranges, [[41001, 41020], [41308, 41308], [42000, 43000]]);
    for (const id of [41001, 41020, 41308, 42000, 43000]) assert.equal(isCatalogExcluded(id, ranges), true);
    for (const id of [41000, 41021, 41309, 43001]) assert.equal(isCatalogExcluded(id, ranges), false);
    assert.deepEqual(parseCatalogExclusions("1-9007199254740991"), [[1, Number.MAX_SAFE_INTEGER]]);
});

test("bad ranges cannot be silently saved or partially applied", () => {
    for (const value of ["0", "-1", "20-10", "1.5", "10,20", "1-2-3", "9007199254740992", "名稱"]) {
        assert.throws(() => parseCatalogExclusions(`100\n${value}`), /第 2 行/);
    }
    assert.throws(() => normalizeCatalogExclusions({pet: []}));
    assert.throws(() => normalizeCatalogExclusions([]));
    assert.deepEqual(normalizeCatalogExclusions(), {pet: "", skin: "", mintmark: "", suit: ""});
});

test("suit progress combines the inclusive cap and exclusions without changing legacy rules", () => {
    const value = normalizeCatalogExclusions({pet: "20", suit: "30-40 # 合作", latestSuitId: 50});
    assert.equal(value.pet, "20");
    assert.equal(value.latestSuitId, 50);
    const settings = {latestSuitId: value.latestSuitId, excludedRanges: {suit: parseCatalogExclusions(value.suit)}};
    for (const id of [1, 29, 41, 50]) assert.equal(matchesEditionSuitProgress({id}, settings), true);
    for (const id of [0, 30, 40, 51]) assert.equal(matchesEditionSuitProgress({id}, settings), false);
    assert.equal(matchesEditionSuitProgress({id: 30}, null), true);
    assert.equal(matchesEditionSuitProgress({id: 1}, {latestSuitId: null}), false);
    for (const latestSuitId of [0, -1, "50", 1.5]) assert.throws(() => normalizeCatalogExclusions({latestSuitId}), /套裝編號/);
});

test("Edition filters combine progress, exclusions, pet 5000 exception and related skins", () => {
    const settings = { latestPetId: 100, latestSkinId: 300, excludedRanges: {pet: [[20, 30]], skin: [[200, 210]]} };
    assert.equal(matchesEditionPetProgress({id: 19}, settings), true);
    assert.equal(matchesEditionPetProgress({id: 20}, settings), false);
    assert.equal(matchesEditionPetProgress({id: 101}, settings), false);
    assert.equal(matchesEditionPetProgress({id: 5000}, settings), true);
    assert.equal(matchesEditionPetProgress({id: 0}, settings), false);
    assert.equal(matchesEditionSkinProgress({id: 199, pet: {id: 19}}, null, settings), true);
    assert.equal(matchesEditionSkinProgress({id: 200, pet: {id: 19}}, null, settings), false);
    assert.equal(matchesEditionSkinProgress({id: 199, pet: {id: 20}}, null, settings), false);
    assert.equal(matchesEditionSkinProgress({id: 301, pet: {id: 19}}, null, settings), false);
    assert.equal(matchesEditionPetProgress({id: 20}, null), true);
    assert.equal(matchesEditionSkinProgress({id: 200, pet: {id: 20}}, null, null), true);
    settings.excludedRanges.pet.push([5000, 5000]);
    assert.equal(matchesEditionPetProgress({id: 5000}, settings), false);
});

test("catalog toggles synchronize changes and programmatic route resets without event loops", () => {
    const inputs = Array.from({length: 3}, () => Object.assign(new EventTarget(), {checked: false}));
    const changes = inputs.map(() => []);
    inputs.forEach((input, index) => bindEditionProgressToggle(input, value => changes[index].push(value)));
    inputs[0].checked = true;
    inputs[0].dispatchEvent(new Event("change"));
    assert(inputs.every(input => input.checked));
    const late = Object.assign(new EventTarget(), {checked: false});
    bindEditionProgressToggle(late, () => {});
    assert.equal(late.checked, true);
    inputs[2].checked = false;
    inputs[2].dispatchEvent(new Event("change"));
    assert([...inputs, late].every(input => !input.checked));
    setEditionProgressOnly(true);
    setEditionProgressOnly(false);
    assert.deepEqual(changes, inputs.map(() => [true, false, true, false]));
});
