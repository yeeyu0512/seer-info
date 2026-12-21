import { gemTarget } from "./skill-loadout.js";
import { TRAINING_STATS } from "../seer-training-core.js";

// A standalone image layout, independent of the page's controls and viewport.
export function drawTrainingExport(canvas, data, {portrait, art, marks, gems = [], icons = [], background, logo}) {
    const gold = "#ffcf54", ice = "#85d4ff", white = "#f5f9ff";
    const labelColor = "#d8eaff", muted = "#afcaed";
    canvas.width = 1600;
    const ctx = canvas.getContext("2d");
    const font = (size,bold=false) => `${bold ? "700 " : ""}${size}px "Microsoft JhengHei",sans-serif`;
    const wrap = (value,width,size,bold=false) => {
        ctx.font=font(size,bold);
        const lines=[]; let line="";
        for(const char of String(value)) {
            if(char === "\n") { lines.push(line); line=""; continue; }
            if(line && ctx.measureText(line+char).width > width) { lines.push(line); line=char; }
            else line+=char;
        }
        lines.push(line); return lines;
    };
    const picture = (image,x,y,w,h) => {
        const ratio=Math.min(w/image.naturalWidth,h/image.naturalHeight);
        const width=image.naturalWidth*ratio,height=image.naturalHeight*ratio;
        ctx.drawImage(image,x+(w-width)/2,y+(h-height)/2,width,height);
        return y+(h+height)/2;
    };
    // Both formats share the equipment and mintmark rows.
    const gear = [["套裝",data.suit],["目鏡",data.eye],["稱號",data.title]].map(([label,value]) =>
        ({label,lines:wrap(value,224,21,true)}));
    const gearHeight = 80 + 27 * (Math.max(...gear.map(item => item.lines.length))-1);
    function box(x,y,w,h,fill="#193454",stroke="#325174",radius=14) {
        ctx.beginPath();
        ctx.roundRect(x,y,w,h,radius);
        ctx.fillStyle=fill;
        ctx.fill();
        ctx.strokeStyle=stroke;
        ctx.lineWidth=1;
        ctx.stroke();
    }
    function centered(value,x,y,size,color,width,bold=false) {
        ctx.textAlign="center";
        ctx.font=font(size,bold);
        ctx.fillStyle=color;
        ctx.fillText(String(value),x,y,width);
        ctx.textAlign="left";
    }
    function drawAppearance(x,y) {
        if (!data.appearance) return;
        ctx.font=font(20);
        const width=Math.min(600,Math.ceil(ctx.measureText(data.appearance).width)+40);
        box(x-width/2,y-19,width,38,"rgba(8,27,56,.82)","rgba(137,206,255,.46)",19);
        centered(data.appearance,x,y+7,20,"#d2edff",width-40);
    }
    function drawGear(x,y,width) {
        const w=(width-24)/3;
        gear.forEach(({label,lines},i)=>{
            const left=x+i*(w+12), center=left+w/2;
            box(left,y,w,gearHeight);
            centered(label,center,y+28,18,muted,w-16);
            lines.forEach((line,j)=>centered(line,center,y+60+j*27,21,white,w-16,true));
        });
        const teamY=y+gearHeight+47;
        ctx.font=font(19,true);
        ctx.fillStyle=ice;
        ctx.fillText("戰隊加成",x,teamY,90);
        TRAINING_STATS.forEach(([key,label],i)=>{
            const start=x+108+i*(width-100)/6;
            ctx.fillStyle=muted;
            ctx.font=font(18);
            ctx.fillText(label,start,teamY,40);
            ctx.fillStyle=white;
            ctx.font=font(20,true);
            ctx.fillText("+"+(data.team[key] ?? 0),start+44,teamY,48);
        });
    }
    const hasGems=data.mintmarks.some(mark=>mark.gem);
    const markNames=data.mintmarks.map(mark=>wrap(mark.name,176,19,true));
    const markHeight=142+24*(Math.max(1,...markNames.map(lines=>lines.length))-1)+(hasGems ? 58 : 0);
    function drawMarks(x,bottom,width) {
        const w=(width-24)/3, top=bottom-markHeight;
        data.mintmarks.forEach((mark,i)=>{
            const left=x+i*(w+12), center=left+w/2;
            box(left,top,w,markHeight,"rgba(16,39,72,.94)","#3a6089");
            if (marks[i]) picture(marks[i],center-45,top+10,90,90);
            else centered(mark.id ? "◇" : "＋",center,top+68,36,muted,w);
            markNames[i].forEach((line,j)=>centered(line,center,top+124+j*24,19,white,w-14,true));
            if (!hasGems) return;
            ctx.fillStyle="#375574";
            ctx.fillRect(left+12,bottom-58,w-24,1);
            if (!mark.gem) {
                centered(mark.id ? "未鑲嵌寶石" : "—",center,bottom-23,17,muted,w-16);
                return;
            }
            const iconSpace=gems[i] ? 34+7 : 0;
            ctx.font=font(17,true);
            const labelWidth=Math.min(ctx.measureText(mark.gem.name).width,w-iconSpace-16);
            const start=center-(iconSpace+labelWidth)/2;
            if (gems[i]) picture(gems[i],start,bottom-46,34,34);
            centered(mark.gem.name,center+iconSpace/2,bottom-22,17,ice,labelWidth,true);
        });
    }
    const traitLabel=data.trait ? data.trait.name+" "+data.trait.star+" 星" : "無";
    function drawYear(x,y) {
        const color=data.year ? ice : muted;
        box(x,y-18,20,20,data.year ? ice : "#122a46",color,4);
        if (data.year) {
            ctx.beginPath();
            ctx.moveTo(x+4,y-8); ctx.lineTo(x+9,y-3); ctx.lineTo(x+16,y-14);
            ctx.strokeStyle="#10284a";
            const previous=ctx.lineWidth;
            ctx.lineWidth=3; ctx.stroke(); ctx.lineWidth=previous;
        }
        ctx.font=font(19);
        ctx.fillStyle=color;
        ctx.textAlign="left";
        ctx.fillText("年費加成",x+29,y,100);
        ctx.fillText("（全屬性 +10）",x+107,y,155);
    }
    if (data.loadout) return drawLoadoutSheet(canvas,data,{
        traitLabel,drawYear,
        ctx,font,wrap,picture,portrait,art,icons,background,logo,
        box,drawGear,gearHeight,drawMarks,markHeight,gems,drawAppearance
    });
    ctx.font=font(21);
    const badgeWidth=Math.ceil(ctx.measureText("神諭覺醒").width)+16;
    const headerWidth=664-(logo ? 202 : 0);
    const nameWidth=data.awakened ? headerWidth-badgeWidth-12 : headerWidth;
    const nameSize=wrap(data.petName,nameWidth,36,true).length > 1 ? 28 : 36;
    const nameLines=wrap(data.petName,nameWidth,nameSize,true);
    const headerOffset=(nameLines.length-1)*36;
    const equipmentTop=740+headerOffset;
    const panelBottom=equipmentTop+gearHeight+76+24;
    canvas.height=panelBottom+36;
    const text = (value,x,y,size=24,color=white,width=760,bold=false) => {
        ctx.font = font(size,bold);
        ctx.fillStyle=color; ctx.fillText(String(value),x,y,width);
    };
    const field = (label,value,x,y,width) => {
        text(label,x,y,22,labelColor,width,true);
        const labelWidth=ctx.measureText(label).width+10;
        text(value,x+labelWidth,y,22,labelColor,width-labelWidth);
    };
    const panel = box;
    const section = (label,y,x=748,width=720) => {
        ctx.fillStyle=gold;ctx.fillRect(x,y-22,4,26);
        text(label,x+18,y,25,white,width,true);
    };
    if (background) {
        // Cover the canvas without stretching, including taller long-name exports.
        const scale = Math.max(canvas.width / background.naturalWidth, canvas.height / background.naturalHeight);
        const width = background.naturalWidth * scale, height = background.naturalHeight * scale;
        ctx.drawImage(background, (canvas.width-width)/2, (canvas.height-height)/2, width, height);
        ctx.fillStyle="rgba(5, 13, 27, .32)";ctx.fillRect(0,0,canvas.width,canvas.height);
    } else {
        drawSpaceBackdrop(ctx,canvas,368,122,panelBottom-markHeight-88);
    }
    text("賽爾號資訊站",48,60,26,white,540,true);
    text("精靈模擬培養 · 模擬結果僅供參考",48,95,19,muted,590);
    panel(714,36,842,panelBottom-36,"rgba(8, 27, 65, .93)","#4079ba",24);
    if (logo) picture(logo,1334,66,180,82);
    const markTop=panelBottom-markHeight;
    picture(art,48,122,640,markTop-210);
    drawAppearance(368,markTop-61);
    text("刻印",48,markTop-17,23,ice,100,true);
    text("最大值與隱藏加成",112,markTop-17,18,muted,480);
    drawMarks(48,panelBottom,640);
    panel(748,66,82,82,"#12336c","#538fda",14);picture(portrait,754,72,70,70);
    nameLines.forEach((line,i)=>text(line,850,106+i*36,nameSize,white,nameWidth,true));
    if(data.awakened) {
        ctx.font=font(nameSize,true);
        const x=850+ctx.measureText(nameLines.at(-1)).width+12,y=106+headerOffset;
        panel(x,y-27,badgeWidth,34,"#503513","#b98533",9);
        text("神諭覺醒",x+8,y-3,21,gold,badgeWidth-16);
    }
    text(`#${data.petId} · Lv.100`,850,140+headerOffset,19,labelColor,headerWidth);
    const modeColor = data.mode === "PVE" ? "#a1edff" : white;
    panel(748,174+headerOffset,766,45,"#1558b8","#3987e4",10);
    text(`${data.mode} 能力值`,766,205+headerOffset,25,modeColor,730,true);
    field("個性",`${data.nature}${data.natureEffect ? `（${data.natureEffect}）` : ""}`,748,257+headerOffset,455);
    field("天賦",data.iv,1220,257+headerOffset,294);
    field("體力上限",`${data.hpTraining} / 20`,748,299+headerOffset,450);
    field("通用特性",traitLabel,1220,299+headerOffset,294);
    section("最終能力",354+headerOffset);
    drawYear(900,354+headerOffset);
    text("能力值",1362,354+headerOffset,19,white,68,true);
    text("/  學習力",1432,354+headerOffset,19,gold,84,true);
    const order=["atk","def","sp_atk","sp_def","spd","hp"];
    order.forEach((key,i)=>{
        const label=TRAINING_STATS.find(([stat])=>stat===key)[1];
        const x=748+(i%2)*393,y=374+headerOffset+Math.floor(i/2)*90;
        panel(x,y,373,76,"#112f62","#28528c",12);
        text(label,x+18,y+45,23,labelColor,70);
        text(data.stats[key],x+98,y+48,34,modeColor,142,true);
        text(data.ev[key],x+270,y+46,26,gold,86,true);
    });
    text(`學習力合計  ${TRAINING_STATS.reduce((sum,[key])=>sum+(Number(data.ev[key])||0),0)} / 510`,748,670+headerOffset,19,muted,766);
    section("裝備",719+headerOffset,748,374);
    drawGear(748,equipmentTop,766);
    return canvas;
}

