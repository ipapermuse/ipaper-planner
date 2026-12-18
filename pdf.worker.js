// pdf.worker.js — iPaper 手帳 PDF 產生 Web Worker（由 build_pdf_worker.py 從 index.html 核心抽出，勿手改）
importScripts('/pdf-lib.min.js?v=1','/fontkit.umd.min.js?v=1');
let CONFIG={};
const document={getElementById:id=>({value:CONFIG[id]!==undefined?CONFIG[id]:'',checked:!!CONFIG[id],textContent:'',style:{},focus(){}}),
 querySelectorAll:()=>[],createElement:()=>({style:{}}),head:{appendChild(){}}};
const window=self;
let __onProgress=null;
const {PDFDocument,cmyk,StandardFonts,PDFName}=PDFLib;
const $=id=>document.getElementById(id);
const mm2pt=mm=>mm*72/25.4, pt2mm=pt=>pt*25.4/72, f=n=>Math.round(n*10)/10;
// ===== 純黑輸出：文字 K100、底格 K30，禁用 RGB 黑 =====
const K100=()=>cmyk(0,0,0,1),Kshade=v=>cmyk(0,0,0,v);
const isMonoK=()=>true; // 規格強制純黑
// ===== 字型系統：中英各 3 套 OFL，靜態字型、按需載入、ArrayBuffer 快取、subset:true =====
// 6 套靜態 .ttf 放 public/fonts/，同源 /fonts/<檔名>.ttf 按需 fetch、Map 快取 ArrayBuffer、subset:true。
// 英數另含 Bold 靜態檔保留原有粗體日期。PDF 產生在 Web Worker（pdf.worker.js），字型快取在 Worker 記憶體。
const FONT_CATALOG={
 'noto-sans-tc':{file:'NotoSansTC-Regular.ttf',family:'Noto Sans TC',url:'/fonts/NotoSansTC-Regular.ttf?v=1'},
 'noto-serif-tc':{file:'NotoSerifTC-Regular.ttf',family:'Noto Serif TC',url:'/fonts/NotoSerifTC-Regular.ttf?v=1'},
 'iansui':{file:'Iansui-Regular.ttf',family:'Iansui',url:'/fonts/Iansui-Regular.ttf?v=1'},
 'inter':{file:'Inter-Regular.ttf',family:'Inter',url:'/fonts/Inter-Regular.ttf?v=1',boldFile:'Inter-Bold.ttf',boldUrl:'/fonts/Inter-Bold.ttf?v=1'},
 'eb-garamond':{file:'EBGaramond-Regular.ttf',family:'EB Garamond',url:'/fonts/EBGaramond-Regular.ttf',boldFile:'EBGaramond-Bold.ttf',boldUrl:'/fonts/EBGaramond-Bold.ttf?v=1'},
 'ibm-plex-mono':{file:'IBMPlexMono-Regular.ttf',family:'IBM Plex Mono',url:'/fonts/IBMPlexMono-Regular.ttf',boldFile:'IBMPlexMono-Bold.ttf',boldUrl:'/fonts/IBMPlexMono-Bold.ttf?v=1'}};
const fontBytesCache=new Map();let fontkitPromise=null;
function fontStatus(t){const el=document.getElementById('fontStatus');if(el)el.textContent=t}
async function loadFontBytes(id,bold=false){const key=id+(bold?'-bold':'');
 if(fontBytesCache.has(key))return fontBytesCache.get(key);
 const spec=FONT_CATALOG[id],url=bold&&spec.boldUrl?spec.boldUrl:spec.url;
 fontStatus('按需載入字型 '+spec.family+(bold?' Bold':'')+'（'+spec.file+'）…');
 const r=await fetch(url);if(!r.ok)throw new Error('字型載入失敗 '+spec.family+' HTTP '+r.status);
 const bytes=new Uint8Array(await r.arrayBuffer());fontBytesCache.set(key,bytes);
 fontStatus('字型已載入並快取：'+spec.family+'，嵌入 PDF 時強制子集化。');return bytes}
function makePlannerSubset(bytes){
 const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const tables={};const nt=dv.getUint16(4);
 for(let i=0;i<nt;i++){const o=12+i*16;const tag=String.fromCharCode(bytes[o],bytes[o+1],bytes[o+2],bytes[o+3]);tables[tag]={offset:dv.getUint32(o+8),length:dv.getUint32(o+12)}}
 const numGlyphs=dv.getUint16(tables.maxp.offset+4);const locaFmt=dv.getInt16(tables.head.offset+50);
 const glyphOffset=id=>locaFmt===0?dv.getUint16(tables.loca.offset+id*2)*2:dv.getUint32(tables.loca.offset+id*4);
 const idMap=new Map([[0,0]]);const order=[0];
 function include(id){if(idMap.has(id))return idMap.get(id);const nid=order.length;idMap.set(id,nid);order.push(id);return nid}
 function components(id){const s=glyphOffset(id),e=glyphOffset(id+1),out=[];if(e<=s)return out;if(dv.getInt16(tables.glyf.offset+s)>=0)return out;let p=tables.glyf.offset+s+10,flags;do{flags=dv.getUint16(p);out.push({pos:p+2,id:dv.getUint16(p+2)});p+=4;p+=(flags&1)?4:2;if(flags&8)p+=2;else if(flags&0x40)p+=4;else if(flags&0x80)p+=8}while(flags&0x20);return out}
 function encode(){
  // add composite components recursively
  for(let i=0;i<order.length;i++)for(const c of components(order[i]))include(c.id);
  const count=order.length;
  const glyfParts=[],loca=new Uint32Array(count+1);let pos=0;
  order.forEach((id,idx)=>{loca[idx]=pos;const s=glyphOffset(id),e=glyphOffset(id+1);if(e>s){const raw=bytes.slice(tables.glyf.offset+s,tables.glyf.offset+e);const comps=components(id);if(comps.length){const rdv=new DataView(raw.buffer,raw.byteOffset,raw.byteLength);for(const c of comps)rdv.setUint16(c.pos-(tables.glyf.offset+s),idMap.get(c.id))}glyfParts.push(raw);pos+=raw.length;const pad=(4-pos%4)%4;if(pad){glyfParts.push(new Uint8Array(pad));pos+=pad}}});
  loca[count]=pos;const glyf=new Uint8Array(pos);let gp=0;for(const p of glyfParts){glyf.set(p,gp);gp+=p.length}
  const locaBytes=new Uint8Array((count+1)*4),ldv=new DataView(locaBytes.buffer);loca.forEach((v,i)=>ldv.setUint32(i*4,v));
  const copy=tag=>tables[tag]?bytes.slice(tables[tag].offset,tables[tag].offset+tables[tag].length):null;
  const head=copy('head'),hdv=new DataView(head.buffer,head.byteOffset);hdv.setInt16(50,1);hdv.setUint32(8,0);
  const hhea=copy('hhea'),origHMetrics=dv.getUint16(tables.hhea.offset+34);new DataView(hhea.buffer,hhea.byteOffset).setUint16(34,count);
  const maxp=copy('maxp');new DataView(maxp.buffer,maxp.byteOffset).setUint16(4,count);
  const hmtx=new Uint8Array(count*4),mdv=new DataView(hmtx.buffer);
  order.forEach((id,idx)=>{let adv,lsb;if(id<origHMetrics){adv=dv.getUint16(tables.hmtx.offset+id*4);lsb=dv.getInt16(tables.hmtx.offset+id*4+2)}else{adv=dv.getUint16(tables.hmtx.offset+(origHMetrics-1)*4);lsb=dv.getInt16(tables.hmtx.offset+origHMetrics*4+(id-origHMetrics)*2)}mdv.setUint16(idx*4,adv);mdv.setInt16(idx*4+2,lsb)});
  const post=new Uint8Array(32);new DataView(post.buffer).setUint32(0,0x00030000);
  // cmap format12 from original reverse map
  const rev=new Map();
  if(tables.cmap){const co=tables.cmap.offset,n=dv.getUint16(co+2);let best=null,bestScore=-1;
   for(let i=0;i<n;i++){const plat=dv.getUint16(co+4+i*8),enc=dv.getUint16(co+6+i*8),off=dv.getUint32(co+8+i*8),fmt=dv.getUint16(co+off);const score=(plat===3&&enc===10)?4:(plat===0)?3:(plat===3&&enc===1)?2:1;if((fmt===4||fmt===12)&&score>bestScore){best={off:co+off,fmt};bestScore=score}}
   if(best&&best.fmt===12){const groups=dv.getUint32(best.off+12);for(let i=0;i<groups;i++){const s=dv.getUint32(best.off+16+i*12),e=dv.getUint32(best.off+20+i*12),g=dv.getUint32(best.off+24+i*12);for(let cp=s;cp<=e;cp++){const gid=g+(cp-s);if(idMap.has(gid)&&!rev.has(cp))rev.set(cp,idMap.get(gid))}}}
   else if(best&&best.fmt===4){const segCount=dv.getUint16(best.off+6)/2,endOff=best.off+14,startOff=endOff+2*segCount+2,deltaOff=startOff+2*segCount,rangeOff=deltaOff+2*segCount;
    for(let i=0;i<segCount;i++){const end=dv.getUint16(endOff+i*2),start=dv.getUint16(startOff+i*2),delta=dv.getInt16(deltaOff+i*2),ro=dv.getUint16(rangeOff+i*2);if(start===0xffff)continue;for(let cp=start;cp<=end;cp++){let gid;if(ro===0)gid=(cp+delta)&0xffff;else{const gi=dv.getUint16(rangeOff+i*2+ro+(cp-start)*2);gid=gi?(gi+delta)&0xffff:0}if(idMap.has(gid)&&!rev.has(cp))rev.set(cp,idMap.get(gid))}}}}
  const cps=[...rev.keys()].sort((a,b)=>a-b);const cmap=new Uint8Array(4+8+16+cps.length*12),cdv=new DataView(cmap.buffer);
  cdv.setUint16(0,0);cdv.setUint16(2,1);cdv.setUint16(4,3);cdv.setUint16(6,10);cdv.setUint32(8,12);
  cdv.setUint16(12,12);cdv.setUint16(14,0);cdv.setUint32(16,16+cps.length*12);cdv.setUint32(20,0);cdv.setUint32(24,cps.length);
  cps.forEach((cp,i)=>{cdv.setUint32(28+i*12,cp);cdv.setUint32(32+i*12,cp);cdv.setUint32(36+i*12,rev.get(cp))});
  const outTables={head,hhea,maxp,hmtx,glyf,loca:locaBytes,post,cmap};
  for(const tag of ['OS/2','name','prep','fpgm','cvt ','gasp']){const b=copy(tag);if(b)outTables[tag]=b}
  const tags=Object.keys(outTables).sort();let offset=12+tags.length*16;const records=tags.map(tag=>{const b=outTables[tag],r={tag,offset,length:b.length,bytes:b};offset+=Math.ceil(b.length/4)*4;return r});
  const out=new Uint8Array(offset),odv=new DataView(out.buffer);odv.setUint32(0,0x00010000);odv.setUint16(4,tags.length);const pow=Math.floor(Math.log2(tags.length));odv.setUint16(6,16*(1<<pow));odv.setUint16(8,pow);odv.setUint16(10,tags.length*16-16*(1<<pow));
  const checksum=b=>{let s=0;for(let i=0;i<b.length;i+=4){let v=0;for(let j=0;j<4;j++)v=(v<<8)|(b[i+j]||0);s=(s+v)>>>0}return s>>>0};
  records.forEach((r,i)=>{const o=12+i*16;for(let j=0;j<4;j++)out[o+j]=r.tag.charCodeAt(j);odv.setUint32(o+4,checksum(r.bytes));odv.setUint32(o+8,r.offset);odv.setUint32(o+12,r.length);out.set(r.bytes,r.offset)});
  const headRec=records.find(r=>r.tag==='head');odv.setUint32(headRec.offset+8,(0xB1B0AFBA-checksum(out))>>>0);
  return out;
 }
 return{includeGlyph(g){return include(typeof g==='number'?g:g.id)},encode,encodeStream(){const bytes=encode();return{on(ev,cb){if(ev==='data')cb(bytes);else if(ev==='end')cb();return this}}}};
}

