const backdropContext={
    createRadialGradient(){return {addColorStop(){}};},
    createLinearGradient(){return {addColorStop(){}};},
    arc(){},moveTo(){},lineTo(){}
};

import { test } from "node:test";
import assert from "node:assert/strict";
import { downloadTrainingImage } from "../js/seer-training-export.js";
import { drawTrainingExport } from "../js/training/export-layout.js";
import { createTrainingExportData } from "../js/training/export-data.js";
import {copyTrainingImage} from '../js/seer-training-export.js';

test("PNG export includes the selected portrait and all three cached mintmark images",async t=>{
    const images=[],drawn=[],texts=[]; let clicked=false,created=0;
    t.mock.method(globalThis,"setTimeout",()=>0);
    t.mock.method(globalThis,"clearTimeout",()=>{});
    t.mock.method(URL,"createObjectURL",blob=>{assert.equal(blob.type,"image/png");created++;return "blob:test";});
    t.mock.method(URL,"revokeObjectURL",()=>{});
    const originalImage=globalThis.Image,originalDocument=globalThis.document;
    t.after(()=>{if(originalImage===undefined)delete globalThis.Image;else globalThis.Image=originalImage;
        if(originalDocument===undefined)delete globalThis.document;else globalThis.document=originalDocument;});
    globalThis.Image=class {
        naturalWidth=100; naturalHeight=100;
        set src(url) { images.push(url);assert.equal(this.crossOrigin,"anonymous");
            if (url.startsWith("https://newseer.61.com")) this.onerror(); else this.onload(); }
    };
    const link={click(){clicked=true;},remove(){}};
    const ctx={...backdropContext,fillRect(){},fillText(value){texts.push(value);},drawImage(...args){drawn.push(args);},
        measureText(value){return {width:String(value).length*12};},
        beginPath(){},roundRect(){},fill(){},stroke(){},moveTo(){},lineTo(){},
        createLinearGradient(){return {addColorStop(){}};}};
    globalThis.document={body:{append(){}},createElement(tag){
        return tag === "canvas" ? {getContext(){return ctx;},toBlob(cb){cb(new Blob(["png"],{type:"image/png"}));}} : link;
    }};
    const data={petName:"角色/測試",petId:5000,art:"https://newseer.61.com/web/monster/body/5000.png",portrait:"https://newseer.61.com/web/monster/head/5000.png",
        appearance:"原始外觀",mode:"PVP",nature:"開朗",iv:31,raceVersion:"一般種族值",hpTraining:20,year:true,
        stats:{},ev:{},team:{},mintmarks:[1,2,3].map(id=>({id,name:`刻印${id}`,image:`data:image/png;base64,${id}`})),suit:"無",eye:"無",title:"無"};
    await downloadTrainingImage(data);
    assert.equal(drawn.length,6); // Logo, portrait, artwork and three mintmarks; no background image.
    assert.ok(!images.some(url=>url.endsWith("/assets/seer-infobg.png")));
    assert.ok(!images.some(url=>url.endsWith("/assets/seer-infobg2.png")));
    assert.ok(!images.some(url=>url.endsWith("/assets/site/background-scene-1718.png")));
    assert.ok(images.some(url=>url.endsWith("/assets/site/export-logo.png")));
    assert.equal(images.filter(url=>url.startsWith("data:image/png")).length,3);
    assert.ok(images.some(url=>url.startsWith("https://wsrv.nl/")));
    assert.equal(created,1);assert.ok(clicked);
    assert.equal(link.download,"角色_測試-PVP-培養.png");
    for (const expected of ["角色/測試","PVP 能力值","個性","開朗","天賦","31","體力上限","20 / 20","年費加成","戰隊加成","套裝","目鏡","稱號","刻印1","刻印2","刻印3"]) assert.ok(texts.includes(expected),expected);
    images.length=0;
    await downloadTrainingImage({...data,background:"original"});
    assert.ok(images.some(url=>url.endsWith("/assets/seer-infobg.png")));
    assert.equal(created,2);
    images.length=0;
    await downloadTrainingImage({...data,background:"cafe"});
    assert.ok(images.some(url=>url.endsWith("/assets/seer-infobg2.png")));
    assert.ok(!images.some(url=>url.endsWith("/assets/seer-infobg.png")));
    assert.equal(created,3);
    const marks = data.mintmarks.map((mark,i) => ({...mark,gem:{id:1800001+i,name:"寶石"+i,binding:"技能"+i}}));
    const before = drawn.length;
    await downloadTrainingImage({...data,mintmarks:marks});
    assert.equal(drawn.length-before,9);
    for (const {gem} of marks) {
        assert.ok(images.some(url => url.endsWith("/assets/icons/gems/"+gem.id+".png")));
        assert.ok(texts.includes(gem.name) && !texts.includes(gem.binding));
    }
});

