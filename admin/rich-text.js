/* 商品說明的編輯器：工具列、小視窗、貼上、放照片和影片。
   內容怎麼改在 rich-edit.js，貼進來的東西怎麼整理在 rich-paste.js；哪些格式可以用，由 shop-render.js 的過濾決定。
   編輯框的樣子直接讀前台的 site.css（.lb-product-note 那一段），這裡看到的就是客人看到的。
   manage.js 只用 createEditor() 回傳的那幾個功能。 */
import{escapeHTML}from"./util.js?v=1";
import{sanitizeRichHtml,richTextIsEmpty,productDescText,richHref,youtubeOf,normalizePhotoUrl}from"../shop-render.js?v=29";
import{createCore,make,fillVideo}from"./rich-edit.js?v=1";
import{cleanHtml,markdownHtml,textOnlyHtml,looksMarkdown}from"./rich-paste.js?v=1";

const KIND_NAMES=[["h3","大標題"],["h4","小標題"],["p","內文"],["small","小字"],["quote","引言"]];
const INKS=[["#8a4520","磚褐（網站主色）"],["#a3352a","紅"],["#4f5d3a","橄欖綠"],["#34536b","深藍"],["#67625b","灰"]];
const BACKS=[["#fbeec2","淡黃"],["#f5e4d4","淡橘"],["#e4ead8","淡綠"],["#dfe8ef","淡藍"],["#f6dcd6","淡粉"]];
const SIZES=[["13px","小"],["","一般"],["18px","大"],["22px","特大"]];
const ALIGNS=[["left","靠左"],["center","置中"],["right","靠右"]];
const LISTS=[["ul","• 項目符號"],["ol","1. 編號"],["check","✓ 勾勾"]];
const TIPS=[["rt-tip","一般（米色）"],["rt-tip rt-ok","好消息（綠）"],["rt-tip rt-warn","要注意（橘）"]];
const SYMBOLS="✓✗★☆●○■□▲◆※→←↑↓×÷±～≥≤℃㎡「」『』【】〔〕（）、。・…—";
const HINT=40; // 說明少於這個字數就提醒（跟後台表格的「說明太短」同一個標準）
const icon=d=>`<svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const UNDO=icon("M6.5 4 3 7.5 6.5 11M3.4 7.5H11a4 4 0 0 1 0 8H8"),REDO=icon("M11.5 4 15 7.5 11.5 11M14.6 7.5H7a4 4 0 0 0 0 8h3");
// 現成的範本。〔…〕是要自己換掉的字：放進去會先選起來，直接打就換掉；存檔時還有沒換掉的會提醒（manage.js）
const SAMPLES=[
  ["整篇說明","介紹＋特色＋規格表",f=>`<p>〔用一兩句話介紹這件商品：適合放哪裡、最大的特色〕</p><h3>特色</h3><ul class="rt-check"><li><strong>〔重點〕</strong>：〔說明〕</li><li><strong>〔重點〕</strong>：〔說明〕</li><li><strong>〔重點〕</strong>：〔說明〕</li></ul><h3>規格</h3>${specTable(f)}`],
  ["規格表","材質、尺寸、產地…列好項目",f=>specTable(f)],
  ["常見問題","三題，點一下才展開",()=>["可以改尺寸嗎？","多久可以送到？","需要自己組裝嗎？"].map(q=>`<details><summary>${q}</summary><p>〔回答〕</p></details>`).join("")],
  ["保養方式","木頭、皮、布，留下用得到的",()=>`<h3>保養方式</h3><ul><li>平常用擰乾的軟布擦，再用乾布擦一次；不要用酒精、漂白水。</li><li>避開太陽直曬和冷氣出風口，木頭比較不容易裂、皮面比較不容易乾。</li><li>熱的鍋子、杯子請先墊隔熱墊。</li><li>布面沾到東西先用乾布吸掉，不要用力搓。</li></ul>`],
  ["搬得進去嗎","提醒客人先量門和電梯",()=>`<div class="rt-tip"><p><strong>下單前請先量一下</strong></p><p>大門、房門、電梯、樓梯轉角的寬和高，比家具最窄的那一面大，才搬得進去。不確定的話，量好尺寸問我們。</p></div>`],
];
function specTable(facts=[]){
  const own=new Map(facts),rows=[["材質",""],...facts,["產地",""],["組裝",""]].filter(([k],i,all)=>all.findIndex(r=>r[0]===k)===i);
  return `<table><tbody>${rows.map(([k])=>`<tr><th>${escapeHTML(k)}</th><td>${own.get(k)?escapeHTML(own.get(k)):"〔填這裡〕"}</td></tr>`).join("")}</tbody></table>`;
}

/* 編輯框借用前台的樣子：讀 site.css，只拿 .lb-product-note 開頭的規則和它用到的顏色（顏色只在編輯框裡生效，不影響後台其他地方） */
async function borrowLook(){
  try{
    const res=await fetch(new URL("../site.css",import.meta.url),{cache:"no-cache"});
    if(!res.ok)throw new Error(`HTTP ${res.status}`);
    // 直接從文字裡找（不用瀏覽器整理過的規則：border 裡有 var(…) 時，整理出來會變成空的）
    const css=(await res.text()).replace(/\/\*[\s\S]*?\*\//g,""),find=re=>[...css.matchAll(re)];
    const colors=find(/(?:^|[}\n])\s*:root\{([^{}]*)\}/g).map(m=>m[1]).join(";"),looks=find(/(?:^|[}\n])\s*(\.lb-product-note[^{}]*\{[^{}]*\})/g).map(m=>m[1]).join("\n");
    document.head.append(make("style",{textContent:`.rte-editor{${colors}}\n${looks}`}));
  }catch(e){console.warn("讀不到前台的樣式，編輯框先用後台自己的樣子",e)}
}

/* root：編輯框。opt：
   toast 跳訊息／upload(檔案)→圖床網址／photos()→這件商品的照片網址／facts()→規格表先填好的 [項目,內容]／
   findLinks(文字)→[{name,note,href}] 自己網站的商品、分類／snippets {list(),save(清單)→存成功沒}／onChange 內容變了 */
export function createEditor(root,opt){
  const box=make("div",{className:"rte"}),head=make("div",{className:"rte-head"}),bars=make("div",{className:"rte-toolbar"}),tools=make("div",{className:"rte-tools",hidden:true}),pop=make("div",{className:"rte-pop",hidden:true});
  const page=make("div",{className:"rte-page"}),source=make("textarea",{className:"rte-source",hidden:true,spellcheck:false}),foot=make("div",{className:"rte-foot"});
  const count=make("span"),note=make("span",{className:"rte-note"});
  let session=0,uploads=0,serial=0,lanes=[Promise.resolve(),Promise.resolve()]; // session：換一件商品就加一，上一件還在傳的照片不會跑進來
  let toolsFor="",touch=false,composing=false,timer=0,noteTimer=0,popFor="",pasted="",asShown=""; // asShown：打開原始碼時的樣子； pasted：剛貼進來、整理好的（要改成只留文字時用）
  source.setAttribute("aria-label","HTML 原始碼");
  root.before(box);
  page.append(root,source);
  head.append(bars,tools,pop);
  foot.append(count,note);
  box.append(make("div",{className:"rte-big-head",innerHTML:`<strong>商品說明</strong><span class="rte-widths" role="group" aria-label="看不同裝置的寬度"><button type="button" data-do="width" data-v="phone">手機寬</button><button type="button" data-do="width" data-v="desk">電腦寬</button></span><button type="button" class="btn-primary" data-do="big">完成</button>`}),head,page,foot);
  root.classList.add("lb-product-note");
  const core=createCore(root,{onChange:refresh,onStep:changed});

  /* ── 工具列 ───────────────────────────────────────────────── */
  const btn=(act,label,{v="",title="",menu=false,cls=""}={})=>`<button type="button" class="${cls}" data-do="${act}"${v?` data-v="${v}"`:""}${title?` title="${title}"`:""}${menu?' aria-haspopup="dialog" aria-expanded="false"':""}>${label}</button>`;
  const menu=(act,label,title)=>btn(act,`<span>${label}</span>`,{title,menu:true});
  const gap="<i></i>";
  bars.innerHTML=`<div role="toolbar" aria-label="文字格式">${btn("undo",UNDO,{title:"復原（Ctrl＋Z）"})}${btn("redo",REDO,{title:"重做（Ctrl＋Shift＋Z）"})}${gap}${menu("kind","內文","標題、內文、小字")}${gap}${
    btn("bold","粗體",{title:"粗體（Ctrl＋B）"})}${btn("under","底線",{title:"底線（Ctrl＋U）"})}${btn("strike","刪除線")}${menu("color","顏色","文字顏色、底色")}${menu("size","大小","文字大小")}${gap}${
    menu("align","對齊","靠左、置中、靠右")}${menu("list","清單","項目符號、編號、勾勾、縮排")}${menu("link","連結","連到網頁，或自己網站的商品、分類（Ctrl＋K）")}${btn("clear","清除格式",{title:"顏色、大小、標題都變回一般文字"})}</div>
    <div role="toolbar" aria-label="放東西進去">${menu("photo","照片","放照片，可以一次選好幾張")}${menu("video","影片","放 YouTube 影片")}${menu("table","表格","規格表、比較表")}${menu("sample","範本","寫好的格式、你自己存的常用段落")}${gap}${
    menu("tip","提醒框","有底色的框，放要注意的事")}${btn("fold","折疊段落",{title:"點一下標題才展開，適合常見問題"})}${btn("line","分隔線")}${menu("symbol","符號","✓ ★ → 這些打不出來的字")}${gap}${btn("source","HTML",{title:"看／改原始碼"})}${btn("big","⤢ 放大",{title:"用整個畫面編輯，可以切換手機、電腦的寬度",cls:"rte-big-btn"})}</div>`;
  const button=act=>bars.querySelector(`[data-do="${act}"]`);
  const press=(b,on)=>b.setAttribute("aria-pressed",String(!!on));

  // 選到照片、表格、框、連結時，多一排只跟它有關的工具
  const chip=(act,label,{v="",on=null,title="",off=false}={})=>`<button type="button" data-do="${act}"${v?` data-v="${v}"`:""}${on===null?"":` aria-pressed="${!!on}"`}${title?` title="${title}"`:""}${off?" disabled":""}>${label}</button>`;
  const moves=(e,what)=>`${gap}${e.previousElementSibling?"":chip("lineUp","上面加字",{title:"在它上面多一行，可以寫字"})}${chip("up","↑",{title:"往上移",off:!e.previousElementSibling||e.previousElementSibling.localName==="summary"})}${chip("down","↓",{title:"往下移",off:!e.nextElementSibling})}${chip("drop","刪除",{title:`刪掉${what}`})}`;
  function toolsHtml(s){
    const e=s.picked,has=c=>e.classList.contains(c);
    if(e?.localName==="figure"){
      const n=e.querySelectorAll("img").length,size=has("rt-s")?"rt-s":has("rt-m")?"rt-m":"",at=has("rt-left")?"rt-left":has("rt-right")?"rt-right":"";
      return `<b>照片</b>${[["rt-s","小"],["rt-m","中"],["","滿版"]].map(([v,t])=>chip("figSize",t,{v,on:size===v})).join("")}${
        size?gap+[["rt-left","靠左"],["","置中"],["rt-right","靠右"]].map(([v,t])=>chip("figAt",t,{v,on:at===v})).join(""):""}${gap}${
        n>1?chip("side","左右並排",{on:has("rt-side")})+chip("split","拆開"):`<label class="rte-file">換一張<input type="file" accept="image/*" data-file="swap"></label>`}${
        e.nextElementSibling?.localName==="figure"?chip("join","跟下一張並排"):""}
        <input type="text" class="rte-cap" data-cap placeholder="照片說明（選填，也給 Google 看）" aria-label="照片說明" maxlength="120" value="${escapeHTML(e.querySelector("figcaption")?.textContent||"")}">${moves(e,"照片")}`;
    }
    if(e)return `<b>${e.localName==="hr"?"分隔線":"影片"}</b>${e.localName==="hr"?"":chip("openVideo","打開看看")}${moves(e,"")}`;
    let html="";
    if(s.table)html+=`<b>表格</b>${chip("cells","上加列",{v:"rowUp",title:"在上面加一列"})}${chip("cells","下加列",{v:"rowDown",title:"在下面加一列"})}${chip("cells","左加欄",{v:"colLeft",title:"在左邊加一欄"})}${chip("cells","右加欄",{v:"colRight",title:"在右邊加一欄"})}${gap}${
      chip("cells","刪這列",{v:"delRow"})}${chip("cells","刪這欄",{v:"delCol"})}${gap}${chip("cells","首列標題",{v:"headRow",on:s.headRow,title:"最上面那一列當標題"})}${chip("cells","首欄標題",{v:"headCol",on:s.headCol,title:"最左邊那一欄當標題"})}${moves(s.table,"整個表格")}`;
    if(s.link)html+=`<b>連結</b><span class="rte-url">${escapeHTML(linkText(s.link.getAttribute("href")))}</span>${chip("link","改")}${chip("openLink","打開看看")}${chip("unlink","拿掉連結")}`;
    if(s.box?.classList.contains("rt-tip"))html+=`<b>提醒框</b>${TIPS.map(([v,t])=>chip("tipColor",t.slice(0,3),{v,on:s.box.className===v,title:t})).join("")}${gap}${chip("unframe","拿掉框",{title:"框拿掉，字留著"})}${moves(s.box,"整個框")}`;
    else if(s.box)html+=`<b>折疊段落</b>${chip("foldOpen","一打開就展開",{on:s.box.classList.contains("rt-open"),title:"客人打開商品頁時，這一段先展開"})}${chip("foldMore","＋ 再加一個")}${gap}${chip("unframe","拿掉折疊",{title:"不折疊了，字留著"})}${moves(s.box,"整個折疊段落")}`;
    return html;
  }
  const linkText=href=>{const page=href.startsWith("/")&&opt.findLinks?.(href)[0];return page?page.name:href.replace(/^(?:https?:\/\/(?:www\.)?|tel:|mailto:)/,"").slice(0,40)};
  let queued=false;
  function refresh(){                           // 游標動一下就會來好幾次：合在一起，畫面更新前做一次
    if(queued)return;
    queued=true;
    requestAnimationFrame(()=>{queued=false;paintBars()});
  }
  function paintBars(){
    const s=core.state(),busy=!source.hidden;
    root.classList.toggle("is-empty",core.empty);
    for(const b of bars.querySelectorAll("button"))b.disabled=busy&&!/^(?:source|big)$/.test(b.dataset.do);
    if(busy){tools.hidden=true;toolsFor="";return}
    button("undo").disabled=!s.undo;button("redo").disabled=!s.redo;
    for(const k of ["bold","under","strike"]){press(button(k),s[k]);button(k).disabled=!!s.picked}
    button("kind").disabled=!s.canStyle;
    button("kind").firstElementChild.textContent=KIND_NAMES.find(([k])=>k===s.kind)?.[1]||"內文";
    button("color").style.setProperty("--ink-now",s.color||"transparent");
    press(button("list"),s.list);press(button("link"),s.link);press(button("align"),s.align&&s.align!=="left");press(button("fold"),s.box?.classList.contains("rt-fold"));press(button("tip"),s.box?.classList.contains("rt-tip"));
    const html=toolsHtml(s);
    if(html!==toolsFor&&!tools.contains(document.activeElement?.closest?.("[data-cap]"))){tools.innerHTML=html;toolsFor=html}
    tools.hidden=!html;
  }
  function changed(){                           // 內容變了：字數、外面要跟著更新的（Google 搜尋預覽），停一下再算
    clearTimeout(timer);
    timer=setTimeout(()=>{showCount();opt.onChange?.()},150);
  }
  function showCount(){
    const n=text().replace(/\s/g,"").length;
    count.innerHTML=uploads?`<b>照片上傳中，還有 ${uploads} 張…</b>`:n?`${n} 字${n<HINT?"・太短了，建議寫到 40 字以上":""}`:"";
  }
  const say=(message,act="",label="")=>{        // 編輯框下面的一句話，可以帶一個按鈕，過一下自己收起來
    clearTimeout(noteTimer);
    note.innerHTML=message?`${escapeHTML(message)}${act?btn(act,label):""}`:"";
    if(message)noteTimer=setTimeout(()=>say(""),12000);
  };

  /* ── 小視窗（選單、網址、表格大小…）────────────────────────── */
  const item=(act,label,{v="",on=false,note="",cls=""}={})=>`<button type="button" class="rte-item ${cls}" data-do="${act}" data-v="${v}"${on?' aria-current="true"':""}>${label}${note?`<small>${escapeHTML(note)}</small>`:""}</button>`;
  const inks=(act,list,now,none)=>`<div class="pe-inks"><button type="button" class="pe-ink rte-ink-none" data-do="${act}" data-v="" title="${none}" aria-label="${none}" aria-pressed="${!now}"></button>${list.map(([hex,name])=>`<button type="button" class="pe-ink" data-do="${act}" data-v="${hex}" style="--c:${hex}" title="${name}" aria-label="${name}" aria-pressed="${sameColor(now,hex)}"></button>`).join("")}<label class="pe-ink pe-ink-any" title="自己選顏色"><input type="color" data-ink="${act}" value="${toHex(now)||"#8a4520"}" aria-label="自己選顏色"></label></div>`;
  const POPS={
    kind:s=>KIND_NAMES.map(([v,t])=>item("setKind",t,{v,on:s.kind===v,cls:`is-${v}`})).join(""),
    color:s=>`<h5>文字顏色</h5>${inks("setColor",INKS,s.color,"跟內文一樣")}<h5>底色（像螢光筆）</h5>${inks("setBack",BACKS,s.back,"不要底色")}`,
    size:s=>SIZES.map(([v,t])=>item("setSize",`<span style="font-size:${v||"15.5px"}">${t}</span>`,{v,on:s.size===v})).join(""),
    align:s=>ALIGNS.map(([v,t])=>item("setAlign",t,{v,on:s.align===v})).join(""),
    list:s=>LISTS.map(([v,t])=>item("setList",t,{v,on:s.list===v})).join("")+(s.list?`<hr>${s.canIndent?item("shift","→ 縮到上一項裡面",{v:"in"}):""}${item("shift","← 往外一層",{v:"out"})}`:""),
    tip:()=>TIPS.map(([v,t])=>item("setTip",`<span class="rte-dot ${v}"></span>${t}`,{v})).join(""),
    symbol:()=>`<div class="rte-symbols">${[...SYMBOLS].map(c=>`<button type="button" data-do="putSymbol" data-v="${c}">${c}</button>`).join("")}</div>`,
    link:s=>`<div class="rte-form"><input type="text" data-link inputmode="url" autocomplete="off" placeholder="貼網址，或打商品、分類的名稱" aria-label="網址，或商品、分類的名稱" value="${escapeHTML(s.link?.getAttribute("href")||"")}"><div class="rte-found"></div></div>`,
    video:()=>`<div class="rte-form"><input type="text" data-video inputmode="url" autocomplete="off" placeholder="貼上 YouTube 的網址" aria-label="YouTube 網址"><p class="rte-tip-text">影片頁的網址、「分享」的短網址、Shorts 都可以。客人按了才會開始載入，不會拖慢網頁。</p><button type="button" class="btn-primary" data-do="putVideo">放進說明</button></div>`,
    photo:()=>{
      const list=opt.photos?.()||[];
      return `<label class="rte-item rte-file">從手機、電腦選照片（可以一次選好幾張）<input type="file" accept="image/*" multiple data-file="photos"></label>${
        list.length?`<h5>或用這件商品的照片</h5><div class="rte-thumbs">${list.map((src,i)=>`<button type="button" data-do="putPhoto" data-v="${i}" aria-label="第 ${i+1} 張照片"><img src="${escapeHTML(normalizePhotoUrl(src,300))}" alt=""></button>`).join("")}</div>`:""}<p class="rte-tip-text">${matchMedia("(hover:hover)").matches?"也可以直接把照片拖進編輯框，或複製照片後按 Ctrl＋V。":"傳的時候可以繼續寫，不用等。"}</p>`;
    },
    table:()=>`<h5 data-size>滑過去選大小</h5><div class="rte-grid">${Array.from({length:48},(_,i)=>`<button type="button" data-do="putTable" data-v="${i%6+1},${Math.floor(i/6)+1}" aria-label="${i%6+1} 欄 ${Math.floor(i/6)+1} 列"></button>`).join("")}</div><hr>${item("putSpecs","規格表",{note:"材質、尺寸、產地…項目先幫你列好"})}`,
    sample:()=>{
      const mine=opt.snippets?.list()||[];
      return `<h5>現成的格式</h5>${SAMPLES.map(([name,what],i)=>item("putSample",name,{v:String(i),note:what})).join("")}<h5>你存的常用段落</h5>${
        mine.length?mine.map((x,i)=>`<div class="rte-mine">${item("putMine",escapeHTML(x.name),{v:String(i),note:clip(plain(x.html),26)})}<button type="button" data-do="dropMine" data-v="${i}" title="刪掉這個常用段落" aria-label="刪掉「${escapeHTML(x.name)}」">×</button></div>`).join(""):`<p class="rte-tip-text">常常要寫的（例如送貨說明），存起來下次按一下就好。</p>`}
        <div class="rte-form rte-save"><input type="text" data-snippet maxlength="20" placeholder="取個名字，例：送貨說明" aria-label="常用段落的名字"><button type="button" class="btn-secondary" data-do="keepMine">${core.picked||!core.range().collapsed?"把選起來的存起來":"把整篇說明存起來"}</button></div>`;
    },
  };
  const clip=(t,n)=>[...t].length>n?[...t].slice(0,n).join("")+"…":t;
  const plain=html=>productDescText({desc:html}).replace(/\n/g," ");
  function openPop(name,anchor=button(name)){
    const again=popFor===name;
    closePop();
    if(again)return;
    popFor=name;
    pop.dataset.pop=name;
    pop.setAttribute("role","dialog");
    pop.setAttribute("aria-label",(button(name)||anchor).textContent.trim());
    pop.innerHTML=POPS[name](core.state());
    pop.hidden=false;
    pop.scrollTop=0;                            // 瀏覽器會記得上次捲到哪裡
    anchor.setAttribute("aria-expanded","true");
    if(name==="link")findLinks();
    // 位置：按鈕下面，不超出編輯框左右，也不要被下面的「儲存商品」蓋住（太長就在小視窗裡捲）
    const a=anchor.getBoundingClientRect(),h=head.getBoundingClientRect(),end=(!box.classList.contains("is-big")&&box.closest(".modal-scroll")?.getBoundingClientRect().bottom)||innerHeight;
    pop.style.left=`${Math.max(0,Math.min(a.left-h.left,h.width-pop.offsetWidth))}px`;
    pop.style.top=`${a.bottom-h.top+5}px`;
    pop.style.maxHeight=`${Math.max(230,Math.min(470,end-a.bottom-13))}px`;
    pop.scrollIntoView({block:"nearest"});
    pop.querySelector("input[data-link],input[data-video]")?.focus({preventScroll:true});
  }
  function closePop(back=false){
    if(!popFor)return;
    popFor="";
    pop.hidden=true;
    pop.innerHTML="";
    box.querySelectorAll('[aria-expanded="true"]').forEach(b=>b.setAttribute("aria-expanded","false"));
    if(back)toText();
  }
  const toText=()=>{if(!core.picked){const r=core.range();core.select(r.startContainer,r.startOffset,r.endContainer,r.endOffset)}}; // 游標回到編輯框（選到的字還在）
  // 連結：打的是網址就連過去，不是的話找自己網站的商品、分類
  function findLinks(){
    const input=pop.querySelector("[data-link]"),list=pop.querySelector(".rte-found"),q=input.value.trim(),href=richHref(q),found=q&&!/^(?:https?:|tel:|mailto:)/i.test(q)?opt.findLinks?.(q)||[]:[];
    list.innerHTML=(href&&q?item("putLink",`連到 ${escapeHTML(clip(href,42))}`,{v:escapeHTML(href)}):"")+found.map(f=>item("putLink",escapeHTML(f.name),{v:escapeHTML(f.href),note:f.note})).join("")
      ||`<p class="rte-tip-text">${q?"找不到這個名稱的商品、分類；要連到別的網站，請貼整段網址。":"例：貼上官網的網址，或打「餐椅」找自己網站的商品。電話也可以：tel:0912345678"}</p>`;
  }

  /* ── 照片、影片、表格 ─────────────────────────────────────── */
  const figure=(imgs,cls="")=>make("figure",{className:`rt-pic${cls}`,contentEditable:"false"},...imgs);
  const photoTag=(url,size)=>`<img src="${escapeHTML(normalizePhotoUrl(url,1000))}"${size?` width="${size[0]}" height="${size[1]}"`:""} alt="">`;
  // 先放手機裡的那張當預覽，傳到圖床再換成網址。old＝換照片時原本的那張（沒傳成功就換回來）
  function upload(file,old=""){
    const id=`u${++serial}`,preview=URL.createObjectURL(file),img=make("img",{src:preview,alt:""}),mine=session,lane=serial%2;
    img.dataset.up=id;
    uploads++;
    lanes[lane]=lanes[lane].then(async()=>{     // 一次傳兩張，全部一起傳手機會很慢
      if(mine!==session)return;
      let tag=old;
      try{
        const probe=make("img",{src:preview}),size=probe.decode().then(()=>[probe.naturalWidth,probe.naturalHeight],()=>null);
        tag=photoTag(await opt.upload(file),await size);
      }catch(e){
        console.warn("說明的照片沒有傳成功",e);
        if(mine===session)opt.toast(`「${file.name||"這張照片"}」沒有傳成功，請確認網路後再放一次`,4500);
      }
      URL.revokeObjectURL(preview);
      if(mine!==session)return;                 // 已經關掉、換別件商品了
      uploads--;
      core.settleUpload(id,tag);
      showCount();
    });
    return img;
  }
  const isPhoto=f=>f.type.startsWith("image/")||/\.(heic|heif|jpe?g|png|webp|gif|avif)$/i.test(f.name);
  function addPhotos(files){
    const photos=files.filter(isPhoto);
    if(!photos.length){opt.toast("這不是照片檔，說明裡只能放照片");return}
    core.place(...photos.map(f=>figure([upload(f)])));
    showCount();
    if(photos.length>1)say("想把照片排在一起：點第一張，再按「跟下一張並排」");
  }
  function putVideo(url){
    const v=youtubeOf(url);
    if(!v)return false;
    const a=fillVideo(make("a",{className:`rt-video${v.tall?" rt-tall":""}`,href:url.trim()}));
    core.place(a);
    return true;
  }
  function putTable(cols,rows){                 // 兩欄的當規格表（第一欄是項目），三欄以上的第一列當標題
    const cell=t=>`<${t}><br></${t}>`,html=Array.from({length:rows},(_,y)=>`<tr>${Array.from({length:cols},(_,x)=>cell(cols===2?x?"td":"th":cols>2&&rows>1&&!y?"th":"td")).join("")}</tr>`).join("");
    const t=make("table",{innerHTML:`<tbody>${html}</tbody>`});
    core.place(t);
    core.select(...core.spotStart(t.rows[0].cells[0]));
  }
  // 範本裡要自己填的〔…〕：找游標後面的下一個（沒有就從頭找），整個選起來，直接打字就換掉
  function nextBlank(from=null){
    const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),all=[];
    while(w.nextNode())for(const m of w.currentNode.data.matchAll(/〔[^〔〕]*〕/g))all.push([w.currentNode,m.index,m.index+m[0].length]);
    const r=document.createRange(),after=from&&all.find(([n,a])=>{r.setStart(from.endContainer,from.endOffset);return r.comparePoint(n,a)>=0}),hit=after||all[0];
    if(!hit||all.length<2&&from?.toString()===hit[0].data.slice(hit[1],hit[2]))return false; // 沒有了，或只剩正選著的這一個
    core.select(hit[0],hit[1],hit[0],hit[2]);
    return true;
  }
  function insertSample(html){
    const before=core.picked?null:core.range();
    core.insertHtml(html);
    if(/〔/.test(html)){nextBlank(before&&root.contains(before.startContainer)?before:null);say("〔 〕裡的字直接打就會換掉，按 Tab 跳到下一個")}
  }

  /* ── 原始碼、放大 ─────────────────────────────────────────── */
  const text=()=>productDescText({desc:html()});
  const html=()=>source.hidden||source.value===asShown?core.html():core.html(core.parse(source.value));
  function showSource(on){
    closePop();
    if(on){
      source.value=asShown=core.html().replace(/(<\/(?:p|h[3-6]|ul|ol|li|table|tr|blockquote|div|details|summary|figure)>|<hr>|<(?:ul|ol|table|tbody|div|details)\b[^>]*>)(?=<)/g,"$1\n");
      source.hidden=false;root.hidden=true;
      source.focus({preventScroll:true});
    }else{
      const typed=source.value,clean=typed===asShown?null:sanitizeRichHtml(typed); // 只是看看、沒改：內容不要動
      // 網站不能放的（程式碼、表單…）會被拿掉：說清楚是哪些
      const names=s=>new Set([...String(s).matchAll(/<([a-z][a-z0-9-]*)/gi)].map(m=>m[1].toLowerCase())),kept=names(clean??typed);
      const same={h1:"h3",h2:"h3",font:"span",center:"div",section:"div",article:"div",iframe:"a",b:"b"},gone=[...names(typed)].filter(t=>!kept.has(t)&&!(same[t]&&kept.has(same[t])));
      root.hidden=false;source.hidden=true;
      if(clean!==null)core.edit(()=>root.replaceChildren(...core.parse(clean).childNodes));
      if(gone.length)opt.toast(`網站不能放的標籤已經拿掉：${gone.slice(0,6).join("、")}（字都還在）`,5000);
      toText();
    }
    press(button("source"),on);
    button("source").textContent=on?"回到一般編輯":"HTML";
    refresh();
  }
  function big(on){
    closePop();
    box.classList.toggle("is-big",on);
    if(on&&!page.dataset.width)width(matchMedia("(max-width:760px)").matches?"phone":"desk");
    if(!on)box.scrollIntoView({block:"nearest"});
    if(!touch&&source.hidden)toText();
    refresh();
  }
  function width(v){page.dataset.width=v;box.querySelectorAll(".rte-widths button").forEach(b=>press(b,b.dataset.v===v))}

  /* ── 每顆按鈕做什麼 ───────────────────────────────────────── */
  const setClass=(names,on)=>core.edit(()=>{core.picked.classList.remove(...names);if(on)core.picked.classList.add(on)});
  const current=()=>{const s=core.state();return s.picked||s.table||s.box};
  const ACTS={
    undo:()=>core.undo(),redo:()=>core.redo(),bold:()=>core.paint("bold"),under:()=>core.paint("under"),strike:()=>core.paint("strike"),clear:()=>core.clear(),
    setKind:v=>core.setKind(v),setColor:v=>core.paint("color",v),setBack:v=>core.paint("back",v),setSize:v=>core.paint("size",v),setAlign:v=>core.align(v),setList:v=>core.toggleList(v),shift:v=>core.shift(v==="out"),
    putLink:v=>{const s=core.state();core.link(v,s.collapsed&&!s.link?linkText(v):"")},unlink:()=>core.link(""),openLink:()=>window.open(core.state().link.getAttribute("href"),"_blank","noopener"),
    putPhoto:v=>{const src=opt.photos()[+v];if(/^https:\/\/res\.cloudinary\.com\//i.test(src))core.place(figure([make("img",{src:normalizePhotoUrl(src,1000),alt:""})]));else opt.toast("這張照片還沒傳到圖床，先按「儲存商品」再放")},
    putVideo:()=>{const input=pop.querySelector("[data-video]");if(!putVideo(input.value)){pop.querySelector(".rte-tip-text").textContent="這個不是 YouTube 影片的網址，請打開影片，複製網址列的整段網址。";input.select();return false}},
    openVideo:()=>window.open(core.picked.getAttribute("href"),"_blank","noopener"),
    putTable:v=>putTable(...v.split(",").map(Number)),putSpecs:()=>insertSample(specTable(opt.facts?.())),putSymbol:v=>core.insertHtml(`<p>${v}</p>`),
    putSample:v=>insertSample(SAMPLES[+v][2](opt.facts?.())),putMine:v=>insertSample(opt.snippets.list()[+v].html),
    setTip:v=>core.frame(v),fold:()=>core.frame("rt-fold"),line:()=>core.place(make("hr",{contentEditable:"false"})),
    tipColor:v=>{const b=core.state().box;core.edit(()=>{b.className=v})},foldOpen:()=>{const b=core.state().box;core.edit(()=>b.classList.toggle("rt-open"))},
    foldMore:()=>{const b=core.state().box,next=make("div",{className:"rt-fold"},make("summary",{},make("br")),make("p",{},make("br")));core.edit(()=>b.after(next));core.select(next.firstChild,0)},
    unframe:()=>core.unframe(core.state().box),cells:v=>core.tableOp(v),
    figSize:v=>setClass(["rt-s","rt-m",...(v?[]:["rt-left","rt-right"])],v),figAt:v=>setClass(["rt-left","rt-right"],v),side:()=>core.edit(()=>core.picked.classList.toggle("rt-side")),
    join:()=>core.edit(()=>{const a=core.picked,b=a.nextElementSibling;a.append(...b.querySelectorAll("img"));const cap=a.querySelector("figcaption")||b.querySelector("figcaption");if(cap)a.append(cap);a.className="rt-pic rt-side";b.remove()}),
    split:()=>core.edit(()=>{const a=core.picked;[...a.querySelectorAll("img")].slice(1).reverse().forEach(i=>a.after(figure([i])));a.classList.remove("rt-side")}),
    lineUp:()=>core.lineBefore(current()),up:()=>core.moveBlock(current(),true),down:()=>core.moveBlock(current(),false),drop:()=>core.removeBlock(current()),
    source:()=>showSource(source.hidden),big:()=>big(!box.classList.contains("is-big")),width,
    keepMine:()=>{keepSnippet();return false},dropMine:v=>{dropSnippet(+v);return false},
    onlyText:()=>{const plain=textOnlyHtml(pasted);core.undo();core.insertHtml(plain);say("")},
  };
  box.addEventListener("click",e=>{
    const b=e.target.closest("[data-do]");
    if(!b||b.disabled)return;
    const act=b.dataset.do;
    if(POPS[act])return openPop(act,b);
    if(ACTS[act](b.dataset.v||"")!==false)closePop();
  });
  // 按工具列不要讓編輯框失去游標（選到的字才不會不見）
  box.addEventListener("mousedown",e=>{if(!root.contains(e.target)&&!e.target.closest("input,textarea,label"))e.preventDefault()});
  document.addEventListener("pointerdown",e=>{touch=e.pointerType==="touch";if(popFor&&!e.composedPath().includes(pop)&&!e.target.closest?.("[aria-haspopup]"))closePop()},true);
  pop.addEventListener("input",e=>{if(e.target.matches("[data-link]"))findLinks()});
  pop.addEventListener("pointerover",e=>{         // 表格：滑過去的格子塗色
    const on=e.target.closest('[data-do="putTable"]')?.dataset.v.split(",").map(Number);
    if(!on)return;
    pop.querySelector("[data-size]").textContent=`${on[0]} 欄 × ${on[1]} 列`;
    pop.querySelectorAll('[data-do="putTable"]').forEach(b=>{const [x,y]=b.dataset.v.split(",").map(Number);b.classList.toggle("on",x<=on[0]&&y<=on[1])});
  });
  box.addEventListener("change",e=>{
    const t=e.target;
    if(t.dataset.ink){ACTS[t.dataset.ink](t.value);closePop();return}
    if(!t.dataset.file)return;
    const files=[...t.files];
    t.value="";
    closePop();
    if(!files.length)return;
    if(t.dataset.file==="photos")return addPhotos(files);
    const f=core.picked,old=f?.querySelector("img");
    if(!old||!isPhoto(files[0]))return;
    core.edit(()=>old.replaceWith(upload(files[0],old.outerHTML)));
    showCount();
  });
  tools.addEventListener("input",e=>{            // 照片說明：邊打邊放上去
    const f=core.picked,v=e.target.value;
    if(!e.target.matches("[data-cap]")||!f)return;
    core.edit(()=>{let c=f.querySelector("figcaption");if(!v.trim()){c?.remove();return}if(!c)f.append(c=make("figcaption"));c.textContent=v},"type");
  });
  tools.addEventListener("focusout",()=>refresh());
  box.addEventListener("keydown",e=>{
    if(e.isComposing||e.keyCode===229&&e.target!==root)return; // 229：Safari 用注音選字時按的 Enter，不是要送出
    if(e.key==="Escape"&&(popFor||core.picked||box.classList.contains("is-big"))){ // 先關小視窗、再取消選取、再離開放大；都沒有才是關商品視窗
      e.preventDefault();e.stopPropagation();
      if(popFor)closePop(true);else if(core.picked)core.lineAfter();else big(false);
      return;
    }
    if(e.key==="Enter"&&e.target.matches("[data-link]")){e.preventDefault();pop.querySelector('[data-do="putLink"]')?.click();return}
    if(e.key==="Enter"&&e.target.matches("[data-video]")){e.preventDefault();pop.querySelector('[data-do="putVideo"]').click();return}
    if(e.key==="Enter"&&e.target.matches("[data-snippet]")){e.preventDefault();keepSnippet();return}
    if(e.key==="Enter"&&e.target.matches("[data-cap]")){e.preventDefault();const f=core.picked;if(f)core.pick(f);return}
    // 方向鍵在選單裡上下移
    if(popFor&&/^Arrow(?:Up|Down)$/.test(e.key)){
      const list=[...pop.querySelectorAll("button:not([disabled]),input")],i=list.indexOf(document.activeElement);
      e.preventDefault();
      list[(i+(e.key==="ArrowDown"?1:-1)+list.length)%list.length]?.focus();
    }
  });

  /* ── 常用段落 ─────────────────────────────────────────────── */
  async function keepSnippet(){
    const input=pop.querySelector("[data-snippet]"),name=input.value.trim(),part=core.picked||!core.range().collapsed?core.copyHtml():core.html();
    if(!name){opt.toast("先幫這個常用段落取個名字");input.focus();return}
    if(richTextIsEmpty(part)){opt.toast("說明還是空的，先寫好再存");return}
    const list=opt.snippets.list().filter(x=>x.name!==name);
    if(await opt.snippets.save([...list,{name,html:part}])){closePop();opt.toast(`已存成常用段落「${name}」，每件商品都可以用`)}
  }
  async function dropSnippet(i){
    const list=opt.snippets.list();
    if(!confirm(`刪掉常用段落「${list[i].name}」嗎？（已經放進商品說明裡的不會變）`))return;
    if(await opt.snippets.save(list.filter((_,k)=>k!==i))){popFor="";openPop("sample")}
  }

  /* ── 打字、貼上、拖放 ─────────────────────────────────────── */
  root.addEventListener("compositionstart",()=>{composing=true});
  root.addEventListener("compositionend",()=>{composing=false;core.typed()});
  root.addEventListener("beforeinput",e=>{if(core.before(e))e.preventDefault()});
  root.addEventListener("input",()=>{if(!composing)core.typed()}); // 注音選字中先不要整理
  root.addEventListener("keydown",e=>{
    if(e.isComposing)return;
    if(core.key(e)){e.preventDefault();return}
    const ctrl=(e.ctrlKey||e.metaKey)&&!e.altKey,key=e.key.toLowerCase();
    if(ctrl&&key==="a"){e.preventDefault();core.selectAll();return}
    const act=!ctrl?"":key==="z"?e.shiftKey?"redo":"undo":key==="y"?"redo":key==="b"?"bold":key==="u"?"under":key==="k"?"link":"";
    if(act){e.preventDefault();if(act==="link")openPop("link");else ACTS[act]();return}
    if(e.key==="Tab"&&!ctrl&&(!e.shiftKey&&nextBlank(core.range())||core.tab(e.shiftKey)))e.preventDefault(); // 範本還有沒填的〔…〕：先跳到下一個
  });
  const atomOf=n=>{const e=n.nodeType===1&&n.closest("figure,a.rt-video,hr");return e&&root.contains(e)?e:null};
  root.addEventListener("mousedown",e=>{const a=atomOf(e.target);if(a){e.preventDefault();core.pick(a,{keys:!touch})}});
  root.addEventListener("dblclick",e=>{const a=atomOf(e.target);if(a?.localName==="figure"){core.pick(a);tools.querySelector("[data-cap]")?.focus()}});
  root.addEventListener("click",e=>{
    if(e.target.closest("a"))e.preventDefault();  // 編輯時點連結不要跑掉（要看就按「打開看看」）
    const r=core.range();
    if(!r.collapsed||r.startContainer.nodeType!==3||atomOf(e.target))return;
    const t=r.startContainer.data,a=t.lastIndexOf("〔",r.startOffset-1),b=t.indexOf("〕",r.startOffset);
    if(a>=0&&b>a&&!/[〔〕]/.test(t.slice(a+1,b)))core.select(r.startContainer,a,r.startContainer,b+1); // 點到範本的〔…〕：整個選起來
  });
  for(const type of ["copy","cut"])root.addEventListener(type,e=>{
    if(!core.picked&&core.range().collapsed)return;
    const part=core.copyHtml();
    e.preventDefault();
    e.clipboardData.setData("text/html",`<!--hs-rte-->${part}`);
    e.clipboardData.setData("text/plain",productDescText({desc:part}));
    if(type==="cut")core.picked?core.removeBlock(core.picked):core.wipe();
  });
  root.addEventListener("paste",e=>{
    const d=e.clipboardData,files=[...d.files].filter(isPhoto),rich=d.getData("text/html"),raw=d.getData("text/plain"),line=raw.trim();
    e.preventDefault();
    say("");
    if(files.length&&!line){addPhotos(files);return} // 截圖、複製的照片（Word 會連文字一起給一張圖：那時用文字）
    if(/<!--hs-rte-->/.test(rich)){core.insertHtml(rich);return}
    if(!/\s/.test(line)&&youtubeOf(line)&&putVideo(line))return;
    if(!/\s/.test(line)&&/^https?:\/\/\S+$/i.test(line)&&richHref(line)){core.link(richHref(line),core.range().collapsed?linkText(richHref(line)):"");return}
    if(!rich&&!line)return;
    const page=rich?cleanHtml(rich):{html:"",photos:0,rich:false},useRich=page.rich&&!richTextIsEmpty(page.html)||rich&&!looksMarkdown(raw)&&!richTextIsEmpty(page.html);
    const next=useRich?page.html:markdownHtml(raw);
    core.insertHtml(next);
    if(page.photos)opt.toast(`有 ${page.photos} 張照片沒辦法一起貼過來（別的網站的照片）：請先存下來，再按「照片」放`,6000);
    if(/<(?!\/?(?:p|br)\b)/.test(next)){pasted=next;say("格式已經整理好","onlyText","只要文字")}
  });
  const hasFiles=e=>[...e.dataTransfer?.types||[]].includes("Files");
  root.addEventListener("dragstart",e=>e.preventDefault());
  root.addEventListener("dragover",e=>{if(hasFiles(e)){e.preventDefault();root.classList.add("is-dropping")}});
  root.addEventListener("dragleave",()=>root.classList.remove("is-dropping"));
  root.addEventListener("drop",e=>{
    root.classList.remove("is-dropping");
    if(!hasFiles(e))return;
    e.preventDefault();
    const at=document.caretPositionFromPoint?.(e.clientX,e.clientY),r=at?null:document.caretRangeFromPoint?.(e.clientX,e.clientY),n=at?.offsetNode||r?.startContainer;
    core.unpick();
    if(n&&root.contains(n))core.select(n,at?at.offset:r.startOffset);
    addPhotos([...e.dataTransfer.files]);
  });

  borrowLook();
  core.set("");
  return{
    // 換一件商品：內容、復原紀錄、還在傳的照片都重來
    set(value){session++;uploads=0;say("");closePop();if(!source.hidden){source.hidden=true;root.hidden=false;press(button("source"),false);button("source").textContent="HTML"}if(box.classList.contains("is-big"))big(false);core.set(asHtml(value));showCount()},
    html,text,
    get uploading(){return uploads>0},
    // 還沒換掉的〔…〕：有的話選起來，回傳 true
    showBlank(){if(!source.hidden)showSource(false);return nextBlank()},
  };
}
// 以前用 CSV 匯入的說明是純文字：換行要留著（前台顯示時也是這樣處理，見 shop-render.js 的 productDescHtml）
const asHtml=v=>/<[a-z][\s\S]*>/i.test(v||"")?v:escapeHTML(v||"").replace(/\r\n|\r|\n/g,"<br>");
const toHex=c=>{const m=/^rgba?\((\d+), ?(\d+), ?(\d+)/.exec(c||"");return m?`#${m.slice(1).map(n=>(+n).toString(16).padStart(2,"0")).join("")}`:/^#[0-9a-f]{6}$/i.test(c||"")?c.toLowerCase():""};
const sameColor=(a,b)=>!!a&&toHex(a)===b;