function repairPlannerFontBytes(bytes){
 const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);const nt=dv.getUint16(4);const tables=[];
 for(let i=0;i<nt;i++){const o=12+i*16;const tag=String.fromCharCode(bytes[o],bytes[o+1],bytes[o+2],bytes[o+3]);let b=bytes.slice(dv.getUint32(o+8),dv.getUint32(o+8)+dv.getUint32(o+12));if(tag==='glyf'){const nb=new Uint8Array(b.length+16);nb.set(b);b=nb}if(tag==='head'){b=b.slice();new DataView(b.buffer,b.byteOffset).setUint32(8,0)}tables.push({tag,bytes:b})}
 tables.sort((a,b)=>a.tag<b.tag?-1:1);let offset=12+tables.length*16;const records=tables.map(t=>{const r={...t,offset,length:t.bytes.length};offset+=Math.ceil(t.bytes.length/4)*4;return r});
 const out=new Uint8Array(offset),odv=new DataView(out.buffer);odv.setUint32(0,dv.getUint32(0));odv.setUint16(4,tables.length);const pow=Math.floor(Math.log2(tables.length));odv.setUint16(6,16*(1<<pow));odv.setUint16(8,pow);odv.setUint16(10,tables.length*16-16*(1<<pow));
 const checksum=b=>{let s=0;for(let i=0;i<b.length;i+=4){let v=0;for(let j=0;j<4;j++)v=(v<<8)|(b[i+j]||0);s=(s+v)>>>0}return s>>>0};
 records.forEach((r,i)=>{const o=12+i*16;for(let j=0;j<4;j++)out[o+j]=r.tag.charCodeAt(j);odv.setUint32(o+4,checksum(r.bytes));odv.setUint32(o+8,r.offset);odv.setUint32(o+12,r.length);out.set(r.bytes,r.offset)});
 const head=records.find(r=>r.tag==='head');if(head)odv.setUint32(head.offset+8,(0xB1B0AFBA-checksum(out))>>>0);
 return out;
}


// @pdf-lib/fontkit 1.1.1 的 TTF subset 會截斷多輪廓 glyph（Acrobat 無法擷取嵌入字型、缺字），
// 改用上方自寫 subsetter：依 pdf-lib 回傳的 subset glyph id 順序重建 glyf/loca/hmtx/cmap，
// composite component 同步 remap；repairPlannerFontBytes 補 glyf 尾端空 glyph header，
// 修 IBM Plex Mono 空格 glyph 在字型尾端觸發 fontkit 讀取越界。
function wrapPlannerFontkit(fk){return{create(bytes){const repaired=repairPlannerFontBytes(new Uint8Array(bytes));const font=fk.create(repaired);font.createSubset=()=>makePlannerSubset(repaired);return font}}}
function ensureFontkit(){if(window.fontkit)return Promise.resolve(window.fontkit);
 if(!fontkitPromise)fontkitPromise=new Promise((res,rej)=>{const sc=document.createElement('script');
  sc.src='/fontkit.umd.min.js?v=1';
  sc.onload=()=>res(window.fontkit);sc.onerror=()=>rej(new Error('@pdf-lib/fontkit 載入失敗'));
  document.head.appendChild(sc)});return fontkitPromise}
const hasCJK=t=>/[\u2e80-\u9fff\uf900-\ufaff]/.test(String(t||''));
async function embedPlannerFonts(doc,needTC=false){
 const latinId=document.getElementById('fontLatin')?.value||'inter';
 const tcId=document.getElementById('fontTC')?.value||'noto-sans-tc';
 try{doc.registerFontkit(wrapPlannerFontkit(await ensureFontkit()));
  const font=await doc.embedFont(await loadFontBytes(latinId),{subset:true});
  const bold=await doc.embedFont(await loadFontBytes(latinId,true),{subset:true});
  let tc=font;if(needTC)tc=await doc.embedFont(await loadFontBytes(tcId),{subset:true});
  return{font,bold,tc,tcBold:tc,latinId,tcId}}
 catch(e){throw new Error('字型載入失敗（'+tcId+'／'+latinId+'）：'+e.message)}}
function bleedState(){const v=parseFloat(document.getElementById('bleedMm')?.value);
 return isFinite(v)?Math.min(5,Math.max(0,Math.round(v*10)/10)):1.5} // 出血每邊 mm，預設 1.5（總共 3）
function setFullBoxes(page,b=bleedState()){const w=page.getWidth(),h=page.getHeight(),bp=mm2pt(b);
 page.setMediaBox(0,0,w,h);page.setCropBox(0,0,w,h);
 if(page.setBleedBox)page.setBleedBox(0,0,w,h);
 page.setTrimBox(bp,bp,Math.max(1,w-2*bp),Math.max(1,h-2*bp))}
