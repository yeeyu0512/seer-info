import test from "node:test";
import assert from "node:assert/strict";
import snapshot from "../data/training-traits.json" with {type:"json"};
import {validateTraits} from "../tools/prepare-training-traits.mjs";
import {readFile} from "node:fs/promises";

test("training traits preserve special groups and source stars", () => {
    const {traits} = validateTraits(snapshot);
    assert.deepEqual(traits.filter(t => t.kind === "chipOnly").map(t => [t.id,t.name]),
        [[49,"反弹"],[50,"吸血"]]);
    assert.deepEqual(traits.find(t => t.id === 49).levels.map(l => l.effectId),
        [2187,2189,2191,2193,2195,2198]);
});

for (const [label,change] of Object.entries({
    duplicateGroup: ([a,b]) => b.id = a.id,
    duplicateEffect: ([a,b]) => b.levels[0].effectId = a.levels[0].effectId,
    missingName: ([a]) => delete a.name,
    missingDescription: ([a]) => delete a.levels[0].description,
    blankDescription: ([a]) => a.levels[0].description = "  ",
    malformedAlias: ([a]) => a.levels[0].alias = "bad",
    oversizedId: ([a]) => a.id = 100000000,
    missingLevel: ([a]) => a.levels.pop(),
    duplicateStars: ([a]) => a.levels[1].stars = 0,
    negativeStars: ([a]) => a.levels[0].stars = -1,
    fractionalStars: ([a]) => a.levels[1].stars = 1.5,
    excessiveStars: ([a]) => a.levels.at(-1).stars = 6
})) {
    test("reject " + label, () => {
        const data = structuredClone(snapshot);
        change(data.traits);
        assert.throws(() => validateTraits(data), assert.AssertionError);
    });
}

test("local trait icon coverage", async t => {
    let available = 0;
    for (const {icon} of snapshot.traits) {
        if (icon == null) continue;
        assert.match(icon, /^assets\/icons\/traits\/[\w-]+\.png$/);
        const bytes = await readFile(new URL("../" + icon, import.meta.url));
        assert.equal(bytes.toString("hex",0,8), "89504e470d0a1a0a");
        assert(bytes.length > 32 && bytes.readUInt32BE(16) && bytes.readUInt32BE(20));
        available++;
    }
    if (!available) return t.skip("0/50 mapped icons, no files to verify");
    assert.equal(available,snapshot.traits.length);
});
