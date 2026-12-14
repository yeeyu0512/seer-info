import { fetchChangelog, partitionChangelog } from "../data/changelog.js";

function appendDetails(parent, values, forceList = false) {
    if (!Array.isArray(values)) return;
    const entries = values.filter(detail => typeof detail === "string" ? detail.trim()
        : typeof detail?.text === "string" && detail.text.trim());
    if (!entries.length) return;
    const paragraph = entries.length === 1 && typeof entries[0] === "string" && !forceList;
    const details = document.createElement(paragraph ? "p" : "ul");
    details.className = paragraph ? "changelog-description" : "changelog-details";
    if (paragraph) details.textContent = entries[0];
    else entries.forEach(detail => {
        const item = document.createElement("li");
        if (typeof detail === "string") item.textContent = detail;
        else {
            const label = document.createElement("span");
            label.className = "changelog-group-label";
            label.textContent = detail.text;
            item.append(label);
            appendDetails(item, detail.details, true);
        }
        details.append(item);
    });
    parent.append(details);
}

function createEntry(entry, open) {
    const row = document.createElement("li");
    row.dataset.updateDate = entry.date;
    const card = document.createElement("details");
    card.className = "changelog-disclosure changelog-entry";
    card.open = open;
    const summary = document.createElement("summary");
    const date = document.createElement("time");
    date.dateTime = entry.date;
    date.textContent = entry.date.replaceAll("-", "/");
    const title = document.createElement("span");
    title.className = "changelog-title";
    title.textContent = entry.title;
    const arrow = document.createElement("span");
    arrow.className = "changelog-arrow";
    arrow.setAttribute("aria-hidden", "true");
    summary.append(date, title, arrow);
    const body = document.createElement("div");
    body.className = "changelog-body";
    appendDetails(body, entry.details);
    if (!body.hasChildNodes()) {
        const empty = document.createElement("p");
        empty.textContent = "這則紀錄沒有補充說明。";
        body.append(empty);
    }
    card.append(summary, body);
    row.append(card);
    return row;
}

function formatMonth(month) {
    const [year, number] = month.split("-");
    return year + " 年 " + Number(number) + " 月";
}

function createMonth(month, entries) {
    const card = document.createElement("details");
    card.className = "changelog-disclosure changelog-month";
    card.dataset.month = month;
    const summary = document.createElement("summary");
    const label = document.createElement("span");
    label.textContent = formatMonth(month);
    const count = document.createElement("span");
    count.className = "changelog-archive-count";
    count.textContent = entries.length + " 則";
    const arrow = document.createElement("span");
    arrow.className = "changelog-arrow";
    arrow.setAttribute("aria-hidden", "true");
    summary.append(label, count, arrow);
    const list = document.createElement("ol");
    list.className = "changelog-timeline changelog-month-timeline";
    list.setAttribute("role", "list");
    list.setAttribute("aria-label", label.textContent + "更新紀錄");
    card.append(summary, list);

    // Mount on first interaction so opening can animate to the actual content height.
    function fill() {
        list.append(...entries.map(entry => createEntry(entry, false)));
    }
    summary.addEventListener("click", fill, { once: true });
    card.addEventListener("toggle", () => {
        if (card.open && !list.childElementCount) {
            summary.removeEventListener("click", fill);
            fill();
        }
    });
    return card;
}

function renderArchive(container, years) {
    const target = document.getElementById("changelog-months");
    target.replaceChildren(...Array.from(years, ([year, months], index) => {
        const group = document.createElement("div");
        group.className = "changelog-month-group";
        group.append(...Array.from(months, ([month, entries]) => createMonth(month, entries)));
        if (years.size === 1) return group;

        const disclosure = document.createElement("details");
        disclosure.className = "changelog-disclosure changelog-year";
        disclosure.open = index === 0;
        const summary = document.createElement("summary");
        summary.textContent = year + " 年";
        const arrow = document.createElement("span");
        arrow.className = "changelog-arrow";
        arrow.setAttribute("aria-hidden", "true");
        summary.append(arrow);
        disclosure.append(summary, group);
        return disclosure;
    }));
    container.hidden = years.size === 0;
}

function initChangelogViews() {
    const toggle = document.getElementById("changelog-view-toggle");
    const updates = document.getElementById("changelog-updates-view");
    const issues = document.getElementById("changelog-issues-view");
    const title = document.getElementById("changelog-title");
    const intro = document.getElementById("changelog-intro");
    const updatesTitle = title.textContent;
    const updatesIntro = intro.textContent;

    toggle.addEventListener("click", () => {
        const showIssues = issues.hidden;
        updates.hidden = showIssues;
        issues.hidden = !showIssues;
        title.textContent = showIssues ? "已知問題" : updatesTitle;
        intro.textContent = showIssues ? "收錄尚待處理或確認的站內問題。" : updatesIntro;
        toggle.textContent = showIssues ? "返回更新紀錄" : "已知問題";
    });
    toggle.hidden = false;
}

export async function initChangelog() {
    initChangelogViews();
    const timeline = document.getElementById("changelog-timeline");
    const status = document.getElementById("changelog-status");

    try {
        const { latestMonth, recent, years } = partitionChangelog(await fetchChangelog());
        timeline.replaceChildren(...recent.map((entry, index) => createEntry(entry, index === 0)));
        renderArchive(document.getElementById("changelog-archive"), years);
        const heading = document.getElementById("changelog-recent-title");
        heading.textContent = formatMonth(latestMonth);
        heading.hidden = false;
        timeline.hidden = false;
        status.hidden = true;
    } catch (error) {
        console.warn("Changelog loading failed:", error);
        status.textContent = "目前無法載入更新紀錄，請重新整理再試。";
    }
}
