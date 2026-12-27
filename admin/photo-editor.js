/* 照片編輯視窗（商品照片點一下打開）：構圖、調色、去背、標註四組工具。
   這個檔案管視窗、按鈕、手指和滑鼠的操作；怎麼算圖在 photo-engine.js。
   每次都從最原本的那張照片加上「調整紀錄」重新畫，不是拿調過的再調一次：畫質不會越調越差，隨時調得回去。
   manage.js 只用 editPhoto()：打開視窗，按「套用」拿到新照片和調整紀錄，按取消拿到 null。 */
import{escapeHTML}from"./util.js?v=1";
import{loadImage,aiCutout}from"./image-tools.js?v=5";
import{ADJ_KEYS,newEdit,readEdit,readPhoto,firstEdit,followMarks,placeOf,toScreen,toPhoto,coverZoom,zoomTo,tiltTo,reframe,turnBy,flip,settle,
  fitCover,fitWhole,fitSubject,subjectOf,cropTo,autoAdjust,cutPlain,cutSpot,paintMask,keepInside,maskFromImage,maskAlpha,setMask,
  textSize,loadMarkFonts,renderPhoto,exportPhoto,exportMask}from"./photo-engine.js?v=1";

const TABS=[["frame","構圖"],["tone","調色"],["cut","去背"],["mark","標註"]];
const FRAMES=[["1,1","正方形"],["1,0.75","橫的 4:3"],["0.75,1","直的 3:4"],["photo","照片原本的比例"]];
const BACKS=[["#fffaf3","米白（建議，跟其他商品一樣）"],["#ffffff","純白"],["#f1eee9","淺灰"],["#e8dac3","木色"],["#3a3835","深灰"]];
const INKS=[["#3b2c1e","深咖啡"],["#ffffff","白"],["#8a6435","木色"],["#b84236","紅"],["#262523","黑"]];
const TONES={bright:"亮度",contrast:"對比",light:"亮部",dark:"暗部",vivid:"鮮豔",warm:"冷暖",sharp:"銳利"};
const TOOLS=[["erase","擦掉"],["restore","補回來"],["spot","點一下去掉"],["outline","描外框"]];
const TONE_KEY="hs_photo_tone_v1"; // 上次用的調色（記在這台裝置），下一張照片可以直接套用
const LOG_MAX=25;                  // 可以復原幾步
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const nextFrame=()=>new Promise(r=>requestAnimationFrame(()=>setTimeout(r)));

let ui=null; // 視窗（第一次打開才建）
let S=null;  // 正在編輯的這一張；沒打開就是 null
const $=sel=>ui.querySelector(sel);

/* ── 視窗 ─────────────────────────────────────────────────────── */
const btn=(act,label,title="",cls="pe-chip")=>`<button type="button" class="${cls}" data-act="${act}"${title?` title="${title}"`:""}>${label}</button>`;
const bar=(key,label,min,max,step=1)=>`<label class="pe-bar" title="點兩下歸零"><span>${label}</span><input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}"><output></output></label>`;
const swatches=(act,list)=>list.map(([hex,name])=>`<button type="button" class="pe-ink" data-act="${act}" data-v="${hex}" style="--c:${hex}" title="${name}" aria-label="${name}"></button>`).join("")
  +`<label class="pe-ink pe-ink-any" title="自己選顏色"><input type="color" data-pick="${act}" aria-label="自己選顏色"></label>`;
function buildWindow(){
  ui=document.createElement("div");
  ui.className="modal-overlay";
  ui.id="photoEditor";
  ui.innerHTML=`<div class="modal pe" role="dialog" aria-modal="true" aria-label="編輯照片" tabindex="-1">
  <div class="pe-head">
    <strong class="pe-title">編輯照片</strong>
    <span class="pe-head-tools">${btn("undo","↶<span> 復原</span>","復原（Ctrl＋Z）")}${btn("redo","↷<span> 重做</span>","重做（Ctrl＋Shift＋Z）")}<button type="button" class="pe-chip" data-peek title="按住不放">按住看原圖</button></span>
    <button type="button" class="modal-close" data-act="cancel" aria-label="關閉">×</button>
  </div>
  <div class="pe-main">
    <div class="pe-left">
      <div class="pe-stage"><canvas width="8" height="8"></canvas>
        <div class="pe-frame" hidden><i class="pe-thirds"></i>${["n","s","w","e","nw","ne","sw","se"].map(s=>`<b data-side="${s}"></b>`).join("")}</div>
        <svg class="pe-lines" hidden></svg>
        <div class="pe-box" hidden></div><b class="pe-grip" data-grip="1" hidden></b><b class="pe-grip" data-grip="2" hidden></b>
        <div class="pe-brush" hidden></div>
        <div class="pe-view" hidden>${btn("viewOut","−","縮小")}<output>100%</output>${btn("viewIn","＋","放大來修邊緣")}</div>
        <div class="pe-busy" hidden><span></span>${btn("stop","不要等了","","btn-secondary")}</div>
      </div>
      <p class="pe-hint" aria-live="polite"></p>
    </div>
    <div class="pe-side">
      <div class="pe-tabs" role="tablist">${TABS.map(([k,name])=>`<button type="button" role="tab" data-tab="${k}">${name}</button>`).join("")}</div>
      <div class="pe-panels">
        <section data-panel="frame">
          <div class="pe-chips">${btn("subject","🎯 自動置中","商品放正中間，跟其他商品一樣大")}${btn("cover","填滿")}${btn("whole","整張放進來")}</div>
          ${bar("zoom","縮放",-200,200)}${bar("tilt","轉正",-45,45,.5)}
          <div class="pe-chips">${btn("turnL","⟲ 左轉")}${btn("turnR","⟳ 右轉")}${btn("flipX","⇋ 左右翻")}${btn("flipY","⇅ 上下翻")}</div>
          <h4>裁切的形狀</h4>
          <div class="pe-chips">${FRAMES.map(([v,name])=>`<button type="button" class="pe-chip" data-act="shape" data-v="${v}">${name}</button>`).join("")}</div>
          <p class="pe-note">也可以直接拉方框的邊。前台的照片格是正方形，裁成別的形狀時，旁邊會補上米白。</p>
        </section>
        <section data-panel="tone" hidden>
          <div class="pe-chips">${btn("auto","✨ 自動調整")}${btn("sameTone","用上一張的調色")}${btn("plainTone","歸零")}</div>
          ${ADJ_KEYS.map(k=>bar(k,TONES[k],k==="sharp"?0:-100,100)).join("")}
          <p class="pe-note" data-when="plain">白底、米白底的照片，底色不會跟著變，跟其他商品放在一起才會一致。</p>
        </section>
        <section data-panel="cut" hidden>
          <div class="pe-two">
            ${btn("plain","<b>一鍵去背</b><small>牆面、白底、布這種單純的背景</small>","","pe-big")}
            ${btn("ai","<b>AI 去背</b><small>背景很雜也可以，等十幾秒</small>","","pe-big")}
          </div>
          <div data-when="plainCut">${bar("range","去掉多少",5,100)}<label class="pe-check"><input type="checkbox" data-act="holes"> 椅腳中間、藤編的洞也去掉</label></div>
          <h4>修邊（畫錯可以復原）</h4>
          <div class="pe-chips">${TOOLS.map(([k,name])=>`<button type="button" class="pe-chip" data-act="tool" data-v="${k}">${name}</button>`).join("")}</div>
          <div data-when="brush">${bar("brush","筆刷大小",0,100)}</div>
          <div data-when="spot">${bar("spotRange","一次去多少",5,100)}</div>
          <div class="pe-chips" data-when="outline">${btn("closeLine","圈好了，外面都去掉")}${btn("dropPoint","退一點")}${btn("clearLine","重畫")}</div>
          <h4>底色和影子</h4>
          <div class="pe-inks">${swatches("back",BACKS)}</div>
          ${bar("shadow","腳邊影子",0,100)}
          <div class="pe-chips" data-when="mask">${btn("uncut","把背景加回來")}</div>
        </section>
        <section data-panel="mark" hidden>
          <div class="pe-chips">${btn("addText","＋ 文字")}${btn("addDim","＋ 尺寸線")}${btn("addArrow","＋ 箭頭")}${btn("addRing","＋ 圓圈")}${btn("addBlur","＋ 馬賽克")}${btn("addShop","＋ 店名")}</div>
          <div class="pe-chips pe-dims"></div>
          <div class="pe-mark-edit" data-when="picked">
            <h4>選到的這個</h4>
            <textarea rows="2" data-mark-text placeholder="打字，按 Enter 換行" aria-label="標註的文字"></textarea>
            <div class="pe-inks" data-when="colored">${swatches("ink",INKS)}</div>
            <div data-when="colored">${bar("size","大小",0,100)}</div>
            <label class="pe-check" data-when="text"><input type="checkbox" data-act="plate"> 文字後面墊一塊底色</label>
            <div class="pe-chips">${btn("copyMark","再放一個一樣的")}${btn("dropMark","刪掉這個")}</div>
          </div>
          <p class="pe-note" data-when="cover">這張是封面。Google 商品搜尋不收有字的封面照，有字、有尺寸的建議放第 2 張以後。</p>
        </section>
      </div>
    </div>
  </div>
  <div class="pe-foot">
    ${btn("reset","全部還原","回到剛上傳的樣子","btn-secondary")}<span></span>${btn("cancel","取消","","btn-secondary")}${btn("apply","套用","","btn-primary")}
  </div>
</div>`;
  document.body.append(ui);
  bindWindow();
}

