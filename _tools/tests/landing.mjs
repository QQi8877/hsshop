// 從 Google、別人傳的連結進來，和手機底部那一條：
// 1. 分類頁：沒有首頁大圖，商品就在第一個畫面；標題上面一行地址＋營業狀態；按店名、「首頁」不用重新載入就回到首頁，大圖補得回來
// 2. 商品頁直接打開、看完按「回商品列表」（或還沒載完就按）：停在這件商品的分類頁最上面，不是首頁大圖
// 3. 手機底部一條：篩選｜已收藏 N 件｜回到頂端；在列表裡收起右邊小圓點；到聯繫我們只剩回到頂端、靠右；最窄的手機字也不會被切掉
// 4. 選單：往下捲後貼著導覽列；點旁邊、按 Esc 收起來
// 5. 滑鼠移過去的效果都只給有滑鼠的裝置，手機點完不會停在放大的樣子
import {launch,setup,seedStore,ORIGIN,checker,SHOTS} from "./lib.mjs";
const ok=checker();
const b=await launch();const errs=[];
const store0=await seedStore(),products=[...store0].filter(([k])=>/\/products\/[^/]+$/.test(k)).map(([,v])=>v).filter(p=>p.status==="active");
const fav=n=>`localStorage.setItem("xintong_favorites_v1",JSON.stringify({items:${JSON.stringify(products.slice(0,n).map(p=>p.id))}.map(id=>({id,qty:1,note:"",addedAt:Date.now()})),savedAt:Date.now()}))`;
async function open(w,h,url,{init,js=true,wait=2200}={}){
  const mob=w<761,ctx=await b.newContext({viewport:{width:w,height:h},...(mob?{isMobile:true,hasTouch:true}:{})});await setup(ctx);
  if(init)await ctx.addInitScript(init);
  if(!js)await ctx.route("**/site.js*",r=>r.abort());
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto(ORIGIN+url);await pg.waitForTimeout(wait);
  return {ctx,pg};
}
const view=pg=>pg.evaluate(()=>{
  const r=q=>{const e=document.querySelector(q);return e&&e.getClientRects().length?e.getBoundingClientRect():null},hero=document.getElementById("heroPhotoImg");
  return {url:location.pathname,y:scrollY,title:document.getElementById("listingTitle").textContent.replace(/\s+/g,""),hero:!!r("#hero"),landing:document.body.classList.contains("cat-landing"),
    first:Math.round(r("#productsGrid .product-card")?.top??-1),store:r(".cat-store")?document.querySelector(".cat-store").textContent:"",heroSrc:hero.getAttribute("src"),heroOn:hero.classList.contains("is-loaded"),mark:!!window.__same,vh:innerHeight};
});
const bar=pg=>pg.evaluate(()=>{
  const el=document.getElementById("listBar"),r=el.getBoundingClientRect(),on=q=>{const e=el.querySelector(q);return !!e&&e.getClientRects().length>0};
  return {show:el.classList.contains("show"),filter:on(".filter-fab"),line:on(".fx-line"),top:on(".fx-top"),l:Math.round(r.left),r:Math.round(innerWidth-r.right),w:Math.round(r.width),
    cut:[...el.querySelectorAll(".fx-line-t,.filter-fab")].some(e=>e.getClientRects().length&&e.scrollWidth>e.clientWidth+1),text:el.querySelector(".fx-line-t").textContent,
    dots:document.querySelector(".fx-dots").getClientRects().length>0};
});
const goto=(pg,id)=>pg.evaluate(id=>{document.dispatchEvent(new Event("hs:gridall"));const e=document.getElementById(id);scrollTo({top:e?e.getBoundingClientRect().top+scrollY-52:document.documentElement.scrollHeight,behavior:"instant"})},id);
const sub=products.filter(p=>p.subCat==="sub-4fkg0i44")[2].id; // 藤椅：11 件，停在小分類
await Promise.all([
  // 1. 分類頁
  ...[[390,844],[1366,820]].map(async([w,h])=>{
    const n=w<761?"mob":"desk",{ctx,pg}=await open(w,h,"/c/sub-4fkg0i44");
    let s=await view(pg);
    ok(!s.hero&&s.landing&&s.first>0&&s.first<h*.45,`${n}: category page starts with products (first card at ${s.first} of ${h})`);
    ok(s.store.includes("台北市大安區文昌街184號")&&/營業中|已打烊|開門/.test(s.store),`${n}: one line with the address and whether the shop is open 「${s.store}」`);
    ok(!s.heroSrc,`${n}: the home photo is not downloaded here`);
    ok(/^https:\/\//.test(await pg.getAttribute("#catStoreAddr","href")),`${n}: the address opens the map`);
    await pg.screenshot({path:`${SHOTS}/landing-${n}.png`});
    await pg.evaluate(()=>{window.__same=1});
    await pg.click("nav .nav-logo");await pg.waitForTimeout(1200);
    s=await view(pg);
    ok(s.url==="/"&&s.y===0&&s.hero&&!s.landing&&s.title==="全部"&&s.mark,`${n}: the shop name goes home without reloading ${JSON.stringify([s.url,s.y,s.title,s.mark])}`);
    ok(/^https?:/.test(s.heroSrc)&&s.heroOn&&!s.store,`${n}: the home photo comes back`);
    const lb=await bar(pg);
    ok(!lb.show&&lb.dots&&await pg.evaluate(()=>document.querySelectorAll(".fx-dots button").length===4&&document.documentElement.classList.contains("snap")),`${n}: back home: no bottom bar, four side dots, pages snap again `+JSON.stringify(lb));
    await ctx.close();
  }),
  // 2. 商品頁直接打開
  ...[["4mluw50c","收納櫃/架"],[sub,"椅子»藤椅"]].map(async([id,title],i)=>{
    const {ctx,pg}=await open(i?1366:390,844,"/p/"+id);
    const back=await pg.getAttribute("#lightbox","data-back");
    await pg.click(".lb-close");await pg.waitForTimeout(1000);
    const s=await view(pg);
    ok(s.title===title&&s.url===back&&s.y===0&&!s.hero&&s.first>0&&s.first<400,`/p/${id}: 回商品列表 lands on its category ${JSON.stringify([s.title,s.url,s.y,s.first])}`);
    if(!i){const f=await bar(pg);ok(f.show&&f.filter&&!f.dots,"phone: the filter bar is there right away, side dots step aside "+JSON.stringify(f))}
    await ctx.close();
  }),
  // 還沒載完就按：直接到同一個分類頁
  (async()=>{
    const {ctx,pg}=await open(390,844,"/p/"+sub,{js:false,wait:600});
    await pg.click(".lb-close");await pg.waitForTimeout(600);
    ok(new URL(pg.url()).pathname==="/c/sub-4fkg0i44","closing before the program has loaded goes to the same category page "+pg.url());
    await ctx.close();
  })(),
  // 3. 手機底部一條
  (async()=>{
    const {ctx,pg}=await open(390,844,"/",{init:fav(2)});
    ok(!(await bar(pg)).show,"phone home: no bottom bar on the first screens");
    await goto(pg,"categories");await pg.waitForTimeout(800);let s=await bar(pg);
    ok(s.show&&s.filter&&s.line&&s.top&&!s.cut&&s.text==="已收藏 2 件・一次問老闆"&&!s.dots&&Math.abs(s.l-s.r)<=1,"phone list: one bar with filter, favourites and top; side dots step aside "+JSON.stringify(s));
    await pg.screenshot({path:`${SHOTS}/list-bar.png`});
    await pg.tap("#listBar .fx-line");await pg.waitForTimeout(600);ok(await pg.locator(".favorites-panel.open").count()===1,"tapping the middle opens the favourites list");
    await pg.tap(".favorites-close");await pg.waitForTimeout(500);
    await goto(pg,"");await pg.waitForTimeout(900);s=await bar(pg);
    ok(s.show&&!s.filter&&!s.line&&s.top&&s.r===16&&s.w<60&&s.dots,"phone contact: only the top button, at the right "+JSON.stringify(s));
    await pg.tap("#listBar .fx-top");await pg.waitForTimeout(1500);ok(await pg.evaluate(()=>scrollY)<50,"the arrow goes back to the top");
    await ctx.close();
  })(),
  // 最窄的手機、12 件、有篩選
  (async()=>{
    const {ctx,pg}=await open(360,740,"/",{init:fav(12)});
    await goto(pg,"categories");await pg.waitForTimeout(700);
    await pg.tap("#listBar .filter-fab");await pg.waitForTimeout(500);await pg.tap('.sheet [data-filter-sort="small"]');await pg.waitForTimeout(300);await pg.tap(".sheet [data-filter-apply]");await pg.waitForTimeout(900);
    const s=await bar(pg);
    ok(s.show&&s.line&&s.filter&&!s.cut&&s.l>=15&&s.r>=15,"360px, 12 favourites, filter on: nothing is cut off "+JSON.stringify(s));
    await ctx.close();
  })(),
  // 4. 選單
  (async()=>{
    const {ctx,pg}=await open(390,844,"/");
    await goto(pg,"categories");await pg.waitForTimeout(700);
    const isOpen=()=>pg.locator("#navLinksMobile.open").count();
    await pg.tap("#navHamburger");await pg.waitForTimeout(400);
    const gap=await pg.evaluate(()=>Math.round(document.getElementById("navLinksMobile").getBoundingClientRect().top-document.querySelector("nav").getBoundingClientRect().bottom));
    ok(await isOpen()===1&&Math.abs(gap)<=1,"menu sits right under the bar after scrolling ("+gap+")");
    await pg.touchscreen.tap(200,700);await pg.waitForTimeout(400);ok(await isOpen()===0,"tapping outside closes the menu");
    if(await pg.locator("#lightbox.open").count()){await pg.keyboard.press("Escape");await pg.waitForTimeout(600)}
    await pg.tap("#navHamburger");await pg.waitForTimeout(300);await pg.keyboard.press("Escape");await pg.waitForTimeout(300);ok(await isOpen()===0,"Esc closes the menu");
    // 5.
    const loose=await pg.evaluate(()=>{const out=[],walk=(rules,safe)=>{for(const r of rules){if(r.selectorText?.includes(":hover")&&!safe)out.push(r.selectorText);if(r.cssRules)walk(r.cssRules,safe||/hover: ?hover/.test(r.conditionText||r.media?.mediaText||""))}};
      for(const s of document.styleSheets)walk(s.cssRules,false);return out});
    ok(!loose.length,"every hover effect is only for devices with a mouse "+loose.slice(0,3).join(" | "));
    await ctx.close();
  })(),
]);
ok(!errs.length,"no page errors "+errs.slice(0,2).join(" | "));
await b.close();ok.done();