function render(overrides={}) {
    const texts=[];
    const ctx={...backdropContext,font:"",save(){},restore(){},clip(){},translate(){},fillRect(){},fillText(value,x,y,size){texts.push({value:String(value),x,y,size,align:this.textAlign,color:this.fillStyle,font:this.font});},drawImage(){},
        beginPath(){},roundRect(){},fill(){},stroke(){},moveTo(){},lineTo(){},
        measureText(value){return {width:Array.from(String(value)).length*(parseFloat(this.font.match(/(\d+)px/)[1]))};},
        createLinearGradient(){return {addColorStop(){}};}};
    const canvas={getContext:()=>ctx};
    const data={petName:"測試精靈",petId:1,mode:"PVP",appearance:"原始外觀",nature:"開朗",iv:31,hpTraining:20,year:true,
        stats:{},ev:{},team:{atk:15,def:15,sp_atk:0,sp_def:15,spd:10,hp:30},mintmarks:[],suit:"晨曦之星戰甲",eye:"漫遊者-AH",title:"神話",...overrides};
    drawTrainingExport(canvas,data,{art:{naturalWidth:100,naturalHeight:100},portrait:{naturalWidth:100,naturalHeight:100},marks:[]});
    return {canvas,texts,data};
}
test("trait shares the HP row and year checkbox follows stats heading on both sheets",()=>{
    for (const loadout of [null,{slots:[null,null,null,null],fifth:{name:"技能",category:"物理",power:80,pp:5}}]) {
        const empty=render({loadout,trait:null});
        const index=empty.texts.findIndex(t=>t.value==="通用特性");
        assert.ok(index>=0);
        assert.equal(empty.texts[index+1].value,"無");
        assert.equal(empty.canvas.height,render({loadout}).canvas.height);
        for (const trait of [{name:"反彈",star:0,description:"20%彈60點固定傷害"},
            {name:"長名稱".repeat(4),star:5,description:"受到特殊攻擊時有14%機率使對方攻擊降低1個等級".repeat(3)}]) {
            const {canvas,texts}=render({loadout,trait});
            const find=value=>texts.find(t=>t.value===value);
            assert.equal(find("通用特性").y,find("體力上限").y);
            assert.equal(find("通用特性").x,find("天賦").x);
            assert.ok(find(trait.name+" "+trait.star+" 星"));
            assert.ok(!texts.some(t=>t.value.includes(trait.description)));
            assert.equal(canvas.height,empty.canvas.height);
            assert.equal(find("年費加成").y,find("最終能力").y);
            assert.equal(find("（全屬性 +10）").y,find("年費加成").y);
            assert.ok(find("年費加成").x>find("最終能力").x);
        }
    }
});
test("export labels and columns are compact and include zero team bonuses",()=>{
    const {canvas,texts}=render();
    assert.equal(canvas.height,956);
    assert.equal(texts.filter(item=>item.value.includes("原始外觀")).length,1);
    assert.ok(texts.some(item=>item.value==="天賦"));
    assert.ok(!texts.some(item=>/種族值|個體值|神諭覺醒/.test(item.value)));
    const find=value=>texts.find(item=>item.value===value);
    assert.ok(find("戰隊加成").y > find("裝備").y);
    assert.equal(find("套裝").y,find("目鏡").y);
    assert.equal(find("目鏡").y,find("稱號").y);
    assert.equal(find("個性").y,find("天賦").y);
    for (const value of ["個性","天賦","體力上限"]) {
        assert.equal(find(value).color,"#d8eaff");assert.ok(find(value).font.startsWith("700 "));
        assert.ok(find(value).font.includes("22px"));
    }
    assert.ok(!find("開朗").font.startsWith("700 "));
    assert.ok(!texts.some(item=>item.value.includes("體力上限培養")));
    assert.notEqual(render({year:false}).texts.find(item=>item.value==="年費加成").color,find("年費加成").color);
    assert.ok(find("+0"));
});
test("long names wrap fully, retain an awakening badge, and grow the canvas only as needed",()=>{
    const petName="超級長名稱測試精靈".repeat(4),suit="超級長套裝名稱".repeat(5);
    const {canvas,texts}=render({petName,suit,awakened:true});
    assert.ok(canvas.height>956);
    assert.equal(texts.filter(item=>item.value==="神諭覺醒").length,1);
    assert.equal(texts.filter(item=>item.x===850 && item.y>=106 && !item.value.startsWith("#")).map(item=>item.value).join(""),petName);
    const gear = texts.find(item=>item.value==="套裝");
    assert.equal(texts.filter(item=>item.x===gear.x && item.y>gear.y).map(item=>item.value).join(""),suit);
    assert.ok(texts.every(item=>{
        const left=item.x-(item.align==="center" ? item.size/2 : 0);
        return left>=0 && left+item.size<=1600 && item.y<canvas.height;
    }));
});
test("awakening badge requires both a supported pet and loaded, enabled awakening",()=>{
    const query=selector=>selector==="[data-race-mode]" ? {value:"advance"}
        : selector==="[data-nature]" ? {selectedOptions:[{textContent:"開朗"}]}
        : {value:"31",checked:false,textContent:"1",src:"",hidden:true};
    const args={pet:{id:1,name:"測試",advance:{id:2}},selected:new Map(),query,name:record=>record.name,resultMode:"PVP",vector:()=>({})};
    assert.equal(createTrainingExportData({...args,advancedStats:{hp:100}}).awakened,true);
    assert.equal(createTrainingExportData(args).awakened,false);
    const trait={id:49,star:0,name:"反彈",description:"20%彈60點固定傷害"};
    assert.deepEqual(createTrainingExportData({...args,trait}).trait,trait);
    assert.equal(createTrainingExportData(args).trait,null);
    assert.equal(createTrainingExportData({...args,pet:{id:1},advancedStats:{hp:100}}).awakened,false);
    assert.equal(createTrainingExportData({...args,advancedStats:{hp:100},query:selector=>selector==="[data-race-mode]" ? {value:"normal"} : query(selector)}).awakened,false);
});
test("export nature modifiers use the selected nature's attributes",()=>{
    const query=selector=>selector==="[data-nature]" ? {selectedOptions:[{textContent:"固執（提升攻擊，降低特攻）"}]} : {value:"31",checked:false,textContent:"1",src:"",hidden:true};
    const args={pet:{id:1,name:"測試"},selected:new Map(),query,name:record=>record.name,resultMode:"PVP",vector:()=>({})};
    assert.equal(createTrainingExportData({...args,natureAttributes:{atk:10,sp_atk:-10}}).natureEffect,"攻擊+10%／特攻−10%");
    assert.equal(createTrainingExportData(args).natureEffect,"平衡發展");
    const neutral=createTrainingExportData({...args,query:selector=>selector==="[data-nature]" ? {value:"24",selectedOptions:[{textContent:"認真 · 平衡發展"}]} : query(selector)});
    assert.equal(neutral.nature,"認真");
    assert.equal(neutral.natureEffect,"平衡發展");
    assert.ok(render(neutral).texts.some(item=>item.value==="認真（平衡發展）"));
    const unselected=createTrainingExportData({...args,query:selector=>selector==="[data-nature]" ? {value:"",selectedOptions:[{textContent:"尚未選擇"}]} : query(selector)});
    assert.equal(unselected.natureEffect,"");
    const {texts}=render({nature:"固執",natureEffect:"攻擊+10%／特攻−10%"});
    assert.ok(texts.some(item=>item.value==="固執（攻擊+10%／特攻−10%）"));
    assert.ok(!texts.some(item=>/Beta|UI 尚未|尚未納入/.test(item.value)));
    assert.ok(texts.some(item=>item.value==="精靈模擬培養 · 模擬結果僅供參考"));
});