// ---- Step 1: page size cards ----
const SIZE_PRESETS=[{id:'A5',label:'A5',widthMm:148,heightMm:210},{id:'B6',label:'B6',widthMm:128,heightMm:182},
{id:'A6',label:'A6',widthMm:105,heightMm:148},{id:'TN',label:'標準 TN',widthMm:110,heightMm:210}];
const clampTrim=v=>Math.min(300,Math.max(50,Math.round((+v||0)*10)/10||50));
let selectedSizeId='A6';let selectedOrientation='portrait';
const orientationOf=(W,H)=>W>H?'landscape':W<H?'portrait':'square';
const presetDims=(p,ori)=>ori==='landscape'?{widthMm:p.heightMm,heightMm:p.widthMm}:{widthMm:p.widthMm,heightMm:p.heightMm};
function setupState(){const W=clampTrim($('plannerW').value),H=clampTrim($('plannerH').value);
 const preset=SIZE_PRESETS.find(p=>(p.widthMm===W&&p.heightMm===H)||(p.heightMm===W&&p.widthMm===H));
 const sel=document.getElementById('plannerSize')?.value;
 const presetId=(selectedSizeId==='custom'||sel==='custom')?'custom':(preset?preset.id:'custom');
 return{presetId,trimWidthMm:W,trimHeightMm:H,orientation:orientationOf(W,H)}}
function sizeLabel(st){const p=SIZE_PRESETS.find(x=>x.id===st.presetId);const base=p?p.label:'自訂';return base+(st.orientation==='landscape'?' 橫式':st.orientation==='portrait'?' 直式':'')}
function updateTemplateSizeUI(){const st=setupState(),label=sizeLabel(st),dims=st.trimWidthMm+' × '+st.trimHeightMm+' mm';
 const set=(id,t)=>{const el=document.getElementById(id);if(el)el.textContent=t};
 set('cousinHeading',label+' 一日一頁手帳模板（可打字編輯）');
 set('cousinDownload','下載 '+label+' 模板 PDF（'+dims+'）');
 set('cousinSvg','下載 '+label+' 模板 SVG（Illustrator Grid／Text 圖層）');
 set('cousinApply','套用到目前版本（'+label+' 一日一頁）');
 set('cousinStyleOption',label+' 一日一頁（3.7mm 方格＋24h 時間軸＋待辦＋小月曆）');
 const pv=document.getElementById('cousinPreview');if(pv)pv.setAttribute('aria-label',label+' 手帳模板即時預覽')}
const BINDING_LABEL={left:'左翻（書背左）',right:'右翻（書背右）',top:'上翻（書背上）',none:'無裝訂'};
function bindingTotalPages(){const ed=document.getElementById('plannerEdition')?.value||'day';
 const days=Math.min(732,Math.max(1,+document.getElementById('plannerDays')?.value||365));
 return ed==='year'?days+13:ed==='month'?days+1:days}
function bindingState(totalPages){const dir=document.getElementById('bindingDir')?.value||'left';
 const total=totalPages||bindingTotalPages(),auto=total<=64?5:total<=200?7:10;
 const manual=parseFloat(document.getElementById('bindingGutter')?.value);
 const inner=dir==='none'?10:Math.min(10,Math.max(3,isFinite(manual)?manual:auto));
 return{dir,inner,outer:10,auto,total,manual:isFinite(manual)}}
function pageMargins(W,pageNo=1,totalPages=null){const b=bindingState(totalPages),odd=pageNo%2===1;
 let x0=b.outer,x1=W-b.outer,yOff=0;
 if(b.dir==='left'){if(odd){x0=b.inner}else{x1=W-b.inner}}
 else if(b.dir==='right'){if(odd){x1=W-b.inner}else{x0=b.inner}}
 else if(b.dir==='top'){yOff=odd?b.inner-10:-(b.inner-10)}
 return{x0,x1,yOff,inner:b.inner,outer:b.outer,dir:b.dir,odd,contentW:x1-x0}}
function renderSetupCards(){const st=setupState(),sc=96/210;
 if(st.orientation!=='square')selectedOrientation=st.orientation;
 document.querySelectorAll('[data-orientation]').forEach(b=>b.classList.toggle('active',b.dataset.orientation===selectedOrientation));
 document.querySelectorAll('[data-binding] .spineShape').forEach(el=>{el.style.width=selectedOrientation==='landscape'?'72px':'52px';el.style.height=selectedOrientation==='landscape'?'52px':'72px'});
 $('sizeCards').innerHTML=[...SIZE_PRESETS.map(p=>({id:p.id,label:p.label,...presetDims(p,selectedOrientation)})),{id:'custom',label:'自訂',widthMm:st.trimWidthMm,heightMm:st.trimHeightMm}]
 .map(p=>{const w=Math.max(30,p.widthMm*sc),h=Math.max(30,p.heightMm*sc);
  const bd=bindingState(),sp=bd.dir==='left'?'border-left:9px solid #999':bd.dir==='right'?'border-right:9px solid #999':bd.dir==='top'?'border-top:9px solid #999':'';
  return `<button type="button" class="setupCard${st.presetId===p.id?' active':''}" data-size="${p.id}"><span class="setupShape" style="width:${w}px;height:${h}px;${sp}"></span>${p.label}${p.id==='custom'?'':(selectedOrientation==='landscape'?' 橫式':' 直式')}<small>${p.widthMm} × ${p.heightMm} mm</small></button>`}).join('');
 document.querySelectorAll('[data-size]').forEach(btn=>btn.onclick=()=>{const p0=SIZE_PRESETS.find(x=>x.id===btn.dataset.size);const p=p0?presetDims(p0,selectedOrientation):null;
  if(p){selectedSizeId=p0.id;$('plannerW').value=p.widthMm;$('plannerH').value=p.heightMm;$('setupW').value=p.widthMm;$('setupH').value=p.heightMm;$('plannerSize').value=p.widthMm+'x'+p.heightMm}
  else{selectedSizeId='custom';$('plannerSize').value='custom'}
  syncSetup();if(!p){$('setupW').focus();$('setupW').select()}});
 const bd=bindingState(),bl=bleedState(),gm=pageMargins(st.trimWidthMm,1),warn=gm.contentW<60?' ⚠ 版心寬度小於 60mm，閱讀困難，請加大紙張或減小裝訂邊。':'';
 $('setupInfo').textContent=`單頁尺寸 ${sizeLabel(st)} ${st.trimWidthMm} × ${st.trimHeightMm} mm（${st.orientation==='landscape'?'橫式 Landscape':st.orientation==='portrait'?'直式 Portrait':'正方形'}）｜裝訂 ${BINDING_LABEL[bd.dir]}，內側 ${bd.inner}mm${bd.manual?'（手填）':'（自動，總頁數約 '+bd.total+'）'}、外側 ${bd.outer}mm，版心寬 ${Math.round(gm.contentW*10)/10}mm，奇偶頁鏡像。出血各 ${bl}mm（總共 ${Math.round(bl*20)/10}mm），PDF 頁面 ${Math.round((st.trimWidthMm+2*bl)*10)/10} × ${Math.round((st.trimHeightMm+2*bl)*10)/10} mm、TrimBox ${st.trimWidthMm} × ${st.trimHeightMm} mm，依序排列。${warn}`;
 if(document.activeElement!==$('setupW'))$('setupW').value=st.trimWidthMm;if(document.activeElement!==$('setupH'))$('setupH').value=st.trimHeightMm; // 打字中不覆寫欄位，否則刪字/小數點會被還原、無法輸入
 updateTemplateSizeUI();if(document.getElementById('cousinPreview'))cousinPreviewSvg()}
function syncSetup(){ // clamp 50-300 防呆：誤輸 1480 或 0 不會讓方眼迴圈爆炸
 for(const id of['plannerW','plannerH','setupW','setupH']){const el=$(id);if(el)el.value=clampTrim(el.value)}
 $('plannerW').value=$('setupW').value;$('plannerH').value=$('setupH').value;
 const st=setupState();$('plannerSize').value=st.presetId==='custom'?'custom':st.trimWidthMm+'x'+st.trimHeightMm;
 renderSetupCards()}
