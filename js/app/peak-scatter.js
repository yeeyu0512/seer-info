import { fmt, escapeText } from "../data/peak-snapshots.js";

export function scatter(container, rows, name, log) {
    const width = Math.max(220, container.clientWidth);
    const height = width < 500 ? 260 : 310;
    const max = Math.max(2, ...rows.map(r=>r.appearances));
    const scale = n => log ? Math.log(n)/Math.log(max) : n/max;
    const x = n => 43 + scale(n)*(width-60);
    const y = rate => 14 + (1-rate)*(height-50);
    const describe = r => name(r.id)+"　出場 "+fmt(r.appearances)+"　勝場 "+fmt(r.wins)+
        "　勝率 "+fmt(r.win_rate,"win_rate")+"　禁用 "+fmt(r.bans);
    const ticks = width < 500 ? 2 : 5;
    const counts = new Set(Array.from({length:ticks+1},(_,i)=>Math.round(log ? max**(i/ticks) : max*i/ticks)));
    container.innerHTML = `<svg viewBox="0 0 ${width} ${height}" aria-label="橫軸出場次數，縱軸勝率">
        ${[0,.25,.5,.75,1].map(v=>`<text x="33" y="${y(v)+4}" text-anchor="end">${100*v}%</text>
        <path d="M40 ${y(v)}H${width-8}" stroke="currentColor" stroke-dasharray="${v===.5?"5 3":"none"}" opacity="${v===.5 ? .8 : .15}"/>`).join("")}
        ${[...counts].map(v=>`<text x="${x(v)}" y="${height-10}" text-anchor="${v===max?"end":"middle"}">${fmt(v)}</text>`).join("")}
        ${rows.map((r,i)=>`<circle cx="${x(r.appearances)}" cy="${y(r.win_rate)}" r="5" data-index="${i}"
            tabindex="0" role="button" aria-label="${escapeText(describe(r))}"/>`).join("")}</svg>
        <div class="line"><output></output><button class="choice" hidden>查看分析 →</button></div>`;
    const output=container.querySelector("output"), button=container.querySelector("button");
    output.textContent=rows.length ? rows.length+" 隻精靈，移到或輕觸圓點查看數據" : "沒有符合條件的有效勝率";
    function inspect(event) {
        const r=rows[event.target.dataset.index];
        if (!r) return;
        container.querySelector(".active")?.classList.remove("active");
        event.target.classList.add("active");
        output.textContent=describe(r);
        button.dataset.pet=r.id;
        button.hidden=false;
    }
    const svg=container.querySelector("svg");
    svg.onpointerover=svg.onpointerdown=inspect;
    svg.addEventListener("focusin",inspect);
    svg.onclick=e=>{
        if(e.target.matches("circle") && e.pointerType!=="touch") button.click();
    };
    svg.onkeydown=e=>{
        if(e.key==="Enter" || e.key===" ") { e.preventDefault(); button.click(); }
    };
}
