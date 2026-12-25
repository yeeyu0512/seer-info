import { setTimeout as sleep } from 'node:timers/promises';

const retryable = new Set([408, 429, 500, 502, 503, 504]);
const network = new Set(['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EPIPE', 'EAI_AGAIN', 'ENETUNREACH',
    'EHOSTUNREACH', 'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT']);
const queue = [];
let slots = 4;

function retryAfter(value) {
    if (!value) return 0;
    if (/^\d+$/.test(value)) return Number(value) * 1000;
    return Math.max(0, Date.parse(value) - Date.now()) || 0;
}

function publicUrl(url) {
    const safe = new URL(url);
    safe.username = safe.password = safe.hash = '';
    for (const key of [...safe.searchParams.keys()]) {
        if (!['sha', 'ref', 'per_page', 'until', 'limit', 'offset', 'expand'].includes(key)) safe.searchParams.delete(key);
    }
    return safe.href;
}

export function createReader({ request = fetch, wait = sleep, log = console.info, text = false } = {}) {
    async function attempt(url, accept) {
        const label = publicUrl(url);
        const deadline = Date.now() + 120000;
        for (let retry = 0; ; retry++) {
            const start = Date.now();
            let response;
            try {
                response = await request(url, { headers: { Accept: accept }, cache: 'no-store',
                    signal: AbortSignal.timeout(Math.min(30000, Math.max(1, deadline - start))) });
                if (!response.ok) {
                    await response.body?.cancel();
                    throw Error();
                }
                const data = text ? await response.text() : await response.json();
                log(label + ' HTTP ' + response.status + ' ' + (Date.now() - start) + 'ms retry=' + retry);
                return data;
            } catch (error) {
                const status = response?.status;
                const code = error.cause?.code ?? error.code;
                const timeout = error.name === 'TimeoutError';
                const transient = response && !response.ok ? retryable.has(status) : timeout || network.has(code);
                const reason = response && !response.ok ? 'HTTP error' : timeout ? 'timeout' :
                    network.has(code) ? code : error instanceof SyntaxError ? 'invalid JSON' : 'request failed';
                const delay = Math.max(retryAfter(response?.headers?.get('retry-after')),
                    1000 * 2 ** retry + Math.floor(Math.random() * 500));
                const message = label + ' HTTP ' + (status ?? '-') + ' ' + (Date.now() - start) + 'ms retry=' + retry + ' ' + reason;
                if (!transient || retry >= 3 || Date.now() + delay >= deadline) {
                    log(message + ' final');
                    throw Object.assign(Error(message), { status, transient });
                }
                log(message + ' waiting ' + delay + 'ms');
                await wait(delay);
            }
        }
    }

    return async url => {
        if (slots) slots--;
        else await new Promise(resolve => queue.push(resolve));
        try {
            try {
                return await attempt(url, 'application/json');
            } catch (error) {
                const pinned = String(url).match(/^https:\/\/raw\.githubusercontent\.com\/SeerAPI\/api-data\/([a-f0-9]{40})\/(data\/[\w/-]+\.json)$/i);
                if (!error.transient || !pinned) throw error;
                const [, sha, path] = pinned;
                return await attempt('https://api.github.com/repos/SeerAPI/api-data/contents/' + path + '?ref=' + sha,
                    'application/vnd.github.raw+json');
            }
        } finally {
            if (queue.length) queue.shift()();
            else slots++;
        }
    };
}

export const readJson = createReader();
export const readText = createReader({ text: true });