const cousinBase=(W,H)=>W>H?{bw:210,bh:148,landscape:true}:{bw:148,bh:210,landscape:false}; // 模板直/橫兩種規格：橫式 210×148 基準重排，不壓扁直式
// 橫式待辦行高：實體 7mm（線到線），換算回基準座標 7/sy；直式維持 5.7。top=方格區起點，待辦開時下移避開三列。
const todoRowBase=(W,H)=>W>H?7/(H/148):5.7;
const dailyGridTop=(W,H,todoOn)=>{const r=todoRowBase(W,H);return W>H&&todoOn?39+3*r+2.5:61};
// ---- A5 one-page-a-day planner template (elements referenced from Hobonichi Cousin specs, redrawn; no copyrighted quotes/content) ----
const MONTH_COLORS=[[.75,.25,.25],[.85,.45,.2],[.85,.65,.15],[.45,.65,.3],[.25,.6,.45],[.2,.55,.7],[.25,.4,.8],[.45,.35,.75],[.65,.3,.6],[.8,.35,.45],[.55,.4,.3],[.35,.45,.55]];
function cousinNotes(){try{return parseYearNotes(document.getElementById('yearNotesData')?.value||'{}')}catch(e){return{}}}
function cousinNoteFor(o,dt){return ((o&&o.notes)||{})[yearNoteKey(dt)]?.note||''}
function fitNoteText(t,maxMm,size,font){let out=String(t||'');if(!font||!font.widthOfTextAtSize)return out.slice(0,30);const maxPt=mm2pt(Math.max(1,maxMm));while(out&&font.widthOfTextAtSize(out,size)>maxPt)out=out.slice(0,-1);return out}
function cousinOpts(){const ds=$('cousinDate').value||'2027-01-01',[y,m,d]=ds.split('-').map(Number);
 const st=setupState();return{days:Math.min(732,Math.max(1,+$('plannerDays')?.value||1)),type:$('cousinType').value,W:st.trimWidthMm,H:st.trimHeightMm,orientation:st.orientation,presetId:st.presetId,sizeLabel:sizeLabel(st),date:new Date(Date.UTC(y,m-1,d)),title:$('cousinTitle').value.trim(),
 todos:$('cousinTodos').value.split('\n').map(x=>x.trim()).filter(Boolean).slice(0,3),
 memo:$('cousinMemo').value.trim(),footer:$('cousinFooter').value.trim(),
 grid:$('cousinGrid').checked,timeline:$('cousinTimeline').checked,todoOn:$('cousinTodoOn').checked,
 miniCal:$('cousinMiniCal').checked,moon:$('cousinMoon').checked,tab:$('cousinTab').checked,notes:cousinNotes()}}
