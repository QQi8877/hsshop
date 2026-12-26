// 2026-12「不像套版網站」那批（B1、B4、B5、B6、B7、B8、B10；B2 老闆決定不改）：
// 營業中／幾點開門、三個大標題用明體、紙紋底、捲動進場、收藏愛心彈一下、
// 換分類時商品滑到新位置、購買須知平滑展開
import {launch,setup,ORIGIN,checker,ROOT} from "./lib.mjs";
import path from "node:path";
import {pathToFileURL} from "node:url";
const ok=checker();
const R=await import(pathToFileURL(path.join(ROOT,"shop-render.js")).href);
const errs=[];

// 1. 營業狀態的算法（台北時間；看不懂營業時間就不顯示）
const tpe=(h,m=0)=>new Date(Date.UTC(2026,11,21,h-8,m)); // 台北 h:m
const H="全年無休，每天 10:00-21:00";
ok(R.openStatus(H,tpe(13))?.text==="營業中・今天開到 21:00"&&R.openStatus(H,tpe(13)).open,"13:00 open, closes at 21:00");
ok(R.openStatus(H,tpe(9,30))?.text==="今天 10:00 開門"&&!R.openStatus(H,tpe(9,30)).open,"9:30 opens today at 10:00");
ok(R.openStatus(H,tpe(21))?.text==="已打烊・明天 10:00 開門","21:00 closed, opens tomorrow");
ok(R.openStatus(H,tpe(10))?.open===true&&R.openStatus(H,tpe(20,59))?.open===true,"10:00 and 20:59 count as open");
ok(R.openStatus("每天 18:00-02:00",tpe(1))?.open===true&&R.openStatus("每天 18:00-02:00",tpe(3))?.text==="今天 18:00 開門","past-midnight hours");
ok(R.openStatus("週一至週五 10:00-18:00",tpe(13))===null&&R.openStatus("每天 10:00-21:00，週二公休",tpe(13))===null,"unreadable hours → nothing shown");
ok(R.openStatus(H,tpe(13),{statusOpen:"開門囉，{time} 打烊"})?.text==="開門囉，21:00 打烊","owner's own wording from 網站文字");
ok(JSON.stringify(R.storeJsonLd({hours:H}).openingHoursSpecification)==='[{"@type":"OpeningHoursSpecification","dayOfWeek":["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"],"opens":"10:00","closes":"21:00"}]',"Google opening hours unchanged");
ok(R.TEXT_FIELDS.some(f=>f.key==="heroTag")&&R.TEXT_FIELDS.some(f=>f.key==="contactSub"),"English small labels stay editable (老闆決定 B2 不改)");

const b=await launch();
async function open(w,h,{at,reduce=false,url="/"}={}){
  const mob=w<761;
  const ctx=await b.newContext({viewport:{width:w,height:h},...(mob?{isMobile:true,hasTouch:true}:{}),reducedMotion:reduce?"reduce":"no-preference"});
  await setup(ctx);
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  if(at)await pg.clock.setFixedTime(at);
  await pg.goto(ORIGIN+url);await pg.waitForTimeout(2200);
  return {ctx,pg};
}
// 首頁上看得到的兩處（分類頁標題上面那一行平常藏著，不算）
const statusOf=pg=>pg.$$eval("[data-open-status]",els=>els.filter(e=>!e.closest(".cat-store")).map(e=>({hidden:e.hidden,text:e.textContent,open:e.classList.contains("is-open")})));

