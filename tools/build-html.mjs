import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { pages, pageFile } from '../js/app/pages.js';

function source(name) {
    return readFileSync(new URL('../pages/' + name + '.html', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
}

// Windows checkouts and Linux builds must produce identical import maps.
export function moduleRevision(sourceText) {
    return createHash('sha256').update(sourceText.replaceAll('\r\n', '\n')).digest('hex').slice(0, 16);
}

// Give changed modules distinct cache keys while keeping one shared instance per page.
function snapshotImports() {
    return [
        'shared/assets', 'seer-training', 'seer-training-export', 'seer-mintmarks',
        'account/training-builds', 'data/training-snapshot', 'training/share-config',
        'training/build-dialogs', 'training/build-preview', 'training/template', 'training/skill-editor', 'training/skill-loadout',
        'data/training-traits', 'data/training-trait-notes', 'training/trait-picker',
        'training/gems', 'training/gem-picker', 'training/mintmark-picker',
        'training/export-data', 'training/export-layout', 'training/export-preview',
        'training/plaza', 'training/plaza-composer',
        'app/navigation', 'app/pages', 'app/peak', 'app/peak-scatter', 'data/peak-snapshots', 'app/home', 'app/home-weekly', 'app/effect-lookup', 'lookup/repository',
        'seer-lookup', 'lookup/pet-filters', 'shared/pet-search', 'training/pet-search', 'training/pet-picker',
        'data/skill-snapshot', 'data/pet-catalog-snapshot', 'data/weekly-updates', 'shared/weekly-badge'
    ].map(name => {
        const path = './js/' + name + '.js';
        const revision = moduleRevision(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
        return '                "' + path + '": "' + path + '?v=' + revision + '",';
    }).join('\n');
}

const catalog = ['pet', 'skin', 'mintmark', 'suit', 'effect', 'abnormal'];
const catalogStyle = '    <link rel="stylesheet" href="./css/catalog.css?v=20261218_list_badge">';
const tools = ['peak', 'competitive', 'types', 'training', 'damage'];
const stylesBySection = {
    11: ['types','damage'], 12: ['training','builds','plaza'], 14: ['about'], 15: ['damage'],
    17: ['abnormal'], 18: ['competitive'], 19: ['pet','skin'], 23: ['changelog']
};
function styles(page) {
    const css = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
    return [...css.matchAll(/@import url\("\.\/(sections\/(\d+)[^"]+)"\)/g)]
        .filter(([, , number]) => !stylesBySection[+number] || stylesBySection[+number].includes(page))
        .map(([, path]) => '    <link rel="stylesheet" href="./css/' + path + '">').join('\n');
}

const components = (...names) => names.map(name => source('components/' + name)).join('\n');
const petDialogs = () => components('pet-dialogs', 'pet-types');
export const files = new Map(Object.keys(pages).map(page => [pageFile(page), page]));
files.set('effect-lookup.html', 'effect-redirect');
files.set('admin.html', 'admin');
files.set('pet-preview.html', 'preview');

function withAccountMenu(template, staffLogin = '') {
    const menu = components('account-menu').trimEnd().replace('{{staffLogin}}', staffLogin);
    return template.replace('{{accountMenu}}', menu);
}

const previewContent = () => source('catalog/pet-skin') + components('pet-dialogs');

export function renderIndex(page = 'home') {
    if (page === 'admin') return withAccountMenu(source('admin'));
    if (page === 'effect-redirect') return source('effect-redirect');
    if (page === 'preview') return '<link rel="stylesheet" href="./css/sections/19-pet-catalog.css">\n' +
        previewContent();
    const isCatalog = catalog.includes(page);
    const libraryStyles = ['favorites','builds','plaza'].includes(page) && [
        ...(page === 'plaza' ? [] : ['    <meta name="robots" content="noindex">']),
        catalogStyle,
        '    <link rel="stylesheet" href="./css/favorites.css">',
        ...(page === 'favorites' ? [] : ['    <link rel="stylesheet" href="./css/builds.css">']),
        ...(page === 'plaza' ? ['    <link rel="stylesheet" href="./css/plaza.css">'] : [])
    ].join('\n');
    const content = isCatalog
        ? source('catalog/navigation') + source('catalog/' + (pages[page].mode ? 'pet-skin' : page))
        : source(tools.includes(page) ? 'tools/' + page : page);
    const dialogs = {
        home: () => components('home-dialogs'),
        pet: petDialogs, skin: petDialogs,
        types: () => components('type-picker'), damage: () => components('type-picker'),
        training: () => components('pet-types')
    };
    const preview = ['home', 'effect', 'competitive', 'peak', 'favorites'].includes(page)
        ? '<template id="pet-preview-template">' + (page === 'favorites' ? previewContent() : renderIndex('preview')) + '</template>' : '';
    const slots = {
        snapshotImports: snapshotImports(), page, styles: styles(page), content, dialogs: (dialogs[page]?.() || '') + preview,
        skipLink: page === 'privacy' ? '    <a class="privacy-skip" href="#privacy-content">跳至隱私權政策內容</a>\n' : '',
        pageStyle: page === 'peak' ? '    <link rel="stylesheet" href="./css/peak.css">' : libraryStyles ? libraryStyles : page === 'download' ? '    <link rel="stylesheet" href="./css/download.css">' : page === 'privacy' ? '    <link rel="stylesheet" href="./css/privacy.css">' : page === 'effect' ? catalogStyle + '\n    <link rel="stylesheet" href="./css/effect-lookup.css?v=20261217_type_icons">' : isCatalog ? catalogStyle : page === 'result' ? '    <meta name="robots" content="noindex, follow">\n    <link rel="stylesheet" href="./css/result.css?v=20261214_catalog">' : '',
        header: withAccountMenu(components('header'), components('staff-login').trimEnd().replace(/^/gm, '                        ')),
        footer: components('scroll-actions', 'footer'),
        login: components('login'), player: components('player')
    };
    const html = source('index').replace(/\{\{(\w+)\}\}/g, (_, key) => slots[key]);
    if (page === 'home') return html;
    const description = page === 'download' ? 'Seer Info App 目前只規劃推出 Android 版，正式推出後將提供下載連結與安裝說明。'
        : page === 'privacy'
        ? '了解賽爾號資訊站對管理員帳號、台服與陸服玩家查詢、瀏覽器儲存及第三方服務相關資訊的處理方式。'
        : '收錄賽爾號資訊站的功能更新、調整與修正。';
    const pageHtml = ['changelog', 'privacy', 'download'].includes(page)
        ? html.replace(/((?:name|property)="(?:og:)?description" content=")[^"]+/g, '$1' + description)
        : html;
    const metadata = page === 'privacy' ? pageHtml.replace('property="og:type" content="website"', 'property="og:type" content="article"') : pageHtml;
    return metadata.replaceAll('賽爾號資訊站｜精靈圖鑑、模擬培養與實用工具', pages[page].title + '｜賽爾號資訊站')
        .replace(/(rel="canonical" href="|property="og:url" content=")https:\/\/seerinfo\.app\//g,
            '$1https://seerinfo.app/' + pageFile(page));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    for (const [file, page] of files) writeFileSync(new URL('../' + file, import.meta.url), renderIndex(page));
}