/* 打開編輯視窗。
   src＝最原本的那張照片、saved＝上次的調整紀錄（文字，沒有就空的）、cover＝是不是封面、dims＝[["寬","60"],…]、shop＝店名、
   cloudUrl＝拿到這張照片在圖床上的網址（AI 去背要用；沒給就不能用 AI 去背）、toast＝跳訊息。
   回傳 {photo:照片檔, edit:調整紀錄, mask:去背遮罩檔或 null, maskUrl:遮罩沒改過時的舊網址}；取消、沒改就是 null */
export async function editPhoto({src,saved="",cover=false,dims=[],shop="",cloudUrl=null,toast=()=>{}}){
  if(!ui)buildWindow();
  if(S)close(null);
  const session=S={opt:{cover,dims,shop,cloudUrl,toast},photo:null,e:newEdit(),tab:"frame",tool:"",range:50,spotRange:30,holes:true,plainCut:false,brush:38,
    view:{k:1,x:0,y:0},sel:-1,points:[],log:[],at:0,alpha:null,rev:0,touch:new Map(),press:null,pinch:null,peek:false,busy:""};
  const result=new Promise(resolve=>{S.resolve=resolve});
  $(".pe-dims").innerHTML=dims.map(([name,value])=>`<button type="button" class="pe-chip" data-act="dim" data-v="${escapeHTML(name)}" data-text="${escapeHTML(value)}">＋ ${escapeHTML(name)} ${escapeHTML(value)} cm</button>`).join("");
  ui.classList.add("open");
  document.documentElement.classList.add("pe-on");
  sync();busy("照片載入中…");
  $(".pe").focus({preventScroll:true});
  try{
    const photo=await readPhoto(src),before=readEdit(saved);
    if(S!==session)return result;
    if(before?.mask){
      const ok=await loadImage(before.mask).then(img=>maskFromImage(photo,img)).catch(()=>false);
      if(S!==session)return result;
      if(!ok)toast("上次去背的結果沒有讀到，要重新去背一次",4000);
      else S.maskUrl=before.mask;
    }
    S.photo=photo;
    S.start=firstEdit({...photo,mask:null});
    if(before)delete before.mask;
    S.e=before||S.start;
    S.saved=!!before;
    await loadMarkFonts(S.e.marks);
    if(S!==session)return result;
    keep();
    S.first=S.log[0];
    busy("");
    draw();
  }catch(e){
    console.warn("照片打不開",e);
    if(S===session){toast("這張照片打不開，沒辦法編輯。可以換一張，或重新上傳",4000);close(null)}
  }
  return result;
}
function close(result){
  const {resolve}=S;
  S=null;
  ui.classList.remove("open");
  document.documentElement.classList.remove("pe-on");
  resolve(result);
}
const changed=()=>!!S.first&&(S.log[S.at].text!==S.first.text||S.log[S.at].alpha!==S.first.alpha);
function busy(text,canStop=false){
  if(!S)return;
  S.busy=text;
  const box=$(".pe-busy");
  box.hidden=!text;
  box.firstElementChild.textContent=text;
  box.lastElementChild.hidden=!canStop;
  sync();
}
// 要算一下的工作：先讓「處理中」出現再開始算
async function work(text,job){
  const session=S;
  busy(text);
  await nextFrame();
  if(S!==session)return;
  try{await job()}
  catch(e){console.warn(text,e);session.opt.toast("沒有成功，請再試一次")}
  if(S===session)busy("");
}

