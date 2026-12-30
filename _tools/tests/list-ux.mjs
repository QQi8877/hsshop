// 2026-11 A 版「清爽型錄」的商品列表體驗（手機、電腦都測）：
// 手機：點商品直接開商品頁（同類商品換商品、收藏、按上一頁關掉）、篩選面板、最近看過、
//       分類介紹「更多」、商品頁底部收藏列；電腦：點商品直接開商品頁、左邊的篩選、欄數跟著視窗寬度變、照片框正方形
import {launch,setup,ORIGIN,ROOT,checker,SHOTS,countListed} from "./lib.mjs";
import {readFileSync} from "node:fs";
import path from "node:path";
const CHAIRS=await countListed("cat-chair");
// 有某個標籤的上架商品有幾件（main 有填就只算那個分類）
const site=JSON.parse(readFileSync(path.join(ROOT,"data/site.json"),"utf8"));
const tagged=(tag,main)=>site.products.filter(p=>p.status==="active"&&(!main||p.mainCat===main)&&(p.badges||[]).includes(tag)).length;
const ok=checker();
const b=await launch();const errs=[];
const watch=pg=>pg.on("pageerror",e=>errs.push(e.message));
const settle=(pg,ms=600)=>pg.waitForTimeout(ms);

/* ── 手機 ── */
{
  const ctx=await b.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});await setup(ctx);
  const pg=await ctx.newPage();watch(pg);
  await pg.goto(ORIGIN+"/c/cat-chair");await settle(pg,2500);
  await pg.addStyleTag({content:"html{scroll-behavior:auto!important}"});
  const url0=await pg.evaluate(()=>location.pathname);
  // 分類介紹先兩行，「更多」展開
  const more=pg.locator("#introMore");
  ok(await more.isVisible(),"phone: long category intro shows the 更多 button");
  const h1=await pg.evaluate(()=>document.getElementById("listingIntro").getBoundingClientRect().height);
  await more.click();await settle(pg,200);
  const h2=await pg.evaluate(()=>document.getElementById("listingIntro").getBoundingClientRect().height);
  ok(h2>h1+10&&(await more.textContent())==="收起","phone: 更多 expands the intro ("+Math.round(h1)+"→"+Math.round(h2)+")");
  await more.click();
  ok(await pg.locator("#appliedChips").count()===0,"phone: the category chip row (duplicate of the rail) is gone");
  // 點商品：直接開完整的商品頁，沒有快速預覽（2026-12 老闆要求拿掉）
  const card=pg.locator("#productsGrid .product-card").nth(2);
  await card.scrollIntoViewIfNeeded();
  const name=(await card.locator(".product-name").textContent()).trim();
  await card.locator(".product-img-wrap").click({position:{x:30,y:60}});await settle(pg,1500);
  const lbState=()=>pg.evaluate(()=>({lb:document.getElementById("lightbox").classList.contains("open"),title:document.getElementById("lbTitle")?.textContent,sheet:!!document.querySelector(".sheet.open")}));
  let st=await lbState();
  ok(st.lb&&st.title===name&&!st.sheet,"phone: tapping a card opens the full product page directly (no quick view) "+JSON.stringify(st));
  // 上一頁＝關掉商品頁，回到這一頁的列表
  await pg.goBack();await settle(pg,900);
  ok(!(await pg.locator("#lightbox.open").count())&&!(await pg.locator(".sheet.open").count())&&await pg.evaluate(()=>location.pathname)===url0,"phone: Back closes the product page and stays on the list");
  // 再開一次：商品頁裡點同類商品換成那件、收藏
  await card.locator(".product-img-wrap").click({position:{x:30,y:60}});await settle(pg,1500);
  const simName=(await pg.locator("#lbInfo a[data-similar] .lb-sim-name").first().textContent()).trim();
  await pg.evaluate(()=>document.querySelector("#lbInfo a[data-similar]").scrollIntoView({block:"center"}));await settle(pg,300);
  await pg.locator("#lbInfo a[data-similar]").first().click();await settle(pg,1500);
  st=await lbState();
  ok(st.lb&&st.title===simName,"phone: tapping a similar product switches the product page to it");
  await pg.evaluate(()=>document.getElementById("lbAskBtn").scrollIntoView({block:"center"}));await settle(pg,300);
  await pg.locator("#lbAskBtn").click();await settle(pg,600);
  ok(/已收藏/.test(await pg.locator("#lbAskBtn").textContent()),"phone: favourite button on the product page works");
  await pg.evaluate(()=>{document.getElementById("lightbox").scrollTop=0});await settle(pg,600);
  // 底部收藏列：一打開看不到原本的收藏鈕時出現；捲到原本的收藏鈕時收起來
  const dock0=await pg.evaluate(()=>{const a=document.getElementById("lbAskBtn").getBoundingClientRect();return {show:document.querySelector(".lb-dock")?.classList.contains("show"),askVisible:a.top<innerHeight&&a.bottom>0,txt:document.querySelector(".lb-dock-btn")?.textContent}});
  ok(dock0.askVisible?!dock0.show:dock0.show,"phone: product page dock follows whether the big favourite button is on screen "+JSON.stringify(dock0));
  ok(/已收藏/.test(dock0.txt||""),"phone: dock knows the product is already favourited ("+dock0.txt+")");
  // 底部那顆也是開關：再按一次取消收藏、不會跳去清單，再按又收藏回來；按鈕寬度不變，手指下面的東西不會跑掉
  {
    const full=pg.viewportSize();await pg.setViewportSize({width:full.width,height:600});await settle(pg,600);
    ok(await pg.evaluate(()=>document.querySelector(".lb-dock").classList.contains("show")),"phone: the bottom save bar shows when the big button is off screen");
    const dock=()=>pg.evaluate(()=>{const b=document.querySelector(".lb-dock-btn"),r=b.getBoundingClientRect();return{t:b.textContent,x:Math.round(r.left),w:Math.round(r.width),n:document.getElementById("lbBarFavCount").textContent,list:document.getElementById("favoritesPanel").classList.contains("open"),big:document.getElementById("lbAskBtn").textContent}});
    const on=await dock();await pg.locator(".lb-dock-btn").click();await settle(pg,400);const off=await dock();
    await pg.locator(".lb-dock-btn").click();await settle(pg,900);const again=await dock();
    ok(off.t==="收藏這件"&&off.n===""&&!off.list&&/收藏這件/.test(off.big)&&again.t==="已收藏"&&again.n==="1"&&!again.list&&on.x===off.x&&on.w===off.w,"phone: the bottom button saves and un-saves without opening the list "+JSON.stringify([on,off,again]));
    await pg.setViewportSize(full);await settle(pg,500);
  }
  await pg.evaluate(()=>{const lb=document.getElementById("lightbox"),a=document.getElementById("lbAskBtn");lb.scrollTop+=a.getBoundingClientRect().top-300});await settle(pg,500);
  ok(!(await pg.evaluate(()=>document.querySelector(".lb-dock").classList.contains("show"))),"phone: dock hides when the big favourite button is visible");
  await pg.evaluate(()=>{document.getElementById("lightbox").scrollTop=0});await settle(pg,500);
  await pg.screenshot({path:`${SHOTS}/list-ux-dock.png`});
  await pg.click(".lb-close");await settle(pg,900);
  ok(!(await pg.locator("#lightbox.open").count())&&!(await pg.locator(".sheet.open").count())&&await pg.evaluate(()=>location.pathname)===url0,"phone: closing the product page goes back to the list");
  // 最近看過：剛剛看過的兩件
  await pg.evaluate(()=>{document.getElementById("listingTitle").scrollIntoView();scrollBy(0,-80)});await settle(pg,400);
  const rec=await pg.evaluate(()=>({shown:!document.getElementById("recentStrip").hidden,n:document.querySelectorAll("#recentStrip .recent-item").length,first:document.querySelector("#recentStrip .recent-item")?.getAttribute("aria-label")}));
  ok(rec.shown&&rec.n>=2&&rec.first===simName,"phone: recently viewed strip lists what was just looked at "+JSON.stringify(rec));
  await pg.screenshot({path:`${SHOTS}/list-ux-recent.png`});
  await pg.locator("#recentStrip .recent-item").nth(1).click();await settle(pg,1500);
  ok(await pg.locator("#lightbox.open").count()===1&&!(await pg.locator(".sheet.open").count()),"phone: tapping a recently viewed item opens its product page");
  await pg.click(".lb-close");await settle(pg,900);
  // 篩選：收納櫃有標籤；商品格在畫面上才出現篩選鈕
  await pg.locator('#catSidebar .cat-side-btn[data-main="cat-storage"]').click();await settle(pg,900);
  const total=await pg.locator("#productsGrid .product-card").count();
  await pg.evaluate(()=>{document.getElementById("productsGrid").scrollIntoView();scrollBy(0,200)});await settle(pg,300);
  await pg.evaluate(()=>scrollBy(0,-120));await settle(pg,500);
  ok(await pg.locator(".filter-fab.show").count()===1,"phone: filter button shows while the product grid is on screen");
  await pg.locator(".filter-fab").click();await settle(pg);
  const chips=await pg.locator('.sheet.open .filter-chip[data-filter-tag]').allTextContents();
  ok(chips.length>=3,"phone: filter sheet lists the tags used on this page "+chips.join("/"));
  const tw=pg.locator('.sheet.open .filter-chip[data-filter-tag="madeintw"]');
  const twN=await tagged("madeintw","cat-storage");
  await tw.click();await settle(pg,400);
  const after=await pg.locator("#productsGrid .product-card").count();
  ok(chips.every(c=>!/\d/.test(c))&&after===twN&&after<total&&(await pg.locator(".sheet.open [data-filter-apply]").textContent())===`看 ${twN} 件商品`,"phone: picking a tag filters the grid behind the sheet ("+total+"→"+after+")");
  await pg.screenshot({path:`${SHOTS}/list-ux-filter.png`});
  await pg.locator(".sheet.open [data-filter-apply]").click();await settle(pg);
  ok(!(await pg.locator(".sheet.open").count())&&(await pg.locator(".filter-fab-n").textContent())===String(twN),"phone: 看 N 件商品 closes the sheet; the button shows the count");
  // 換分類清掉篩選
  await pg.locator('#catSidebar .cat-side-btn[data-main="cat-chair"]').click();await settle(pg,900);
  ok(await pg.locator("#productsGrid .product-card").count()===CHAIRS&&(await pg.locator(".filter-fab-n").textContent())==="",`phone: switching category clears the filter (${CHAIRS} chairs)`);
  // 本月選品（首頁）也直接開商品頁
  await pg.goto(ORIGIN+"/");await settle(pg,2500);
  await pg.locator("#picksGrid .p-card").first().scrollIntoViewIfNeeded();
  await pg.locator("#picksGrid .p-card .p-card__media").first().click({position:{x:30,y:60}});await settle(pg,1500);
  ok(await pg.locator("#lightbox.open").count()===1&&!(await pg.locator(".sheet.open").count()),"phone: home picks open the product page directly");
  await pg.click(".lb-close");await settle(pg,900);
  const ov=await pg.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
  ok(!ov,"phone: no sideways scrolling");
  await ctx.close();
}

