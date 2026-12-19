import { TRAINING_STATS } from "../seer-training-core.js";

// A standalone image layout, independent of the page's controls and viewport.
export function drawTrainingExport(canvas, data, {portrait, art, marks, icons = [], background, logo}) {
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
    };
    if (data.loadout) return drawLoadoutSheet(canvas,data,{
        ctx,font,wrap,picture,portrait,art:art || portrait,marks,icons,background,logo
    });
    ctx.font=font(21);
    const badgeWidth=Math.ceil(ctx.measureText("神諭覺醒").width)+16;
    const headerWidth=664-(logo ? 202 : 0);
    const nameWidth=data.awakened ? headerWidth-badgeWidth-12 : headerWidth;
    const nameSize=wrap(data.petName,nameWidth,36,true).length > 1 ? 28 : 36;
    const nameLines=wrap(data.petName,nameWidth,nameSize,true);
    const headerOffset=(nameLines.length-1)*36;
    const equipment=[["套裝",data.suit],["目鏡",data.eye],["稱號",data.title]].map(([label,value])=>{
        const lines=wrap(value,302,22,true);
        return {label,lines,height:Math.max(52,lines.length*27+18)};
    });
    const equipmentTop=740+headerOffset;
    const panelBottom=equipmentTop+equipment.reduce((sum,row)=>sum+row.height,0)+24;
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
    const panel = (x,y,w,h,fill="#101f39",stroke="#304d70",radius=18) => {
        ctx.beginPath(); ctx.roundRect(x,y,w,h,radius); ctx.fillStyle=fill;ctx.fill();
        ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke();
    };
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
    const bg=ctx.createLinearGradient(0,0,720,canvas.height);
    bg.addColorStop(0,"#154898");bg.addColorStop(.6,"#0c2659");bg.addColorStop(1,"#060f2b");
    ctx.fillStyle=bg;ctx.fillRect(0,0,1600,canvas.height);
    // Subtle stars and a floor grid frame the character without covering it.
    ctx.fillStyle="#91cafd";
    for(let i=0;i<90;i++)ctx.fillRect(24+(i*173)%650,100+(i*97)%(canvas.height-350),i%3===0?2:1,2);
    ctx.strokeStyle="#214984";ctx.lineWidth=1;
    for(let y=canvas.height-380;y<panelBottom+14;y+=35){ctx.beginPath();ctx.moveTo(36,y);ctx.lineTo(688,y);ctx.stroke();}
    for(let x=-400;x<1100;x+=110){ctx.beginPath();ctx.moveTo(360,canvas.height-480);ctx.lineTo(x,panelBottom+14);ctx.stroke();}
    }
    text("賽爾號資訊站",48,60,26,white,540,true);
    text("精靈模擬培養 · 模擬結果僅供參考",48,95,19,muted,590);
    panel(714,36,842,panelBottom-36,"rgba(8, 27, 65, .93)","#4079ba",24);
    if (logo) picture(logo,1334,66,180,82);
    picture(art || portrait,48,122,640,panelBottom-346);
    ctx.shadowColor="rgba(5, 12, 24, .85)";
    ctx.shadowBlur=4;
    ctx.shadowOffsetY=1;
    text(data.appearance,48,panelBottom-216,20,white,630);
    ctx.shadowColor="transparent";
    ctx.shadowBlur=0;
    ctx.shadowOffsetY=0;
    text("刻印 · 最大值與隱藏加成",48,panelBottom-180,22,ice,630,true);
    data.mintmarks.forEach((mark,i)=>{
        const x=48+i*218;
        const y=panelBottom-162;
        panel(x,y,202,162,"rgba(14, 43, 92, .92)","#437bb7",16);
        if(marks[i])picture(marks[i],x+51,y+7,100,100);
        else text(mark.id ? "◇" : "＋",x+85,y+74,38,muted,80);
        text(mark.name,x+12,y+133,19,white,178,true);
        text(mark.id ? `#${mark.id}` : `刻印 ${i+1} · 未選擇`,x+12,y+155,15,muted,178);
    });
    panel(748,66,82,82,"#12336c","#538fda",14);picture(portrait,754,72,70,70);
    nameLines.forEach((line,i)=>text(line,850,106+i*36,nameSize,white,nameWidth,true));
    if(data.awakened) {
        ctx.font=font(nameSize,true);
        const x=850+ctx.measureText(nameLines.at(-1)).width+12,y=106+headerOffset;
        panel(x,y-27,badgeWidth,34,"#503513","#b98533",9);
        text("神諭覺醒",x+8,y-3,21,gold,badgeWidth-16);
    }
    text(`#${data.petId} · Lv.100 · ${data.appearance}`,850,140+headerOffset,19,labelColor,headerWidth);
    const modeColor = data.mode === "PVE" ? "#a1edff" : white;
    panel(748,174+headerOffset,766,45,"#1558b8","#3987e4",10);
    text(`${data.mode} 能力值`,766,205+headerOffset,25,modeColor,730,true);
    field("個性",`${data.nature}${data.natureEffect ? `（${data.natureEffect}）` : ""}`,748,257+headerOffset,455);
    field("天賦",data.iv,1220,257+headerOffset,294);
    field("體力上限",`${data.hpTraining} / 20`,748,299+headerOffset,450);
    field("年費加成",data.year ? "開（全屬性+10）" : "關",1220,299+headerOffset,294);
    section("最終能力",354+headerOffset);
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
    section("戰隊加成",719+headerOffset,1164,332);
    ctx.fillStyle="#28528c";ctx.fillRect(1150,equipmentTop,1,panelBottom-equipmentTop-24);
    let rowY=equipmentTop;
    equipment.forEach(({label,lines,height})=>{
        text(label,748,rowY+27,20,labelColor,70);
        lines.forEach((line,i)=>text(line,830,rowY+27+i*27,22,white,302,true));
        rowY+=height;
    });
    order.forEach((key,i)=>{
        const label=TRAINING_STATS.find(([stat])=>stat===key)[1];
        const x=1164+(i%2)*178,y=equipmentTop+27+Math.floor(i/2)*52;
        text(label,x,y,20,labelColor,64);
        text(`+${data.team[key]}`,x+72,y,23,ice,86,true);
    });
    return canvas;
}