/* ── 復原 ─────────────────────────────────────────────────────── */
// 做完一個動作記一步（按鈕、放開滑桿、放開手指）
function keep(){
  const {photo}=S;
  if((photo.rev||0)!==S.rev){S.alpha=photo.mask?maskAlpha(photo):null;S.rev=photo.rev}
  const now={text:JSON.stringify(S.e,(k,v)=>typeof v==="number"?Math.round(v*1e4)/1e4:v),alpha:S.alpha,plainCut:S.plainCut},last=S.log[S.at];
  if(!last||last.text!==now.text||last.alpha!==now.alpha){
    S.log.length=last?S.at+1:0;
    S.log.push(now);
    if(S.log.length>LOG_MAX)S.log.shift();
    S.at=S.log.length-1;
  }
  sync();
}
let keepTimer=0;
const keepSoon=()=>{clearTimeout(keepTimer);keepTimer=setTimeout(()=>S?.photo&&keep(),350)}; // 滾輪、方向鍵連續按算一步
function step(by){
  const to=S.log[S.at+by];
  if(!to)return;
  S.at+=by;
  S.e=JSON.parse(to.text);
  S.plainCut=to.plainCut;
  if(to.alpha!==S.alpha){setMask(S.photo,to.alpha);S.alpha=to.alpha;S.rev=S.photo.rev}
  S.sel=Math.min(S.sel,S.e.marks.length-1);
  S.glide=S.show=S.rect=null;
  draw();sync();
}

