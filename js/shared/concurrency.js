export async function mapWithConcurrency(items, concurrency, mapper) {
    const results = new Array(items.length);
    let nextIndex = 0;
    const workerCount = Math.min(concurrency, items.length);

    await Promise.all(Array.from({ length: workerCount }, async () => {
        while (nextIndex < items.length) {
            const index = nextIndex;
            nextIndex += 1;
            results[index] = await mapper(items[index]);
        }
    }));

    return results;
}

export function createConcurrencyLimiter(limit) {
    let active = 0;
    const queue = [];
    function next() {
        if (active >= limit || !queue.length) return;
        active += 1;
        const { task, resolve, reject } = queue.shift();
        Promise.resolve().then(task).then(resolve, reject).finally(() => {
            active -= 1;
            next();
        });
    }
    return task => new Promise((resolve, reject) => {
        queue.push({ task, resolve, reject });
        next();
    });
}
