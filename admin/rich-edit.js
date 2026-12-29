// 商品說明編輯器的核心：文字樣式、標題、清單、表格、照片這些「塊」怎麼改，選取的範圍、復原。工具列和小視窗在 rich-text.js。
// 不用瀏覽器內建的排版指令（execCommand）：每個瀏覽器做出來的 HTML 都不一樣。自己改，結果一致，也才能自己記復原。
//
// 編輯框裡只會有這幾種塊（fixBox 會整理成這樣）：
//   文字：p（rt-small＝小字）、h3 大標題、h4 小標題、blockquote 引言、ul／ol（rt-check＝勾勾）的 li、表格的 td／th、折疊段落的標題 summary
//   整塊：figure.rt-pic 照片、a.rt-video 影片、hr 分隔線（裡面不能打字，點了整塊選起來）
//   框：  div.rt-tip 提醒框、div.rt-fold 折疊段落（前台是 <details>；編輯時用 div，才不會一點就收起來）
import{sanitizeRichHtml,richTextIsEmpty,normalizePhotoUrl,youtubeOf}from"../shop-render.js?v=31";

const TEXT="p,h3,h4,h5,h6,blockquote,li,td,th,summary",ATOM="figure,a.rt-video,hr",FRAME="div.rt-tip,div.rt-fold",LIST="ul,ol";
const ENDS_OK="p,h3,h4,h5,h6,blockquote,ul,ol"; // 最後一塊是這些，游標才放得到後面
const BLOCK=`${TEXT},${ATOM},${LIST},table,tbody,thead,tfoot,tr,div,details`;
const INLINE=new Set(["A","B","STRONG","I","EM","U","S","STRIKE","DEL","INS","MARK","SMALL","SUB","SUP","SPAN","FONT","BR","IMG"]);
const ZW="\u200b"; // 看不見的字：沒選字就按「粗體」時，游標要有地方站
const MAX_STEPS=100,BASE_SIZE="15.5px";
export const KINDS={h3:["h3",""],h4:["h4",""],p:["p",""],small:["p","rt-small"],quote:["blockquote",""]};
const LISTS={ul:["ul",""],ol:["ol",""],check:["ul","rt-check"]};
const MARKS={bold:{tag:"strong"},under:{tag:"u"},strike:{tag:"s"},color:{css:"color"},back:{css:"backgroundColor"},size:{css:"fontSize"}};