/* ── 電腦：欄數跟著寬度、照片框正方形、點商品直接開商品頁、左邊篩選 ── */
for(const [w,cols] of [[900,3],[1280,4],[1600,5],[2000,6]]){
  const ctx=await b.newContext({viewport:{width:w,height:900}}),store=await setup(ctx);
  const pg=await ctx.newPage();watch(pg);
  // 排序用：一件剛新增的、一件很早就有但剛改過價格的
  const chairs=[...store].filter(([k,p])=>/\/products\/[^/]+$/.test(k)&&p.mainCat==="cat-chair"&&p.status==="active").map(([,p])=>p);
  const older=chairs[3],fresh={...chairs[0],id:"freshone1",name:"剛到店裡的椅子",sortOrder:999,createdAt:Date.now(),updatedAt:Date.now()-5000};
  if(w===1280){
    store.set(`sitedata/hsshop-10bd9/products/${fresh.id}`,fresh);
    store.set(`sitedata/hsshop-10bd9/products/${older.id}`,{...older,price:"1234",updatedAt:Date.now()});
  }
  await pg.goto(ORIGIN+"/c/cat-chair");await settle(pg,2200);
  const g=await pg.evaluate(()=>{const cards=[...document.querySelectorAll("#productsGrid .product-card")].slice(0,12);const lefts=new Set(cards.map(c=>Math.round(c.getBoundingClientRect().left)));
    const sq=cards.every(c=>{const r=c.querySelector(".product-img-wrap").getBoundingClientRect();return Math.abs(r.width-r.height)<1.5});
    const inFrame=cards.every(c=>{const r=c.querySelector(".product-img-wrap").getBoundingClientRect();return [...c.querySelectorAll(".product-img-wrap img")].every(i=>{const q=i.getBoundingClientRect();return q.left>=r.left-.5&&q.right<=r.right+.5&&q.top>=r.top-.5&&q.bottom<=r.bottom+.5})});
    const oneLine=cards.every(c=>{const s=c.querySelector(".product-size");return s.scrollHeight<=parseFloat(getComputedStyle(s).lineHeight)*1.5});
    return {cols:lefts.size,sq,inFrame,oneLine,ov:document.documentElement.scrollWidth>innerWidth}});
  ok(g.cols===cols&&g.sq&&g.inFrame&&g.oneLine&&!g.ov,`desktop ${w}px: ${cols} columns, square photo frames, photos inside frames, size on one line, no overflow `+JSON.stringify(g));
  if(w===1280){
    ok(await pg.locator(".filter-fab").isHidden()&&await pg.locator("#sideFilter").isVisible(),"desktop: filter lives in the left column (no floating button)");
    // 滑過有好幾張照片的卡片：第二張還沒載好（假資料只有一張）時封面要留著，照片框不能變空白
    const multi=pg.locator("#productsGrid .product-card:has(.img-primary.has-secondary)").first();
    await multi.scrollIntoViewIfNeeded();await multi.hover();await settle(pg,800);
    const op=await multi.evaluate(c=>getComputedStyle(c.querySelector(".img-primary")).opacity);
    ok(op==="1","desktop: hovering a multi-photo card keeps the cover until the second photo has loaded (opacity "+op+")");
    await pg.mouse.move(5,5);
    await pg.locator("#productsGrid .product-card").nth(1).click();await settle(pg,1200);
    ok(await pg.locator("#lightbox.open").count()===1&&!(await pg.locator(".sheet.open").count()),"desktop: clicking a card opens the product page directly");
    ok(await pg.locator(".lb-dock").isHidden(),"desktop: no bottom dock on the product page");
    await pg.click(".lb-close");await settle(pg,800);
    ok(await pg.evaluate(()=>!document.getElementById("recentStrip").hidden),"desktop: recently viewed strip shows after viewing a product");
    // 全部：特色標籤、排序（排序時不分區）、清除
    await pg.locator('#catSidebar .cat-side-btn[data-main="全部"]').click();await settle(pg,900);
    const heads0=await pg.locator(".products-section-head").count();
    const cust=pg.locator('#sideFilter .filter-chip[data-filter-tag="custom"]');
    const n=await tagged("custom");
    await cust.click();await settle(pg,600);
    ok(await pg.locator("#productsGrid .product-card").count()===n,"desktop: tag filter in the left column ("+n+")");
    await pg.locator('#sideFilter .filter-chip[data-filter-tag="custom"]').click();await settle(pg,400);
    await pg.locator('#sideFilter .filter-chip[data-filter-sort="small"]').click();await settle(pg,600);
    const ws=await pg.evaluate(()=>[...document.querySelectorAll("#productsGrid .product-card .product-size")].slice(0,10).map(s=>parseFloat(s.textContent)));
    const asc=ws.filter(x=>!isNaN(x)).every((x,i,a)=>!i||a[i-1]<=x);
    ok(asc&&await pg.locator(".products-section-head").count()===0&&heads0>0,"desktop: 由小到大 sorts by width and drops the section headings "+ws.join(","));
    // 新到的商品（2026-12 建3）：照新增日期；只改過價格的舊商品不會跑到最前面，那是「最近更新」
    const first=sort=>pg.locator(`#sideFilter .filter-chip[data-filter-sort="${sort}"]`).click().then(()=>settle(pg,600)).then(()=>pg.evaluate(()=>[...document.querySelectorAll("#productsGrid .product-card")].slice(0,2).map(c=>c.dataset.pid)));
    const arrived=await first("arrived");
    ok(arrived[0]===fresh.id&&arrived[1]!==older.id,"desktop: 新到的商品 puts the newest product first, an edited old one stays where it was");
    ok((await first("new"))[0]===older.id,"desktop: 最近更新 puts the just-edited product first");
    await pg.locator("#sideFilter [data-filter-clear]").click();await settle(pg,600);
    ok(await pg.locator(".products-section-head").count()===heads0,"desktop: 清除 restores the normal list");
    await pg.screenshot({path:`${SHOTS}/list-ux-desktop.png`});
  }
  await ctx.close();
}
ok(errs.length===0,"no JS errors "+errs.slice(0,3).join(" | "));
ok.done();await b.close();