function escHtml(t){return String(t||'').replace(/[<>&"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]))}
function moonAge(dt){const syn=29.53058867,ref=Date.UTC(2000,0,6,18,14);
 let age=((dt.getTime()-ref)/86400000)%syn;if(age<0)age+=syn;return age}
// 月相陰影路徑（預覽/PDF/SVG 共用同一幾何）：外側半圓＋晨昏線橢圓弧，全部落在月亮圓內，不溢出。
// 盈月(p<.5)暗左、虧月(p>.5)暗右；晨昏線 rx=r*|cos(2πp)|，新月全暗、滿月全亮。
function moonShadowPath(x,y,r,dt){const p=moonAge(dt)/29.53058867,rx=Math.max(.001,Math.abs(Math.cos(2*Math.PI*p))*r);
 const outer=p<.5?0:1,term=((p>0&&p<.25)||(p>.5&&p<.75))?0:1,f=n=>Math.round(n*1000)/1000;
 return `M ${f(x)} ${f(y-r)} A ${f(r)} ${f(r)} 0 0 ${outer} ${f(x)} ${f(y+r)} A ${f(rx)} ${f(r)} 0 0 ${term} ${f(x)} ${f(y-r)} Z`}
function dayOfYear(dt){return Math.floor((Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth(),dt.getUTCDate())-Date.UTC(dt.getUTCFullYear(),0,0))/86400000)}
function mondayOf(dt){const d=new Date(dt);const diff=(d.getUTCDay()+6)%7;d.setUTCDate(d.getUTCDate()-diff);return d}
async function cousinAssets(doc,o,includeMemo=true){ // 中文活字：繁體中文字型子集嵌入，不再轉圖片
 return{title:{text:o.title,wMm:62,hMm:8,size:13,lineMm:7,bold:true},
 todos:{text:o.todos.join('\n'),wMm:92,hMm:3*todoRowBase(o.W||148,o.H||210),size:11,lineMm:todoRowBase(o.W||148,o.H||210)},
 memo:includeMemo?{text:o.memo,wMm:96,hMm:104,size:11,lineMm:5.6}:null,
 footer:{text:o.footer,wMm:78,hMm:7,size:9,lineMm:5}}}
function drawAsset(page,asset,x,yTop,W,H,sx=1,sy=1,fonts=null,dy=0){if(!asset||!asset.text)return;
 const font=fonts?(asset.bold?fonts.tcBold||fonts.tc:fonts.tc):null;if(!font||fonts.fallback&&hasCJK(asset.text))return; // 字型載入失敗不崩潰
 const size=asset.size*Math.min(sx,sy),maxW=mm2pt(asset.wMm*sx),lines=[];
 for(const para of String(asset.text).split('\n')){let line='';
  for(const ch of para){if(font.widthOfTextAtSize(line+ch,size)>maxW&&line){lines.push(line);line=ch}else line+=ch}
  lines.push(line)}
 lines.slice(0,Math.max(1,Math.floor(asset.hMm/asset.lineMm))).forEach((ln,i)=>{
  page.drawText(ln,{x:mm2pt(bleedState()+x*sx),y:mm2pt(H+bleedState()-(yTop+dy+asset.size*25.4/72+i*asset.lineMm)*sy),size,font,color:K100()})})}
function cousinDrawer(page,W,H,fonts,odd=true){const{bw,bh,landscape}=cousinBase(W,H),sx=W/bw,sy=H/bh,S=Math.min(sx,sy),dy=pageMargins(bw,odd?1:2).yOff*bh/H,bl=bleedState();
 const ink=K100(),grey=K100(),light=Kshade(.30),red=K100(); // 文字 K100、方格 K30
 return{sx,sy,S,dy,bw,bh,landscape,ink,grey,light,red,
 txt:(t,x,y,size,f=fonts.font,c=ink)=>page.drawText(t,{x:mm2pt(bl+x*sx),y:mm2pt(H+bl-(y+dy)*sy),size:size*S,font:f,color:c}),
 txtR:(t,x,y,size,f=fonts.font,c=ink)=>page.drawText(t,{x:mm2pt(bl+x*sx)-f.widthOfTextAtSize(t,size*S),y:mm2pt(H+bl-(y+dy)*sy),size:size*S,font:f,color:c}),
 line:(x1,y1,x2,y2,t=.4,c=ink)=>page.drawLine({start:{x:mm2pt(bl+x1*sx),y:mm2pt(H+bl-(y1+dy)*sy)},end:{x:mm2pt(bl+x2*sx),y:mm2pt(H+bl-(y2+dy)*sy)},thickness:t,color:c}),
 rect:(x,y,w,h,t=.5,bc=ink,fill=null)=>page.drawRectangle({x:mm2pt(bl+x*sx),y:mm2pt(H+bl-(y+dy+h)*sy),width:mm2pt(w*sx),height:mm2pt(h*sy),borderWidth:t,borderColor:bc,...(fill?{color:fill}:{})}),
 circle:(x,y,r,fill=null,bc=ink)=>page.drawCircle({x:mm2pt(bl+x*sx),y:mm2pt(H+bl-(y+dy)*sy),size:mm2pt(r*S),borderWidth:.6,borderColor:bc,...(fill?{color:fill}:{})})}}
function drawMiniCalendar(page,fonts,x,yTop,dt,highlight,W=148,H=210,odd=true){
 const dr=cousinDrawer(page,W,H,fonts,odd),y=dt.getUTCFullYear(),m=dt.getUTCMonth();
 const first=new Date(Date.UTC(y,m,1)),start=(first.getUTCDay()+6)%7,days=new Date(Date.UTC(y,m+1,0)).getUTCDate();
 const cw=5.1,ch=4.1;
 dr.rect(x-1,yTop-1,cw*7+2,ch*7+5,.4,dr.light,cmyk(0,0,0,0));
 dr.txt(MO[m]+' '+y,x,yTop+3,7,fonts.bold,dr.grey);
 ['M','T','W','T','F','S','S'].forEach((t,i)=>dr.txt(t,x+i*cw+1,yTop+6.4,6,fonts.font,i===6?dr.red:dr.grey));
 for(let d=1;d<=days;d++){const idx=start+d-1,col=idx%7,row=Math.floor(idx/7);
  const cx=x+col*cw,cy=yTop+9.2+row*ch;
  if(d===highlight)dr.circle(cx+cw/2,cy-.85,1.95,null,dr.red); // 當日圓形標記，數字正中圓心
  const dw=fonts.font.widthOfTextAtSize(String(d),6.5*dr.S)/mm2pt(dr.sx);
  dr.txt(String(d),cx+cw/2-dw/2,cy,6.5,fonts.font,col===6?dr.red:dr.ink)}}
function drawMoon(page,fonts,x,y,dt,W=148,H=210,odd=true){const dr=cousinDrawer(page,W,H,fonts,odd),age=moonAge(dt),r=3.2,bl=bleedState();
 dr.circle(x,y,r,cmyk(0,0,0,0),dr.grey);
 page.drawSvgPath(moonShadowPath(0,0,r,dt),{x:mm2pt(bl+x*dr.sx),y:mm2pt(H+bl-(y+dr.dy)*dr.sy),scale:mm2pt(dr.S),color:dr.ink});
 dr.circle(x,y,r,null,dr.grey);
 dr.txt('MOON '+age.toFixed(1),x+4.5,y+1,6.5,fonts.font,dr.grey)}
function drawMonthTab(page,dt,odd,W=148,H=210,fonts=null){const{bw,bh}=cousinBase(W,H),sx=W/bw,sy=H/bh,S=Math.min(sx,sy),dir=bindingState().dir;
 const outerRight=dir==='right'?!odd:true; // 月分圓標在外側邊，不進裝訂邊
 const tabH=(bh-36)/12,cy=(18+(dt.getUTCMonth()+.5)*tabH)*sy,cx=outerRight?W-3.6:3.6,r=3; // 實體直徑 6mm 圓，月份數字正中
 page.drawCircle({x:mm2pt(bleedState()+cx),y:mm2pt(H+bleedState()-cy),size:mm2pt(r),color:Kshade(.35),borderWidth:.6,borderColor:Kshade(.35)});
 if(fonts){const t=String(dt.getUTCMonth()+1),size=10*S,f=fonts.bold||fonts.font;
  page.drawText(t,{x:mm2pt(bleedState()+cx)-f.widthOfTextAtSize(t,size)/2,y:mm2pt(H+bleedState()-cy)-size*.35,size,font:f,color:cmyk(0,0,0,0)})}}
// ===== MODULE 2 母版 Form XObject 複用：重複格線只存一份 =====
function drawCousinStatic(page,fonts,o,odd,W=148,H=210,totalPages=null){const dr=cousinDrawer(page,W,H,fonts,odd);
 const g=pageMargins(dr.bw,odd?1:2,totalPages),x0=g.x0,x1=g.x1;
 dr.line(x0,39,x1,39,.9);
 const tRow=todoRowBase(W,H);
 if(o.todoOn)for(let i=0;i<3;i++){const cb=3.6*dr.S/dr.sy,y=dr.landscape?39+i*tRow+(tRow-cb)/2:42+i*5.7;dr.rect(x0,y,3.6*dr.S/dr.sx,cb,.6,dr.grey); // 勾選框等比正方形，不拉伸；橫式置中於 7mm 列
  dr.line(x0+6,dr.landscape?39+(i+1)*tRow:y+4.4,x1,dr.landscape?39+(i+1)*tRow:y+4.4,.3,dr.light)}
 const top=dailyGridTop(W,H,o.todoOn),bottom=dr.bh-14-(dr.dy>0?dr.dy:0),gridX=x0+24;
 if(o.grid){for(let x=gridX;x<=x1+.01;x+=3.7/dr.sx)dr.line(x,top,x,bottom,.25,dr.light);
  for(let y=top;y<=bottom+.01;y+=3.7/dr.sy)dr.line(gridX,y,x1,y,.25,dr.light)}
 if(o.timeline){const step=(bottom-top)/24;
  for(let h=0;h<=24;h++){const y=top+h*step;
   if(h%3===0)dr.txt(String(h),x0,y+1.2,7,fonts.font,dr.grey);
   dr.circle(x0+15,y,.55,dr.grey,dr.grey);
   if(h<24)dr.line(x0+17.5,y+step/2,x0+20.5,y+step/2,.35,dr.grey)}
  dr.line(x0+21,top,x0+21,bottom,.35,dr.light)}}
async function cousinStaticTemplates(doc,fonts,o,W,H,totalPages=null){ // 底格母版奇偶各 1 份（裝訂邊鏡像），365 頁共用
 const tdoc=await PDFDocument.create();
 const tf=await embedPlannerFonts(tdoc,false);
 for(const odd of[true,false]){const tp=tdoc.addPage([mm2pt(W+2*bleedState()),mm2pt(H+2*bleedState())]);drawCousinStatic(tp,tf,o,odd,W,H,totalPages)}
 const embs=await doc.embedPdf(await tdoc.save({useObjectStreams:true}),[0,1]);
 return{odd:embs[0],even:embs[1]}}
function drawCousinDaily(page,fonts,assets,o,dt,pageNo,dayIndex,totalDays,W=148,H=210,staticEmb=null){
 const odd=pageNo%2===1,dr=cousinDrawer(page,W,H,fonts,odd),g=pageMargins(dr.bw,pageNo,totalDays),x0=g.x0,x1=g.x1;
 const wd=WD[dt.getUTCDay()],isSun=dt.getUTCDay()===0;
 if(staticEmb)page.drawPage(odd?staticEmb.odd:staticEmb.even,{x:0,y:0,width:mm2pt(W+2*bleedState()),height:mm2pt(H+2*bleedState())});
 else drawCousinStatic(page,fonts,o,odd,W,H);
 if(o.tab)drawMonthTab(page,dt,odd,W,H,fonts);
 dr.txt(String(dt.getUTCFullYear())+'  '+MO[dt.getUTCMonth()],x0,13,10,fonts.font,dr.grey);
 dr.txtR('W'+pad(isoWeek(dt))+'   DAY '+pad(dayIndex+1,3)+' / '+totalDays,x1,13,10,fonts.font,dr.grey);
 dr.txt(pad(dt.getUTCMonth()+1)+' / '+pad(dt.getUTCDate()),x0,29,32,fonts.bold,isSun?dr.red:dr.ink);
 dr.txt(wd,x0+47,29,19,fonts.bold,isSun?dr.red:dr.ink);
 drawAsset(page,assets.title,x1-62,17,W,H,dr.sx,dr.sy,fonts,dr.dy);
 if(o.moon)drawMoon(page,fonts,x0+3.5,35,dt,W,H,odd);
 dr.txt('DAY '+dayOfYear(dt)+' OF YEAR',x0+24,36,8,fonts.font,dr.grey);
 if(o.todoOn)drawAsset(page,assets.todos,x0+6,dr.landscape?33.82+todoRowBase(W,H):41.2,W,H,dr.sx,dr.sy,fonts,dr.dy);
 const top=dailyGridTop(W,H,o.todoOn),gridX=x0+24;
 const dNote=cousinNoteFor(o,dt);if(dNote)dr.txt(fitNoteText(dNote,(x1-x0)*(dr.bw/W)-4,10,fonts.tc||fonts.font),x0,dr.landscape&&o.todoOn?top-1.2:58.5,10,fonts.tc||fonts.font,dr.ink);
 drawAsset(page,assets.memo,gridX+2,top+2,W,H,dr.sx,dr.sy,fonts,dr.dy);
 if(o.miniCal)drawMiniCalendar(page,fonts,x1-36,dr.bh-46-(dr.dy>0?dr.dy:0),dt,dt.getUTCDate(),W,H,odd);
 drawAsset(page,assets.footer,x0,dr.bh-10,W,H,dr.sx,dr.sy,fonts,dr.dy>0?0:dr.dy);
 dr.txtR(String(pageNo),x1,dr.bh-5-(dr.dy>0?dr.dy:0),9,fonts.font,dr.grey)}
function drawCousinWeekly(page,fonts,assets,o){
 const W=o.W||148,H=o.H||210,dr=cousinDrawer(page,W,H,fonts,true),mon=mondayOf(o.date),g=pageMargins(dr.bw,1),x0=g.x0,x1=g.x1;
 if(o.tab)drawMonthTab(page,mon,true,W,H,fonts);
 const sun=new Date(mon.getTime()+6*86400000),fmtD=d=>pad(d.getUTCMonth()+1)+'/'+pad(d.getUTCDate());
 dr.txt('WEEK  W'+pad(isoWeek(mon)),x0,14,11,fonts.font,dr.grey);
 dr.txt(fmtD(mon)+' - '+fmtD(sun),x0,29,26,fonts.bold);
 drawAsset(page,assets.title,x1-62,17,W,H,dr.sx,dr.sy,fonts,dr.dy);
 if(o.miniCal)drawMiniCalendar(page,fonts,x1-36,33,mon,mon.getUTCDate(),W,H,true);
 const top=dr.landscape?62:73,bottom=dr.bh-22,left=x0+10,colW=(x1-left)/7,rowH=(bottom-top)/24;
 for(let i=0;i<7;i++){const d=new Date(mon.getTime()+i*86400000),x=left+i*colW;
  dr.txt(WD[d.getUTCDay()],x+1,top-9,8,fonts.bold,i===6?dr.red:dr.ink);
  dr.txt(String(d.getUTCDate()),x+1,top-3,11,fonts.bold,i===6?dr.red:dr.ink);
  const wNote=cousinNoteFor(o,d);if(wNote)dr.txt(fitNoteText(wNote,colW*(dr.bw/W)-2,7,fonts.tc||fonts.font),x+1,top+4,7,fonts.tc||fonts.font,dr.ink);
  dr.line(x,top,x,bottom,.45,i===6?dr.red:dr.grey)}
 dr.line(x1,top,x1,bottom,.45,dr.grey);
 for(let h=0;h<=24;h++){const y=top+h*rowH,hour=(5+h)%24;
  if(o.timeline&&h%3===0)dr.txt(String(hour),x0,y+1.2,7,fonts.font,dr.grey);
  dr.line(left,y,x1,y,h%6===0?.45:.22,h%6===0?dr.grey:dr.light);
  if(o.grid&&h<24)for(let yy=y+rowH/2;yy<y+rowH;yy+=3.7/dr.sy)if(yy<bottom)dr.line(left,yy,x1,yy,.15,dr.light)}
 if(o.todoOn){dr.txt('TODO',x0,dr.bh-14-(dr.dy>0?dr.dy:0),9,fonts.bold,dr.grey);
  const step=(x1-x0-16)/3;
  for(let i=0;i<3;i++)dr.rect(x0+16+i*step,dr.bh-17.5-(dr.dy>0?dr.dy:0),3.6*dr.S/dr.sx,3.6*dr.S/dr.sy,.6,dr.grey);
  drawAsset(page,assets.todos,x0+21,dr.bh-18.5,W,H,dr.sx,dr.sy,fonts,dr.dy>0?0:dr.dy)}
 drawAsset(page,assets.footer,x0,dr.bh-10,W,H,dr.sx,dr.sy,fonts,dr.dy>0?0:dr.dy);
 dr.txtR((o.sizeLabel||'A5')+' WEEKLY',x1,dr.bh-5-(dr.dy>0?dr.dy:0),8,fonts.font,dr.grey)}
function drawCousinMonthly(page,fonts,assets,o){
 const W=o.W||148,H=o.H||210,dr=cousinDrawer(page,W,H,fonts,true),dt=o.date,y=dt.getUTCFullYear(),m=dt.getUTCMonth(),g=pageMargins(dr.bw,1),mx0=g.x0,mx1=g.x1;
 if(o.tab)drawMonthTab(page,dt,true,W,H,fonts);
 dr.txt(String(y),mx0,14,11,fonts.font,dr.grey);
 dr.txt(pad(m+1)+'  '+MO[m],mx0,31,34,fonts.bold);
 drawAsset(page,assets.title,mx1-62,17,W,H,dr.sx,dr.sy,fonts,dr.dy);
 if(o.moon)drawMoon(page,fonts,mx0+4,39,dt,W,H,true);
 const x0=mx0+13,x1=mx1,top=48,left=x0,cellW=(x1-left)/7,cellH=dr.landscape?11.5:19;
 ['MON','TUE','WED','THU','FRI','SAT','SUN'].forEach((t,i)=>dr.txt(t,left+i*cellW+2,top-3,8,fonts.bold,i===6?dr.red:dr.ink));
 const first=new Date(Date.UTC(y,m,1)),start=(first.getUTCDay()+6)%7,days=new Date(Date.UTC(y,m+1,0)).getUTCDate();
 for(let r=0;r<6;r++){const rowDate=new Date(Date.UTC(y,m,1-start+r*7));
  dr.txt('W'+pad(isoWeek(rowDate)),mx0+1,top+r*cellH+6,7,fonts.font,dr.grey);
  for(let c=0;c<7;c++){const x=left+c*cellW,yy=top+r*cellH,d=r*7+c-start+1;
   dr.rect(x,yy,cellW,cellH,.45,c===6?dr.red:dr.grey);
   if(o.grid)for(let gx=x+3.7/dr.sx;gx<x+cellW;gx+=3.7/dr.sx)dr.line(gx,yy,gx,yy+cellH,.15,dr.light);
   if(d>=1&&d<=days){dr.txt(String(d),x+2,yy+6,11,fonts.bold,c===6?dr.red:dr.ink);
    const mNote=cousinNoteFor(o,new Date(Date.UTC(y,m,d)));if(mNote)dr.txt(fitNoteText(mNote,cellW*(dr.bw/W)-3,7,fonts.tc||fonts.font),x+2,yy+11,7,fonts.tc||fonts.font,dr.ink)}}} 
 const freeY=top+6*cellH+8;
 dr.txt('FREE SPACE',mx0,freeY,9,fonts.bold,dr.grey);
 drawAsset(page,assets.memo,mx0,freeY+2,W,H,dr.sx,dr.sy,fonts,dr.dy);
 drawAsset(page,assets.footer,mx0,dr.bh-10,W,H,dr.sx,dr.sy,fonts,dr.dy>0?0:dr.dy);
 dr.txtR((o.sizeLabel||'A5')+' MONTHLY',mx1,dr.bh-5-(dr.dy>0?dr.dy:0),8,fonts.font,dr.grey)}
async function buildCousinPdf(){const o=cousinOpts(),doc=await PDFDocument.create();
 const fonts=await embedPlannerFonts(doc,hasCJK(o.title+o.todos.join('')+o.memo+o.footer)||true);
 const assets=await cousinAssets(doc,o,true);
 const days=Math.min(732,Math.max(1,o.days||1));
 const pages=o.type==='weekly'?Math.ceil(days/7):o.type==='monthly'?Math.max(1,Math.round(days/30)):days;
 for(let i=0;i<pages;i++){
  if(typeof __onProgress==='function')__onProgress(i,pages);
  const page=doc.addPage([mm2pt(o.W+2*bleedState()),mm2pt(o.H+2*bleedState())]);setFullBoxes(page);
  if(o.type==='weekly')drawCousinWeekly(page,fonts,assets,{...o,date:new Date(o.date.getTime()+i*7*86400000)});
  else if(o.type==='monthly'){const d0=o.date;drawCousinMonthly(page,fonts,assets,{...o,date:new Date(Date.UTC(d0.getUTCFullYear(),d0.getUTCMonth()+i,1))})}
  else{const dt=new Date(o.date.getTime()+i*86400000);drawCousinDaily(page,fonts,assets,o,dt,i+1,i,days,o.W,o.H)}
 }
 o.pages=pages;
 try{doc.catalog.set(PDFName.of('ViewerPreferences'),doc.context.obj({PrintScaling:PDFName.of('None')}))}catch(e){}
 doc.setTitle((o.sizeLabel||'')+' planner template '+o.type+' '+o.W+'x'+o.H+'mm');doc.setProducer('iPaper Planner Software template (pdf-lib)');
 return{bytes:await doc.save({useObjectStreams:true}),o}}

const WD=['SUN','MON','TUE','WED','THU','FRI','SAT'],MO=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
const pad=(n,l=2)=>String(n).padStart(l,'0');
const EDITION_LABEL={year:'年版',month:'月版',week:'週版',day:'日版'};
function parseYearNotes(raw){try{const o=typeof raw==='string'?JSON.parse(raw||'{}'):(raw||{});const out={};
 for(const k of Object.keys(o)){if(!/^\d{4}-\d{2}-\d{2}$/.test(k))continue;const v=o[k]||{};
  const note=String(typeof v==='string'?v:(v.note||'')).trim().slice(0,30);
  if(note||v.checked)out[k]={note,checked:!!v.checked}}return out}catch(e){return{}}}
const yearNoteKey=dt=>dt.getUTCFullYear()+'-'+pad(dt.getUTCMonth()+1)+'-'+pad(dt.getUTCDate());
function plannerMeta(){const edition=$('plannerEdition')?.value||'day';
 let startStr=$('plannerStart').value||(($('plannerYear').value||2027)+'-01-01');
 let[y,m,d]=startStr.split('-').map(Number);
 let days=Math.min(732,Math.max(1,+$('plannerDays').value||365));
 if(edition==='year'){m=1;d=1;days=((y%4===0&&y%100!==0)||y%400===0)?366:365}
 else if(edition==='month'){d=1;days=new Date(Date.UTC(y,m,0)).getUTCDate()}
 let start=new Date(Date.UTC(y,m-1,d));
 if(edition==='week'){start=mondayOf(start);days=7;y=start.getUTCFullYear()}
 return{edition,editionLabel:EDITION_LABEL[edition],year:y,start,days,
 W:clampTrim($('plannerW').value),H:clampTrim($('plannerH').value),presetId:setupState().presetId,
 style:$('plannerStyle').value,bleed:bleedState(),binding:bindingState(edition==='year'?days+13:(edition==='month'||edition==='week')?days+1:days),cousin:(typeof cousinOpts==='function'?cousinOpts():null),yearNotes:parseYearNotes(document.getElementById('yearNotesData')?.value)}}
function isoWeek(date){const d=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()));
 const day=d.getUTCDay()||7;d.setUTCDate(d.getUTCDate()+4-day);
 const y0=new Date(Date.UTC(d.getUTCFullYear(),0,1));
 return Math.ceil((((d-y0)/86400000)+1)/7)}