/* ── 畫面 ─────────────────────────────────────────────────────── */
let asked=0,how=null;
// live＝正在畫（擦邊緣）、fast＝正在拉調色的滑桿：先畫快的，停下來再畫細的
function draw({live=false,fast=false}={}){
  how={live:how?how.live&&live:live,fast:how?how.fast&&fast:fast};
  if(!asked)asked=requestAnimationFrame(()=>{const h=how;asked=0;how=null;if(S?.photo)paint(h)});
}
function paint({live,fast}){
  const canvas=$("canvas"),size=clamp(Math.round(canvas.clientWidth*Math.min(2,devicePixelRatio||1)),200,1400);
  if(canvas.width!==size){canvas.width=size;canvas.height=size}
  renderPhoto(canvas,S.photo,S.show||S.e,{live,fast,before:S.peek,outside:S.tab==="frame"&&!S.peek,
    view:S.tab==="cut"?S.view:null,ghost:S.tab==="cut"&&!!S.tool&&!S.peek});
  overlay();
}
const rectOf=([w,h])=>[(1-w)/2,(1-h)/2,(1+w)/2,(1+h)/2];
const put=(el,l,t,w,h)=>{el.style.left=l*100+"%";el.style.top=t*100+"%";if(w!=null){el.style.width=w*100+"%";el.style.height=h*100+"%"}};
// 疊在照片上的框、圓點、描的線
function overlay(){
  const frame=$(".pe-frame"),lines=$(".pe-lines"),box=$(".pe-box"),[grip1,grip2]=ui.querySelectorAll(".pe-grip"),mark=S.tab==="mark"&&!S.peek?S.e.marks[S.sel]:null;
  frame.hidden=S.tab!=="frame"||S.peek;
  if(!frame.hidden){const [l,t,r,b]=S.rect||rectOf((S.show||S.e).frame);put(frame,l,t,r-l,b-t)}
  lines.toggleAttribute("hidden",!(S.tab==="cut"&&S.tool==="outline"));
  if(!lines.hasAttribute("hidden")){
    const at=S.points.map(p=>{const [u,v]=toScreen(placeOf(S.photo,S.e),...p);return[(u-S.view.x)*S.view.k*100,(v-S.view.y)*S.view.k*100]});
    lines.setAttribute("viewBox","0 0 100 100");
    lines.innerHTML=(at.length>1?`<polygon points="${at.map(p=>p.join()).join(" ")}"/>`:"")+at.map(([x,y],i)=>`<circle cx="${x}" cy="${y}" r="${i?1:1.5}"/>`).join("");
  }
  box.hidden=grip1.hidden=grip2.hidden=!mark;
  if(!mark)return;
  if(mark.t==="text"){
    const [w,h]=textSize(mark);
    grip1.hidden=true;
    put(box,mark.x-w/2,mark.y-h/2,w,h);put(grip2,mark.x+w/2,mark.y+h/2);
  }else{
    box.hidden=mark.t!=="ring"&&mark.t!=="blur";
    put(box,Math.min(mark.x1,mark.x2),Math.min(mark.y1,mark.y2),Math.abs(mark.x2-mark.x1),Math.abs(mark.y2-mark.y1));
    put(grip1,mark.x1,mark.y1);put(grip2,mark.x2,mark.y2);
  }
}
const setAdj=(k,v)=>{S.e={...S.e,adj:{...S.e.adj,[k]:v}};draw({fast:true})};
const sizeToBar=v=>Math.log(v/.018)/Math.log(12)*100,barToSize=v=>.018*12**(v/100);
// 滑桿：get＝現在的值、set＝拉的時候、show＝旁邊的字、zero＝點兩下回到哪裡。S.from＝開始拉的時候的樣子
const BARS={
  zoom:{zero:0,get:()=>Math.log2(S.e.z/coverZoom(S.photo,S.e))*100,show:v=>Math.round(2**(v/100)*100)+"%",set:v=>compose(zoomTo(S.photo,S.from,coverZoom(S.photo,S.from)*2**(v/100)),{from:S.from})},
  tilt:{zero:0,get:()=>S.e.tilt,show:v=>v+"°",set:v=>compose(tiltTo(S.photo,S.from,v),{from:S.from})},
  ...Object.fromEntries(ADJ_KEYS.map(k=>[k,{zero:0,get:()=>S.e.adj[k],show:v=>v>0?"+"+v:v,set:v=>setAdj(k,v)}])),
  range:{zero:50,get:()=>S.range,show:v=>v,set:v=>{S.range=v}},
  spotRange:{zero:30,get:()=>S.spotRange,show:v=>v,set:v=>{S.spotRange=v}},
  brush:{zero:38,get:()=>S.brush,show:()=>"",set:v=>{S.brush=v;showBrush([.5,.5])}},
  shadow:{zero:0,get:()=>S.e.shadow,show:v=>v||"沒有",set:v=>{S.e={...S.e,shadow:v};draw()}},
  size:{zero:36,get:()=>S.e.marks[S.sel]?.size?sizeToBar(S.e.marks[S.sel].size):36,show:()=>"",set:v=>editMark({size:barToSize(v)})}
};
const HINTS={
  frame:"拖曳移動照片，兩指或滾輪放大縮小。方框裡就是前台看到的樣子",
  tone:"按住照片，可以看調整前的樣子",
  cut:"先選一種去背；沒去乾淨的地方，再用下面的「修邊」",
  mark:"點照片上的字或線就能移動，拉圓點改大小、長短",
  erase:"在照片上塗，塗到的地方會去掉。兩指或滾輪可以放大來修",
  restore:"淡淡的地方是去掉的，塗一塗就補回來。兩指或滾輪可以放大來修",
  spot:"點一下背景，那一塊顏色差不多的都去掉",
  outline:"沿著商品的邊一個角一個角點，也可以按著描；圓點可以拉。最後按「圈好了」"
};
function sync(){
  if(!S)return;
  const {e,photo,opt}=S,ready=!!photo&&!S.busy,mark=e.marks[S.sel],pressed=(el,on)=>el.setAttribute("aria-pressed",String(!!on));
  $(".pe-main").inert=!photo;
  ui.querySelectorAll("[data-tab]").forEach(el=>el.setAttribute("aria-selected",String(el.dataset.tab===S.tab)));
  ui.querySelectorAll("[data-panel]").forEach(el=>{el.hidden=el.dataset.panel!==S.tab;el.inert=!ready});
  $('[data-act="undo"]').disabled=!ready||S.at<1;
  $('[data-act="redo"]').disabled=!ready||S.at>=S.log.length-1;
  $('[data-act="apply"]').disabled=$('[data-act="reset"]').disabled=!ready;
  $("[data-peek]").disabled=!ready;
  $('[data-act="sameTone"]').hidden=!readTone();
  $(".pe-hint").textContent=HINTS[S.tab==="cut"&&S.tool||S.tab].replace("兩指或滾輪",matchMedia("(hover:none)").matches?"兩指":"滾輪");
  $(".pe-stage").dataset.tool=S.tab==="cut"?S.tool||"look":S.tab;
  $(".pe-view").hidden=S.tab!=="cut";
  $(".pe-view output").textContent=Math.round(S.view.k*100)+"%";
  if(S.tab!=="cut"||!/erase|restore/.test(S.tool))$(".pe-brush").hidden=true;
  if(!photo)return;
  const show={plain:photo.plain&&!photo.mask,plainCut:S.plainCut&&photo.mask,brush:/erase|restore/.test(S.tool),spot:S.tool==="spot",outline:S.tool==="outline",mask:photo.mask,
    picked:mark,text:mark?.t==="text",colored:mark&&mark.t!=="blur",cover:opt.cover};
  ui.querySelectorAll("[data-when]").forEach(el=>{el.hidden=!show[el.dataset.when]});
  ui.querySelectorAll("[data-key]").forEach(input=>{
    const b=BARS[input.dataset.key],v=Math.round(b.get()/input.step)*input.step;
    if(!S.sliding||document.activeElement!==input)input.value=v;
    input.nextElementSibling.textContent=b.show(Number(input.value));
  });
  // 影子要去背之後才有（不然整張照片的底下多一條黑的）
  const shadow=$('[data-key="shadow"]');
  shadow.disabled=!photo.mask&&!photo.clear;
  if(shadow.disabled)shadow.nextElementSibling.textContent="先去背";
  $('[data-act="ai"]').disabled=!opt.cloudUrl;
  $('[data-act="holes"]').checked=S.holes;
  ui.querySelectorAll('[data-act="tool"]').forEach(el=>pressed(el,S.tool===el.dataset.v));
  ui.querySelectorAll('[data-act="back"]').forEach(el=>pressed(el,e.bg===el.dataset.v));
  const same=(a,b)=>Math.abs(a[0]-b[0])<.004&&Math.abs(a[1]-b[1])<.004;
  const shapes=[...ui.querySelectorAll('[data-act="shape"]')].map(el=>[el,shapeOf(el.dataset.v)]),own=shapes.pop();
  own[0].hidden=shapes.some(([,frame])=>same(frame,own[1])); // 照片本來就是正方形、4:3：不用再列一次
  [...shapes,own].forEach(([el,frame])=>pressed(el,same(e.frame,frame)));
  $('[data-act="closeLine"]').disabled=S.points.length<3;
  $('[data-act="dropPoint"]').disabled=$('[data-act="clearLine"]').disabled=!S.points.length;
  if(!mark)return;
  const text=$("[data-mark-text]");
  text.hidden=mark.t!=="text"&&mark.t!=="dim";
  if(document.activeElement!==text)text.value=mark.text||"";
  ui.querySelectorAll('[data-act="ink"]').forEach(el=>pressed(el,mark.color===el.dataset.v));
  $('[data-act="plate"]').checked=!!mark.plate;
}
function shapeOf(v){
  if(v!=="photo")return v.split(",").map(Number);
  const {iw,ih}=S.photo,[w,h]=S.e.turn%2?[ih,iw]:[iw,ih],k=1/Math.max(w,h);
  return[w*k,h*k];
}

/* ── 構圖 ─────────────────────────────────────────────────────── */
// 換成新的構圖，標註跟著照片走。slow＝慢慢移過去，才看得出來照片怎麼動
function compose(next,{from=S.e,slow=false,rect=null}={}){
  const to=followMarks(S.photo,from,next),was=S.show||S.e;
  S.e=to;
  if(!slow||was.turn!==to.turn||was.fx!==to.fx||was.fy!==to.fy||matchMedia("(prefers-reduced-motion:reduce)").matches){
    S.glide=S.show=S.rect=null;
    draw();
  }else{
    const token=S.glide={},start=performance.now(),a=rect||rectOf(was.frame),b=rectOf(to.frame),mix=(p,q,t)=>p+(q-p)*t;
    const tick=now=>{
      if(S?.glide!==token)return;
      const t=1-(1-clamp((now-start)/190,0,1))**3;
      if(t>=1)S.glide=S.show=S.rect=null;
      else{
        S.show={...to};
        for(const k of ["x","y","z","tilt"])S.show[k]=mix(was[k],to[k],t);
        S.rect=a.map((v,i)=>mix(v,b[i],t));
        requestAnimationFrame(tick);
      }
      draw();
    };
    tick(start);
  }
  sync();
}
const glideTo=next=>{compose(next,{slow:true});keep()};
function centerSubject(){
  const next=fitSubject(S.photo,S.e);
  if(next)glideTo(next);
  else S.opt.toast("背景的顏色太雜，看不出商品在哪裡。先到「去背」去掉背景，再按自動置中",4500);
}

