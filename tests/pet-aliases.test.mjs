import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withPetAliases } from '../js/data/pet-catalog-snapshot.js';
import { createTrainingPetIndex } from '../js/training/pet-search.js';
import { matchesPetSearchQuery } from '../js/lookup/pet-filters.js';

test('manual aliases use known pet IDs and searchable text', () => {
    const read = name => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url)));
    const pets = new Map(read('pet-catalog').pets.map(pet => [pet.id, pet.name]));
    for (const [id, { name, aliases }] of Object.entries(read('pet-aliases'))) {
        assert.equal(pets.get(Number(id)), name, id);
        assert.ok(Array.isArray(aliases) && aliases.length && new Set(aliases).size === aliases.length, id);
        for (const alias of aliases) assert.ok(alias.trim() === alias && alias, id);
    }
});

test('numeric aliases preserve leading zeros and coexist with direct IDs', () => {
    const pets = [{ id: 4797, name: '极渊DS-001', searchAliases: ['001'] }, { id: 1, name: '布布種子' }];
    const search = createTrainingPetIndex(pets, s => s);
    assert.deepEqual(search('001'), [pets[1], pets[0]]);
    assert.deepEqual(search('1'), [pets[1]]);
    assert.ok(pets.every(pet => matchesPetSearchQuery(pet, '001', s => s)));
    assert.equal(matchesPetSearchQuery(pets[0], '01', s => s), false);
});

test('aliases can match multiple pets without changing names, IDs or the snapshot', () => {
    const catalog = { pets: [{ id: 1, name: '甲' }, { id: 2, name: '乙' }] };
    const entry = { aliases: ['團長'] };
    const { pets } = withPetAliases(catalog, { 1: entry, 2: entry });
    const simplify = s => s.replace('團長', '团长');
    const search = createTrainingPetIndex(pets, simplify);
    assert.deepEqual(search('团长'), pets);
    assert.ok(pets.every(pet => matchesPetSearchQuery(pet, '团长', simplify)));
    assert.deepEqual(search('甲'), search('1'));
    assert.equal(catalog.pets[0].searchAliases, undefined);
    assert.equal(withPetAliases(catalog, null), catalog);
});