// 2. 首頁：營業狀態、明體大標題、紙紋（英文小標保留）
{
  let {ctx,pg}=await open(1366,860,{at:tpe(13)});
  let st=await statusOf(pg);
  ok(st.length===2&&st.every(s=>!s.hidden&&s.open&&s.text==="營業中・今天開到 21:00"),"hero and contact show 營業中 at 13:00 "+JSON.stringify(st));
  const page=await pg.evaluate(()=>({tag:document.querySelector(".hero-tag").textContent,text:document.body.innerText,
    heads:[...document.querySelectorAll("h2.brand-heading")].map(h=>[h.textContent,getComputedStyle(h).fontFamily]),
    grain:getComputedStyle(document.body).backgroundImage}));
  ok(/HSIN TONG/.test(page.tag)&&/CONTACT US/.test(page.text),"English small labels kept (B2 不改)");
  const order=await pg.evaluate(()=>{const s=document.querySelector("#contact .contact-sub"),st=document.querySelector("#contact [data-open-status]");return !!(s&&st&&s.compareDocumentPosition(st)&Node.DOCUMENT_POSITION_FOLLOWING)});
  ok(order,"contact: open status sits under CONTACT US");
  ok(page.heads.length===3&&page.heads.every(([,f])=>/^"?HS Serif/.test(f)),"本月選品／購買須知／聯繫我們 use the serif "+JSON.stringify(page.heads));
  ok(page.grain.includes("data:image/svg+xml"),"page background has the paper grain");
  await ctx.close();
  ({ctx,pg}=await open(390,844,{at:tpe(22,30)}));
  st=await statusOf(pg);
  ok(st.every(s=>!s.hidden&&!s.open&&s.text==="已打烊・明天 10:00 開門"),"22:30 shows closed / opens tomorrow (mobile) "+JSON.stringify(st));
  const fits=await pg.evaluate(()=>{const a=document.querySelector(".hero-actions"),c=a.querySelector(".hero-line-cta"),s=a.querySelector(".open-status");
    return {sameRow:Math.abs(c.getBoundingClientRect().top+c.offsetHeight/2-(s.getBoundingClientRect().top+s.offsetHeight/2))<4,overflow:document.documentElement.scrollWidth>innerWidth}});
  ok(fits.sameRow&&!fits.overflow,"mobile: status sits beside the button without overflowing "+JSON.stringify(fits));
  await ctx.close();
}

// 3. 購買須知：平滑展開、收起；「＋」轉成「－」
for(const reduce of [false,true]){
  const {ctx,pg}=await open(1280,800,{reduce});
  await pg.evaluate(()=>{document.documentElement.classList.remove("snap");document.getElementById("buyInfo").scrollIntoView()});await pg.waitForTimeout(400);
  const sel="#buyInfoList .buy-item:first-child";
  const snap=()=>pg.evaluate(s=>{const it=document.querySelector(s),a=it.querySelector(".buy-a");
    return {open:it.open,h:Math.round(a.getBoundingClientRect().height),full:a.scrollHeight,bar:getComputedStyle(it.querySelector("summary"),"::after").transform}},sel);
  await pg.click(`${sel} summary`);await pg.waitForTimeout(90);
  const mid=await snap();
  await pg.waitForTimeout(500);
  const end=await snap();
  if(!reduce)ok(mid.open&&mid.h>0&&mid.h<end.h,`opening animates the height (${mid.h} → ${end.h})`);
  ok(end.open&&end.h>=end.full-1&&end.bar==="matrix(1, 0, 0, 1, 0, 0)",`${reduce?"reduced motion: ":""}opened fully, plus turned into minus `+JSON.stringify(end));
  await pg.click(`${sel} summary`);await pg.waitForTimeout(reduce?100:500);
  const shut=await snap();
  ok(!shut.open,`${reduce?"reduced motion: ":""}second click closes it`);
  if(!reduce){
    // 展開途中又點：接著往回收，不會先跳到全開
    await pg.click(`${sel} summary`);await pg.waitForTimeout(100);
    const r=await pg.evaluate(async s=>{const it=document.querySelector(s),a=it.querySelector(".buy-a");
      const h1=a.getBoundingClientRect().height;it.querySelector("summary").click();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      return {h1:Math.round(h1),h2:Math.round(a.getBoundingClientRect().height),full:a.scrollHeight}},sel);
    await pg.waitForTimeout(500);
    ok(r.h1>0&&r.h1<r.full&&r.h2<=r.h1+1&&!(await snap()).open,`clicking again mid-way reverses from where it is (${r.h1} → ${r.h2} → closed, full ${r.full})`);
  }
  await ctx.close();
}

// 4. 換分類：同一件還在的滑過去、不見的淡出、最後只剩新分類的商品
for(const [w,h] of [[1366,860],[390,844]]){
  const {ctx,pg}=await open(w,h,{url:"/c/cat-chair"});
  await pg.evaluate(()=>{document.documentElement.classList.remove("snap");document.getElementById("categories").scrollIntoView()});await pg.waitForTimeout(500);
  const mob=w<761;
  const target=mob?'#catSidebar .cat-side-btn[data-main="全部"]':'#catSidebar .cat-side-btn[data-main="全部"]';
  await pg.click(target);await pg.waitForTimeout(60);
  const mid=await pg.evaluate(()=>({ghosts:document.querySelectorAll("#productsGrid .grid-ghost").length,anims:document.getAnimations().filter(a=>!(a instanceof CSSAnimation)&&!(a instanceof CSSTransition)&&a.effect?.target?.closest?.("#productsGrid")).length}));
  await pg.waitForTimeout(700);
  const end=await pg.evaluate(()=>({ghosts:document.querySelectorAll("#productsGrid .grid-ghost").length,cards:document.querySelectorAll("#productsGrid .product-card").length,
    hidden:[...document.querySelectorAll("#productsGrid .product-card")].slice(0,8).some(c=>getComputedStyle(c).opacity!=="1")}));
  ok(mid.anims>0,`${w}px: switching category animates the cards (${mid.anims} animations, ${mid.ghosts} fading out)`);
  ok(end.ghosts===0&&end.cards>0&&!end.hidden,`${w}px: afterwards only the new cards remain, fully visible `+JSON.stringify(end));
  // 換回椅子：「全部」的前幾件不是椅子的淡出
  await pg.click('#catSidebar .cat-side-btn[data-main="cat-chair"]');await pg.waitForTimeout(60);
  const g2=await pg.evaluate(()=>document.querySelectorAll("#productsGrid .grid-ghost").length);
  await pg.waitForTimeout(700);
  const names=await pg.$$eval("#productsGrid .product-card:not(.grid-ghost) .product-name",els=>els.length);
  ok(names>0&&(await pg.evaluate(()=>document.querySelectorAll("#productsGrid .grid-ghost").length))===0,`${w}px: back to 椅子 (${g2} faded out, ${names} cards)`);
  await ctx.close();
}
{
  const {ctx,pg}=await open(1366,860,{url:"/c/cat-chair",reduce:true});
  await pg.evaluate(()=>{document.documentElement.classList.remove("snap");document.getElementById("categories").scrollIntoView()});await pg.waitForTimeout(400);
  await pg.click('#catSidebar .cat-side-btn[data-main="全部"]');await pg.waitForTimeout(30);
  const r=await pg.evaluate(()=>({ghosts:document.querySelectorAll("#productsGrid .grid-ghost").length,anims:document.getAnimations().filter(a=>!(a instanceof CSSAnimation)&&!(a instanceof CSSTransition)&&a.effect?.target?.closest?.("#productsGrid")).length}));
  ok(r.ghosts===0&&r.anims===0,"reduced motion: category switch has no transition");
  await ctx.close();
}

// 4b. 分類頁換回「全部」：上面多出首頁大圖那幾塊，列表被擠到下面——要把畫面帶回列表標題，不是停在大圖
//     （選單在最上面時比較高，捲下去會縮小，所以標題跟選單之間可能多 20px）
for(const [w,h] of [[1366,860],[390,844]]){
  const {ctx,pg}=await open(w,h,{url:"/c/cat-chair"});
  await pg.click('#catSidebar .cat-side-btn[data-main="全部"]');await pg.waitForTimeout(500);
  const r=await pg.evaluate(()=>({top:Math.round(document.querySelector(".cat-toolbar").getBoundingClientRect().top),nav:Math.round(document.querySelector("nav").getBoundingClientRect().bottom),url:location.pathname}));
  ok(r.url==="/"&&r.top>=r.nav-2&&r.top<=r.nav+24,`${w}px: 全部 from a category page keeps the list title in view `+JSON.stringify(r));
  await ctx.close();
}

// 5. 捲動進場：本月選品的卡片一張接一張（--i），播完拿掉進場用的 class
{
  const {ctx,pg}=await open(390,844);
  const before=await pg.$$eval("#picksGrid .p-card",els=>els.map(e=>[e.style.getPropertyValue("--i"),e.classList.contains("will-reveal")]));
  await pg.evaluate(()=>{document.documentElement.classList.remove("snap");document.getElementById("homeB2").scrollIntoView()});await pg.waitForTimeout(1900);
  const after=await pg.$$eval("#picksGrid .p-card",els=>els.map(e=>[e.classList.contains("will-reveal"),getComputedStyle(e).opacity]));
  ok(before.length===4&&before.every(([i],k)=>i===String(k)),"picks cards carry their order for the stagger "+JSON.stringify(before));
  ok(after.every(([w,o])=>!w&&o==="1"),"after revealing, cards are back to normal (no will-reveal, fully visible) "+JSON.stringify(after));
  await ctx.close();
}

// 6. 商品頁收藏：大按鈕裡的愛心彈一下
{
  const {ctx,pg}=await open(1366,860,{url:"/p/b2y4l1gb"});
  await pg.waitForSelector("#lightbox.open");await pg.waitForTimeout(600);
  await pg.click("#lbAskBtn");await pg.waitForTimeout(60);
  const n=await pg.evaluate(()=>document.querySelector("#lbAskBtn svg").getAnimations().length);
  ok(n>0,"favoriting on the product page bounces the heart");
  await ctx.close();
}
ok(errs.length===0,"no page errors "+errs.join(" | "));
await b.close();
ok.done();