async function buildPlannerPdf(){const mt=plannerMeta(),doc=await PDFDocument.create();
 const needTC=mt.style==='cousin'||Object.values(mt.yearNotes||{}).some(v=>hasCJK(v.note));
 const plannerFonts=await embedPlannerFonts(doc,needTC),font=plannerFonts.font,bold=plannerFonts.bold;
 const cousinFontSet=plannerFonts,cousinAssetSet=mt.style==='cousin'?await cousinAssets(doc,mt.cousin,false):null;
 const W=mt.W,H=mt.H,bl=mt.bleed??bleedState(),pw=mm2pt(W+2*bl),ph=mm2pt(H+2*bl),ink=K100(),grey=K100(),light=Kshade(.30); // 文字 K100、5mm 方格 K30
 const totalEst=mt.edition==='year'?mt.days+13:(mt.edition==='month'||mt.edition==='week')?mt.days+1:mt.days;
 const end=new Date(mt.start.getTime()+(mt.days-1)*86400000);
 const fmt=dt=>dt.getUTCFullYear()+'-'+pad(dt.getUTCMonth()+1)+'-'+pad(dt.getUTCDate());
 let pageNo=0;
 const newPage=()=>{pageNo++;const p=doc.addPage([pw,ph]);setFullBoxes(p);
  const odd=pageNo%2===1,g=pageMargins(W,pageNo,totalEst),x0=g.x0,x1=g.x1,yOff=g.yOff;
  return{p,odd,x0,x1,yOff,bottom:H-14+(yOff<0?yOff:0),
   txt:(t,x,yTop,size,f=font,c=ink)=>p.drawText(t,{x:mm2pt(x+bl),y:ph-mm2pt(yTop+yOff+bl),size,font:f,color:c}),
   txtR:(t,xRight,yTop,size,f=font,c=ink)=>p.drawText(t,{x:mm2pt(xRight+bl)-f.widthOfTextAtSize(t,size),y:ph-mm2pt(yTop+yOff+bl),size,font:f,color:c}),
   line:(x1,y1,x2,y2,t=.5,c=ink)=>p.drawLine({start:{x:mm2pt(x1+bl),y:ph-mm2pt(y1+yOff+bl)},end:{x:mm2pt(x2+bl),y:ph-mm2pt(y2+yOff+bl)},thickness:t,color:c})}};
 const body=(pg,top)=>{const{x0,x1}=pg;top+=pg.yOff||0;const bottom=pg.bottom;
  if(mt.style==='lines'){for(let y=top;y<=bottom;y+=7)pg.line(x0,y,x1,y,.35,light)}
  else if(mt.style==='grid'){for(let y=top;y<=bottom;y+=5)pg.line(x0,y,x1,y,.25,light);
   for(let x=x0;x<=x1;x+=5)pg.line(x,top-5,x,bottom,.25,light)}
  else if(mt.style==='dots'){for(let y=top;y<=bottom;y+=5)for(let x=x0;x<=x1;x+=5)
   pg.p.drawCircle({x:mm2pt(x+bl),y:ph-mm2pt(y+bl),size:.7,color:grey})}};
 // 母版複用：底格只建立 1 份，365 頁共用
 let bodyEmb=null;
 if(mt.style!=='cousin'&&mt.style!=='blank'){const tdoc=await PDFDocument.create();
  for(const pn of[1,2]){const tp=tdoc.addPage([pw,ph]);
   const tg=pageMargins(W,pn,totalEst),tx0=tg.x0,tx1=tg.x1,yOff=tg.yOff,bottom=H-14+(yOff<0?yOff:0),top=48+yOff;
   const tline=(x1,y1,x2,y2,t,c)=>tp.drawLine({start:{x:mm2pt(x1+bl),y:ph-mm2pt(y1+bl)},end:{x:mm2pt(x2+bl),y:ph-mm2pt(y2+bl)},thickness:t,color:c});
   if(mt.style==='lines'){for(let y=top;y<=bottom;y+=7)tline(tx0,y,tx1,y,.35,light)}
   else if(mt.style==='grid'){for(let y=top;y<=bottom;y+=5)tline(tx0,y,tx1,y,.25,light);
    for(let x=tx0;x<=tx1;x+=5)tline(x,top-5,x,bottom,.25,light)}
   else if(mt.style==='dots'){for(let y=top;y<=bottom;y+=5)for(let x=tx0;x<=tx1;x+=5)
    tp.drawCircle({x:mm2pt(x+bl),y:ph-mm2pt(y+bl),size:.7,color:grey})}}
  const embs=await doc.embedPdf(await tdoc.save({useObjectStreams:true}),[0,1]);
  bodyEmb={odd:embs[0],even:embs[1]}}
 const cousinEmb=mt.style==='cousin'?await cousinStaticTemplates(doc,cousinFontSet,mt.cousin,W,H,totalEst):null;
 const redInk=ink,noteFont=needTC?plannerFonts.tc:font;
 const fitNote=(t,maxMm,size)=>{let out=String(t||'');const maxPt=mm2pt(maxMm);
  while(out&&noteFont.widthOfTextAtSize(out,size)>maxPt)out=out.slice(0,-1);return out};
 const drawMonthlyPage=(yy,mm0)=>{const pg=newPage(),first=new Date(Date.UTC(yy,mm0,1));
  const startDow=(first.getUTCDay()+6)%7,dim=new Date(Date.UTC(yy,mm0+1,0)).getUTCDate();
  pg.txt(String(yy),pg.x0,14,11,font,grey);
  pg.txtR('MONTHLY',pg.x1,14,10,font,grey);
  pg.txt(pad(mm0+1)+'  '+MO[mm0],pg.x0,30,30,bold);
  const left=pg.x0,cellW=(pg.x1-left)/7,top=40,cellH=Math.max(12,(H-58)/6);
  ['MON','TUE','WED','THU','FRI','SAT','SUN'].forEach((t,i)=>pg.txt(t,left+i*cellW+1,top-3,Math.min(8,cellW*.42),bold,i===6?redInk:ink));
  for(let r=0;r<6;r++)for(let c=0;c<7;c++){const x=left+c*cellW,y=top+r*cellH,dd=r*7+c-startDow+1;
   pg.p.drawRectangle({x:mm2pt(x+bl),y:ph-mm2pt(y+cellH+bl),width:mm2pt(cellW),height:mm2pt(cellH),borderWidth:.45,borderColor:c===6?redInk:grey});
   if(dd>=1&&dd<=dim){pg.txt(String(dd),x+1.5,y+6,11,bold,c===6?redInk:ink);
    const nt=(mt.yearNotes||{})[yearNoteKey(new Date(Date.UTC(yy,mm0,dd)))]?.note;
    if(nt&&cellH>=13)pg.txt(fitNote(nt,cellW-2,Math.min(7.5,cellW*.5)),x+1.2,y+cellH-2.2,Math.min(7.5,cellW*.5),noteFont,ink)}}
  const freeY=top+6*cellH+8;
  if(freeY<H-16){pg.txt('FREE SPACE',pg.x0,freeY,9,bold,grey);
   for(let y=freeY+6;y<=H-14;y+=7)pg.line(pg.x0,y,pg.x1,y,.35,light)}
  pg.txtR(String(pageNo),pg.x1,H-7-(pg.yOff>0?pg.yOff:0),9,font,grey)};
 const drawWeeklyPage=(mon)=>{const pg=newPage(),sun=new Date(mon.getTime()+6*86400000);
  pg.txt(String(mon.getUTCFullYear()),pg.x0,14,11,font,grey);
  pg.txtR('WEEKLY  W'+pad(isoWeek(mon)),pg.x1,14,10,font,grey);
  pg.txt(pad(mon.getUTCMonth()+1)+'/'+pad(mon.getUTCDate())+' - '+pad(sun.getUTCMonth()+1)+'/'+pad(sun.getUTCDate()),pg.x0,30,24,bold);
  const left=pg.x0,cellW=(pg.x1-left)/7,top=40,cellH=Math.max(28,H-78);
  ['MON','TUE','WED','THU','FRI','SAT','SUN'].forEach((t,i)=>pg.txt(t,left+i*cellW+1,top-3,Math.min(8,cellW*.42),bold,i===6?redInk:ink));
  for(let i=0;i<7;i++){const dt=new Date(mon.getTime()+i*86400000),x=left+i*cellW;
   pg.p.drawRectangle({x:mm2pt(x+bl),y:ph-mm2pt(top+cellH+bl),width:mm2pt(cellW),height:mm2pt(cellH),borderWidth:.45,borderColor:i===6?redInk:grey});
   pg.txt(String(dt.getUTCDate()),x+1.5,top+7,13,bold,i===6?redInk:ink);
   const nt=(mt.yearNotes||{})[yearNoteKey(dt)]?.note;
   if(nt)pg.txt(fitNote(nt,cellW-2,Math.min(7.5,cellW*.5)),x+1.2,top+13,Math.min(7.5,cellW*.5),noteFont,ink);
   for(let y=top+20;y<=top+cellH-4;y+=7)pg.line(x+1.5,y,x+cellW-1.5,y,.3,light)}
  pg.txtR(String(pageNo),pg.x1,H-7-(pg.yOff>0?pg.yOff:0),9,font,grey)};
 const drawYearPage=(yy)=>{const pg=newPage();
  pg.txt(String(yy),pg.x0,24,34,bold);
  pg.txtR('YEAR',pg.x1,24,16,bold,grey);
  pg.line(pg.x0,29,pg.x1,29,.9);
  const cols=W>H?4:3,rows=W>H?3:4,gapX=4,gapY=5,top=35; // 橫式年曆 4欄×3列不重疊
  const cellW=(pg.x1-pg.x0-gapX*(cols-1))/cols,cellH=(H-top-12-gapY*(rows-1))/rows;
  for(let mm0=0;mm0<12;mm0++){const col=mm0%cols,row=Math.floor(mm0/cols);
   const x=pg.x0+col*(cellW+gapX),y=top+row*(cellH+gapY);
   const first=new Date(Date.UTC(yy,mm0,1)),startDow=(first.getUTCDay()+6)%7,dim=new Date(Date.UTC(yy,mm0+1,0)).getUTCDate();
   pg.txt(pad(mm0+1)+' '+MO[mm0],x,y+4,9,bold);
   const cw=cellW/7,ch=Math.max(3.4,(cellH-9)/6);
   ['M','T','W','T','F','S','S'].forEach((t,i)=>pg.txt(t,x+i*cw+.4,y+8,5,font,i===6?redInk:grey));
   for(let dd=1;dd<=dim;dd++){const idx=startDow+dd-1,c=idx%7,r=Math.floor(idx/7);
    pg.txt(String(dd),x+c*cw+(dd<10?.7:0),y+8+(r+1)*ch,5.2,font,c===6?redInk:ink);
    if((mt.yearNotes||{})[yearNoteKey(new Date(Date.UTC(yy,mm0,dd)))]?.note)
     pg.p.drawCircle({x:mm2pt(x+c*cw+cw/2+bl),y:ph-mm2pt(y+8+(r+1)*ch+1.1+pg.yOff+bl),size:1.1,color:ink})}}
  pg.txtR(String(pageNo),pg.x1,H-7-(pg.yOff>0?pg.yOff:0),9,font,grey)};
 let extraPages=0;
 if(mt.edition==='year'){drawYearPage(mt.year);extraPages++;
  for(let mm0=0;mm0<12;mm0++){drawMonthlyPage(mt.year,mm0);extraPages++}}
 else if(mt.edition==='month'){drawMonthlyPage(mt.start.getUTCFullYear(),mt.start.getUTCMonth());extraPages++}
 else if(mt.edition==='week'){drawWeeklyPage(mt.start);extraPages++}
 const __totalPages=extraPages+mt.days;if(typeof __onProgress==='function')__onProgress(extraPages,__totalPages);
 for(let i=0;i<mt.days;i++){if(i%20===0&&typeof __onProgress==='function')__onProgress(extraPages+i,__totalPages);const dt=new Date(mt.start.getTime()+i*86400000);
  if(mt.style==='cousin'){pageNo++;const p=doc.addPage([pw,ph]);setFullBoxes(p);
   drawCousinDaily(p,cousinFontSet,cousinAssetSet,mt.cousin,dt,pageNo,i,mt.days,W,H,cousinEmb);
   continue}
  const pg=newPage();
  const wd=WD[dt.getUTCDay()],isSun=dt.getUTCDay()===0;
  pg.txt(String(dt.getUTCFullYear()),pg.x0,14,11,font,grey);
  pg.txtR('W'+pad(isoWeek(dt))+'  DAY '+pad(i+1,3)+' / '+mt.days,pg.x1,14,11,font,grey);
  pg.txt(pad(dt.getUTCMonth()+1)+' / '+pad(dt.getUTCDate()),pg.x0,30,34,bold,ink);
  pg.txtR(wd,pg.x1,30,20,bold,ink);
  pg.txt(MO[dt.getUTCMonth()]+(dt.getUTCDate()===1?'  -  NEW MONTH':''),pg.x0,38,11,bold,grey);
  pg.line(pg.x0,41,pg.x1,41,.9);
  const dnt=(mt.yearNotes||{})[yearNoteKey(dt)]?.note;
  if(dnt)pg.txt(fitNote(dnt,pg.x1-pg.x0,11),pg.x0,46.5,11,noteFont,ink);
  if(bodyEmb)pg.p.drawPage(pg.odd?bodyEmb.odd:bodyEmb.even,{x:0,y:0,width:pw,height:ph});
  else body(pg,48);
  pg.txtR(String(pageNo),pg.x1,H-7-(pg.yOff>0?pg.yOff:0),9,font,grey)}
 const notes=0;
 if(typeof __onProgress==='function')__onProgress(__totalPages,__totalPages);
 doc.setTitle(mt.year+' '+mt.editionLabel+' planner '+mt.days+' days');doc.setProducer('iPaper Planner Software (pdf-lib)');
 const bytes=await doc.save({useObjectStreams:true});
 return{bytes,mt,totalPages:pageNo,notes,extraPages,startStr:fmt(mt.start),endStr:fmt(end)}}
