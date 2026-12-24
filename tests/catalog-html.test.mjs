import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { files, moduleRevision, renderIndex } from '../tools/build-html.mjs';
import { legacyDestination, pageFile, pageForSection, pages } from '../js/app/pages.js';

test('legacy links keep subdirectories, IDs, share state and anchors without routing outside the site', () => {
    for (const [name, {section, mode}] of Object.entries(pages)) {
        assert.equal(pageForSection(section, mode), name);
        const url = legacyDestination('https://example.org/site/?tab=' + name + '&id=3507&build=a%2Bb#view');
        assert.equal(url.href, 'https://example.org/site/' + pageFile(name) + '?id=3507&build=a%2Bb#view');
    }
    for (const tab of ['constructor', '__proto__', '//example.net']) {
        assert.equal(legacyDestination('https://example.org/?tab=' + tab), null);
    }
});

test('module revisions ignore checkout line endings but track code changes', () => {
    assert.equal(moduleRevision('a\r\nb\r\n'), moduleRevision('a\nb\n'));
    assert.notEqual(moduleRevision('a\nb\n'), moduleRevision('a\nc\n'));
});

test('gem consumers and their shared assets use versioned URLs', () => {
    for (const page of ['training', 'builds', 'plaza']) {
        const { imports } = JSON.parse(renderIndex(page).match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
        for (const name of ['shared/assets', 'training/gems', 'seer-training-export', 'seer-training',
            'account/training-builds', 'training/share-config', 'training/skill-loadout', 'training/skill-editor',
            'training/gem-picker', 'training/build-preview', 'training/export-layout']) {
            const path = './js/' + name + '.js';
            const source = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
            assert.equal(imports[path], path + '?v=' + moduleRevision(source));
        }
    }
});

test('pet search modules get versioned URLs on all three search pages', () => {
    for (const page of ['home', 'pet', 'training']) {
        const { imports } = JSON.parse(renderIndex(page).match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
        for (const name of ['seer-lookup', 'lookup/pet-filters', 'shared/pet-search', 'training/pet-search', 'training/pet-picker', 'data/pet-catalog-snapshot']) {
            const path = './js/' + name + '.js';
            assert.ok(imports[path]?.startsWith(path + '?v='), page + ': ' + path);
            assert.match(imports[path], /\?v=[a-f0-9]{16}$/);
        }
    }
});

for (const [file, page] of files) {
    test(file + ' matches the preview and contains only its own feature', () => {
        const html = renderIndex(page);
        const published = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
        assert.ok(published.replaceAll('\r\n', '\n') === html, 'Run npm run build:html');
        assert.doesNotMatch(html, /\{\{\w+\}\}|<!-- catalog:/);
        const preview = html.match(/<template id="pet-preview-template">([\s\S]*?)<\/template>/);
        assert.equal(Boolean(preview), ['home', 'competitive', 'peak', 'effect', 'favorites'].includes(page));
        if (preview) {
            const markup = renderIndex('preview');
            if (page === 'favorites') {
                assert.doesNotMatch(html, /19-pet-catalog\.css/);
                assert.equal(preview[1], markup.slice(markup.indexOf('\n') + 1));
            } else assert.equal(preview[1], markup);
            assert.match(preview[1], /id="seer-related-skins-close"/);
            assert.match(preview[1], /id="seer-pet-info-close"/);
        }
        const activeHtml = preview ? html.replace(preview[0], '') : html;
        const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
        assert.equal(new Set(ids).size, ids.length);
        if (page === 'admin') {
            assert.ok(ids.includes('admin-workspace'));
            assert.ok(!ids.includes('staff-login-trigger'));
            return;
        }
        if (page === 'effect-redirect') {
            assert.ok(html.includes('location.replace("./effect.html" + location.search + location.hash)'));
            assert.equal(ids.length, 0);
            return;
        }
        const section = page === 'preview' ? pages.pet.section : pages[page].section;
        for (const feature of Object.values(pages)) {
            assert.equal(activeHtml.includes(' id="' + feature.section + '"'), feature.section === section, feature.section);
        }
        if (page !== 'preview') assert.ok(html.includes('data-page="' + page + '"'));
        if (page === 'effect') assert.doesNotMatch(html, /skill-mobile-notice|effect-mobile-notice\.js/);
        if (page === 'home') assert.doesNotMatch(activeHtml, /catalog\.css|12-training|15-damage|18-competitive/);
    });
}
