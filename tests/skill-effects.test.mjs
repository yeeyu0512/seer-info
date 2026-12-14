import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { prepareSkillEffects } from "../tools/prepare-skill-effects.mjs";

test("skill effects reuse the published snapshot until 18:00 UTC+8 and retry an incomplete refresh", async t => {
    const dir = await mkdtemp(join(tmpdir(), "skill-effects-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const path = pathToFileURL(join(dir, "effects.json"));
    const cutoff = Date.parse("2026-12-14T10:00:00Z");
    const previous = { 5: true, 833: false, count: 2, updatedAt: cutoff - 3600000 };
    let requests = 0;
    const read = async url => {
        if (typeof url === "string") return previous;
        requests++;
        return { count: 2, results: [{ id: 5, pve_effective: true }] };
    };
    const run = (now, source = read) => prepareSkillEffects({ daily: true, path, now, read: source });
    assert.deepEqual(await run(cutoff - 1), previous);
    assert.equal(requests, 0);
    assert.deepEqual(await run(cutoff), previous);
    assert.equal(requests, 1);
    const fresh = await run(cutoff + 1, async url => {
        if (typeof url === "string") throw new Error("Offline");
        const offset = Number(url.searchParams.get("offset"));
        return { count: 201, results: Array.from({ length: offset ? 1 : 200 },
            (_, i) => ({ id: offset + i + 1, pve_effective: offset === 0 })) };
    });
    assert.equal(fresh[201], false);
    assert.equal(fresh[1], true);
    assert.deepEqual(await run(cutoff + 1000), fresh);
    assert.equal(requests, 1);
    assert.deepEqual(JSON.parse(await readFile(path, "utf8")), fresh);
});