function globals(t,values) {
    for(const [key,value] of Object.entries(values)) {
        const descriptor=Object.getOwnPropertyDescriptor(globalThis,key);
        Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
        t.after(()=>descriptor ? Object.defineProperty(globalThis,key,descriptor) : delete globalThis[key]);
    }
}

test('copy writes a promised PNG during the user gesture without downloading',async t=>{
    let written=false,rendered=false;
    const ctx={...backdropContext,fillRect(){},fillText(){},drawImage(){},measureText(value){return {width:String(value).length*12};},beginPath(){},roundRect(){},fill(){},stroke(){},moveTo(){},lineTo(){},createLinearGradient(){return {addColorStop(){}};}};
    globals(t,{
        isSecureContext:true,
        Image:class {naturalWidth=100;naturalHeight=100;set src(value){queueMicrotask(()=>this.onload());}},
        document:{createElement(tag){assert.equal(tag,'canvas');return {getContext:()=>ctx,toBlob(cb){rendered=true;cb(new Blob(['png'],{type:'image/png'}));}};}},
        ClipboardItem:class {static supports(type){return type==='image/png';}constructor(values){this.values=values;}},
        navigator:{clipboard:{async write(items){written=true;assert.equal(rendered,false);assert.equal(items.length,1);const blob=await items[0].values['image/png'];assert.equal(blob.type,'image/png');assert.ok(blob.size>0);}}}
    });
    const pending=copyTrainingImage({petName:'測試',petId:81234,art:'https://newseer.61.com/web/monster/body/81234.png',portrait:'https://newseer.61.com/web/monster/head/81234.png',appearance:'原始外觀',mode:'PVP',nature:'固執',iv:31,hpTraining:20,year:false,stats:{},ev:{},team:{},mintmarks:[],suit:'無',eye:'無',title:'無'});
    assert.equal(written,true);
    await pending;assert.equal(rendered,true);
});