function plannerName(mt,suffix){return 'ipaper-planner-'+mt.edition+'-'+mt.year+'-'+mt.days+'days-'+Math.round(mt.W)+'x'+Math.round(mt.H)+(mt.W>mt.H?'-landscape':'')+suffix+'.pdf'}
// ===== Worker 訊息介面：progress / done(Transferable) / error =====
self.onmessage=async e=>{
 const m=e.data||{};CONFIG=m.config||{};
 __onProgress=(current,total)=>self.postMessage({type:'progress',current,total});
 try{
  if(m.type==='cousin'){
   const r=await buildCousinPdf();
   __onProgress(r.o.pages||1,r.o.pages||1);
   const pdfBytes=r.bytes;
   self.postMessage({type:'done',kind:'cousin',pages:r.o.pages||1,filename:'planner-'+Math.round(r.o.W)+'x'+Math.round(r.o.H)+(r.o.W>r.o.H?'-landscape':'')+'-'+r.o.type+'-'+yearNoteKey(r.o.date)+'-'+(r.o.days||1)+'days-template.pdf',pdfBytes},[pdfBytes.buffer]);
  }else if(m.type==='planner'){
   const r=await buildPlannerPdf();
   const pdfBytes=r.bytes,mt=r.mt;
   self.postMessage({type:'done',kind:'planner',filename:plannerName(mt,''),
    meta:{edition:mt.edition,editionLabel:mt.editionLabel,year:mt.year,days:mt.days,W:mt.W,H:mt.H,style:mt.style,bleed:mt.bleed},
    totalPages:r.totalPages,extraPages:r.extraPages,startStr:r.startStr,endStr:r.endStr,pdfBytes},[pdfBytes.buffer]);
  }else{
   throw new Error('未知工作類型：'+m.type);
  }
 }catch(err){
  self.postMessage({type:'error',message:(err&&err.message)?err.message:String(err)});
 }finally{__onProgress=null}
};