// Keep the reading order independent of the control layout in the editor.
function drawLoadoutSheet(canvas, data, {ctx, font, wrap, picture, portrait, art, marks, icons, background, logo}) {
    const ink="#f1f5ff", muted="#b2c2d8", accent="#efd394", blue="#9cd9fa";
    const left=56, divider=708, right=756, end=1544, column=372, step=416;
    const nameX=right+108;
    const name=wrap(data.petName,end-nameX-160,42,true);
    const metaY=260+(name.length-1)*52;
    const statsY=metaY+110;
    const skillsY=statsY+260;
    const slots=data.loadout.slots.map(slot=>{
        if (!slot) return null;
        const names=wrap(slot.name,column-48,25,true);
        return {...slot,names,height:100+(names.length-1)*32};
    });
    const rowHeight=i=>Math.max(100,slots[i]?.height ?? 0,slots[i+1]?.height ?? 0);
    const fifth=data.loadout.fifth;
    const fifthIcon=icons[slots.length];
    const fifthX=right+118+(fifthIcon ? 46 : 0);
    const fifthLines=wrap(fifth.name,right+step-fifthX-18,26,true);
    const fifthY=skillsY+62+rowHeight(0)+rowHeight(2);
    const gearY=fifthY+75+(fifthLines.length-1)*34;
    const gear=[["套裝",data.suit],["目鏡",data.eye],["稱號",data.title]].map(([label,value])=>
        ({label,lines:wrap(value,320,21,true)}));
    const bottom=gearY+20+gear.reduce((sum,row)=>sum+42+(row.lines.length-1)*29,0);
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
    }
    text("賽爾號資訊站",left,69,27,ink,true);
    text("精靈模擬培養",250,69,21,muted);
    if (logo) picture(logo,end-166,22,166,72);
    rule(left,106,end-left);
    ctx.save();
    ctx.translate(0,headerGap);
    rule(divider,120,1,bottom-120);

    const center=(left+divider-48)/2;
    picture(art,32,112,652,bottom-412);
    text(data.appearance,center,bottom-270,20,muted,false,"center",600);
    heading("刻印",left,bottom-210);
    text("最大值與隱藏加成",left+89,bottom-210,18,muted);
    data.mintmarks.forEach((mark,i)=>{
        const x=center+(i-1)*204;
        if (marks[i]) picture(marks[i],x-56,bottom-183,112,112);
        else text(mark.id ? "◇" : "—",x,bottom-118,30,muted,false,"center");
        text(mark.name,x,bottom-38,21,ink,true,"center",194);
        text(mark.id ? "#"+mark.id : "刻印 "+(i+1),x,bottom-6,18,muted,false,"center");
    });

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(right,118,86,86,14);
    ctx.clip();
    picture(portrait,right,118,86,86);
    ctx.restore();
    name.forEach((line,i)=>text(line,nameX,158+i*52,42,ink,true));
    text(data.mode+" 能力值",end,154,23,blue,true,"right");
    text("#"+data.petId+"     Lv.100     "+data.appearance+(data.awakened ? "     神諭覺醒" : ""),
        nameX,metaY-60,20,muted,false,"left",end-nameX);
    const field=(label,value,x,y,offset,width)=>{
        text(label,x,y,21,muted);
        text(value,x+offset,y,21,ink,false,"left",width);
    };
    field("個性",data.nature+(data.natureEffect ? "（"+data.natureEffect+"）" : ""),right,metaY,110,334);
    field("天賦",data.iv,1220,metaY,110,200);
    field("體力上限",data.hpTraining+" / 20",right,metaY+41,110,300);
    field("年費加成",data.year ? "開（全屬性+10）" : "關",1220,metaY+41,110,210);

    heading("最終能力",right,statsY);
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
    function skillDetails(slot,x,y) {
        text(slot.category,x,y,19,muted);
        text("威力 "+slot.power,x+126,y,19,muted);
        text("PP "+slot.pp,x+252,y,19,muted);
    }
    slots.forEach((slot,i)=>{
        const x=right+(i%2)*step,y=skillsY+56+(i<2 ? 0 : rowHeight(0));
        if (!slot) {
            text("未選擇",x,y,23,muted);
            return;
        }
        if (icons[i]) picture(icons[i],x,y-27,34,34);
        slot.names.forEach((line,j)=>text(line,x+(icons[i] ? 46 : 0),y+j*32,25,ink,true));
        const detailsY=y+slot.names.length*32+3;
        skillDetails(slot,x,detailsY);
    });
    rule(right,fifthY-43,end-right);
    text("第五技能",right,fifthY,21,accent,true);
    if (fifthIcon) picture(fifthIcon,right+118,fifthY-27,34,34);
    fifthLines.forEach((line,i)=>text(line,fifthX,fifthY+i*34,26,ink,true));
    if (fifth.category) skillDetails(fifth,right+step,fifthY);

    heading("裝備",right,gearY);
    heading("戰隊加成",right+step,gearY);
    let y=gearY+51;
    gear.forEach(({label,lines})=>{
        text(label,right,y,21,muted);
        lines.forEach((line,i)=>text(line,right+72,y+i*29,21,ink,true));
        y+=42+(lines.length-1)*29;
    });
    order.forEach((key,i)=>{
        const x=right+step+(i%2)*208,y=gearY+51+Math.floor(i/2)*42;
        text(labels.get(key),x,y,21,muted);
        text("+"+data.team[key],x+164,y,22,blue,false,"right");
    });
    rule(left,bottom+34,end-left);
    text("seerinfo.app",left,bottom+75,18,muted);
    text("模擬結果僅供參考",end,bottom+75,18,muted,false,"right");
    ctx.restore();
    return canvas;
}
