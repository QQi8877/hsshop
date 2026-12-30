// 版面（2026-12 老闆選的 1、4、5、6A）：
// 1. 間距統一：選單店名、首頁大標、本月選品、分類磚、左邊分類的字、聯繫我們、頁尾的左邊界都在同一條線（電腦 32px、手機 16px），
//    右邊界也是；分類欄的細線到商品卡片＝商品卡片到畫面右邊；卡片之間 24px（手機 12px）；不會左右捲
// 2. 件數只留需要的：分類、分類磚、篩選、本月選品旁邊都沒有數字；收藏是 0 的時候不顯示，有收藏才出現
// 3. 標籤：說明或顏色已經講到的不重複放，「可客製化」整頁只出現一次；樣子是小圓點加字，沒有底色
// 4. 少框線：搜尋框、按鈕、照片、清單都沒有外框和橫線，標題前面沒有短線，大圖外面沒有圓圈線
// 5. 尺寸、價格、電話真的是用 Inter 畫出來的，中文還是思源黑體
// 6. 商品卡片（商品列表、本月選品）：「品名到尺寸」跟「尺寸到價格」看起來一樣寬，旁邊那件品名兩行、特價、「起」都一樣
// 7. 品名：一行放得下就不換行；放不下的，有括號的從括號換行（括號不拆開），沒有括號的不會剩一個字自己一行。列表、商品頁、同類商品、收藏清單都看
import {launch,setup,seedStore,ORIGIN,ROOT,checker,together} from "./lib.mjs";
import {readFileSync} from "node:fs";
import path from "node:path";
const ok=checker(),b=await launch(),errs=[];
const site=JSON.parse(readFileSync(path.join(ROOT,"data/site.json"),"utf8"));
const active=site.products.filter(p=>p.status==="active");
const open=async(w,h,url,wait=2200)=>{
  const phone=w<=480,ctx=await b.newContext({viewport:{width:w,height:h},isMobile:phone,hasTouch:phone,reducedMotion:"reduce"});await setup(ctx);
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto(ORIGIN+url);await pg.waitForTimeout(wait);return {ctx,pg};
};
// 一個元素的左右邊界；字用文字本身的範圍量（不是外框），圖示用畫出來的線條量
const edges=(pg,list)=>pg.evaluate(list=>Object.fromEntries(list.map(([name,sel,how])=>{
  const all=[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length),el=how==="last"?all.at(-1):all[0];
  if(!el)return [name,null];
  let r=el.getBoundingClientRect();
  if(how==="text"){const g=document.createRange();g.selectNodeContents(el);r=g.getBoundingClientRect()}
  return [name,{l:Math.round(r.left*10)/10,r:Math.round((document.documentElement.clientWidth-r.right)*10)/10}];
})),list);
const same=(o,side,v,tol=1)=>Object.entries(o).filter(([,e])=>!e||Math.abs(e[side]-v)>tol).map(([k,e])=>k+" "+(e?e[side]:"找不到"));

