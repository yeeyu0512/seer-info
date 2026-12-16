import test from "node:test";
import assert from "node:assert/strict";
import { advanceForPet } from "../tools/prepare-effect-lookup.mjs";
import { loadPetInfoSections } from "../js/lookup/pet-info-loader.js";

const pet = {id:3156, advance:{id:19}};
const base_stats = {hp:168, atk:70, def:114, sp_atk:138, sp_def:114, spd:136, total:740};
const record = {id:19, pet:{id:3156}, base_stats};

test("detail generation rejects missing, mismatched or incomplete advance stats", () => {
    assert.equal(advanceForPet({id:1}, new Map()), undefined);
    for (const row of [undefined, {...record,pet:{id:1}}, {...record,base_stats:{...base_stats,total:650}},
        {...record,base_stats:{...base_stats,hp:null}}]) {
        assert.throws(() => advanceForPet(pet,new Map([[19,row]])), /Invalid advance/);
    }
});

test("catalog uses embedded stats and falls back for older or damaged records", async () => {
    const embedded = advanceForPet(pet,new Map([[19,record]]));
    assert.deepEqual(embedded,{id:19,base_stats});
    for (const advance of [embedded,pet.advance,{id:19,base_stats:{hp:168}}]) {
        let requests = 0, displayed;
        const noop = () => {};
        await loadPetInfoSections({
            petId:pet.id, isCurrent:()=>true, fetchDetails:()=>({...pet,advance}),
            fetchForm:noop, onForm:noop, onBase:noop, onSkills:noop, onSoulmarks:noop, onItems:noop,
            fetchRelated:(_,resource)=>{
                if (resource !== "pet_advance") return [];
                requests++;
                return [{record}];
            },
            onAdvance:rows=>{ displayed = rows[0].record.base_stats; },
            onError:assert.fail
        });
        assert.equal(requests,advance === embedded ? 0 : 1);
        assert.deepEqual(displayed,base_stats);
    }
});