/* ── 去背 ─────────────────────────────────────────────────────── */
// 第一次去好背：順便置中、跟其他商品一樣大、腳邊加一點影子（不喜歡可以復原）
function afterCut(first,plainCut){
  S.plainCut=plainCut;
  if(first){
    const next=fitSubject(S.photo,S.e);
    if(next)compose({...next,shadow:S.e.shadow||35});
  }
  draw();keep();
}
function runPlainCut(){
  return work("去背中…",()=>{
    const first=!S.photo.mask||S.plainCut,result=cutPlain(S.photo,{range:S.range,holes:S.holes});
    if(!result)return S.opt.toast("這張的背景不是單純一個顏色，請改用「AI 去背」，或用「描外框」把商品圈起來",5000);
    afterCut(first,true);
    if(result.broken)S.opt.toast("商品的顏色跟背景太像，可能有一部分也去掉了。把「去掉多少」調小，或改用 AI 去背、描外框",6000);
  });
}
async function runAiCut(){
  const session=S,first=!S.photo.mask,going=()=>S===session&&S.busy;
  busy("AI 去背中，大約要等十幾秒…",true);
  try{
    const blob=await aiCutout(await session.opt.cloudUrl(),going);
    if(!going())return;
    const url=URL.createObjectURL(blob),img=await loadImage(url);
    URL.revokeObjectURL(url);
    if(!going())return;
    // 拿回來的照片比例不一樣＝不是同一張（或方向不同），不能用
    const same=Math.abs(img.naturalWidth/img.naturalHeight/(S.photo.iw/S.photo.ih)-1)<.02;
    if(!same||!maskFromImage(S.photo,img))throw new Error("去背的結果不能用");
    afterCut(first,false);
  }catch(e){
    console.warn("AI 去背失敗",e);
    if(going())S.opt.toast(e.plain||"AI 去背沒有成功，請再試一次，或用「描外框」把商品圈起來",6000);
  }
  if(S===session)busy("");
}
function setTool(tool){
  S.tool=S.tool===tool?"":tool;
  S.points=[];
  draw();sync();
}
const brushWide=()=>.008*20**(S.brush/100); // 筆刷直徑占畫面多少（放大來看的時候，筆刷在畫面上一樣大＝塗得更細）
function showBrush(at){
  const el=$(".pe-brush"),w=brushWide();
  el.hidden=!(S.tab==="cut"&&/erase|restore/.test(S.tool));
  put(el,at[0]-w/2,at[1]-w/2,w,w);
}
function brushOn(points){
  const radius=brushWide()/2/S.view.k*Math.max(S.photo.iw,S.photo.ih)/S.e.z;
  paintMask(S.photo,points,radius,S.tool==="erase");
  draw({live:true});
}
// 放大來修邊緣：手指底下的那一點不動
function lookAt(from,times,at=[.5,.5],to=at){
  const k=clamp(from.k*times,1,8),u=from.x+at[0]/from.k,v=from.y+at[1]/from.k;
  S.view={k,x:clamp(u-to[0]/k,0,1-1/k),y:clamp(v-to[1]/k,0,1-1/k)};
  draw();sync();
}

/* ── 標註 ─────────────────────────────────────────────────────── */
const INK="#3b2c1e";
function addMark(mark,write=false){
  S.e={...S.e,marks:[...S.e.marks,mark]};
  S.sel=S.e.marks.length-1;
  loadMarkFonts([mark]).then(()=>draw());
  draw();keep();
  if(write){const text=$("[data-mark-text]");text.focus();text.select()}
}
function editMark(change){
  S.e={...S.e,marks:S.e.marks.map((m,i)=>i===S.sel?{...m,...change}:m)};
  draw();
}
// 尺寸線放在商品旁邊（數字不壓到商品）：高在右邊、寬在下面、深在右下角斜斜的一小段，再自己拉到對的位置
function addDim(name,value){
  const mark={t:"dim",text:name?`${name} ${value} cm`:"60 cm",size:.036,color:INK},[w,h]=textSize({...mark,plate:1});
  const box=subjectOf(S.photo),m=placeOf(S.photo,S.e);
  let [l,t,r,b]=[.2,.2,.8,.8];
  if(box){
    const {iw,ih}=S.photo,at=[[0,0],[1,0],[0,1],[1,1]].map(([i,j])=>toScreen(m,box.x+box.w*i-iw/2,box.y+box.h*j-ih/2));
    [l,r]=[Math.min(...at.map(p=>p[0])),Math.max(...at.map(p=>p[0]))].map(v=>clamp(v,.05,.95));
    [t,b]=[Math.min(...at.map(p=>p[1])),Math.max(...at.map(p=>p[1]))].map(v=>clamp(v,.05,.95));
  }
  const right=Math.min(1-w/2-.01,r+w/2+.02),low=Math.min(1-h/2-.01,b+h/2+.02);
  const line=name==="高"?{x1:right,y1:t,x2:right,y2:b}:name==="深"?{x1:clamp(r-.04,.1,.8),y1:low,x2:clamp(r+.12,.2,.96),y2:low-.12}:{x1:l,y1:low,x2:r,y2:low};
  addMark({...mark,...line},!name);
}
function markAt([u,v]){
  const {marks}=S.e,off=(m)=>{ // 離線段多遠
    const dx=m.x2-m.x1,dy=m.y2-m.y1,k=clamp(((u-m.x1)*dx+(v-m.y1)*dy)/(dx*dx+dy*dy||1),0,1);
    return Math.hypot(u-m.x1-dx*k,v-m.y1-dy*k);
  };
  for(let i=marks.length-1;i>=0;i--){
    const m=marks[i];
    if(m.t==="text"){const [w,h]=textSize(m);if(Math.abs(u-m.x)<w/2+.012&&Math.abs(v-m.y)<h/2+.012)return i}
    else if(m.t==="ring"||m.t==="blur"){if(u>Math.min(m.x1,m.x2)-.015&&u<Math.max(m.x1,m.x2)+.015&&v>Math.min(m.y1,m.y2)-.015&&v<Math.max(m.y1,m.y2)+.015)return i}
    else{
      const [w,h]=m.text?textSize({...m,plate:1}):[0,0];
      if(off(m)<.03||Math.abs(u-(m.x1+m.x2)/2)<w/2&&Math.abs(v-(m.y1+m.y2)/2)<h/2)return i;
    }
  }
  return -1;
}
// 尺寸線、箭頭拉到快要水平、垂直的時候，幫忙對齊
function level(m,end){
  if(m.t!=="dim"&&m.t!=="arrow")return m;
  const other=end==="1"?"2":"1",dx=Math.abs(m.x1-m.x2),dy=Math.abs(m.y1-m.y2);
  if(dy<dx*.07)return{...m,["y"+end]:m["y"+other]};
  if(dx<dy*.07)return{...m,["x"+end]:m["x"+other]};
  return m;
}
function readTone(){try{return JSON.parse(localStorage.getItem(TONE_KEY)||"null")}catch(e){return null}}