// Keep the reading order independent of the control layout in the editor.
function drawLoadoutSheet(canvas, data, {traitLabel, drawYear, ctx, font, wrap, picture, portrait, art, icons, background, logo, box, drawGear, gearHeight, drawMarks, markHeight, gems, drawAppearance}) {
    const ink="#f1f5ff", muted="#b2c2d8", accent="#efd394", blue="#9cd9fa";
    const left=56, divider=708, right=756, end=1544, column=372, step=416;
    const nameX=right+108;
    const name=wrap(data.petName,end-nameX-160,42,true);
    const metaY=260+(name.length-1)*52;
    const statsY=metaY+110;
    const skillsY=statsY+260;
    const skillGap=12, skillWidth=(end-right-skillGap)/2;
    const slots=data.loadout.slots.map(slot=>{
        if (!slot) return null;
        const target=gemTarget(slot);
        const gemIndex=data.mintmarks.findIndex(mark=>mark.gem?.skillId===target);
        const names=wrap(slot.name,skillWidth-80-(gemIndex>=0 ? 52 : 0),24,true);
        return {...slot,gemIndex,names,height:114+(names.length-1)*32};
    });
    const rowHeight=i=>Math.max(114,slots[i]?.height ?? 0,slots[i+1]?.height ?? 0);
    const fifth=data.loadout.fifth;
    const fifthIcon=icons[slots.length];
    const fifthX=right+118+(fifthIcon ? 46 : 0);
    const fifthLines=wrap(fifth.name,right+step-fifthX-18,26,true);
    const fifthY=skillsY+72+rowHeight(0)+rowHeight(2);
    const gearY=fifthY+84+(fifthLines.length-1)*34;
    const bottom=gearY+24+gearHeight+52;
    const headerGap=20;
    canvas.height=bottom+110+headerGap;

    const text=(value,x,y,size,color=ink,bold=false,align="left",width=800)=>{
        ctx.font=font(size,bold);
        ctx.fillStyle=color;
        ctx.textAlign=align;
        ctx.fillText(String(value),x,y,width);
    };
    const rule=(x,y,w,h=1)=>{
        ctx.fillStyle="rgba(200,220,255,.18)";
        ctx.fillRect(x,y,w,h);
    };
    const heading=(label,x,y)=>{
        ctx.fillStyle=accent;
        ctx.fillRect(x,y-20,4,22);
        text(label,x+17,y,23,ink,true);
    };
    ctx.fillStyle="#101c30";
    ctx.fillRect(0,0,canvas.width,canvas.height);
    if (background) {
        const scale=Math.max(canvas.width/background.naturalWidth,canvas.height/background.naturalHeight);
        const w=background.naturalWidth*scale,h=background.naturalHeight*scale;
        ctx.drawImage(background,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
        const shade=ctx.createLinearGradient(0,0,right,0);
        shade.addColorStop(0,"rgba(8,18,36,.40)");
        shade.addColorStop(.65,"rgba(8,18,36,.50)");
        shade.addColorStop(1,"rgba(8,18,36,.86)");
        ctx.fillStyle=shade;
        ctx.fillRect(0,0,canvas.width,canvas.height);
        // Keep the artwork visible while protecting captions over bright scenery.
        const edges=ctx.createLinearGradient(0,0,0,canvas.height);
        edges.addColorStop(0,"rgba(8,18,36,.50)");
        edges.addColorStop(.16,"transparent");
        edges.addColorStop((bottom-390)/canvas.height,"transparent");
        edges.addColorStop((bottom-270)/canvas.height,"rgba(8,18,36,.49)");
        edges.addColorStop(1,"rgba(8,18,36,.68)");
        ctx.fillStyle=edges;
        ctx.fillRect(0,0,canvas.width,canvas.height);
    } else {
        drawSpaceBackdrop(ctx,canvas,358,112+headerGap,bottom-markHeight-123+headerGap);
    }
    text("賽爾號資訊站",left,69,27,ink,true);
    text("精靈模擬培養",250,69,21,muted);
    if (logo) picture(logo,end-166,22,166,72);
    rule(left,106,end-left);
    ctx.save();
    ctx.translate(0,headerGap);
    rule(divider,120,1,bottom-120);

    const markTop=bottom-markHeight;
    const artBottom=picture(art,32,112,652,markTop-235);
    drawAppearance(358,Math.max(markTop-120,artBottom+31));
    heading("刻印",left,markTop-26);
    text("最大值與隱藏加成",left+89,markTop-26,18,muted);
    drawMarks(left,bottom,divider-left-48);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(right,118,86,86,14);
    ctx.clip();
    picture(portrait,right,118,86,86);
    ctx.restore();
    name.forEach((line,i)=>text(line,nameX,158+i*52,42,ink,true));
    text(data.mode+" 能力值",end,154,23,blue,true,"right");
    text("#"+data.petId+"     Lv.100"+(data.awakened ? "     神諭覺醒" : ""),
        nameX,metaY-60,20,muted,false,"left",end-nameX);
    const field=(label,value,x,y,offset,width)=>{
        text(label,x,y,21,muted);
        text(value,x+offset,y,21,ink,false,"left",width);
    };
    field("個性",data.nature+(data.natureEffect ? "（"+data.natureEffect+"）" : ""),right,metaY,110,334);
    field("天賦",data.iv,1220,metaY,110,200);
    field("體力上限",data.hpTraining+" / 20",right,metaY+41,110,300);
    field("通用特性",traitLabel,1220,metaY+41,110,210);
    heading("最終能力",right,statsY);
    drawYear(right+144,statsY);
    const total=TRAINING_STATS.reduce((sum,[key])=>sum+Number(data.ev[key] || 0),0);
    text("能力值  /  學習力    "+total+" / 510",end,statsY,19,muted,false,"right");
    const labels=new Map(TRAINING_STATS);
    const order=["atk","def","sp_atk","sp_def","spd","hp"];
    order.forEach((key,i)=>{
        const x=right+(i%2)*step,y=statsY+62+Math.floor(i/2)*62;
        text(labels.get(key),x,y,22,muted);
        text(data.stats[key],x+238,y,36,ink,true,"right",144);
        text(data.ev[key],x+column,y,24,accent,false,"right");
        if (i<4) rule(x,y+18,column);
    });

    heading("技能配置",right,skillsY);
    function skillDetails(slot,x,y,width) {
        text(slot.category,x,y,19,muted);
        text("威力 "+slot.power,x+width/2,y,19,muted,false,"center");
        text("PP "+slot.pp,x+width,y,19,muted,false,"right");
    }
    function skillIcon(image,x,y) {
        if (!image) return;
        ctx.save();
        ctx.shadowColor="#071326";
        ctx.shadowBlur=4;
        picture(image,x,y,34,34);
        ctx.restore();
    }
    slots.forEach((slot,i)=>{
        const x=right+(i%2)*(skillWidth+skillGap),y=skillsY+23+(i<2 ? 0 : rowHeight(0));
        const h=rowHeight(i<2 ? 0 : 2)-12;
        box(x,y,skillWidth,h);
        if (!slot) {
            text("未選擇",x+18,y+h/2+8,21,muted);
            return;
        }
        skillIcon(icons[i],x+14,y+12);
        slot.names.forEach((line,j)=>text(line,x+(icons[i] ? 58 : 16),y+38+j*32,24,ink,true));
        const gem=gems[slot.gemIndex];
        if (gem) {
            box(x+skillWidth-56,y+8,42,42,"#10243f","#6597bf",21);
            picture(gem,x+skillWidth-50,y+14,30,30);
        }
        rule(x+14,y+h-44,skillWidth-28);
        skillDetails(slot,x+16,y+h-15,skillWidth-32);
    });
    box(right,fifthY-40,end-right,64+(fifthLines.length-1)*34,"#1d304a","#73603d");
    text("第五技能",right+14,fifthY,21,accent,true);
    skillIcon(fifthIcon,right+118,fifthY-27);
    fifthLines.forEach((line,i)=>text(line,fifthX,fifthY+i*34,26,ink,true));
    if (fifth.category) skillDetails(fifth,right+step,fifthY,column-16);

    heading("裝備",right,gearY);
    drawGear(right,gearY+24,end-right);
    rule(left,bottom+34,end-left);
    text("seerinfo.app",left,bottom+75,18,muted);
    text("模擬結果僅供參考",end,bottom+75,18,muted,false,"right");
    ctx.restore();
    return canvas;
}

function drawSpaceBackdrop(ctx,canvas,x,top,base) {
    const {width,height}=canvas;
    const y=(top+base)/2;
    const sky=ctx.createLinearGradient(0,0,width*.7,height);
    sky.addColorStop(0,"#12366a");
    sky.addColorStop(.55,"#0b2042");
    sky.addColorStop(1,"#08152c");
    ctx.fillStyle=sky;
    ctx.fillRect(0,0,width,height);

    const glow=ctx.createRadialGradient(x,y,0,x,y,Math.max(440,base-y));
    glow.addColorStop(0,"rgba(50,161,255,.52)");
    glow.addColorStop(.65,"rgba(26,121,239,.21)");
    glow.addColorStop(1,"rgba(26,121,239,0)");
    ctx.fillStyle=glow;
    ctx.fillRect(0,0,width,height);

    // Keep stars in the same positions on repeated exports.
    for(let i=0;i<120;i++){
        const size=i%7===0 ? 2.5 : 1.5;
        ctx.fillStyle=i%3 ? "#89c9ff80" : "#bdeaffcc";
        ctx.fillRect(28+(i*173)%650,top+(i*i*13+i*97)%(base-top),size,size);
    }
    const radius=Math.min(308,(base-y)*.94);
    ctx.lineWidth=1.5;
    ctx.strokeStyle="rgba(119,210,255,.22)";
    for(const r of [radius,radius*.85]){
        ctx.beginPath();
        ctx.arc(x,y,r,0,2*Math.PI);
        ctx.stroke();
    }
    ctx.lineWidth=4;
    for(let i=0;i<6;i++){
        ctx.beginPath();
        ctx.arc(x,y,radius-9,i*Math.PI/3+.1,i*Math.PI/3+.53);
        ctx.stroke();
    }

    const horizon=base-112;
    const grid=ctx.createLinearGradient(0,horizon,0,base+52);
    grid.addColorStop(0,"rgba(95,189,255,0)");
    grid.addColorStop(.62,"rgba(95,189,255,.26)");
    grid.addColorStop(1,"rgba(95,189,255,0)");
    ctx.strokeStyle=grid;
    ctx.lineWidth=1;
    ctx.beginPath();
    for(let i=-6;i<=6;i++){
        ctx.moveTo(x+i*14,horizon);
        ctx.lineTo(x+i*56,base+52);
    }
    for(let i=1;i<=8;i++){
        const offset=i*i*2;
        const half=84+offset*252/164;
        ctx.moveTo(x-half,horizon+offset);
        ctx.lineTo(x+half,horizon+offset);
    }
    ctx.stroke();
}
