export async function fetchChangelog() {
    const response = await fetch(
        new URL("../../data/changelog.json", import.meta.url)
    );

    if (!response.ok) {
        throw new Error(`Changelog request failed: ${response.status}`);
    }

    const data = await response.json();

    if (!Array.isArray(data.entries)) {
        throw new Error("Invalid changelog data");
    }

    const entries = data.entries
        .filter(entry =>
            entry &&
            typeof entry.date === "string" &&
            /^\d{4}-\d{2}-\d{2}$/.test(entry.date) &&
            typeof entry.title === "string" &&
            entry.title.trim()
        )
        .sort((a, b) => b.date.localeCompare(a.date));

    if (!entries.length) {
        throw new Error("No changelog entries");
    }
    return entries;
}

// The fetcher returns entries newest-first. Keep each calendar month together.
export function partitionChangelog(entries) {
    const latestMonth = entries[0]?.date.slice(0, 7);
    const recent = [];
    const years = new Map();
    for (const entry of entries) {
        const month = entry.date.slice(0, 7);
        if (month === latestMonth) {
            recent.push(entry);
            continue;
        }
        const year = month.slice(0, 4);
        if (!years.has(year)) years.set(year, new Map());
        const months = years.get(year);
        if (!months.has(month)) months.set(month, []);
        months.get(month).push(entry);
    }
    return { latestMonth, recent, years };
}