const jobs=[];
/* 1. 左右邊界 */
for(const [w,h] of [[1280,800],[1440,900],[1920,1080],[900,900],[390,844],[360,740]])jobs.push(async()=>{
  const phone=w<=480,side=phone?16:32,gap=phone?12:24,{ctx,pg}=await open(w,h,"/");
  const left=await edges(pg,[["店名",".nav-logo","text"],["首頁大標",".hero-title","text"],["本月選品","#picks h2","text"],["第一件選品","#picksGrid .p-card__media"],["第一塊分類磚","#catTiles .cat-tile"],
    ["左邊分類的字","#catSidebar .cat-side-btn span","text"],["聯繫我們",".contact-heading","text"],["頁尾","footer","text"]]);
  ok(!same(left,"l",side).length,`${w}px: every block starts ${side}px from the left ${same(left,"l",side)}`);
  const right=await edges(pg,[["大圖",".hero-photo"],["看全部","#picks .sec-head a"],["最後一塊分類磚","#catTiles .cat-tile","last"],...(phone?[["第二件選品","#picksGrid .p-card:nth-child(2) .p-card__media"],["選單圖示","#navHamburger path"]]:[["收藏",".favorites-fab"]])]);
  ok(!same(right,"r",side).length,`${w}px: and ends ${side}px from the right ${same(right,"r",side)}`);
  const list=await pg.evaluate(()=>{
    const cards=[...document.querySelectorAll("#productsGrid .product-card")].map(c=>c.getBoundingClientRect()),row=cards.filter(r=>Math.abs(r.top-cards[0].top)<2),c=getComputedStyle(document.getElementById("categories"));
    const picks=[...document.querySelectorAll("#picksGrid .p-card")].map(e=>e.getBoundingClientRect()),tiles=[...document.querySelectorAll("#catTiles .cat-tile")].map(e=>e.getBoundingClientRect());
    return {gap:row[1].left-row[0].right,right:document.documentElement.clientWidth-row.at(-1).right,left:row[0].left,
      rail:document.getElementById("categories").getBoundingClientRect().left+parseFloat(c.paddingLeft)*2+parseFloat(c.gridTemplateColumns)+1,
      pick:picks[1].left-picks[0].right,tile:tiles[1].left-tiles[0].right,over:document.documentElement.scrollWidth-document.documentElement.clientWidth}});
  ok([list.gap,list.pick,list.tile].every(g=>Math.abs(g-gap)<=1)&&Math.abs(list.right-side)<=1&&list.over<=0,`${w}px: ${gap}px between cards, tiles and picks; no sideways scrolling ${JSON.stringify(list)}`);
  if(!phone)ok(Math.abs(list.left-list.rail-list.right)<=1,`${w}px: thin line → cards is as wide as cards → window edge ${JSON.stringify([list.left-list.rail,list.right])}`);
  const nav=await pg.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),a=r(".nav-logo"),s=r(".search-bar"),e=r(".nav-end");return {ok:a.right<=s.left&&s.right<=e.left+1,v:[a.right,s.left,s.right,e.left].map(Math.round)}});
  ok(nav.ok,`${w}px: shop name, search box and menu do not overlap ${nav.v}`);
  await ctx.close();
});
// 商品頁、收藏清單也是同一條線
for(const [w,h] of [[1280,800],[390,844]])jobs.push(async()=>{
  const phone=w<=480,side=phone?16:32,{ctx,pg}=await open(w,h,"/p/"+active.find(p=>(p.badges||[]).includes("custom")&&p.dimensions?.width).id);
  const l=await edges(pg,[["回商品列表",".lb-close","text"],[phone?"商品名稱":"大照片",phone?".lb-product-title":".lb-stage",phone?"text":""]]),r=await edges(pg,[["收藏按鈕","#lbAskBtn"],["右上角的收藏",".lb-bar-fav"]]);
  ok(!same(l,"l",side,2).length&&!same(r,"r",side).length,`${w}px product page: same left and right lines ${[...same(l,"l",side,2),...same(r,"r",side)]}`);
  // 5. 真的是 Inter 畫的數字
  const cdp=await ctx.newCDPSession(pg);await cdp.send("DOM.enable");await cdp.send("CSS.enable");
  const fontsOf=async sel=>{const {root}=await cdp.send("DOM.getDocument"),{nodeId}=await cdp.send("DOM.querySelector",{nodeId:root.nodeId,selector:sel});return nodeId?(await cdp.send("CSS.getPlatformFontsForNode",{nodeId})).fonts.map(f=>f.familyName+(f.isCustomFont?"":"（裝置的）")):["找不到"]};
  const dim=await fontsOf(".lb-dim-line"),name=await fontsOf(".lb-spec-title");
  ok(dim.some(f=>/^Inter/.test(f))&&dim.every(f=>/^(Inter|Noto Sans TC)/.test(f)&&!f.includes("裝置"))&&name.some(f=>/^Noto Sans TC/.test(f)),`${w}px: sizes are drawn with Inter, Chinese with 思源黑體 ${JSON.stringify([dim,name])}`);
  // 3. 標籤：「可客製化」只出現一次，小圓點加字、沒有底色
  const tag=await pg.evaluate(()=>{const t=document.querySelector(".lb-badges .tag-badge"),c=getComputedStyle(t),d=getComputedStyle(t,"::before");return {n:document.getElementById("lbInfo").textContent.split("可客製化").length-1,bg:c.backgroundColor,shadow:c.boxShadow,border:c.borderTopWidth,dot:[d.width,d.borderRadius,d.backgroundColor]}});
  ok(tag.n===1&&tag.bg==="rgba(0, 0, 0, 0)"&&tag.shadow==="none"&&tag.border==="0px"&&tag.dot[0]==="7px"&&tag.dot[2]!=="rgba(0, 0, 0, 0)",`${w}px: 可客製化 appears once, as a dot and a word ${JSON.stringify(tag)}`);
  // 4. 大照片沒有外框；底色跟商品卡片一樣有一層暖灰
  const st=await pg.evaluate(()=>{const s=document.querySelector(".lb-stage"),c=getComputedStyle(s),o=getComputedStyle(s,"::before");return {b:c.borderTopWidth+c.borderBottomWidth,sh:c.boxShadow,tone:o.mixBlendMode,arrow:getComputedStyle(document.querySelector(".lb-arrow")).borderTopWidth}});
  ok(st.b==="0px0px"&&st.sh==="none"&&st.tone==="multiply"&&st.arrow==="0px",`${w}px: big photo has no outline and the same warm grey as the cards ${JSON.stringify(st)}`);
  // 2. 收藏 0 的時候沒有數字；收藏以後才有
  const count=()=>pg.evaluate(()=>["#lbBarFavCount","#favoritesCount"].map(s=>{const e=document.querySelector(s);return e.textContent+(getComputedStyle(e).display==="none"?"（藏）":"")}).join());
  const zero=await count();await pg.click("#lbAskBtn");await pg.waitForTimeout(400);const one=await count();
  await pg.click("#lbAskBtn");await pg.waitForTimeout(300);const again=await count();
  ok(zero==="（藏）,（藏）"&&one==="1,1"&&again===zero,`${w}px: the heart count only shows when something is saved ${JSON.stringify([zero,one,again])}`);
  await pg.click("#lbAskBtn");await pg.click(".lb-bar-fav");await pg.waitForTimeout(600);
  const fav=await pg.evaluate(()=>{const p=document.querySelector(".favorites-panel").getBoundingClientRect(),x=s=>{const e=document.querySelector(s),r=e.getBoundingClientRect(),c=getComputedStyle(e);return {l:Math.round(r.left-p.left),r:Math.round(p.right-r.right),line:c.borderBottomWidth,top:c.borderTopWidth}};return {title:x(".favorites-title"),item:x(".favorite-item"),btn:x(".favorites-inquire-btn"),foot:x(".favorites-footer"),head:x(".favorites-head"),note:x(".favorite-item-note")}});
  ok([fav.title.l,fav.item.l,fav.btn.l,fav.item.r,fav.btn.r].every(v=>v===side)&&[fav.item,fav.head,fav.foot,fav.note].every(v=>v.line==="0px"&&v.top==="0px"),`${w}px: the list uses the same margins, no dividing lines ${JSON.stringify(fav)}`);
  await ctx.close();
});
/* 2.＋4. 件數、框線 */
for(const [w,h] of [[1280,800],[390,844]])jobs.push(async()=>{
  const {ctx,pg}=await open(w,h,"/"),n=w+"px";
  const txt=await pg.evaluate(()=>{const t=s=>[...document.querySelectorAll(s)].map(e=>e.textContent.trim()).join("|");return {rail:t("#catSidebar .cat-side-btn, #catSidebar .cat-sub-btn"),tiles:t("#catTiles .cat-tile"),more:t("#picks .sec-head a"),heads:t(".products-section-head"),chips:t(".filter-chip"),fav:t("#favoritesCount")}});
  ok(!/\d|件/.test(Object.values(txt).join("")),`${n}: no counts next to categories, filters or picks ${JSON.stringify(txt)}`);
  ok(/看全部/.test(txt.more)&&txt.tiles.split("|").length>=3,`${n}: the link next to 本月選品 says 看全部 (${txt.more})`);
  await pg.evaluate(()=>{const b=document.createElement("b");b.id="lineProbe";document.body.append(b);scrollTo(0,900)});await pg.waitForTimeout(500);
  const line=await pg.evaluate(()=>{const bad=[],clear=c=>c==="transparent"||/, 0\)$/.test(c);
    const no=(sel,pseudo)=>{const e=document.querySelector(sel);if(!e){bad.push(sel+" 找不到");return}
      const c=getComputedStyle(e,pseudo);if(pseudo&&(c.content==="none"||c.content==="normal"))return;if(pseudo){bad.push(sel+pseudo);return}
      for(const s of ["Top","Right","Bottom","Left"])if(parseFloat(c["border"+s+"Width"])&&!clear(c["border"+s+"Color"]))bad.push(sel+" 有框線");
      if(c.boxShadow!=="none")bad.push(sel+" 有影子");if(c.outlineStyle!=="none")bad.push(sel+" 有外框")};
    for(const s of ["nav",".search-bar",".favorites-fab",".favorite-btn",".p-card__fav",".product-img-wrap",".p-card__media",".hero-photo",".cat-tile",".contact-list",".contact-row",".contact-row a",".contact-btn:not(.contact-btn--primary)",".buyinfo-inner","#categories",".cat-toolbar"])no(s);
    for(const s of [".sec-head h2",".listing-title"])no(s,"::before");for(const s of ["::before","::after"])no(".hero-photo",s);
    const h=getComputedStyle(document.querySelector(".favorite-btn")).backgroundColor;if(!clear(h))bad.push("愛心有底色 "+h);
    return bad});
  ok(!line.length,`${n}: no outlines, dividing lines or decorations left ${line}`);
  // 老闆選的還在：左邊木色欄和商品中間那條細線（電腦）、手機小分類那條細線
  if(w>760)ok(await pg.evaluate(()=>/linear-gradient/.test(getComputedStyle(document.getElementById("categories")).backgroundImage)),n+": the wood column with its thin line stays");
  else{await pg.locator('#catSidebar .cat-side-btn[data-main="cat-chair"]').click();await pg.waitForTimeout(900);
    const s=await pg.evaluate(()=>{const e=getComputedStyle(document.querySelector(".cat-sub-btn")),h=document.querySelector(".favorite-btn").getBoundingClientRect();return {line:e.borderLeftWidth,heart:Math.min(h.width,h.height)}});
    ok(s.line==="1px"&&s.heart>=40,n+": sub categories keep their thin line, hearts stay easy to tap "+JSON.stringify(s))}
  await ctx.close();
});
/* 3. 標籤不重複：每一件商品都看 */
jobs.push(async()=>{
  const {ctx,pg}=await open(1280,800,"/");
  const bad=[],shown=[];
  for(const p of active.filter(p=>(p.badges||[]).length)){
    await pg.goto(ORIGIN+"/p/"+p.id);await pg.waitForSelector("#lightbox.open .lb-product-title");await pg.waitForTimeout(250);
    const r=await pg.evaluate(()=>({tags:[...document.querySelectorAll(".lb-badges .tag-badge")].map(e=>e.textContent.trim()),note:document.querySelector(".lb-product-note")?.textContent||"",opts:document.querySelectorAll(".lb-opts .lb-opt").length,badges:document.querySelectorAll(".tag-badge").length}));
    if(r.badges!==r.tags.length)bad.push(p.id+" 標籤不只一個地方");
    if(new Set(r.tags).size!==r.tags.length||r.tags.some(t=>t!=="可客製化"&&r.note.includes(t)))bad.push(p.id+" 重複 "+r.tags);
    if(r.tags.includes("多色")&&(r.opts>1||/顏色可選|多色/.test(r.note)))bad.push(p.id+" 多色重複");
    if((p.badges||[]).includes("custom")&&!r.tags.includes("可客製化"))bad.push(p.id+" 少了可客製化");
    shown.push(r.tags.join("＋"));
  }
  ok(!bad.length&&shown.length>0,"no tag repeats what the page already says "+(bad.length?JSON.stringify(bad):"("+shown.join("、")+")"));
  await ctx.close();
});
/* 6. 卡片三行字的間隔：量字的筆畫到筆畫（不是行高）。價格的「$」比數字高一點，取「$」和數字頂端的中間 */
for(const [w,h] of [[1280,800],[820,1180],[375,812]])jobs.push(async()=>{
  const phone=w<=480,ctx=await b.newContext({viewport:{width:w,height:h},isMobile:phone,hasTouch:phone,reducedMotion:"reduce"}),store=await seedStore();
  // 正式資料大多沒標價：這裡每件都給價格，輪流是一般、特價、有規格（「等 2 種」「起」）
  let i=0;for(const [k,v] of store)if(/\/products\/[^/]+$/.test(k)){v.price=String(1800+137*i);
    if(i%3===1){v.salePrice=String(1500+137*i);v.saleEnd=""}
    if(i%3===2){const {width,depth,height}=v.dimensions||{};v.variants=[{name:"小",width,depth,height,price:v.price},{name:"大",width:"180",depth,height,price:String(9000+i)}]}i++}
  await setup(ctx,{store,blockSiteJson:true});const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto(ORIGIN+"/");await pg.waitForSelector("#productsGrid .product-price");await pg.waitForSelector("#picksGrid .price");await pg.evaluate(()=>document.fonts.ready);
  const r=await pg.evaluate(()=>{
    const cv=document.createElement("canvas").getContext("2d");
    // 某一行字裡「ch」這個字的筆畫頂端、底端（放大 40 倍量再縮回來，小字直接量會被四捨五入）
    const ink=(el,ch)=>{const c=getComputedStyle(el),m=document.createElement("span");m.style.cssText="display:inline-block;width:0;height:0";el.append(m);const y=m.getBoundingClientRect().bottom;m.remove();
      cv.font=`${c.fontWeight} ${parseFloat(c.fontSize)*40}px ${c.fontFamily}`;const k=cv.measureText(ch);return {top:y-k.actualBoundingBoxAscent/40,bottom:y+k.actualBoundingBoxDescent/40}};
    const one=(card,name,size,price)=>[...document.querySelectorAll(card)].filter(c=>c.querySelector(price)).map(c=>{const p=c.querySelector(price),s=c.querySelector(size),n=c.querySelector(name),q=p.querySelector(".price-now")||p;
      return {a:ink(s,"0").top-ink(n,"桌").bottom,b:(ink(q,"0").top+ink(q,"$").top)/2-ink(s,"0").bottom,lines:Math.round(n.getBoundingClientRect().height/parseFloat(getComputedStyle(n).lineHeight)),h:p.getBoundingClientRect().height}});
    return {列表:one("#productsGrid .product-card",".product-name",".product-size",".product-price"),選品:one("#picksGrid .p-card",".p-card__title",".p-card__foot .mono",".p-card__foot .price")}});
  for(const [k,v] of Object.entries(r)){
    const d=v.map(x=>Math.abs(x.a-x.b)),all=v.flatMap(x=>[x.a,x.b]).map(x=>Math.round(x*10)/10);
    ok(v.length>=4&&Math.max(...d)<=1&&Math.max(...all)<=14,`${w}px ${k}: name → size → price are evenly spaced on all ${v.length} cards (${Math.min(...all)}–${Math.max(...all)}px, ${v.filter(x=>x.lines>1).length} with a two-line name)`);
  }
  if(phone)ok(r.列表.some(x=>x.lines>1)&&r.列表.some(x=>x.lines===1),`${w}px: the check covers both one-line and two-line names`);
  await ctx.close();
});
/* 7. 品名從哪裡換行：正式資料的品名隨時會改，這裡換成固定的幾個（全形括號、括號很長、很短的、沒有括號的都有） */
const NAMES=["2 x 3尺立桌(電金腳)","3 x 3尺石紋立桌（電金腳）","氣壓辦公圓椅(皮面)","鐵椅(黑)","立桌(可調整高度附煞車輪)","2 x 2尺兒童學習桌","超彈力透氣網布扶手電腦椅","高腳圓皮腰靠折疊椅"];
// 每個品名實際排成哪幾行（量每個字的位置）、一行要多寬（full）、括號前面那段要多寬（head）、有多少地方可以放（room）
const nameLines=(pg,sel)=>pg.evaluate(sel=>[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length).map(el=>{
  const lines=[],w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);let n;
  while(n=w.nextNode())for(let i=0;i<n.data.length;i++){const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+1);const c=[...r.getClientRects()].at(-1);if(!c)continue;
    const y=c.top+c.height/2,l=lines.find(l=>Math.abs(l.y-y)<4);if(l)l.t+=n.data[i];else lines.push({y,t:n.data[i]})}
  const wide=head=>{const m=el.cloneNode(true);if(head)m.querySelector(".name-paren").remove();m.style.cssText="display:inline-block;position:absolute;visibility:hidden;width:auto;max-width:none;padding:0;white-space:nowrap";el.parentNode.append(m);const v=m.getBoundingClientRect().width;m.remove();return v};
  const c=getComputedStyle(el);
  return {name:el.textContent.trim(),lines:lines.map(l=>l.t.trim()).filter(Boolean),room:el.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight),full:wide(),head:el.querySelector(".name-paren")?wide(true):0};
}),sel);
for(const [w,h] of [[1280,800],[768,1024],[390,844],[344,882]])jobs.push(async()=>{
  const phone=w<=480,ctx=await b.newContext({viewport:{width:w,height:h},isMobile:phone,hasTouch:phone,reducedMotion:"reduce"}),store=await seedStore(),ids=[];
  let i=0;for(const [k,v] of store)if(/\/products\/[^/]+$/.test(k)){v.name=NAMES[i++%NAMES.length];if(v.status==="active"&&!ids.some(x=>x[1]===v.name))ids.push([v.id,v.name])}
  await setup(ctx,{store,blockSiteJson:true});
  await ctx.addInitScript(ids=>localStorage.setItem("xintong_favorites_v1",JSON.stringify({items:ids.map(id=>({id,qty:1,note:"",addedAt:Date.now()})),savedAt:Date.now()})),ids.map(x=>x[0]));
  const pg=await ctx.newPage(),got={};pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto(ORIGIN+"/");await pg.waitForSelector("#productsGrid .product-name");await pg.evaluate(()=>document.fonts.ready);await pg.waitForTimeout(400);
  got.列表=await nameLines(pg,"#productsGrid .product-name");
  await pg.click(".favorites-fab");await pg.waitForTimeout(450);got.收藏清單=await nameLines(pg,"#favoritesList .favorite-item-name");
  got.商品頁=[];got.同類商品=[];
  for(const n of [NAMES[1],NAMES[6]]){await pg.goto(ORIGIN+"/p/"+ids.find(x=>x[1]===n)[0]);await pg.waitForFunction(n=>document.querySelector("#lightbox.open #lbTitle")?.textContent===n,n);await pg.evaluate(()=>document.fonts.ready);await pg.waitForTimeout(200);
    got.商品頁.push(...await nameLines(pg,"#lbTitle"));got.同類商品.push(...await nameLines(pg,".lb-sim-name"))}
  const all=Object.entries(got).flatMap(([k,v])=>v.map(x=>({...x,k}))),bad=all.filter(x=>{
    if(x.full<=x.room-.5)return x.lines.length!==1;   // 塞得下就不換行
    if(x.full<=x.room+.5)return false;                 // 剛好一樣寬：哪一種都算對
    const paren=x.name.match(/[（(].+$/)?.[0];
    if(!paren)return x.lines.at(-1).length<2;
    return x.head<=x.room-.5?x.lines[0]!==x.name.slice(0,-paren.length)||x.lines.slice(1).join("")!==paren:!x.lines.some(l=>l.includes(paren));
  });
  const say=x=>x.k+" "+x.lines.join("／"),split=[...new Set(all.filter(x=>x.lines.length>1).map(x=>x.lines.join("／")))];
  ok(Object.values(got).every(v=>v.length)&&!bad.length,`${w}px: names stay on one line when they fit and break at the parenthesis when they do not (${all.length} names, split: ${split.join("、")||"none"}) ${bad.map(say).slice(0,6).join(" | ")}`);
  ok(w===1280?got.列表.every(x=>x.lines.length===1||x.full>x.room):split.some(t=>/^[^（(]+／[（(]/.test(t)),`${w}px: ${w===1280?"wide cards keep every name that fits on one line":"the check really saw a name break at its parenthesis"}`);
  if(process.env.SHOW)console.log(w,split.join("、"));
  await ctx.close();
});
await together(jobs,3);
ok(!errs.length,"no page errors "+errs.slice(0,2).join(" | "));
ok.done();await b.close();
