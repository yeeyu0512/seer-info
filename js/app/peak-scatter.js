import { fmt, metrics } from "../data/peak-snapshots.js";

const keys = Object.keys(metrics);
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const hue = type => type ? "hsl("+((137.5*type)%360)+" 82% 70%)" : "#becbdb";
const rateColor = v => v >= .55 ? "#48e7cb" : v >= .45 ? "#83b4ff" : "#ffac72";

function context(canvas) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const ratio = Math.min(2, devicePixelRatio);
    canvas.width = w*ratio;
    canvas.height = h*ratio;
    const c = canvas.getContext("2d");
    c.scale(ratio,ratio);
    c.font = "12px system-ui";
    c.textBaseline = "middle";
    return {c,w,h};
}

export function createMap($, state, actions) {
    const stars = $("#stars"), axes = $("#axes"), tip = $("#tip");
    let points = [], drag, hovered, scales = [], frame;
    const view = {z:1,x:0,y:0};
    const reset = () => Object.assign(view,{z:1,x:0,y:0});
    function zoom(f, x=(stars.clientWidth-56)/2, y=(stars.clientHeight-54)/2) {
        const z = clamp(view.z*f,1,24);
        view.x = x-(x-view.x)*z/view.z;
        view.y = y-(y-view.y)*z/view.z;
        view.z = z;
        draw();
    }
    const coordinate = (e,canvas) => {
        const box = canvas.getBoundingClientRect();
        return [e.clientX-box.left,e.clientY-box.top];
    };
    const transform = n => state.log ? Math.log1p(n) : n;
    function draw(focus=false) {
        tip.hidden = true;
        if (!stars.clientWidth) return;
        const {c,w,h} = context(stars);
        const width=w-64,height=h-58;
        const rows = state.base.filter(r=>r.win_rate!=null && r.appearances>0);
        const max = transform(Math.max(1,...rows.map(r=>r.appearances)));
        const maxBan = Math.max(1,...rows.map(r=>r.bans??0));
        const selected = rows.find(r=>r.id===state.pet);
        if(focus && selected && view.z>1) {
            view.x=width*(.5-transform(selected.appearances)/max*view.z);
            view.y=height*(.5-(1-selected.win_rate)*view.z);
        }
        view.x=clamp(view.x,width*(1-view.z),0);
        view.y=clamp(view.y,height*(1-view.z),0);
        const x = n=>44+view.x+width*n*view.z;
        const y = n=>22+view.y+height*n*view.z;
        c.fillStyle="#bcd1df";
        c.textAlign="right";
        for(let i=0;i<=4;i++){
            const v=1-(height*i/4-view.y)/height/view.z;
            c.fillText(+(v*100).toFixed(view.z>2?1:0)+"%",39,22+height*i/4);
            c.fillStyle="#baddef26";
            c.fillRect(44,22+height*i/4,width,1);
            c.fillStyle="#bcd1df";
        }
        c.textAlign="center";
        const ticks=w<430?3:6;
        for(let i=0;i<=ticks;i++){
            const v=(width*i/ticks-view.x)/width/view.z*max;
            c.fillText(fmt(Math.round(state.log?Math.expm1(v):v)),44+width*i/ticks,h-14);
            c.fillStyle="#baddef15";
            c.fillRect(44+width*i/ticks,22,1,height);
            c.fillStyle="#bcd1df";
        }
        points=rows.map(r=>({r,x:x(transform(r.appearances)/max),y:y(1-r.win_rate),
            size:r.bans==null?4:3+12*Math.sqrt(r.bans/maxBan)}))
            .filter(p=>p.x>=43&&p.x<=w-19&&p.y>=21&&p.y<=h-35)
            .sort((a,b)=>b.size-a.size);
        const active = new Set(state.rows.map(r=>r.id));
        const labels=[];
        for(const p of points){
            const {r,x,y,size}=p;
            const hot = r.id===state.pet || r.id===hovered || state.ids.includes(r.id);
            const color=state.byType?hue(actions.type(r.id)):rateColor(r.win_rate);
            c.globalAlpha=hot?1:active.has(r.id)?0.78:0.12;
            c.fillStyle=color;
            c.strokeStyle=color;
            c.beginPath();
            c.arc(x,y,size,0,Math.PI*2);
            if(r.bans==null)c.stroke();else c.fill();
            if(hot)labels.push(p);
        }
        c.globalAlpha=1;
        for(const {r,x,y,size} of labels){
            c.strokeStyle=r.id===state.pet?"white":"#ffd46e";
            c.lineWidth=2;
            c.beginPath();c.arc(x,y,size+4,0,Math.PI*2);c.stroke();
            if(r.id!==state.pet && r.id!==hovered)continue;
            const title=actions.name(r.id), len=Math.min(w-16,c.measureText(title).width+16);
            const left=clamp(x-len/2,4,w-len-4),top=y>52?y-size-32:y+size+6;
            c.fillStyle="#e7fffb";c.fillRect(left,top,len,23);
            c.fillStyle="#0b3542";c.fillText(title,left+len/2,top+11,len-8);
        }
        if(!rows.length)c.fillText("沒有可計算勝率的精靈",w/2,h/2);
        if(drag?.canvas===stars && drag.brush){
            c.fillStyle="#76ffe633";c.strokeStyle="#7cfce3";
            const rect=[drag.x,drag.y,drag.endX-drag.x,drag.endY-drag.y];
            c.fillRect(...rect);c.strokeRect(...rect);
        }
        parallel(active);
    }

    function parallel(active) {
        const {c,w,h}=context(axes);
        scales=keys.map((key,i)=>{
            const max=key==="win_rate"?1:Math.max(1,...state.base.map(r=>r[key]??0));
            const x=30+i*(w-60)/3;
            c.fillStyle="#ffffff42";c.fillRect(x,35,1,h-51);
            c.fillStyle="#c9ddea";c.textAlign="center";
            c.fillText(metrics[key],x,9);c.fillText(fmt(max,key),x,25);
            c.fillText("0",x,h-6);
            const y=v=>35+(h-51)*(1-v/max);
            const range=state.bounds[key];
            if(range){
                c.fillStyle="#68ffda88";c.fillRect(x-7,y(range[1]),14,y(range[0])-y(range[1]));
            }
            return {key,x,y,read:v=>max*clamp(1-(v-35)/(h-51),0,1)};
        });
        for(const r of [...state.base].sort((a,b)=>Number(a.id===state.pet)-Number(b.id===state.pet))){
            const hot=r.id===state.pet || r.id===hovered || state.ids.includes(r.id);
            c.strokeStyle=hot?"#ffd276":active.has(r.id)?"#76e7df38":"#b6edff09";
            c.lineWidth=hot?2:1;
            c.beginPath();
            let connected=false;
            for(const a of scales){
                if(r[a.key]==null){connected=false;continue;}
                c[connected?"lineTo":"moveTo"](a.x,a.y(r[a.key]));
                connected=true;
            }
            c.stroke();
        }
    }
    function nearest(x,y){
        let found, distance=Infinity;
        for(const p of points){
            const d=Math.hypot(p.x-x,p.y-y);
            if(d<distance && d<=p.size+7){found=p.r;distance=d;}
        }
        return found;
    }
    for(const canvas of [stars,axes]){
        canvas.onpointerdown=e=>{
            if(drag || e.button!==0)return;
            const [x,y]=coordinate(e,canvas);
            canvas.setPointerCapture(e.pointerId);
            drag={canvas,x,y,endX:x,endY:y,brush:state.brush,pointer:e.pointerId,
                axis:scales.reduce((a,b)=>Math.abs(a.x-x)<Math.abs(b.x-x)?a:b)};
        };
        canvas.onpointermove=e=>{
            const [x,y]=coordinate(e,canvas);
            if(!drag){
                if(canvas!==stars)return;
                const r=nearest(x,y);
                if(hovered===r?.id&&!tip.hidden)return;
                hovered=r?.id;draw();
                if(r){
                    tip.innerHTML=actions.avatar(r.id)+"<span>"+actions.title(r.id)+"<br>"+fmt(r.appearances)+" 場　"+fmt(r.win_rate,"win_rate")+"　禁 "+fmt(r.bans)+"</span>";
                    tip.hidden=false;
                    tip.style.left=clamp(x-90,0,stars.clientWidth-tip.offsetWidth)+"px";
                    tip.style.top=(y>110?y-105:y+40)+"px";
                }
                return;
            }
            if(drag.pointer!==e.pointerId)return;
            if(canvas===axes){
                const a=drag.axis;
                state.bounds[a.key]=[a.read(y),a.read(drag.y)].sort((a,b)=>a-b);
                cancelAnimationFrame(frame);
                frame=requestAnimationFrame(actions.filter);
            }else if(!drag.brush){
                view.x+=x-drag.endX;view.y+=y-drag.endY;
            }
            drag.endX=x;drag.endY=y;
            draw();
        };
        canvas.onpointerup=e=>{
            if(!drag || drag.pointer!==e.pointerId)return;
            const {x,y,axis,brush}=drag;
            drag=null;
            const [a,b]=coordinate(e,canvas);
            if(canvas===axes){
                if(Math.abs(y-b)<4)delete state.bounds[axis.key];
                actions.filter();
            }else if(Math.hypot(a-x,b-y)<5){
                const r=nearest(x,y);
                if(r)actions.pick(r.id);
            }else if(brush){
                state.box=new Set(points.filter(p=>(p.x-x)*(p.x-a)<=0&&(p.y-y)*(p.y-b)<=0).map(p=>p.r.id));
                actions.filter();
            }
        };
        canvas.onpointercancel=()=>{drag=null;draw();};
    }
    stars.onpointerleave=()=>{hovered=null;draw();};
    stars.onwheel=e=>{
        if(!e.ctrlKey && !e.shiftKey)return;
        e.preventDefault();
        const [x,y]=coordinate(e,stars);
        zoom(e.deltaY<0?1.3:1/1.3,x-44,y-22);
    };
    let axisIndex=0;
    axes.onkeydown=e=>{
        if(!scales.length)return;
        if(e.key==="ArrowLeft"||e.key==="ArrowRight"){
            axisIndex=(axisIndex+(e.key==="ArrowLeft"?3:1))%4;
        }else if(["ArrowUp","ArrowDown","Delete","Backspace"].includes(e.key)){
            const a=scales[axisIndex], max=a.read(0);
            const next=state.bounds[a.key]||[0,max];
            const side=e.shiftKey?1:0;
            const step=(e.key==="ArrowUp"?1:-1)*max/100;
            if(e.key==="Delete"||e.key==="Backspace")delete state.bounds[a.key];
            else{
                next[side]=clamp(next[side]+step,side?next[0]:0,side?max:next[1]);
                state.bounds[a.key]=next;
            }
            actions.filter();
        }else return;
        $("#axis-key").textContent=metrics[keys[axisIndex]]+"　↑↓ 下限，Shift + ↑↓ 上限，Delete 清除";
        e.preventDefault();
    };
    axes.onfocus=()=>{$("#axis-key").textContent=metrics[keys[axisIndex]]+"　← → 選軸，↑↓ 下限，Shift + ↑↓ 上限";};
    axes.onblur=()=>{$("#axis-key").textContent="";};
    stars.onkeydown=e=>{
        const list=state.rows.filter(r=>r.win_rate!=null);
        if(e.key==="+"||e.key==="-")zoom(e.key==="+"?1.5:1/1.5);
        else if(e.key==="Enter"&&state.pet)actions.add(state.pet);
        else if(e.shiftKey&&e.key.startsWith("Arrow")){
            view.x+=e.key==="ArrowLeft"?32:e.key==="ArrowRight"?-32:0;
            view.y+=e.key==="ArrowUp"?32:e.key==="ArrowDown"?-32:0;
            draw();
        }
        else if(e.key.startsWith("Arrow") && list.length){
            const step=["ArrowLeft","ArrowUp"].includes(e.key)?-1:1;
            actions.pick(list[(list.findIndex(r=>r.id===state.pet)+step+list.length)%list.length].id);
        }else return;
        e.preventDefault();
    };
    new ResizeObserver(()=>draw()).observe(stars);
    return {draw,zoom,reset};
}