test('unsupported clipboard fails before image generation',async t=>{
    globals(t,{isSecureContext:true,navigator:{clipboard:{}},ClipboardItem:class {}});
    await assert.rejects(copyTrainingImage({}),/請改用下載圖片/);
});

test('clipboard denial remains actionable for the caller',async t=>{
    globals(t,{isSecureContext:true,navigator:{clipboard:{write(){return Promise.reject(new DOMException('Denied','NotAllowedError'));}}},ClipboardItem:class {constructor(){}}});
    // An empty image request resolves without fetching a remote image in this test.
    globals(t,{document:{createElement(){return {getContext(){return {...backdropContext,fillRect(){},fillText(){},drawImage(){},measureText(){return {width:0};},beginPath(){},roundRect(){},fill(){},stroke(){},moveTo(){},lineTo(){},createLinearGradient(){return {addColorStop(){}};}};},toBlob(cb){cb(new Blob(['png'],{type:'image/png'}));}};}},Image:class {naturalWidth=100;naturalHeight=100;set src(value){queueMicrotask(()=>this.onload());}}});
    await assert.rejects(copyTrainingImage({petName:'測試',art:'https://newseer.61.com/web/monster/body/81235.png',portrait:'https://newseer.61.com/web/monster/head/81235.png',mode:'PVP',mintmarks:[],stats:{},ev:{},team:{}}),{name:'NotAllowedError'});
});