export function make(tag,props={},...kids){const e=document.createElement(tag);Object.assign(e,props);e.append(...kids);return e}
const isInline=n=>n.nodeType===3||INLINE.has(n.nodeName)&&!(n.nodeName==="A"&&n.classList.contains("rt-video"));
const lengthOf=n=>n.nodeType===3?n.length:n.childNodes.length;
const shown=s=>s.replace(/[\u200b\ufeff]/g,"").trim();
const unwrap=e=>e.replaceWith(...e.childNodes);
const blankP=()=>make("p",{},make("br"));
const isBlank=b=>!shown(b.textContent)&&!b.querySelector("img,hr,table,a.rt-video");
const listKind=l=>l.localName==="ol"?"ol":l.classList.contains("rt-check")?"check":"ul";
const subLists=li=>[...li.children].filter(c=>c.matches(LIST));
// 項目自己的字（不含縮在下面的那一層）
const ownNodes=b=>[...b.childNodes].filter(n=>!(n.nodeType===1&&n.matches(LIST)));
// 影片：編輯時也看得到縮圖
export function fillVideo(a){
  const v=youtubeOf(a.getAttribute("href"));
  if(v)a.replaceChildren(make("img",{src:`https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,alt:""}),make("span",{textContent:"影片"}));
  a.contentEditable="false";
  return a;
}

/* root：可以打字的那一塊；onChange：內容或游標變了（更新工具列）；onStep：內容真的變了 */
export function createCore(root,{onChange=()=>{},onStep=()=>{}}={}){
  let last=null,picked=null;                    // 最後一次的游標（點工具列、打網址時編輯框會失去游標）；整塊選起來的那一塊
  let past=[],future=[],lastKind="",lastAt=0,burstAt=0;
  let moved=new Map(),goal=null;                // 這次改動裡換掉的元素 → 新的元素；改完游標要放哪裡（沒指定就留在原本的字上）

  /* ── 整理 ─────────────────────────────────────────────────── */
  function swap(e,tag,cls){                     // 換標籤，裡面的東西照搬
    const n=document.createElement(tag);
    for(const a of e.attributes)if(/^(?:style|class|colspan|rowspan)$/.test(a.name))n.setAttribute(a.name,a.value);
    if(cls!=null)n.className=cls;
    if(!n.className)n.removeAttribute("class");
    n.append(...e.childNodes);
    e.replaceWith(n);
    moved.set(e,n);
    return n;
  }
  function fill(b){                             // 空的行要有一個 <br> 撐著，游標才放得進去
    const own=ownNodes(b);
    if(!own.some(n=>n.nodeName==="BR"||n.nodeName==="IMG"||n.textContent))b.prepend(make("br"));
  }
  function flat(b){                             // 裡面只能放一般文字的地方（格子、引言、標題、清單項目）：段落攤平，用換行隔開
    const subs=b.localName==="li"?subLists(b):[],out=[];
    const br=()=>{if(out.length&&out[out.length-1].nodeName!=="BR")out.push(make("br"))};
    const walk=n=>{
      if(isInline(n))out.push(n);
      else if(n.nodeType===1&&!n.matches(ATOM)){br();[...n.childNodes].forEach(walk);br()}
    };
    [...b.childNodes].filter(n=>!subs.includes(n)).forEach(walk);
    while(out.length&&out[out.length-1].nodeName==="BR")out.pop();
    b.replaceChildren(...out,...subs);
  }
  function fixList(list){
    for(const n of [...list.childNodes]){
      if(n.nodeName==="LI")continue;
      const before=n.previousElementSibling;
      if(n.nodeType===1&&n.matches(LIST)&&before)before.append(n);
      else if(n.nodeType===1&&/^(?:P|DIV)$/.test(n.nodeName))swap(n,"li","");
      else if(shown(n.textContent)){const li=make("li");n.before(li);li.append(n)}
      else n.remove();
    }
    for(const li of [...list.children]){
      const subs=subLists(li);
      if(ownNodes(li).some(n=>!isInline(n)))flat(li);
      subs.forEach(s=>{li.append(s);fixList(s)});
      fill(li);
    }
    if(!list.children.length)list.remove();
  }
  function fixTable(table){
    for(const c of table.querySelectorAll("th,td")){if([...c.childNodes].some(n=>!isInline(n)))flat(c);fill(c)}
    if(!table.querySelector("th,td"))table.remove();
  }
  function fixBox(box){                         // box：編輯框、提醒框、折疊段落
    let run=null;
    const close=()=>{if(run&&!run.textContent.trim()&&!run.querySelector("br,img"))run.remove();run=null};
    for(const n of [...box.childNodes]){
      if(isInline(n)){                          // 直接放在外面的字：包成一段
        if(!run){if(n.nodeType===3&&!n.data.trim()){n.remove();continue}run=make("p");n.before(run)}
        run.append(n);
        continue;
      }
      close();
      if(n.nodeType!==1){n.remove();continue}
      if(n.matches("p,h3,h4,h5,h6")&&[...n.childNodes].some(k=>!isInline(k))){ // 段落裡夾了清單、表格：切出來
        let part=null;
        for(const k of [...n.childNodes])if(isInline(k)){if(!part){part=n.cloneNode(false);n.before(part)}part.append(k)}else{part=null;n.before(k)}
        n.remove();
        return fixBox(box);
      }
      if(n.matches("p,h3,h4,h5,h6"))fill(n);
      else if(n.matches("blockquote,summary")){if([...n.childNodes].some(k=>!isInline(k)))flat(n);fill(n)}
      else if(n.matches(LIST))fixList(n);
      else if(n.localName==="table")fixTable(n);
      else if(n.localName==="figure"){if(!n.querySelector("img"))n.remove()}
      else if(n.matches(ATOM));
      else if(n.localName==="li"){const l=make("ul");n.before(l);l.append(n);fixList(l)}
      else if(n.matches(FRAME)||n.localName==="div"&&(n.className||n.getAttribute("style")))fixBox(n);
      else if([...n.childNodes].some(k=>!isInline(k))){unwrap(n);return fixBox(box)}
      else fill(swap(n,"p",""));
    }
    close();
    for(const l of [...box.children]){          // 連在一起、同一種的清單併成一個
      let next;
      while(l.parentNode===box&&l.matches(LIST)&&(next=l.nextElementSibling)?.matches(LIST)&&listKind(next)===listKind(l)){l.append(...next.children);next.remove()}
    }
    const end=box.lastElementChild;
    if(!end||!end.matches(ENDS_OK))box.append(blankP());
  }
  function fixSpans(box){                       // 樣式統一成 <strong>、<u>、<s> 和只有顏色、底色、字級的 <span>
    for(const e of box.querySelectorAll("b,strike,del,ins"))swap(e,{b:"strong",ins:"u"}[e.localName]||"s");
    for(let e of box.querySelectorAll("span,font")){
      if(e.closest(ATOM))continue;
      const st=e.style,css={color:st.color||e.getAttribute("color")||"",backgroundColor:st.backgroundColor,fontSize:st.fontSize};
      const colored=k=>[...function*(){for(let p=e.parentElement;p&&p!==box;p=p.parentElement)yield p}()].some(p=>p.style?.[k]);
      // 瀏覽器把兩行接成一行時，會自己把原本的樣子寫成 <span style="font-size:15.5px;color:…">：跟預設一樣的拿掉
      if(css.fontSize===BASE_SIZE&&!colored("fontSize"))css.fontSize="";
      if(css.color&&!colored("color")&&root.isConnected&&css.color===getComputedStyle(root).color)css.color="";
      for(const [hit,tag] of [[/^(?:bold|bolder|[6-9]00)$/.test(st.fontWeight),"strong"],[/underline/.test(st.textDecoration),"u"],[/line-through/.test(st.textDecoration),"s"]])
        if(hit&&!e.closest(`${tag},h3,h4`)){const w=make(tag);w.append(...e.childNodes);e.append(w)}
      if(e.localName==="font")e=swap(e,"span");
      e.removeAttribute("style");e.removeAttribute("class");
      Object.assign(e.style,css);
      if(!e.getAttribute("style")||e.parentElement.localName==="span"&&e.parentElement.getAttribute("style")===e.getAttribute("style"))unwrap(e);
    }
  }
  const tidy=()=>{fixSpans(root);fixBox(root)};
  // 剛從 HTML 變成畫面：換成編輯用的樣子
  function prepare(box){
    // 標籤跟標籤之間的空白、換行（原始碼排版用的）不是內容
    for(const t of allTexts(box))if(!t.data.trim()&&[t.previousSibling,t.nextSibling].some(n=>n?.nodeType===1&&n.matches(BLOCK)))t.remove();
    for(const d of box.querySelectorAll("details")){
      const n=swap(d,"div",`rt-fold${d.open?" rt-open":""}`);
      if(n.firstElementChild?.localName!=="summary")n.prepend(make("summary",{textContent:"標題"}));
    }
    box.querySelectorAll("a.rt-video").forEach(fillVideo);
    for(const img of box.querySelectorAll("img")){
      if(img.closest("a.rt-video"))continue;
      img.src=normalizePhotoUrl(img.getAttribute("src"),1000); // 編輯時看縮小過的；存檔過濾時會變回原圖的網址
      const p=img.parentElement;
      if(p&&(p===box||p.matches("p,div:not([class])")&&!shown(p.textContent)&&p.children.length===1)){
        const f=make("figure",{className:"rt-pic"});
        (p===box?img:p).replaceWith(f);
        f.append(img);
      }
    }
    box.querySelectorAll(ATOM).forEach(e=>{e.contentEditable="false"});
    return box;
  }
  const parse=html=>{const box=prepare(make("div",{innerHTML:sanitizeRichHtml(html)}));fixSpans(box);fixBox(box);return box};

  /* ── 內容 ─────────────────────────────────────────────────── */
  function html(from=root){                     // 存檔用的 HTML：編輯用的東西拿掉、過濾一次
    const c=from.cloneNode(true),texts=document.createTreeWalker(c,NodeFilter.SHOW_TEXT);
    c.querySelectorAll("img[data-up]").forEach(i=>i.remove()); // 還在上傳的照片
    while(texts.nextNode()){
      const t=texts.currentNode;
      t.data=t.data.replace(/[\u200b\ufeff]/g,"").replace(/([^\s\u00a0])\u00a0(?=[^\s\u00a0])/g,"$1 ");
    }
    c.normalize();                              // 空的文字節點拿掉，下面才看得出哪個 <br> 在最後
    for(const f of c.querySelectorAll("figure")){ // 照片說明也當成替代文字（給 Google、讀螢幕的軟體）
      if(!f.querySelector("img")){f.remove();continue}
      const cap=f.querySelector("figcaption"),text=shown(cap?.textContent||"");
      if(text)f.querySelectorAll("img").forEach(i=>{i.alt=text});else cap?.remove();
    }
    for(const e of [...c.querySelectorAll("strong,u,s,span,a:not(.rt-video)")].reverse())if(!e.textContent&&!e.querySelector("img,br"))e.remove();
    for(const b of c.querySelectorAll(TEXT)){   // 行尾撐高度的 <br>
      const own=ownNodes(b),end=own[own.length-1];
      if(end?.nodeName==="BR"&&own.length>1&&own[own.length-2].nodeName!=="BR")end.remove();
    }
    const trim=box=>{for(const [a,b] of [["firstElementChild","nextElementSibling"],["lastElementChild","previousElementSibling"]]){let e=box[a];while(e?.localName==="p"&&isBlank(e)){const n=e[b];e.remove();e=n}}};
    for(const f of [...c.querySelectorAll(FRAME)].reverse()){
      trim(f);
      const head=f.querySelector(":scope>summary");
      if(isBlank(f))f.remove();else if(head&&!shown(head.textContent)){head.remove();unwrap(f)}
    }
    trim(c);
    const out=sanitizeRichHtml(c.innerHTML);
    return richTextIsEmpty(out)?"":out;
  }
  function set(value){                          // 換一件商品：內容、復原紀錄都重來
    picked=null;last=null;
    root.replaceChildren(...parse(value||"").childNodes);
    past=[snap()];future=[];lastKind="";
    onChange();
  }

  /* ── 游標 ─────────────────────────────────────────────────── */
  const inside=r=>r&&root.contains(r.startContainer)&&root.contains(r.endContainer);
  function range(){
    const s=getSelection();
    if(s.rangeCount&&inside(s.getRangeAt(0)))return s.getRangeAt(0).cloneRange();
    if(inside(last))return last.cloneRange();
    const r=document.createRange(),[n,o]=spotEnd(root.lastElementChild||root); // 還沒點過編輯框：當作在最後面
    r.setStart(n,o);r.collapse(true);
    return r;
  }
  function select(a,ao,b=a,bo=ao){
    const r=document.createRange(),s=getSelection();
    r.setStart(a,Math.min(ao,lengthOf(a)));r.setEnd(b,Math.min(bo,lengthOf(b)));
    if(document.activeElement!==root)root.focus({preventScroll:true});
    s.removeAllRanges();s.addRange(r);
    last=r.cloneRange();
  }
  // 「第幾個孩子前面」這種位置 → 真的在字裡的位置
  function settle(n,o){
    while(n.nodeType===1&&n.childNodes.length){
      const end=o>=n.childNodes.length,k=n.childNodes[end?n.childNodes.length-1:o];
      if(end&&k.nodeName==="BR"&&n.matches(TEXT)){o=n.childNodes.length-1;break} // 一段最後的 <br> 只是撐高度的：游標算在它前面
      if(k.nodeName==="BR"||k.nodeName==="IMG"||k.nodeType===1&&k.matches(ATOM))break;
      n=k;o=end?lengthOf(k):0;
    }
    return[n,o];
  }
  const blockAt=n=>{const e=(n?.nodeType===1?n:n?.parentElement)?.closest(TEXT);return e&&e!==root&&root.contains(e)?e:null};
  const blocks=()=>[...root.querySelectorAll(TEXT)].filter(b=>!b.closest(ATOM));
  // 選取範圍的頭尾剛好停在照片、表格旁邊（不在字裡）：換成範圍裡第一個、最後一個可以打字的地方
  function inText({a,ao,b,bo}){
    let from=settle(a,ao),to=settle(b,bo);
    if(blockAt(from[0])&&blockAt(to[0]))return[from,to];
    const r=document.createRange();
    r.setStart(a,ao);r.setEnd(b,bo);
    const list=blocks().filter(x=>r.intersectsNode(x));
    if(!list.length)return null;
    if(!blockAt(from[0]))from=spotStart(list[0]);
    if(!blockAt(to[0]))to=spotEnd(list[list.length-1]);
    return[from,to];
  }
  function selectAll(){unpick();select(root,0,root,root.childNodes.length);onChange()} // Chrome 內建的「全選」碰到最前面是照片就會選不到
  // 範圍外面什麼都沒有＝整篇都選了（頭尾都在同一個表格裡不算：那是要清空格子）
  function coversAll(r){
    const tableOf=n=>(n.nodeType===1?n:n.parentElement).closest("table"),head=tableOf(r.startContainer),end=tableOf(r.endContainer);
    if(head&&head===end)return false;
    const x=document.createRange(),none=cut=>{const f=x.cloneContents();return !shown(f.textContent)&&!f.querySelector("img,hr,a.rt-video")&&f.querySelectorAll("table").length<=(cut?1:0)};
    x.setStart(root,0);x.setEnd(r.startContainer,r.startOffset);
    if(!none(head))return false;
    x.setStart(r.endContainer,r.endOffset);x.setEnd(root,root.childNodes.length);
    return none(end);
  }
  const spotStart=e=>settle(e,0);
  function spotEnd(e){
    const own=e.nodeType===1&&e.matches(TEXT)?ownNodes(e):[],end=own[own.length-1];
    if(!end)return settle(e,lengthOf(e));
    if(end.nodeName==="BR")return[e,own.length-1];
    return settle(end,lengthOf(end));
  }
  const between=(b,a,ao,z,zo)=>{const r=document.createRange();r.setStart(a,ao);r.setEnd(z,zo);const f=r.cloneContents();return!!shown(f.textContent)||!!f.querySelector?.("br,img")};
  const atStart=(b,n,o)=>!between(b,b,0,n,o);
  function atEnd(b,n,o){
    const own=ownNodes(b),end=own[own.length-1];
    if(!end)return true;
    const r=document.createRange();
    r.setStart(n,o);
    if(end.nodeName==="BR")r.setEndBefore(end);else r.setEndAfter(end);
    if(r.collapsed)return true;
    const f=r.cloneContents();
    return!shown(f.textContent)&&!f.querySelector("br,img");
  }

  /* ── 每一次改動 ───────────────────────────────────────────── */
  const pathOf=(n,o)=>{const p=[o];while(n&&n!==root){p.unshift([...n.parentNode.childNodes].indexOf(n));n=n.parentNode}return p};
  const nodeAt=p=>{let n=root;for(const i of p.slice(0,-1)){if(!n.childNodes[i])break;n=n.childNodes[i]}return[n,Math.min(p[p.length-1],lengthOf(n))]};
  function snap(){
    const r=range();
    return{html:root.innerHTML.replace(/ data-picked=""/g,""),at:[pathOf(r.startContainer,r.startOffset),pathOf(r.endContainer,r.endOffset)]};
  }
  function step(kind){                          // 記一步。連續打字 1 秒內的算同一步，最長 4 秒
    const s=snap(),now=Date.now(),top=past[past.length-1];
    if(top&&top.html===s.html){top.at=s.at;return}
    const same=kind==="type"&&lastKind==="type"&&now-lastAt<1000&&now-burstAt<4000;
    if(same&&past.length>1)past[past.length-1]=s;else{past.push(s);burstAt=now}
    if(past.length>MAX_STEPS)past.shift();
    future=[];lastKind=kind;lastAt=now;
    onStep();
  }
  // 改內容：改完整理一次，游標（選到的字）留在原本的字上，記一步。goal＝指定改完游標放哪裡
  function edit(fn,kind="cmd"){
    if([...root.childNodes].some(isInline))fixBox(root); // 沒有包在段落裡的字（瀏覽器外掛、輸入工具塞進來的）：先包好
    const r=range(),[a,ao]=[r.startContainer,r.startOffset],[b,bo]=[r.endContainer,r.endOffset],home=blockAt(settle(a,ao)[0]);
    moved=new Map();goal=null;
    fn({a,ao,b,bo,r});
    tidy();
    const real=(n,o)=>{while(moved.has(n))n=moved.get(n);return root.contains(n)?[n,o]:null};
    const from=goal?real(goal[0],goal[1]):real(a,ao),to=goal?goal.length>2?real(goal[2],goal[3]):from:real(b,bo);
    if(picked&&!root.contains(picked))picked=null;
    if(!picked){from&&to?select(...from,...to):select(...spotEnd(real(home,0)?.[0]||root.lastElementChild));reveal()} // 原本的字被整理掉了：留在同一段
    step(kind);onChange();
  }
  function reveal(){                            // 游標跑到看不見的地方：捲過去（編輯框、外面的視窗都要）
    const r=range(),[n]=settle(r.endContainer,r.endOffset);
    let at=r.collapsed&&r.getClientRects()[0]||(n.nodeType===1?n:n.parentElement).getBoundingClientRect();
    for(let e=root;e;e=e.parentElement){
      if(e.scrollHeight<=e.clientHeight+1||!/auto|scroll/.test(getComputedStyle(e).overflowY))continue;
      const box=e.getBoundingClientRect(),pad=e===root?12:70,by=at.top<box.top+pad?at.top-box.top-pad:at.bottom>box.bottom-12?at.bottom-box.bottom+12:0;
      if(!by)continue;
      const was=e.scrollTop;
      e.scrollTop+=by;
      at={top:at.top-e.scrollTop+was,bottom:at.bottom-e.scrollTop+was};
    }
  }
  const go=(...spot)=>{goal=spot};
  function typed(){                             // 瀏覽器自己打進去、刪掉的：只有跑掉的才整理
    const r=range(),spots=[[r.startContainer,r.startOffset],[r.endContainer,r.endOffset]],before=root.innerHTML;
    moved=new Map();
    tidy();
    if(root.innerHTML!==before){
      const [from,to]=spots.map(([n,o])=>{while(moved.has(n))n=moved.get(n);return root.contains(n)&&n!==root?[n,o]:spotEnd(root.lastElementChild)});
      select(...from,...to);
    }
    step("type");onChange();
  }
  function restore(s){
    unpick();
    root.innerHTML=s.html;
    fixBox(root);
    const [a,b]=s.at.map(nodeAt);
    select(...a,...b);
    lastKind="";
    onStep();onChange();
  }
  function undo(){if(past.length<2)return;future.push(past.pop());restore(past[past.length-1])}
  function redo(){if(!future.length)return;const s=future.pop();past.push(s);restore(s)}

  /* ── 文字樣式 ─────────────────────────────────────────────── */
  // 把 top 在 node 的前面、後面切開：切完 top 只剩包著 node 的那一段
  function isolate(node,top){
    for(const side of ["before","after"]){
      let n=node,shell=null;
      while(n!==top){
        const p=n.parentNode,c=p.cloneNode(false);
        if(side==="before"){while(p.firstChild!==n)c.append(p.firstChild);if(shell)c.append(shell)}
        else{if(shell)c.append(shell);while(n.nextSibling)c.append(n.nextSibling)}
        shell=c.hasChildNodes()?c:null;
        n=p;
      }
      if(shell)top[side](shell);
    }
  }
  const allTexts=n=>{const w=document.createTreeWalker(n,NodeFilter.SHOW_TEXT),out=[];while(w.nextNode())out.push(w.currentNode);return out};
  // 選到的每一段文字；頭尾只選到一半的先切開
  function textsIn({a,ao,b,bo}){
    [a,ao]=settle(a,ao);[b,bo]=settle(b,bo);
    if(b.nodeType===3&&bo>0&&bo<b.length)b.splitText(bo);
    if(a.nodeType===3&&ao>0&&ao<a.length){const rest=a.splitText(ao);if(a===b){b=rest;bo=rest.length}a=rest;ao=0}
    const r=document.createRange();
    r.setStart(a,ao);r.setEnd(b,Math.min(bo,lengthOf(b)));
    return allTexts(root).filter(t=>t.length&&blockAt(t)&&!t.parentElement.closest(ATOM)&&r.comparePoint(t,0)>=0&&r.comparePoint(t,t.length)<=0);
  }
  const has=(e,m)=>m.tag?e.localName===m.tag:!!e.style?.[m.css];
  function owner(t,m){for(let e=t.parentElement;e&&e!==root&&isInline(e);e=e.parentElement)if(has(e,m))return e;return null}
  function strip(t,m){                          // 把這一段文字身上的這種樣式拿掉
    for(let e;(e=owner(t,m));){
      isolate(t,e);
      if(m.css){e.style[m.css]="";if(e.getAttribute("style"))continue}
      unwrap(e);
    }
  }
  function wrap(t,m,value){
    const p=t.parentElement;
    if(m.css&&p.localName==="span"&&p.childNodes.length===1){p.style[m.css]=value;return}
    const w=make(m.tag||"span");
    if(m.css)w.style[m.css]=value;
    t.replaceWith(w);
    w.append(t);
  }
  function weld(box){                           // 相鄰、一模一樣的樣式併成一個，空的拿掉
    for(let n=box.firstChild;n;){
      const next=n.nextSibling;
      if(n.nodeType===3&&!n.data)n.remove();
      else if(n.nodeType===1&&isInline(n)&&n.nodeName!=="BR"&&n.nodeName!=="IMG"){
        const prev=n.previousSibling;
        if(!n.textContent&&!n.querySelector("br,img"))n.remove();
        else if(prev?.nodeType===1&&prev.nodeName===n.nodeName&&prev.cloneNode(false).isEqualNode(n.cloneNode(false))){prev.append(...n.childNodes);n.remove();weld(prev)}
        else weld(n);
      }
      n=next;
    }
  }
  // 沒選字：放一個看不見的字，接下來打的字就有這個樣式
  function here({a,ao}){
    const [n,o]=settle(a,ao),z=document.createTextNode(ZW);
    if(n.nodeType===3){if(o>0&&o<n.length)n.splitText(o);o>0?n.after(z):n.before(z)}else n.insertBefore(z,n.childNodes[o]||null);
    let next=z.nextSibling;
    while(next?.nodeType===3&&!next.data)next=next.nextSibling;
    if(next?.nodeName==="BR"&&z.parentNode.matches(TEXT)&&ownNodes(z.parentNode).filter(k=>k.nodeType!==3||k.data).pop()===next)next.remove(); // 空行撐高度的 <br>：有字了就不用
    return[z];
  }
  function onTexts(at,fn){
    const caret=at.a===at.b&&at.ao===at.bo,texts=caret?here(at):textsIn(at);
    if(!texts.length)return;
    fn(texts);
    new Set(texts.map(blockAt)).forEach(b=>b&&weld(b));
    const end=texts[texts.length-1];
    caret?go(end,end.length):go(texts[0],0,end,end.length);
  }
  // value：顏色、字級的值（"" ＝拿掉）；粗體、底線、刪除線不用給，已經有就拿掉
  function paint(name,value){
    const m=MARKS[name];
    edit(at=>onTexts(at,texts=>{
      const on=m.tag?!texts.every(t=>owner(t,m)):value;
      for(const t of texts){
        strip(t,m);
        if(on&&!(name==="bold"&&t.parentElement.closest("h3,h4,summary,th")))wrap(t,m,value); // 標題本來就是粗的
      }
    }));
  }
  function clear(){                             // 清除格式：樣式、標題、對齊都變回一般文字；清單、連結、表格留著
    onBlocks((list,at)=>{
      const caret=at.a===at.b&&at.ao===at.bo;
      (caret?list.flatMap(b=>ownNodes(b).flatMap(n=>n.nodeType===3?[n]:allTexts(n))):textsIn(at)).forEach(t=>Object.values(MARKS).forEach(m=>strip(t,m)));
      for(const b of list){
        b.removeAttribute("style");
        if(!b.matches("li,td,th,summary,p:not([class])"))swap(b,"p","");
        weld(b);
      }
    });
  }
  function link(href,text=""){                  // href 空的＝拿掉連結
    edit(at=>{
      const a=linkAt();
      if(a){if(href)a.setAttribute("href",href);else unwrap(a);return}
      if(!href)return;
      if(at.a===at.b&&at.ao===at.bo){
        const t=document.createTextNode(text||href),[z]=here(at);
        z.replaceWith(make("a",{},t));
        t.parentElement.setAttribute("href",href);
        go(t,t.length);
        return;
      }
      onTexts(at,texts=>{
        texts.forEach(t=>{for(let e;(e=t.parentElement.closest("a"))&&root.contains(e);){isolate(t,e);unwrap(e)}});
        // 選到的字連同外面的粗體、顏色一起包進同一個連結
        const all=new Set(texts);
        let open=null;
        for(const t of texts){
          let n=t;
          while(isInline(n.parentNode)&&allTexts(n.parentNode).every(x=>all.has(x)))n=n.parentNode;
          if(open?.contains(n))continue;
          if(open&&open.nextSibling===n){open.append(n);continue}
          open=make("a");
          open.setAttribute("href",href);
          n.replaceWith(open);
          open.append(n);
        }
      });
    });
  }
  function linkAt(r=range()){
    const find=n=>{const a=(n.nodeType===1?n:n.parentElement)?.closest("a:not(.rt-video)");return a&&root.contains(a)?a:null};
    const a=find(settle(r.startContainer,r.startOffset)[0]);
    return a&&find(settle(r.endContainer,r.endOffset)[0])===a?a:null;
  }

  /* ── 段落、清單 ───────────────────────────────────────────── */
  // 一段裡用換行隔開的好幾行：只把選到的那幾行切成自己一段（改標題、清單時，不會整段一起變）
  function splitLines(b,[n,o],[m,p]){
    if(!b?.matches("p,h3,h4,h5,h6,blockquote"))return;
    const where=(br,node,off)=>{const r=document.createRange();r.setStart(node,off);r.collapse(true);return r.comparePoint(br.parentNode,[...br.parentNode.childNodes].indexOf(br))}; // -1＝br 在前面
    const brs=[...b.querySelectorAll("br")],inB=x=>b.contains(x);
    const lines=brs.filter(br=>{const r=document.createRange();r.setStartAfter(br);r.setEndAfter(b.lastChild);const f=r.cloneContents();return f.textContent||f.querySelector("br,img")}); // 最後撐高度的那個不算
    const before=inB(n)?lines.filter(br=>where(br,n,o)<0):[],after=inB(m)?lines.filter(br=>where(br,m,p)>=0):[];
    const middle=lines.filter(br=>!before.includes(br)&&!after.includes(br));
    for(const br of [before[before.length-1],...middle,after[0]].filter(Boolean).reverse()){
      const r=document.createRange(),next=b.cloneNode(false);
      r.setStartAfter(br);r.setEndAfter(b.lastChild);
      next.append(r.extractContents());
      br.remove();
      b.after(next);
      weld(b);weld(next);fill(b);fill(next);
    }
  }
  function blocksFrom(at){
    const ends=inText(at),all=blocks();
    if(!ends)return[];
    const [[n],[m,p]]=ends;
    const i=all.indexOf(blockAt(n)),last=blockAt(m);
    let j=all.indexOf(last);
    if(i<0)return[];
    if(j>i&&atStart(last,m,p))j--;              // 點三下選整行時，瀏覽器會選到下一行的最前面：那行不算
    return all.slice(i,Math.max(i,j)+1);
  }
  function onBlocks(fn){
    edit(at=>{
      const ends=inText(at);
      if(!ends)return;
      const [s,e]=ends,first=blockAt(s[0]),end=blockAt(e[0]);
      if(end!==first)splitLines(end,e,e);
      splitLines(first,s,end===first?e:s);
      fn(blocksFrom(at),at);
    });
  }
  const canStyle=b=>!b.matches("td,th,summary");
  function setKind(kind){
    const [tag,cls]=KINDS[kind];
    onBlocks(list=>list.filter(canStyle).forEach(b=>{b=swap(unlist(b),tag,cls);if(/^h/.test(tag))allTexts(b).forEach(t=>strip(t,MARKS.bold))}));
  }
  function align(v){onBlocks(list=>list.forEach(b=>{b.style.textAlign=v==="left"?"":v;if(!b.getAttribute("style"))b.removeAttribute("style")}))}
  function outdent(li){                         // 往外一層；已經是最外層就離開清單，變成一般段落
    const list=li.parentNode,up=list.parentNode,rest=[];
    for(let n=li.nextElementSibling;n;n=n.nextElementSibling)rest.push(n); // 後面的項目跟著縮在它下面，順序才不會亂
    if(up.localName==="li"){
      if(rest.length){let sub=subLists(li).pop();if(!sub){sub=list.cloneNode(false);li.append(sub)}sub.append(...rest)}
      up.after(li);
      if(!list.children.length)list.remove();
      return li;
    }
    const p=make("p"),subs=subLists(li),after=list.cloneNode(false);
    p.append(...ownNodes(li));
    p.style.textAlign=li.style.textAlign;
    if(!p.getAttribute("style"))p.removeAttribute("style");
    after.append(...rest);
    list.after(p,...subs,...(rest.length?[after]:[]));
    li.remove();
    moved.set(li,p);
    if(!list.children.length)list.remove();
    fill(p);
    return p;
  }
  function unlist(b){while(b.localName==="li")b=outdent(b);return b}
  function indent(li){
    const prev=li.previousElementSibling;
    if(!prev)return;
    let sub=subLists(prev).pop();
    if(!sub){sub=li.parentNode.cloneNode(false);prev.append(sub)}
    sub.append(li);
  }
  function toggleList(kind){
    onBlocks(list=>{
      list=list.filter(canStyle);
      if(list.length>1)list=list.filter(b=>!isBlank(b)||(b.remove(),false));
      if(list.every(b=>b.localName==="li"&&listKind(b.parentNode)===kind)){list.forEach(unlist);return}
      for(const b of list){
        if(b.localName==="li"){if(listKind(b.parentNode)!==kind)swap(b.parentNode,...LISTS[kind]);continue}
        const li=swap(b,"li",""),prev=li.previousElementSibling;
        if(prev?.matches(LIST)&&listKind(prev)===kind)prev.append(li);
        else{const l=make(LISTS[kind][0],LISTS[kind][1]?{className:LISTS[kind][1]}:{});li.replaceWith(l);l.append(li)}
      }
    });
  }
  const shift=out=>onBlocks(list=>{for(const b of list)if(b.localName==="li"&&root.contains(b)){if(out)outdent(b);else indent(b)}});

  /* ── 換行、刪除 ───────────────────────────────────────────── */
  function splitAt(b,n,o){                      // 從游標切成兩段，回傳後面那段
    const own=ownNodes(b),r=document.createRange(),next=b.cloneNode(false);
    r.setStart(n,o);
    r.setEndAfter(b.lastChild||b);
    if(own.length)next.append(r.extractContents());
    b.after(next);
    if(/^H/.test(next.nodeName)&&!shown(next.textContent)){const p=blankP();next.replaceWith(p);weld(b);fill(b);return p} // 標題後面按 Enter：下一行是一般文字
    weld(b);weld(next);fill(b);fill(next);
    return next;
  }
  function newline(n,o,b){                      // 段落裡換一行
    const r=document.createRange(),br=make("br");
    r.setStart(n,o);r.insertNode(br);
    if(atEnd(b,br.parentNode,[...br.parentNode.childNodes].indexOf(br)+1)&&!(br.nextSibling?.nodeName==="BR"))br.after(make("br"));
    go(br.parentNode,[...br.parentNode.childNodes].indexOf(br)+1);
  }
  function enter(){
    if(picked){const p=blankP(),t=picked;unpick();edit(()=>{t.after(p);go(p,0)});return}
    if(!range().collapsed)wipe();
    edit(({a,ao})=>{
      const [n,o]=settle(a,ao),b=blockAt(n);
      if(!b)return;
      if(b.matches("td,th")){
        const table=b.closest("table");
        if(b===table.rows[0].cells[0]&&atStart(b,n,o)&&!table.previousElementSibling){const p=blankP();table.before(p);return go(p,0)} // 表格就在最上面：第一格最前面按 Enter，上面多一行
        return newline(n,o,b);
      }
      if(b.localName==="summary"){               // 折疊段落的標題：跳到內容
        if(!b.nextElementSibling)b.after(blankP());
        return go(...spotStart(b.nextElementSibling));
      }
      const box=b.parentNode;
      if(isBlank(b)&&b.localName==="li"){go(outdent(b),0);return}
      if(isBlank(b)&&box!==root&&box.matches("div")&&!b.nextElementSibling&&b.previousElementSibling){ // 框裡最後的空行再按一次：離開這個框
        box.after(b);
        return go(b,0);
      }
      if(b.localName==="blockquote"&&atEnd(b,n,o)){const p=blankP();b.after(p);return go(p,0)}
      go(...spotStart(splitAt(b,n,o)));
    },"type");
  }
  function prune(e){while(e&&e!==root&&!e.children.length&&!shown(e.textContent)){const up=e.parentNode;e.remove();e=up}}
  function joinInto(a,b){                       // b 接到 a 後面，游標停在接起來的地方
    const own=ownNodes(a);
    if(own[own.length-1]?.nodeName==="BR")own[own.length-1].remove();
    const mark=isBlank(a)&&!ownNodes(a).length?null:spotEnd(a),subs=subLists(a)[0]||null,lists=subLists(b),home=b.parentNode;
    const kids=ownNodes(b);
    kids.forEach(k=>a.insertBefore(k,subs));
    if(lists.length)a.localName==="li"?a.append(...lists):(a.matches(TEXT)?a:a).after(...lists);
    b.remove();prune(home);
    mark?go(...mark):go(a,0);
    fill(a);
  }
  function wipe(){                              // 刪掉選起來的（可能跨好幾段）
    edit(at=>{
      const [n,o]=settle(at.a,at.ao),[m,p]=settle(at.b,at.bo),a=blockAt(n),b=blockAt(m),r=document.createRange();
      r.setStart(n,o);r.setEnd(m,p);
      if(coversAll(r)){const p=blankP();root.replaceChildren(p);return go(p,0)}
      if(a&&b&&a!==b&&(a.matches("td,th,summary")||b.matches("td,th,summary"))){ // 選到表格裡面：只清空文字，格子留著
        textsIn(at).forEach(t=>t.remove());
        blocks().forEach(x=>{weld(x);fill(x)});
        return go(a,0);
      }
      r.deleteContents();
      if(a&&b&&a!==b&&root.contains(b)&&root.contains(a)){joinInto(a,b);return}
      if(a&&root.contains(a)){weld(a);fill(a);return root.contains(n)?go(n,o):go(...spotEnd(a))}
      if(b&&root.contains(b)){weld(b);fill(b);return go(...spotStart(b))}
      const p2=blankP(),box=r.startContainer;    // 選的全是照片、表格：留一行空的
      if(box===root||box.matches?.(FRAME))r.insertNode(p2);else root.append(p2);
      go(p2,0);
    });
  }
  const oneBlock=r=>{const b=blockAt(settle(r.startContainer,r.startOffset)[0]);return !!b&&b===blockAt(settle(r.endContainer,r.endOffset)[0])}; // 選取的頭尾在同一段：瀏覽器自己會處理
  const lastText=e=>e.matches(TEXT)&&e.localName!=="li"?e:[...e.querySelectorAll(TEXT)].pop()||e;
  // 游標在一段的最前面按 Backspace。回傳 true＝這裡處理好了；false＝讓瀏覽器照平常刪一個字
  function backspace(){
    if(picked){removeBlock(picked);return true}
    const r=range();
    if(!r.collapsed){if(oneBlock(r))return false;wipe();return true}
    const [n,o]=settle(r.startContainer,r.startOffset),b=blockAt(n);
    if(!b||!atStart(b,n,o))return false;
    if(b.matches("td,th,summary"))return true;                              // 格子、折疊標題的最前面：不動，才不會把表格弄壞
    if(b.localName==="li"){edit(()=>outdent(b));return true}
    const prev=b.previousElementSibling,box=b.parentNode;
    if(!prev){
      if(box!==root&&box.matches(".rt-tip")){edit(()=>unwrap(box));return true} // 提醒框的最前面：拿掉框，字留著
      if(!b.matches("p:not([class])"))edit(()=>swap(b,"p",""));
      return true;
    }
    if(prev.localName==="summary"){select(...spotEnd(prev));return true}
    if(prev.matches(`${ATOM},table,div`)){                                   // 前面是照片、表格：先選起來，再按一次才刪
      if(isBlank(b)&&b.nextElementSibling)edit(()=>b.remove());
      pick(prev);
      return true;
    }
    edit(()=>{
      const t=lastText(prev);
      if(isBlank(t)&&t===prev){prev.remove();go(...spotStart(b))}
      else joinInto(t,b);
    },"type");
    return true;
  }
  function forward(){                           // Delete：往後刪
    if(picked){removeBlock(picked);return true}
    const r=range();
    if(!r.collapsed)return backspace();
    const [n,o]=settle(r.startContainer,r.startOffset),b=blockAt(n);
    if(!b||!atEnd(b,n,o))return false;
    if(b.matches("td,th,summary"))return true;
    let e=subLists(b)[0]||b;
    while(e!==subLists(b)[0]&&e!==root&&!e.nextElementSibling)e=e.parentNode;
    const next=e===root?null:e===b||!subLists(b).includes(e)?e.nextElementSibling:e;
    if(!next)return true;
    if(next.matches(`${ATOM},table,div`)){pick(next);return true}
    const t=next.matches(TEXT)?next:next.querySelector(TEXT);
    edit(()=>{if(isBlank(b)&&b.localName!=="li"){b.remove();go(...spotStart(t))}else joinInto(b,t)},"type");
    return true;
  }

  /* ── 整塊的東西 ───────────────────────────────────────────── */
  function pick(e,{keys=true}={}){              // keys：要不要讓編輯框拿到鍵盤（手機點照片不用，鍵盤跳出來會擋住）
    unpick();
    picked=e;
    e.dataset.picked="";
    const r=document.createRange(),s=getSelection();
    r.selectNode(e);
    last=r;
    if(!keys)document.activeElement?.blur();else if(document.activeElement!==root)root.focus({preventScroll:true});
    s.removeAllRanges();
    if(keys)s.addRange(r.cloneRange());         // 選取範圍剛好包住它：不放的話，Chrome 會自己把游標放到最前面
    onChange();
  }
  function unpick(){if(!picked)return;delete picked.dataset.picked;picked=null}
  // 游標所在、直接放在編輯框（或提醒框、折疊段落）裡的那一塊
  function hostOf(n,box=root){let e=n.nodeType===1?n:n.parentElement;while(e&&e!==box&&!(e.parentNode===root||e.parentNode?.matches?.(FRAME)))e=e.parentNode;return e===box?null:e}
  // 放一塊進去：游標那行是空的就用那個位置，在字中間就從那裡切開
  function place(...nodes){
    if(!picked&&!range().collapsed)wipe();
    edit(({a,ao})=>{
      let spot=picked;
      unpick();
      if(!spot){
        const [n,o]=settle(a,ao),b=blockAt(n);
        spot=b?hostOf(b):root.lastElementChild;
        if(b&&b===spot&&b.localName!=="summary"){
          if(isBlank(b)){b.before(make("i"));spot=b.previousElementSibling;if(b.nextElementSibling)b.remove()}
          else if(atStart(b,n,o)){b.before(make("i"));spot=b.previousElementSibling}
          else if(!atEnd(b,n,o))splitAt(b,n,o);
        }
      }
      spot.after(...nodes);
      if(spot.localName==="i")spot.remove();
      const end=nodes[nodes.length-1],text=nodes.map(x=>x.matches(TEXT)?x:x.querySelector(TEXT)).find(Boolean);
      if(!end.nextElementSibling)end.after(blankP());
      text?go(...spotEnd(text)):go(...spotStart(end.nextElementSibling));
    });
  }
  function insertHtml(value){                   // 貼上、範本：一段的接在游標那行，好幾段的放在中間
    if(!picked&&!range().collapsed)wipe();
    const box=parse(value),last1=box.lastElementChild;
    if(last1&&box.children.length>1&&last1.localName==="p"&&isBlank(last1))last1.remove(); // parse 為了放游標加的空行
    const kids=[...box.children],plain=k=>k?.matches("p:not([class]):not([style])");
    if(!kids.length)return;
    if(picked){const t=picked;unpick();edit(()=>{t.after(...kids);go(...spotEnd(lastText(kids[kids.length-1])))});return}
    edit(({a,ao})=>{
      const [n,o]=settle(a,ao),b=blockAt(n);
      if(!b){root.append(...kids);return}
      const inline=list=>{                      // 一行的字：直接接在游標後面
        const [z]=here({a:n,ao:o}),end=list[list.length-1];
        z.replaceWith(...list);
        weld(b);
        if(root.contains(end))go(end.nodeType===3||end.childNodes.length?end:end.parentNode,end.nodeType===3||end.childNodes.length?lengthOf(end):[...end.parentNode.childNodes].indexOf(end)+1);
      };
      if(b.matches("td,th,summary")){flat(box);inline([...box.childNodes]);return}
      if(kids.length===1&&plain(kids[0]))return inline([...kids[0].childNodes]);
      if(b.localName==="li"){
        if(kids.every(k=>k.matches(LIST))){     // 清單貼進清單：接在這一項後面
          const items=kids.flatMap(k=>[...k.children]);
          b.after(...items);
          if(isBlank(b))b.remove();
          return go(...spotEnd(items[items.length-1]));
        }
        hostOf(b).after(...kids);
        return go(...spotEnd(lastText(kids[kids.length-1])));
      }
      const blank=isBlank(b),tail=blank?null:splitAt(b,n,o);
      if(!blank&&plain(kids[0])&&!isBlank(b)){const k=kids.shift(),t=[...k.childNodes];b.append(...t);weld(b);if(!kids.length)return go(...spotEnd(b))}
      b.after(...kids);
      const end=lastText(kids[kids.length-1]),spot=end.matches(TEXT)?spotEnd(end):null;
      if(blank||isBlank(b))b.remove();
      if(tail&&isBlank(tail))tail.remove();
      else if(tail&&spot&&plain(end)){joinInto(end,tail);return}
      if(spot)go(...spot);else{const p=blankP();end.after(p);go(p,0)}
    });
  }
  // 按鍵盤。選到照片、或選起來的範圍頭尾是照片時，瀏覽器自己不會動（連 beforeinput 都不會來），在這裡處理。回傳 true＝處理好了
  function key(e){
    const k=e.key,back=k==="Backspace",del=k==="Delete";
    if(e.ctrlKey||e.metaKey||e.altKey)return false;
    if(picked)return pickedKey(e);
    const r=range();
    if(r.collapsed||oneBlock(r))return back?backspace():del&&forward();
    if(back||del){wipe();return true}
    if(k==="Enter"){enter();return true}
    if(k.length===1||k==="Process")wipe();        // 選了好幾段再打字（Process＝注音這類輸入法）：先刪掉，字讓瀏覽器打
    return false;
  }
  function pickedKey(e){
    const t=picked,k=e.key;
    if(k==="Backspace"||k==="Delete"){removeBlock(t);return true}
    if(k==="Enter"){if(e.shiftKey)lineBefore(t);else enter();return true}
    if(/^Arrow/.test(k)){
      const up=/Up|Left/.test(k),to=up?t.previousElementSibling:t.nextElementSibling;
      if(!to){if(up)lineBefore(t);return true}  // 最上面就是照片：往上按，多一行可以寫字
      if(to.matches(ATOM)){pick(to);return true}
      unpick();
      select(...(up?spotEnd(lastText(to)):spotStart(to)));
      onChange();
      return true;
    }
    if(k.length===1||k==="Process"){const p=blankP();unpick();edit(()=>{t.after(p);go(p,0)})} // 直接打字：寫在它後面
    return false;
  }
  function lineAfter(){const t=picked;unpick();select(...spotStart(t.nextElementSibling));onChange()} // 取消選取：游標到它後面
  function lineBefore(e){const p=blankP();unpick();edit(()=>{e.before(p);go(p,0)})}
  function removeBlock(e){
    unpick();
    edit(()=>{
      const near=e.nextElementSibling||e.previousElementSibling;
      e.remove();
      if(near&&near.matches(`${ENDS_OK},table,div`))go(...spotStart(near));
    });
  }
  function moveBlock(e,up){
    const to=up?e.previousElementSibling:e.nextElementSibling;
    if(!to||to.localName==="summary"||!up&&!to.nextElementSibling&&isBlank(to))return false;
    edit(()=>up?to.before(e):to.after(e));
    e.scrollIntoView({block:"nearest"});
    return true;
  }
  // 提醒框、折疊段落：選到的那幾段包進去；游標那行是空的就放一個空的。折疊段落的第一段當標題
  function frame(cls){
    const tip=cls!=="rt-fold",box=make("div",{className:cls}),head=make("summary");
    if(!tip)box.append(head);
    if(picked)return place(...[box].map(b=>(b.append(blankP()),b)));
    onBlocks(list=>{
      const hosts=list.map(b=>hostOf(b)).filter(h=>h.localName!=="summary"),first=hosts[0]||hostOf(list[0]).parentNode,all=[first];
      if(hosts.length)for(let n=first,end=hosts[hosts.length-1];n!==end&&(n=n.nextElementSibling);)all.push(n);
      if(!hosts.length){first.after(box)}       // 游標在折疊段落的標題：放在那個折疊段落後面
      else{
        first.before(box);
        const title=!tip&&all[0].matches("p,h3,h4,h5,h6,blockquote")?all.shift():null;
        if(title){head.append(...title.childNodes);title.remove();moved.set(title,head);allTexts(head).forEach(t=>strip(t,MARKS.bold))}
        box.append(...all);
      }
      if(!box.querySelector(":scope>:not(summary)"))box.append(blankP());
      fill(head);
      go(...spotEnd(tip?lastText(box):head));
    });
  }
  const unframe=box=>edit(()=>{const head=box.querySelector(":scope>summary");if(head)swap(head,"h4","");unwrap(box)}); // 拿掉框，字留著

  /* ── 表格 ─────────────────────────────────────────────────── */
  function cellAt(){const [n]=settle(range().startContainer,range().startOffset),c=!picked&&blockAt(n);return c&&c.matches("td,th")?c:null}
  const cell=tag=>make(tag,{},make("br"));
  function tableOp(op){
    const c=cellAt();
    if(!c)return;
    const row=c.parentNode,table=c.closest("table"),x=c.cellIndex,rows=[...table.rows];
    edit(()=>{
      if(op==="rowUp"||op==="rowDown"){
        const next=make("tr",{},...[...row.cells].map((k,i)=>cell(i===0&&headCol(table)?"th":"td")));
        if(op==="rowUp"&&row===rows[0]&&headRow(table)){for(const [i,k] of [...row.cells].entries()){swap(next.cells[i],"th");if(i||!headCol(table))swap(k,"td")}} // 標題列上面再加一列：新的那列變成標題列
        op==="rowUp"?row.before(next):row.after(next);
        go(next.cells[Math.min(x,next.cells.length-1)],0);
      }else if(op==="colLeft"||op==="colRight"){
        for(const r of rows){const k=r.cells[Math.min(x,r.cells.length-1)],n=cell(r===rows[0]&&headRow(table)?"th":"td");op==="colLeft"?k.before(n):k.after(n)}
        go(row.cells[op==="colLeft"?x:x+1],0);
      }else if(op==="delRow"){
        const near=row.nextElementSibling||row.previousElementSibling;
        if(rows.length<2)table.remove();else{row.remove();if(near?.cells)go(...spotEnd(near.cells[Math.min(x,near.cells.length-1)]))}
      }else if(op==="delCol"){
        if(row.cells.length<2)table.remove();
        else{rows.forEach(r=>r.cells[x]?.remove());go(...spotEnd(row.cells[Math.min(x,row.cells.length-1)]))}
      }else if(op==="headRow"){
        const on=!headRow(table);
        [...rows[0].cells].forEach((k,i)=>{if(i||!headCol(table)||rows.length<2)swap(k,on?"th":"td");else if(on)swap(k,"th")});
      }else if(op==="headCol"){
        const on=!headCol(table);
        rows.forEach((r,i)=>{if(i||!headRow(table)||r.cells.length<2)swap(r.cells[0],on?"th":"td")});
      }
    });
  }
  const headRow=t=>{const c=[...t.rows[0].cells];return c.length>1?c.slice(1).every(k=>k.nodeName==="TH"):c[0].nodeName==="TH"};
  const headCol=t=>{const r=[...t.rows];return r.length>1?r.slice(1).every(k=>k.cells[0]?.nodeName==="TH"):r[0].cells[0].nodeName==="TH"};
  function tab(back){                           // Tab：表格裡換下一格（最後一格再按就多一列），清單裡縮排。其他地方回傳 false，照平常跳到下一個欄位
    const c=cellAt();
    if(c){
      const all=[...c.closest("table").querySelectorAll("td,th")],to=all[all.indexOf(c)+(back?-1:1)];
      if(to){const s=spotStart(to),e=spotEnd(to);select(...s,...e);onChange()}
      else if(!back)tableOp("rowDown"),select(cellAt().parentNode.cells[0],0),onChange();
      return true;
    }
    if(blockAt(range().startContainer)?.localName!=="li")return false;
    shift(back);
    return true;
  }

  /* ── 現在游標在哪裡、是什麼樣子（給工具列用）─────────────────── */
  function state(){
    if(picked)return{picked,box:null,undo:past.length>1,redo:future.length>0};
    const r=range(),[n]=settle(r.startContainer,r.startOffset),b=blockAt(n),t=n.nodeType===3?n:n.childNodes[r.startOffset]||n;
    const css=k=>{for(let e=t.nodeType===1?t:t.parentElement;e&&e!==root&&isInline(e);e=e.parentElement)if(e.style?.[k])return e.style[k];return""};
    const on=k=>!!owner(t.nodeType===3?t:{parentElement:t},MARKS[k]);
    const box=b?.closest(FRAME),c=b?.matches("td,th")?b:null;
    return{
      block:b,kind:!b?"p":b.matches("h3,h5")?"h3":b.matches("h4,h6")?"h4":b.className==="rt-small"?"small":b.localName==="blockquote"?"quote":"p",
      canStyle:!!b&&canStyle(b),bold:on("bold"),under:on("under"),strike:on("strike"),color:css("color"),back:css("backgroundColor"),size:css("fontSize"),
      align:b?.style.textAlign||"left",list:b?.localName==="li"?listKind(b.parentNode):"",canIndent:b?.localName==="li"&&!!b.previousElementSibling,
      link:linkAt(r),table:c?.closest("table")||null,headRow:!!c&&headRow(c.closest("table")),headCol:!!c&&headCol(c.closest("table")),
      box:box&&root.contains(box)?box:null,collapsed:r.collapsed,undo:past.length>1,redo:future.length>0
    };
  }
  // 照片傳好了：換成圖床的那張（tag＝新的 <img …>；空的＝沒傳成功，拿掉）。復原紀錄裡的也一起換
  function settleUpload(id,tag){
    const re=new RegExp(`<img[^>]*data-up="${id}"[^>]*>`,"g"),img=root.querySelector(`img[data-up="${id}"]`);
    for(const s of [...past,...future])s.html=s.html.replace(re,tag);
    if(!img)return;
    const f=img.closest("figure");
    if(tag)img.outerHTML=tag;else img.remove();
    if(f&&!f.querySelector("img")){if(picked===f)unpick();f.remove()}
    onStep();onChange();
  }
  function copyHtml(){                          // 複製：用乾淨的 HTML，貼回來才不會跑掉
    const box=make("div");
    if(picked)box.append(picked.cloneNode(true));else box.append(range().cloneContents());
    box.querySelectorAll("[data-picked]").forEach(e=>delete e.dataset.picked);
    allTexts(box).forEach(t=>{t.data=t.data.replace(/\u200b/g,"")});
    return sanitizeRichHtml(box.innerHTML);
  }

  // 瀏覽器要動手之前（beforeinput）：換行、跨段刪除、復原這些自己來。回傳 true＝處理好了
  function before(e){
    const t=e.inputType;
    if(t==="historyUndo"){undo();return true}
    if(t==="historyRedo"){redo();return true}
    if(t==="insertParagraph"){enter();return true}
    if(t==="insertLineBreak"){
      if(!range().collapsed)wipe();
      edit(({a,ao})=>{const [n,o]=settle(a,ao),b=blockAt(n);if(b)newline(n,o,b)},"type");
      return true;
    }
    if(t==="formatBold"){paint("bold");return true}
    if(t==="formatUnderline"){paint("under");return true}
    if(t==="formatStrikeThrough"){paint("strike");return true}
    if(/^format|^insert(?:Ordered|Unordered|Horizontal)|^insertFrom|^deleteByDrag/.test(t))return true; // 斜體這些不支援的；拖放、貼上另外處理
    if(/^delete.*Backward$/.test(t))return backspace();
    if(/^delete.*Forward$/.test(t))return forward();
    if(/^delete/.test(t)&&!range().collapsed){wipe();return true}
    if(t==="insertText"&&!e.isComposing&&!range().collapsed){ // 選了好幾段再打字：先刪掉
      if(!oneBlock(range())){
        wipe();
        edit(at=>{const [z]=here(at);z.data=e.data||"";go(z,z.length)},"type");
        return true;
      }
    }
    return false;
  }
  document.addEventListener("selectionchange",()=>{
    const s=getSelection();
    if(!s.rangeCount||!inside(s.getRangeAt(0)))return;
    const r=s.getRangeAt(0);
    if(picked){
      const same=r.startContainer===picked.parentNode&&r.startContainer.childNodes[r.startOffset]===picked&&r.endContainer===r.startContainer&&r.endOffset===r.startOffset+1;
      if(same||document.activeElement!==root)return;
      unpick();
    }
    last=r.cloneRange();
    onChange();
  });

  return{root,set,html,range,select,selectAll,before,typed,enter,undo,redo,paint,clear,link,linkAt,setKind,align,toggleList,shift,place,insertHtml,frame,pick,unpick,key,lineBefore,lineAfter,parse,removeBlock,moveBlock,unframe,settleUpload,
    tableOp,cellAt,tab,wipe,state,edit,copyHtml,hostOf,spotStart,spotEnd,blockAt,settle,step,isBlank,
    get picked(){return picked},get empty(){return root.children.length<2&&isBlank(root)&&(!root.firstElementChild||root.firstElementChild.localName==="p")}};
}