/* ── 按鈕 ─────────────────────────────────────────────────────── */
const ACTIONS={
  undo:()=>step(-1),
  redo:()=>step(1),
  subject:centerSubject,
  cover:()=>glideTo(fitCover(S.photo,S.e)),
  whole:()=>glideTo(fitWhole(S.photo,S.e)),
  turnL:()=>glideTo(turnBy(S.photo,S.e,-1)),
  turnR:()=>glideTo(turnBy(S.photo,S.e,1)),
  flipX(){glideTo(flip(S.photo,S.e,"fx"));S.opt.toast("左右翻過來之後，門把、抽屜的方向會跟實物相反，確認一下再用",4500)},
  flipY:()=>glideTo(flip(S.photo,S.e,"fy")),
  shape(el){
    const frame=shapeOf(el.dataset.v),next=reframe(S.photo,S.e,frame);
    glideTo(el.dataset.v==="photo"?fitCover(S.photo,next):next);
  },
  auto(){
    const adj=autoAdjust(S.photo);
    if(!adj)return S.opt.toast("這張照片看不出商品，請用下面的滑桿自己調");
    S.e={...S.e,adj:{...S.e.adj,...adj}};draw();keep();
  },
  sameTone(){S.e={...S.e,adj:{...newEdit().adj,...readTone()}};draw();keep()},
  plainTone(){S.e={...S.e,adj:newEdit().adj};draw();keep()},
  plain:runPlainCut,
  ai:runAiCut,
  stop:()=>busy(""),
  holes(el){S.holes=el.checked;runPlainCut()},
  tool:el=>setTool(el.dataset.v),
  closeLine(){
    const first=!S.photo.mask;
    keepInside(S.photo,S.points);
    S.tool="";S.points=[];
    afterCut(first,false);
  },
  dropPoint(){S.points.pop();draw();sync()},
  clearLine(){S.points=[];draw();sync()},
  back(el){S.e={...S.e,bg:el.dataset.v};draw();keep()},
  uncut(){setMask(S.photo,null);S.tool="";S.plainCut=false;S.e={...S.e,shadow:0};draw();keep()},
  viewIn:()=>lookAt(S.view,1.5),
  viewOut:()=>lookAt(S.view,1/1.5),
  addText:()=>addMark({t:"text",text:"文字",x:.5,y:.12,size:.055,color:INK,plate:1},true),
  addDim:()=>addDim("",""),
  dim:el=>addDim(el.dataset.v,el.dataset.text),
  addArrow:()=>addMark({t:"arrow",x1:.25,y1:.25,x2:.42,y2:.42,size:.06,color:"#b84236"}),
  addRing:()=>addMark({t:"ring",x1:.36,y1:.36,x2:.64,y2:.64,size:.06,color:"#b84236"}),
  addBlur:()=>addMark({t:"blur",x1:.4,y1:.42,x2:.6,y2:.52}),
  addShop(){ // 右下角
    const mark={t:"text",serif:1,text:S.opt.shop||"店名",size:.034,color:"#8a6435",alpha:.8},[w,h]=textSize(mark);
    addMark({...mark,x:1-w/2-.025,y:1-h/2-.02});
  },
  ink(el){editMark({color:el.dataset.v});keep()},
  plate(el){editMark({plate:el.checked?1:0});keep()},
  copyMark(){
    const m={...S.e.marks[S.sel]};
    for(const k of ["x","x1","x2","y","y1","y2"])if(k in m)m[k]=clamp(m[k]+.05,.02,.98);
    addMark(m);
  },
  dropMark(){S.e={...S.e,marks:S.e.marks.filter((m,i)=>i!==S.sel)};S.sel=-1;draw();keep()},
  reset(){
    if(S.photo.mask)setMask(S.photo,null);
    S.tool="";S.sel=-1;S.plainCut=false;S.view={k:1,x:0,y:0};
    compose(S.start,{from:S.start,slow:true});
    keep();
  },
  cancel(){
    if(S.photo&&changed()&&!confirm("照片的調整還沒有套用，要關掉嗎？"))return;
    close(null);
  },
  async apply(){
    if(S.saved&&!changed())return close(null); // 打開看看而已，不用重傳一次
    const session=S;
    busy("處理中…");
    await nextFrame();
    if(S!==session)return;
    try{
      const {photo}=S,edit=JSON.parse(S.log[S.at].text),keepMask=!!S.maskUrl&&S.alpha===S.first.alpha;
      const result={edit,photo:await exportPhoto(photo,S.e),mask:photo.mask&&!keepMask?await exportMask(photo):null,maskUrl:photo.mask&&keepMask?S.maskUrl:""};
      if(ADJ_KEYS.some(k=>edit.adj[k]))try{localStorage.setItem(TONE_KEY,JSON.stringify(edit.adj))}catch(e){}
      if(S===session)close(result);
    }catch(e){
      console.warn("照片套用失敗",e);
      if(S===session){busy("");S.opt.toast("套用失敗，請再按一次；還是不行的話，重新上傳這張照片",4500)}
    }
  }
};

