import test from 'node:test';
import assert from 'node:assert/strict';
import { hasPetTypeFilter, matchesPetTypeFilter, matchesPetSearchQuery, sortPetResults } from '../js/lookup/pet-filters.js';
import { readFileSync } from 'node:fs';
import { withPetAliases } from '../js/data/pet-catalog-snapshot.js';
import { createTrainingPetIndex } from '../js/training/pet-search.js';

const combinations = [{ id: 1, isDouble: false }, { id: 2, isDouble: true }, { id: 3, isDouble: false }];
const all = { category: 'all', typeId: null };
const normalize = text => text.replaceAll('聖', '圣').replaceAll('靈', '灵');

test('all attributes includes single, double and missing-type records without starting a filter', () => {
    assert.equal(hasPetTypeFilter(all), false);
    for (const typeId of [1, 2, 3, null]) assert.equal(matchesPetTypeFilter({ typeId }, all, combinations), true);
});

test('category and exact-attribute filtering accept expanded and catalog records', () => {
    assert.equal(matchesPetTypeFilter({ type: { id: 2 } }, { category: 'double', typeId: null }, combinations), true);
    assert.equal(matchesPetTypeFilter({ typeId: 2 }, { category: 'single', typeId: null }, combinations), false);
    assert.equal(matchesPetTypeFilter({ typeId: 3 }, { category: 'single', typeId: 1 }, combinations), false);
    assert.equal(matchesPetTypeFilter({ typeId: 1 }, { category: 'single', typeId: 1 }, combinations), true);
    assert.equal(matchesPetTypeFilter({}, { category: 'single', typeId: null }, combinations), false);
});

test('partial names intersect with attributes across traditional and simplified input', () => {
    const pets = [{ name: '圣灵甲', typeId: 1 }, { name: '聖靈乙', typeId: 2 }, { name: '其他', typeId: 1 }];
    const matches = pets.filter(pet => matchesPetSearchQuery(pet, ' 聖靈 ', normalize)
        && matchesPetTypeFilter(pet, { category: 'single', typeId: null }, combinations));
    assert.deepEqual(matches, [pets[0]]);
    assert.equal(matchesPetSearchQuery({ name: 'ABC' }, 'bc', normalize), true);
    assert.equal(matchesPetSearchQuery({}, '', normalize), true);
});

test('sorting covers the complete result set without mutating the cached catalog', () => {
    const pets = Array.from({ length: 45 }, (_, i) => ({ id: i + 1, name: `精靈 ${45 - i}` }));
    assert.deepEqual(sortPetResults(pets, 'id-desc').slice(0, 3).map(p => p.id), [45, 44, 43]);
    assert.deepEqual(sortPetResults(pets, 'id-asc').slice(20, 23).map(p => p.id), [21, 22, 23]);
    assert.deepEqual(sortPetResults(pets, 'name').slice(0, 3).map(p => p.id), [45, 44, 43]);
    assert.deepEqual(pets.map(p => p.id), Array.from({ length: 45 }, (_, i) => i + 1));
    const tied = [{ id: 9, name: 'A' }, { id: 3, name: 'a' }];
    assert.deepEqual(sortPetResults(tied, 'name').map(p => p.id), [3, 9]);
});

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
