// 收藏清單：
// 1. 件數少時每一格維持自己的高度；沒有商品編號；收起來時鍵盤 Tab 進不去
// 2. 合計寫清楚：幾件有標價、幾件要老闆報價
// 3. 同時開兩個分頁：後按的不會把另一頁剛收藏的蓋掉，另一頁的愛心、件數跟著換
// 4. 兩件以上有「一起比大小」，編號跟清單對得上；一件就沒有
// 5. 提示訊息不會被收藏清單蓋住
// 6. 全站的愛心都是開關：再按一次就取消，不會打開清單、也不會打開商品；說明跟著換
import {launch,setup,seedStore,ORIGIN,checker} from "./lib.mjs";
const ok=checker();
const b=await launch();const errs=[];
const products=[...await seedStore()].filter(([k])=>/\/products\/[^/]+$/.test(k)).map(([,v])=>v).filter(p=>p.status==="active");
const PRICED="15t3sbhy",A="25wiond0",B="4mluw50c";
const fav=ids=>`if(!localStorage.getItem("xintong_favorites_v1"))localStorage.setItem("xintong_favorites_v1",JSON.stringify({items:${JSON.stringify(ids)}.map(([id,qty])=>({id,qty,note:"",addedAt:Date.now()})),savedAt:Date.now()}))`;
async function open(w,h,ids,url="/"){
  const mob=w<761,ctx=await b.newContext({viewport:{width:w,height:h},...(mob?{isMobile:true,hasTouch:true}:{})});await setup(ctx);
  if(ids)await ctx.addInitScript(fav(ids));
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto(ORIGIN+url);await pg.waitForTimeout(2000);
  return {ctx,pg};
}
const panel=async pg=>{await pg.click(".favorites-fab");await pg.waitForTimeout(500)};
await Promise.all([
  ...[[1366,900],[390,844]].map(async([w,h])=>{
    const n=w<761?"mob":"desk",{ctx,pg}=await open(w,h,[[PRICED,2],[A,1],[B,1]]);
    ok(await pg.evaluate(()=>getComputedStyle(document.querySelector(".favorites-panel")).visibility)==="hidden",n+": closed list cannot be reached with Tab");
    await panel(pg);
    let s=await pg.evaluate(()=>({h:[...document.querySelectorAll("#favoritesList .favorite-item")].map(e=>Math.round(e.getBoundingClientRect().height)),text:document.getElementById("favoritesList").textContent,
      total:document.getElementById("favoritesTotal").textContent,sub:document.querySelector(".favorites-panel").textContent.match(/\d+ 項[^。]*?小時/)?.[0],
      nos:[...document.querySelectorAll(".fav-no")].map(e=>e.textContent),line:document.querySelector(".fav-line")?.textContent||""}));
    ok(s.h.every(v=>v<190),n+": items keep their own height "+s.h);
    ok(![PRICED,A,B].some(id=>s.text.includes(id)),n+": no product codes");
    ok(s.sub==="3 項・共 4 件・這台裝置保留 4 小時",n+": subtitle "+s.sub);
    ok(s.total==="合計2 件有標價，另外 2 件由老闆報價$ 10,000",n+": total says what it covers "+s.total);
    ok(s.nos.join()==="1,2,3"&&["一起比大小","大人","1","2","3"].every(t=>s.line.includes(t)),n+": size line-up with matching numbers "+JSON.stringify([s.nos,s.line]));
    // 拿掉到剩一件：高度不變、比大小不見、沒標價就沒有合計
    for(let i=0;i<2;i++){await pg.locator(".favorite-item-remove").first().click();await pg.waitForTimeout(250)}
    s=await pg.evaluate(()=>({h:Math.round(document.querySelector("#favoritesList .favorite-item").getBoundingClientRect().height),line:!!document.querySelector(".fav-line"),no:!!document.querySelector(".fav-no"),total:document.getElementById("favoritesTotal").textContent}));
    ok(s.h<190&&!s.line&&!s.no&&s.total==="",n+": one item left: same height, no line-up, no number, no total "+JSON.stringify(s));
    // 提示訊息在清單上面、按鈕上方
    await pg.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async()=>{}}}));
    await pg.click(".favorites-copy-btn");await pg.waitForTimeout(700);
    const t=await pg.evaluate(()=>{const el=document.getElementById("toast"),r=el.getBoundingClientRect(),f=document.getElementById("favoritesFooter").getBoundingClientRect();return {show:el.classList.contains("show"),above:r.bottom<=f.top,inside:r.left>=0&&r.right<=innerWidth,z:+getComputedStyle(el).zIndex>+getComputedStyle(document.querySelector(".favorites-panel")).zIndex}});
    ok(t.show&&t.above&&t.inside&&t.z,n+": message shows above the list's buttons "+JSON.stringify(t));
    await ctx.close();
  }),
  // 兩個分頁
  (async()=>{
    const {ctx,pg}=await open(1366,900,null);
    const p2=await ctx.newPage();p2.on("pageerror",e=>errs.push(e.message));await p2.goto(ORIGIN+"/");await p2.waitForTimeout(1800);
    const ids=await pg.$$eval("#productsGrid .favorite-btn",els=>els.slice(0,3).map(e=>e.dataset.favId));
    const heart=(p,i)=>p.locator(`#productsGrid [data-fav-id="${ids[i]}"]`);
    await heart(pg,0).click();await pg.waitForTimeout(300);
    ok((await p2.textContent("#favoritesCount")).trim()==="1"&&await heart(p2,0).evaluate(e=>e.classList.contains("active")),"the other tab's count and heart follow");
    await heart(p2,1).click();await p2.waitForTimeout(300);
    const saved=async()=>pg.evaluate(()=>JSON.parse(localStorage.getItem("xintong_favorites_v1")).items.map(i=>i.id));
    // 件數等愛心飛到了才換（約 0.7 秒），電腦忙的時候會更久一點：等到換好為止，最多 3 秒
    await pg.waitForFunction(()=>document.getElementById("favoritesCount").textContent.trim()==="2",null,{timeout:3000}).catch(()=>{});
    ok((await saved()).sort().join()===[ids[0],ids[1]].sort().join()&&(await pg.textContent("#favoritesCount")).trim()==="2","both tabs' favourites are kept "+await saved());
    // 分頁沒收到通知（例如整頁被瀏覽器留著）時，按的當下也會先拿最新的
    await pg.evaluate(id=>{const d=JSON.parse(localStorage.getItem("xintong_favorites_v1"));d.items.push({id,qty:3,note:"",addedAt:Date.now()});localStorage.setItem("xintong_favorites_v1",JSON.stringify(d))},ids[2]);
    await heart(pg,0).click();await pg.waitForTimeout(300);
    ok((await saved()).sort().join()===[ids[1],ids[2]].sort().join(),"tapping a heart starts from the newest saved list "+await saved());
    await ctx.close();
  })(),
  // 12 件：比大小畫得下，不會把面板撐寬
  (async()=>{
    const ids=products.filter(p=>p.dimensions?.width&&p.dimensions?.depth&&p.dimensions?.height&&p.dimFigure!=="none").slice(0,14).map(p=>[p.id,1]);
    const {ctx,pg}=await open(360,740,ids);await panel(pg);
    const s=await pg.evaluate(()=>{const svg=document.querySelector(".lineup-svg").getBoundingClientRect(),l=document.getElementById("favoritesList");return {w:svg.width,h:svg.height,fit:l.scrollWidth<=l.clientWidth,n:document.querySelectorAll(".fav-no").length}});
    ok(s.fit&&s.w<=320&&s.h>60&&s.n===14,"14 favourites on a small phone: line-up fits "+JSON.stringify(s));
    await ctx.close();
  })(),
]);
// 愛心按三次：收藏、取消、再收藏（首頁的本月選品、商品列表的卡片，手機和電腦）
await Promise.all([[1366,900,"/","#picks .p-card__fav"],[390,844,"/","#picks .p-card__fav"],[1366,900,"/c/cat-chair",".product-card .favorite-btn"],[390,844,"/c/cat-chair",".product-card .favorite-btn"]].map(async([w,h,url,sel])=>{
  const {ctx,pg}=await open(w,h,null,url),heart=pg.locator(sel).first(),seen=[];
  const look=()=>heart.evaluate(e=>[e.title,e.getAttribute("aria-label"),e.classList.contains("active")?"滿":"空",JSON.parse(localStorage.getItem("xintong_favorites_v1")||'{"items":[]}').items.length,document.getElementById("favoritesPanel").classList.contains("open")||document.getElementById("lightbox").classList.contains("open")?"跳走了":""].join());
  await heart.evaluate(e=>e.scrollIntoView({block:"center"}));await pg.waitForTimeout(600);seen.push(await look());
  for(let i=0;i<3;i++){await heart.click();await pg.waitForTimeout(400);seen.push(await look())}
  const on="取消收藏,取消收藏,滿,1,",off="加入收藏,加入收藏,空,0,";
  ok(seen.join("|")===[off,on,off,on].join("|"),`${w<761?"mob":"desk"} ${sel}: the heart is an on/off switch and says what the next tap does `+(seen.join("|")===[off,on,off,on].join("|")?"":JSON.stringify(seen)));
  await ctx.close();
}));
ok(!errs.length,"no page errors "+errs.slice(0,2).join(" | "));
await b.close();ok.done();
