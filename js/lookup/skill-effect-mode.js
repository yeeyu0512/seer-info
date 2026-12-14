import { createConcurrencyLimiter } from "../shared/concurrency.js";
import { fetchSeerJson } from "../shared/http.js";

const limit = createConcurrencyLimiter(4);
const verdicts = new Map();
let indexRequest;

function loadIndex() {
    indexRequest ??= fetchSeerJson("./data/skill-effects.json", { signal: AbortSignal.timeout(4000) })
        .catch(() => {
            indexRequest = null;
            return {};
        });
    return indexRequest;
}

function lookupEffect(id, active) {
    if (!verdicts.has(id)) {
        const request = limit(async () => {
            if (!active()) return;
            const record = await fetchSeerJson(`https://api.seerapi.com/v1/skill_effect_type/${id}`, {
                signal: AbortSignal.timeout(8000)
            });
            if (String(record.id) === id && typeof record.pve_effective === "boolean") return record.pve_effective;
        }).catch(() => undefined);
        verdicts.set(id, request);
        request.then(value => {
            if (value === undefined) verdicts.delete(id);
        });
    }
    return verdicts.get(id);
}

export function createSkillEffectMode(title, resolve = lookupEffect) {
    const header = document.createElement("div");
    header.className = "seer-skill-header";
    const controls = document.createElement("div");
    controls.className = "seer-skill-mode";
    controls.setAttribute("role", "group");
    controls.setAttribute("aria-label", "技能效果顯示模式");
    const status = document.createElement("small");
    status.setAttribute("role", "status");
    header.append(title, status, controls);
    const groups = [];
    let pve = false;
    let version = 0;
    let index;
    const active = () => pve && header.isConnected && !header.closest("#seer-pet-info-modal[hidden]");

    function render() {
        let pending = false, unknown = false, hidden = 0;
        for (const { rows, note, list } of groups) {
            for (const row of rows) {
                row.element.hidden = pve && row.value === false;
                if (row.element.hidden) hidden++;
                pending ||= row.pending;
                unknown ||= row.value == null && !row.pending;
            }
            list.hidden = rows.every(row => row.element.hidden);
            note.hidden = !list.hidden;
        }
        status.hidden = !pve;
        status.textContent = !pve ? "" : pending ? "正在確認 BOSS 效果…"
            : hidden ? `已隱藏 ${hidden} 條對 BOSS 無效的效果`
            : unknown ? "未確認的效果仍顯示" : "沒有需隱藏的效果";
        status.title = unknown ? "未確認的效果仍顯示" : "";
    }

    function check(rows) {
        const current = version;
        for (const row of rows) {
            if (row.value != null || !/^\d+$/.test(row.id)) continue;
            if (typeof index[row.id] === "boolean") {
                row.value = index[row.id];
                continue;
            }
            row.pending = true;
            resolve(String(row.id), active).then(value => {
                if (current !== version) return;
                row.pending = false;
                row.value = value;
                render();
            });
        }
    }

    for (const mode of ["PVP", "PVE"]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = mode;
        button.setAttribute("aria-pressed", String(mode === "PVP"));
        button.addEventListener("click", async () => {
            if (pve === (mode === "PVE")) return;
            pve = !pve;
            version++;
            for (const option of controls.children) option.setAttribute("aria-pressed", String(option === button));
            if (pve) {
                const current = version;
                status.hidden = false;
                status.textContent = "確認中…";
                index = await loadIndex();
                if (current !== version) return;
                groups.forEach(group => check(group.rows));
            }
            render();
        });
        controls.append(button);
    }
    status.hidden = true;
    return {
        header,
        add(card, list, rows) {
            const note = document.createElement("p");
            note.hidden = true;
            note.className = "seer-skill-no-effect";
            note.textContent = "該技能所有效果對 BOSS 無效";
            card.append(list, note);
            groups.push({ list, note, rows });
            if (pve && index) {
                check(rows);
                render();
            }
        }
    };
}
