import test from "node:test";
import assert from "node:assert/strict";
import { canTrainPet, createTrainingPetEntry, parseTrainingPetId, trainingPetHref } from "../js/training/pet-entry.js";
import { zeroStats } from "../js/seer-training-core.js";

const pet = id => ({ id, base_stats: { ...zeroStats(), hp: 155 } });

test("catalog link transfers the exact form in a relative, pet-only URL", () => {
    assert.equal(trainingPetHref(pet(3311)), "training.html?pet=3311");
    assert.equal(trainingPetHref(pet(13311)), "training.html?pet=13311");
    assert.equal(new URL(trainingPetHref(pet(13311)), "https://example.test/seer-info/pet.html").pathname, "/seer-info/training.html");
    for (const id of ["", "0", "01", "1e2", " 2 ", "-1", "123456789", "4&build=a"]) assert.equal(parseTrainingPetId(id), null);
    for (const record of [null, {}, { ...pet(3311), is_hidden: true }, { id: 3311, base_stats: { hp: 155 } }]) {
        assert.equal(canTrainPet(record), false);
        assert.equal(trainingPetHref(record), null);
    }
});

test("newer entry or direct user selection cancels stale requests; errors remain editable", async () => {
    const chosen=[], statuses=[], requests=[];
    const entry=createTrainingPetEntry({
        fetchPet: id => new Promise((resolve, reject) => requests.push({id, resolve, reject})),
        selectPet: record => chosen.push(record.id),
        onStatus: (_,state) => statuses.push(state)
    });
    const old=entry.restore("3311"), sp=entry.restore("13311");
    assert.deepEqual(requests.map(r=>r.id),[3311,13311]);
    requests[1].resolve(pet(13311)); await sp;
    requests[0].resolve(pet(3311)); await old;
    assert.deepEqual(chosen,[13311]);
    const cancelled=entry.restore("3311");
    entry.cancel(); requests[2].resolve(pet(3311)); await cancelled;
    assert.equal(statuses.at(-1),"cancelled");
    const failed=entry.restore("3311");
    requests[3].reject(new Error("temporary")); await failed;
    assert.equal(statuses.at(-1),"error");
    const mismatched=entry.restore("3311");
    requests[4].resolve(pet(13311)); await mismatched;
    assert.equal(statuses.at(-1),"error");
    await entry.restore("bad");
    assert.equal(statuses.at(-1),"error");
    assert.equal(requests.length,5);
    assert.deepEqual(chosen,[13311]);
});
