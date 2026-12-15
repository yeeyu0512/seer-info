const number = /\d+(?:\.\d+)?%?/g;

export function soulmarkLines(record) {
    const source = [record?.desc, record?.analyze_desc, record?.desc_formatting_adjustment]
        .find(value => typeof value === "string" && value.trim());
    return (source || "").replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/?(?:indent|sprite|color|b|size|i)(?:=[^>]*)?>|\[(?:sprite\s+[^\]]+|\/?color(?:=[^\]]*)?)\]/gi, "")
        .replace(/\{([^{}]+)\}/g, "$1").split(/[|\r\n]+/)
        .map(line => line.trim().replace(/[;；]+$/, "")).filter(Boolean);
}

// Position-based soulmarks may omit section headings entirely.
function positionHeading(line) {
    if (/^自身存活[于於]出[戰战][陣阵]容/.test(line)) return "出戰陣容";
    const match = line.match(/^(?:自身|己方)的?(相[邻鄰]|隔位|首位|末位)的?精[灵靈]/);
    return match ? match[1] + "精靈" : "";
}

export function soulmarkVersions(records) {
    const versions = records.map(({ reference, record }) => ({
        id: record?.id ?? reference.id, record, lines: soulmarkLines(record)
    }));
    for (const version of versions) {
        const original = versions.find(other => other !== version &&
            (version.record?.from?.id === other.id || other.record?.intensified_to?.id === version.id));
        if (original) {
            original.after = version;
            version.before = original;
        }
    }
    for (const version of versions) {
        version.label = version.before || version.record?.intensified ? "強化後"
            : version.after || version.record?.intensified_to ? "強化前"
                : version.record?.is_adv ? "進階魂印" : "魂印";
    }
    return versions.sort((a, b) => Number(!!a.before) - Number(!!b.before));
}

// Only compare unambiguous, corresponding lines. Effect arguments alone do not identify units.
export function compareSoulmarkLine(line, otherLines = []) {
    const shape = text => text.replace(number, token => token.endsWith("%") ? "#%" : "#");
    const candidates = otherLines.filter(other => shape(other) === shape(line));
    if (candidates.length !== 1 || candidates[0] === line) return [{ text: line }];
    const previous = candidates[0].match(number) || [];
    const parts = [];
    let start = 0, index = 0;
    for (const match of line.matchAll(number)) {
        const other = previous[index++];
        if (match[0] === other) continue;
        if (start < match.index) parts.push({ text: line.slice(start, match.index) });
        parts.push({ text: match[0], other });
        start = match.index + match[0].length;
    }
    if (start < line.length) parts.push({ text: line.slice(start) });
    return parts;
}

export function soulmarkBossStatus(lines, fallback) {
    const notes = lines.join("").replace(/\s+/g, "").replace(/无/g, "無").toLowerCase();
    if (/部分(?:效果)?(?:對|对)?boss有效|boss部分有效/.test(notes) ||
        (/boss有效/.test(notes) && /boss無效/.test(notes))) return "partial";
    const ending = notes.match(/(?:^|[（(])boss([有無])效[）)]?[。.]?$/);
    if (ending) return ending[1] === "有";
    return typeof fallback === "boolean" ? fallback : undefined;
}

export function renderSoulmark(card, version, convert, renderTerms) {
    const { record, id, lines, before, after } = version;
    const header = document.createElement("div");
    header.className = "soulmark-heading";
    if (card.firstElementChild) header.append(card.firstElementChild);
    const title = document.createElement("strong");
    title.textContent = record?.name ? convert(record.name) : `魂印 #${id}`;
    const badge = document.createElement("span");
    badge.className = "soulmark-boss";
    const flag = [647, 1825].includes(Number(id)) ? "partial"
        : soulmarkBossStatus(lines, record?.pve_effective);
    badge.textContent = flag === "partial" ? "BOSS 部分有效"
        : flag === true ? "BOSS 有效" : flag === false ? "BOSS 無效" : "BOSS 未確認";
    if (flag !== undefined) badge.dataset.effective = String(flag);
    header.append(title, badge);
    card.append(header);
    let section;
    const other = before || after;
    const hasHeadings = lines.some(line => /^\[/.test(line));
    for (const line of lines) {
        const heading = line.match(/^\[([^\]]+)\]\s*[:：]?$/);
        const group = heading?.[1] || (!hasHeadings && positionHeading(line));
        if (!section || group) {
            section = document.createElement("div");
            section.className = "seer-pet-soulmark";
            card.append(section);
        }
        if (group) {
            const label = document.createElement("strong");
            label.textContent = convert(group);
            section.append(label);
            if (heading) continue;
        }
        if (typeof flag === "boolean" && /^[（(]boss[有无無]效[）)]$/i.test(line) &&
            flag === line.includes("有") && lines.length > 1) continue;
        const row = document.createElement("p");
        for (const { text, other: value } of compareSoulmarkLine(line, other?.lines)) {
            const part = document.createElement(value ? "mark" : "span");
            if (value) {
                part.textContent = before ? `${value} → ${text}` : text;
                part.title = `${other.label}：${value}`;
            } else renderTerms(part, convert(text));
            row.append(part);
        }
        section.append(row);
    }
    if (!lines.length) {
        const empty = document.createElement("p");
        empty.className = "seer-pet-info-message";
        empty.textContent = "魂印描述未提供。";
        card.append(empty);
    }
}