/* ── 滑鼠、手指、鍵盤 ─────────────────────────────────────────── */
const gapOf=([a,b])=>Math.hypot(a[0]-b[0],a[1]-b[1])||.001,midOf=([a,b])=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
const inView=([x,y])=>[S.view.x+x/S.view.k,S.view.y+y/S.view.k];
const onPhoto=at=>toPhoto(placeOf(S.photo,S.e),...inView(at));
function bindWindow(){
  const stage=$(".pe-stage"),canvas=$("canvas");
  const spot=ev=>{const r=canvas.getBoundingClientRect();return[(ev.clientX-r.left)/r.width,(ev.clientY-r.top)/r.height]};
  const free=()=>S?.photo&&!S.busy;

  ui.addEventListener("click",ev=>{
    const tab=ev.target.closest("[data-tab]");
    if(tab&&S?.photo){
      S.tab=tab.dataset.tab;S.tool="";S.points=[];S.view={k:1,x:0,y:0};S.glide=S.show=S.rect=null;
      draw();sync();$(".pe-panels").scrollTop=0;
      return;
    }
    const el=ev.target.closest("[data-act]");
    if(!el||!S||el.matches("input"))return;
    const act=el.dataset.act;
    if(act==="cancel"||act==="stop"&&S.busy||free())ACTIONS[act](el);
  });
  ui.addEventListener("change",ev=>{
    const el=ev.target;
    if(!free())return;
    if(el.matches('input[type="checkbox"][data-act]'))ACTIONS[el.dataset.act](el);
    else if(el.dataset.key){
      S.sliding=false;S.from=null;
      if(el.dataset.key==="range")runPlainCut();
      else{draw();keep()}
      if(el.dataset.key==="brush")setTimeout(()=>{if(S)$(".pe-brush").hidden=true},500);
    }else if(el.matches("[data-mark-text]"))keep();
    else if(el.dataset.pick)keep();
  });
  ui.addEventListener("input",ev=>{
    const el=ev.target;
    if(!free())return;
    if(el.dataset.key){
      if(!S.from)S.from=S.e;
      S.sliding=true;S.glide=S.show=S.rect=null;
      BARS[el.dataset.key].set(Number(el.value));
      el.nextElementSibling.textContent=BARS[el.dataset.key].show(Number(el.value));
    }else if(el.matches("[data-mark-text]")){editMark({text:el.value});loadMarkFonts([S.e.marks[S.sel]]).then(()=>S&&draw())}
    else if(el.dataset.pick){ // 自己選的顏色
      if(el.dataset.pick==="back"){S.e={...S.e,bg:el.value};draw()}else editMark({color:el.value});
      sync();
    }
  });
  // 滑桿點兩下歸零（手機沒有滑鼠，點兩下名稱也可以）
  ui.addEventListener("dblclick",ev=>{
    const input=ev.target.closest(".pe-bar")?.querySelector("input");
    if(!input||!free())return;
    S.from=S.e;
    BARS[input.dataset.key].set(BARS[input.dataset.key].zero);
    S.from=null;S.sliding=false;
    if(input.dataset.key==="range")runPlainCut();
    else{draw();keep()}
  });
  const peek=on=>{if(!S?.photo||S.peek===on)return;S.peek=on;draw()};
  const peekBtn=$("[data-peek]");
  peekBtn.addEventListener("pointerdown",ev=>{if(free()){peekBtn.setPointerCapture(ev.pointerId);peek(true)}});
  for(const type of ["pointerup","pointercancel","lostpointercapture"])peekBtn.addEventListener(type,()=>peek(false));
  peekBtn.addEventListener("keydown",ev=>{if((ev.key===" "||ev.key==="Enter")&&free())peek(true)});
  peekBtn.addEventListener("keyup",()=>peek(false));

  stage.addEventListener("contextmenu",ev=>ev.preventDefault());
  stage.addEventListener("pointerdown",ev=>{
    if(!free()||ev.target.closest(".pe-view"))return;
    ev.preventDefault();
    if(!ui.contains(document.activeElement)||document.activeElement.matches("input,textarea")){document.activeElement?.blur();$(".pe").focus({preventScroll:true})}
    stage.setPointerCapture(ev.pointerId);
    const at=spot(ev);
    S.touch.set(ev.pointerId,at);
    S.glide=S.show=null;if(S.press?.act!=="crop")S.rect=null;
    if(S.touch.size===2)startPinch();
    else if(S.touch.size===1)S.press=startPress(ev,at);
  });
  stage.addEventListener("pointermove",ev=>{
    if(!free())return;
    const at=spot(ev);
    if(S.tab==="cut"&&/erase|restore/.test(S.tool)&&(ev.pointerType==="mouse"||S.press))showBrush(at);
    if(!S.touch.has(ev.pointerId))return;
    S.touch.set(ev.pointerId,at);
    if(S.pinch)return movePinch();
    if(S.press?.id===ev.pointerId)movePress(S.press,at,(ev.getCoalescedEvents?.()||[]).map(spot));
  });
  const up=ev=>{
    if(!S?.touch.delete(ev.pointerId)||!S.photo)return;
    if(ev.pointerType!=="mouse")$(".pe-brush").hidden=true;
    if(S.pinch){if(S.touch.size<2){S.pinch=null;S.press=null;keep()}return}
    const press=S.press;
    S.press=null;
    if(press)endPress(press,ev.type==="pointercancel");
  };
  stage.addEventListener("pointerup",up);
  stage.addEventListener("pointercancel",up);
  stage.addEventListener("pointerleave",()=>{if(S&&!S.press)$(".pe-brush").hidden=true});
  stage.addEventListener("wheel",ev=>{
    if(!free())return;
    ev.preventDefault();
    const at=spot(ev),times=Math.exp(-ev.deltaY*(ev.deltaMode===1?16:1)*(ev.ctrlKey?.01:.0016));
    if(S.tab==="cut")lookAt(S.view,times,at);
    else if(S.tab==="frame"){compose(zoomTo(S.photo,S.e,S.e.z*times,at));keepSoon()}
  },{passive:false});

  ui.addEventListener("keydown",ev=>{
    if(!S?.photo||ev.isComposing)return;
    const typing=ev.target.matches("textarea"),sliding=ev.target.matches('input[type="range"]');
    if(ev.key==="Escape"&&(S.tool||S.sel>=0&&S.tab==="mark")){ // 先放下工具，再按一次才關視窗
      ev.preventDefault();ev.stopPropagation();
      if(S.tool)setTool(S.tool);else{S.sel=-1;$(".pe").focus();draw();sync()}
      return;
    }
    if(typing||!free())return;
    if((ev.ctrlKey||ev.metaKey)&&/^[zy]$/i.test(ev.key)){ev.preventDefault();return step(ev.shiftKey||/y/i.test(ev.key)?1:-1)}
    if(/^(Delete|Backspace)$/.test(ev.key)&&S.tab==="mark"&&S.e.marks[S.sel]){ev.preventDefault();return ACTIONS.dropMark()}
    if(sliding)return;
    const move={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[ev.key],far=ev.shiftKey?.04:.005;
    if(move&&S.tab==="frame"){ev.preventDefault();compose(settle(S.photo,{...S.e,x:S.e.x+move[0]*far,y:S.e.y+move[1]*far}));keepSoon()}
    else if(move&&S.tab==="mark"&&S.e.marks[S.sel]){ev.preventDefault();moveMark(S.e.marks[S.sel],move[0]*far,move[1]*far);keepSoon()}
    else if((ev.key==="+"||ev.key==="="||ev.key==="-")&&S.tab==="frame"){ev.preventDefault();compose(zoomTo(S.photo,S.e,S.e.z*(ev.key==="-"?1/1.05:1.05)));keepSoon()}
  });
  addEventListener("resize",()=>S?.photo&&draw());
}
function startPress(ev,at){
  const press={id:ev.pointerId,at,e:S.e,view:S.view,moved:false};
  if(S.tab==="frame"){
    const side=ev.target.dataset?.side;
    return side?{...press,act:"crop",side,rect:rectOf(S.e.frame)}:{...press,act:"photo"};
  }
  if(S.tab==="tone"){S.peek=true;draw();return{...press,act:"peek"}}
  if(S.tab==="cut"){
    if(!S.tool||ev.button===1||ev.button===2)return{...press,act:"look"};
    if(S.tool==="spot")return{...press,act:"spot"};
    const p=onPhoto(at);
    if(S.tool==="outline"){
      const near=S.points.findIndex(q=>{const [u,v]=toScreen(placeOf(S.photo,S.e),...q),[a,b]=inView(at);return Math.hypot(u-a,v-b)*S.view.k<.035});
      if(near<0)S.points.push(p);
      draw();sync();
      return{...press,act:near<0?"trace":"point",point:near};
    }
    brushOn([p]);
    return{...press,act:"brush",last:p,time:Date.now()};
  }
  const mark=S.e.marks[S.sel],grip=ev.target.dataset?.grip;
  if(grip&&mark)return{...press,act:"grip",grip,mark};
  S.sel=markAt(at);
  draw();sync();
  return S.sel<0?null:{...press,act:"mark",mark:S.e.marks[S.sel]};
}
function moveMark(m,dx,dy){
  if(m.t==="text")return editMark({x:clamp(m.x+dx,.02,.98),y:clamp(m.y+dy,.02,.98)});
  dx=clamp(dx,-Math.min(m.x1,m.x2),1-Math.max(m.x1,m.x2));dy=clamp(dy,-Math.min(m.y1,m.y2),1-Math.max(m.y1,m.y2));
  editMark({x1:m.x1+dx,x2:m.x2+dx,y1:m.y1+dy,y2:m.y2+dy});
}
function movePress(press,at,trail){
  const dx=at[0]-press.at[0],dy=at[1]-press.at[1],{act}=press;
  press.moved=press.moved||Math.hypot(dx,dy)>.008;
  if(act==="photo")compose(settle(S.photo,{...press.e,x:press.e.x+dx,y:press.e.y+dy}),{from:press.e});
  else if(act==="crop"){
    const r=[...press.rect],least=.12;
    if(press.side.includes("w"))r[0]=clamp(r[0]+dx,0,r[2]-least);
    if(press.side.includes("e"))r[2]=clamp(r[2]+dx,r[0]+least,1);
    if(press.side.includes("n"))r[1]=clamp(r[1]+dy,0,r[3]-least);
    if(press.side.includes("s"))r[3]=clamp(r[3]+dy,r[1]+least,1);
    S.rect=r;draw();
  }
  else if(act==="look"){if(S.view.k>1)lookAt(press.view,1,press.at,at)}
  else if(act==="brush"){
    const points=(trail.length?trail:[at]).map(onPhoto);
    brushOn([press.last,...points]);
    press.last=points[points.length-1];
  }
  else if(act==="trace"){ // 按著描：每走一小段就多一個點
    const p=onPhoto(at),last=S.points[S.points.length-1],k=S.e.z/Math.max(S.photo.iw,S.photo.ih)*S.view.k;
    if(Math.hypot(p[0]-last[0],p[1]-last[1])*k>.018){S.points.push(p);draw()}
  }
  else if(act==="point"){S.points[press.point]=onPhoto(at);draw()}
  else if(act==="mark"){if(press.moved)moveMark(press.mark,dx,dy)}
  else if(act==="grip"){
    const m=press.mark,end=press.grip;
    if(m.t==="text"){const far=Math.hypot(press.at[0]-m.x,press.at[1]-m.y)||.01;editMark({size:clamp(m.size*Math.hypot(at[0]-m.x,at[1]-m.y)/far,.018,.216)})}
    else editMark(level({...m,["x"+end]:clamp(m["x"+end]+dx,0,1),["y"+end]:clamp(m["y"+end]+dy,0,1)},end));
    sync();
  }
}
function endPress(press,cancelled){
  const {act}=press;
  if(act==="peek"){S.peek=false;return draw()}
  if(act==="crop"){
    const rect=S.rect;
    S.rect=null;
    if(rect&&press.moved)compose(cropTo(S.photo,S.e,rect),{slow:true,rect});else draw();
    return keep();
  }
  if(act==="spot"){
    if(!press.moved&&!cancelled)work("去背中…",()=>{const first=!S.photo.mask;if(cutSpot(S.photo,...onPhoto(press.at),S.spotRange)){if(first)S.plainCut=false;draw();keep()}});
    return;
  }
  if(act==="brush")draw(); // 畫完了，邊緣的顏色重算一次
  if(act==="trace"||act==="point"||act==="look")return sync();
  keep();
}
function startPinch(){
  // 兩指放大時，第一根手指已經點到的那一筆不算
  if(S.press?.act==="brush"&&Date.now()-S.press.time<300){setMask(S.photo,S.alpha);S.rev=S.photo.rev}
  if(S.press?.act==="trace"&&!S.press.moved)S.points.pop();
  const ends=[...S.touch.values()];
  S.press=null;S.peek=false;S.rect=null;
  S.pinch={gap:gapOf(ends),mid:midOf(ends),e:S.e,view:S.view,mark:S.tab==="mark"?S.e.marks[S.sel]:null};
}
function movePinch(){
  const ends=[...S.touch.values()].slice(0,2),times=gapOf(ends)/S.pinch.gap,to=midOf(ends),{e,view,mid,mark}=S.pinch;
  if(S.tab==="cut")lookAt(view,times,mid,to);
  else if(S.tab==="frame")compose(zoomTo(S.photo,e,e.z*times,mid,to),{from:e});
  else if(mark?.size){editMark({size:clamp(mark.size*times,.018,.216)});sync()}
}
