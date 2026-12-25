import { appendFileSync } from 'node:fs';
import { basename } from 'node:path';

const name = basename(process.argv[1] ?? '', '.mjs');
const summary = name.startsWith('prepare-') && process.env.GITHUB_STEP_SUMMARY;
const notes = [];
let fallback = false;
let failure;

export function note(message) {
    notes.push(message);
}

export function reused(message) {
    fallback = true;
    note(message);
    if (summary) console.warn('::warning::' + name + ' 沿用舊版或延後同步 ' +
        message.replaceAll('%', '%25').replace(/[\r\n]/g, ' '));
}

if (summary) {
    process.on('uncaughtExceptionMonitor', error => { failure = error.message; });
    process.once('exit', code => {
        const result = code ? '失敗' : fallback ? '回退或延後' : '完成';
        if (code) note(failure || 'exit ' + code);
        const lines = notes.map(line => '- ' + line.replace(/[\r\n<>]/g, ' '));
        appendFileSync(summary, ['### ' + name + ' — ' + result, ...lines, '', ''].join('\n'));
    });
}