test('preview copy and download reuse the generated PNG without re-rendering',async t=>{
    const {downloadTrainingImage}=await import('../js/seer-training-export.js');
    const blob=new Blob(['preview png'],{type:'image/png'});
    let copied=false,downloaded=false;
    const link={click(){downloaded=true;},remove(){}};
    globals(t,{isSecureContext:true,ClipboardItem:class {constructor(values){this.values=values;}},navigator:{clipboard:{async write(items){assert.equal(await items[0].values['image/png'],blob);copied=true;}}},document:{body:{append(){}},createElement(tag){assert.equal(tag,'a');return link;}}});
    t.mock.method(URL,'createObjectURL',value=>{assert.equal(value,blob);return 'blob:preview';});
    t.mock.method(globalThis,'setTimeout',()=>0);
    await copyTrainingImage({},blob);
    await downloadTrainingImage({petName:'測試',mode:'PVE'},blob);
    assert.ok(copied && downloaded);assert.equal(link.download,'測試-PVE-培養.png');
});

test("loadout binds gem icons by ordinary skill ID and stone and keeps the four cards evenly spaced",()=>{
    const boxes=[],drawn=[],texts=[];
    const ctx={...backdropContext,fillRect(){},fillText(value){texts.push(String(value));},
        drawImage(...args){drawn.push(args);},measureText(value){return {width:String(value).length*20};},
        beginPath(){},roundRect(...args){boxes.push(args);},fill(){},stroke(){},save(){},restore(){},translate(){},clip(){}};
    const canvas={getContext:()=>ctx};
    const image={naturalWidth:40,naturalHeight:40};
    const gems=[{...image},{...image},{...image}];
    const skill=id=>({id,name:"技能"+id,category:"物理攻擊",power:100,pp:5});
    const data={petName:"精靈",appearance:"泳池健將",petId:1,mode:"PVP",stats:{},team:{},ev:{},suit:"甲",eye:"乙",title:"丙",
        mintmarks:[8,"stone",7].map((skillId,i)=>({id:400+i,name:"刻印"+i,gem:{id:1800001+i,skillId,name:"寶石"+i}})),
        loadout:{slots:[skill(7),skill(8),null,{...skill(null),stoneChoice:{}}],fifth:skill(9)}};
    drawTrainingExport(canvas,data,{art:{...image},portrait:image,marks:[],gems});
    assert.equal(texts.filter(value=>value.includes("泳池健將")).length,1);
    const cards=boxes.filter(box=>box[3]===102);
    assert.equal(cards.length,4);
    const [x,y,w,h]=cards[0];
    assert.equal(cards[1][0]-x-w,12);
    assert.equal(cards[2][1]-y-h,12);
    const icons=drawn.filter(([img,,,width])=>gems.includes(img)&&width===30);
    assert.deepEqual(icons.map(row=>gems.indexOf(row[0])),[2,0,1]);
    assert.ok(!texts.some(text=>/^#40[012]$/.test(text)));
    assert.equal(texts.filter(text=>text==="技能7").length,1);
});

test("both formats retry the selected body and never export an enlarged head",async t=>{
    const {createTrainingImage,ArtworkError}=await import("../js/seer-training-export.js");
    const requests=[];
    globals(t,{Image:class {
        set src(value){
            const url=new URL(value);
            if(url.pathname.includes("/body/")) requests.push(url);
            if(url.pathname.includes("/body/") || url.hostname==="wsrv.nl") this.onerror();
            else this.onload();
        }
    }});
    const portrait="https://newseer.61.com/web/monster/head/4000.png";
    for(const loadout of [null,{slots:[]}]){
        const data={portrait,loadout,mintmarks:[]};
        for(const art of [null,portrait,portrait.replace("/head/","/body/")]){
            await assert.rejects(createTrainingImage({...data,art}),ArtworkError);
        }
    }
    assert.deepEqual(requests.map(url=>url.searchParams.get("export_retry")),[null,"1",null,"1"]);
});
