// 商品頁（整頁式）：
// 1. 照片一格一張左右滑：箭頭、小圓點、小圖、鍵盤 ← →、手指滑都會動，到頭就停；最後一格是「尺寸對照」；附近的照片才下載
// 2. 頂端一條：回商品列表、店名、收藏清單；分類連結、分享、收藏鈕下面三行（送貨、安裝、看實品）
// 3. 後面的網頁不能用 Tab 跳進去；正在打備註時按 ← → 不會換照片；關掉後列表停在原位
import {launch,setup,seedStore,ORIGIN,checker,SHOTS} from "./lib.mjs";
const ok=checker();
const b=await launch();const errs=[];
// 坐鞋櫃：圖庫放三張不同的照片
const ID="4mluw50c",G=`sitedata/hsshop-10bd9/products/${ID}/gallery/full`;
async function store3(){
  const store=await seedStore(),base=store.get(G).photos[0];
  store.set(G,{photos:[base,base.replace(/([^/]+)\.jpg$/,"aaa_$1.jpg"),base.replace(/([^/]+)\.jpg$/,"bbbb_$1.jpg")],photoOriginals:[],batchBackup:null});
  return store;
}
// 只有一張照片、尺寸沒填的商品
const noSize=[...await seedStore()].filter(([k])=>/\/products\/[^/]+$/.test(k)).map(([,v])=>v).find(p=>p.status==="active"&&(p.photos||[]).length===1&&!p.dimensions?.width&&!p.dimensions?.height).id;
const at=pg=>pg.evaluate(()=>{
  const track=document.getElementById("lbTrack"),dots=[...document.querySelectorAll("#lbDots button")];
  return {slide:Math.round(track.scrollLeft/track.clientWidth*100)/100,dot:dots.findIndex(d=>d.getAttribute("aria-current")==="true"),dots:dots.length,
    thumb:[...document.querySelectorAll(".lb-thumb")].findIndex(t=>t.classList.contains("active")),
    prev:!document.getElementById("lbPrev").disabled,next:!document.getElementById("lbNext").disabled};
});
const is=(s,i)=>s.slide===i&&s.dot===i;
// 手指從右往左滑過半個畫面
async function swipe(ctx,pg,y){
  const cdp=await ctx.newCDPSession(pg),send=(type,touchPoints)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints});
  await send("touchStart",[{x:320,y}]);
  for(let i=1;i<=12;i++){await send("touchMove",[{x:320-i*18,y}]);await pg.waitForTimeout(12)}
  await send("touchEnd",[]);
}
await Promise.all([["desk",{width:1366,height:820}],["mob",{width:390,height:844}]].map(async([name,vp])=>{
  const mob=name==="mob";
  const ctx=await b.newContext({viewport:vp,...(mob?{deviceScaleFactor:2,isMobile:true,hasTouch:true}:{})});await setup(ctx,{store:await store3()});
  // 測試網址不是 https，瀏覽器不給剪貼簿：換成記下來的假剪貼簿；手機再給一個假的分享選單
  await ctx.addInitScript(mob=>{
    Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async t=>{window.__copied=t}}});
    Object.defineProperty(navigator,"share",{configurable:true,value:mob?async d=>{window.__shared=d}:undefined});
  },mob);
  const asked=[];ctx.on("request",r=>{if(/bbbb_/.test(r.url())&&!/w_200/.test(r.url()))asked.push(r.url())});
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(name+": "+e.message));
  await pg.goto(ORIGIN+"/#product-"+ID);await pg.waitForTimeout(3200);
  ok(await pg.locator("#lightbox.open").count()===1,name+" opens");
  ok(await pg.locator(".lb-thumb").count()===3,name+" 3 thumbs");
  let s=await at(pg);
  ok(is(s,0)&&s.dots===4&&!s.prev&&s.next,name+" starts at photo 1: 3 dots + 尺寸對照, no way back "+JSON.stringify(s));
  ok((await pg.$$eval(".lb-thumb img",els=>els.every(e=>/w_200/.test(e.src)))),name+" thumbs download the small size");
  ok(asked.length===0,name+" the third photo waits until it is near");
  await pg.screenshot({path:`${SHOTS}/pageB-${name}-1.png`});
  await pg.click("#lbNext");await pg.waitForTimeout(900);
  s=await at(pg);ok(is(s,1)&&s.thumb===1&&s.prev,name+" arrow → photo 2 "+JSON.stringify(s));
  ok(asked.length>0,name+" photo 3 starts downloading at photo 2");
  await pg.locator(".lb-thumb").nth(2).click();await pg.waitForTimeout(900);
  s=await at(pg);ok(is(s,2),name+" thumb → photo 3 "+JSON.stringify(s));
  await pg.keyboard.press("ArrowLeft");await pg.waitForTimeout(900);
  s=await at(pg);ok(is(s,1),name+" keyboard ← → photo 2 "+JSON.stringify(s));
  if(mob){ // 手指真的滑一下
    await pg.evaluate(()=>document.getElementById("lightbox").scrollTo(0,0));
    const box=await pg.locator("#lbTrack").boundingBox();await swipe(ctx,pg,box.y+box.height/2);await pg.waitForTimeout(900);
    s=await at(pg);ok(is(s,2),"mob swipe → photo 3, exactly one "+JSON.stringify(s));
  }
  // 尺寸對照：最後一格，到頭就停、不繞回第一張
  await pg.click("#lbDots .is-cmp");await pg.waitForTimeout(900);
  s=await at(pg);ok(is(s,3)&&!s.next&&s.thumb===-1,name+" last slide is 尺寸對照, next stops "+JSON.stringify(s));
  await pg.keyboard.press("ArrowRight");await pg.waitForTimeout(500);
  ok(is(await at(pg),3),name+" → at the end stays");
  const cmp=await pg.evaluate(()=>({text:document.querySelector(".lb-cmp").textContent,box:(r=>[r.width,r.height])(document.querySelector(".lb-cmp svg").getBoundingClientRect())}));
  ok(["房門","大人","這件","210 cm","160 cm","45 cm"].every(t=>cmp.text.includes(t))&&cmp.box[0]>200,name+" comparison shows door, person, this one "+JSON.stringify(cmp));
  // 頂端一條、分類連結、分享；收藏按鈕下面沒有送貨、安裝、看實品（2026-12 老闆要求拿掉）
  const bar=await pg.evaluate(()=>{const l=document.querySelector(".lb-bar a.lb-logo"),r=l.getBoundingClientRect(),q=document.querySelector(".lb-bar").getBoundingClientRect();return {href:l.getAttribute("href"),text:l.textContent,off:Math.abs(r.left+r.width/2-(q.left+q.width/2)),fit:document.querySelector(".lb-bar").scrollWidth<=q.width+1}});
  ok(bar.href==="/"&&bar.text==="信通家俱行"&&bar.off<2&&bar.fit,name+" shop name in the middle of the top bar "+JSON.stringify(bar));
  ok((await pg.$$eval(".lb-product-cat a",els=>els.map(a=>a.getAttribute("href")))).every(h=>/^\/c\/(cat|sub)-/.test(h))&&await pg.locator(".lb-product-cat a").count()===2,name+" category line links to both category pages");
  const under=await pg.evaluate(()=>({next:document.querySelector(".lb-ask").nextElementSibling?.className||"",text:document.getElementById("lbInfo").textContent}));
  ok(/lb-similar-title|^$/.test(under.next)&&!/送貨|安裝費|看實品|營業中|已打烊|開門/.test(under.text),name+" nothing about delivery, installation or opening hours under the save button "+under.next);
  await pg.locator("[data-share]").scrollIntoViewIfNeeded();await pg.click("[data-share]");await pg.waitForTimeout(300);
  const shared=await pg.evaluate(()=>window.__shared?.url||window.__copied);
  ok(shared===`https://hsintong.cc/p/${ID}`,name+" share gives the product link ("+shared+")");
  if(!mob)ok((await pg.textContent("#toast.show")).includes("已複製"),"desk share says the link is copied");
  ok(!(await pg.textContent("#lbInfo")).includes(ID),name+" no product code on the page");
  // 後面的網頁不能用 Tab 跳進去；焦點不在按鈕上（不會一打開就有一圈藍框）
  ok(await pg.evaluate(()=>document.querySelector("main").inert&&document.querySelector("nav").inert&&!document.getElementById("lightbox").inert),name+" page behind is inert");
  // 收藏清單開著、正在打備註：← → 不換照片；Esc 只關最上面那一層
  await pg.locator("#lbAskBtn").scrollIntoViewIfNeeded();await pg.click("#lbAskBtn");await pg.waitForTimeout(400);
  await pg.click(".lb-bar-fav");await pg.waitForTimeout(500);
  const before=(await at(pg)).slide;
  await pg.locator(".favorite-item-note").first().click();await pg.keyboard.type("ab");await pg.keyboard.press("ArrowLeft");await pg.waitForTimeout(500);
  ok((await at(pg)).slide===before,name+" ← while typing a note keeps the photo");
  await pg.keyboard.press("Escape");await pg.waitForTimeout(500);
  ok(await pg.locator(".favorites-panel.open").count()===0&&await pg.locator("#lightbox.open").count()===1,name+" Esc closes only the favourites list");
  // 點版面留白不會關掉
  await pg.evaluate(()=>document.getElementById("lightbox").scrollTo(0,0));await pg.waitForTimeout(200);
  if(!mob)await pg.mouse.click(4,vp.height-6);await pg.waitForTimeout(300);
  ok(await pg.locator("#lightbox.open").count()===1,name+" margin click keeps page open");
  // 往下捲：資訊跟著捲，頂端的返回列還在
  await pg.evaluate(()=>document.getElementById("lightbox").scrollTo(0,500));await pg.waitForTimeout(400);
  ok(await pg.locator(".lb-close").isVisible(),name+" back bar stays");
  await pg.screenshot({path:`${SHOTS}/pageB-${name}-2.png`});
  await pg.click(".lb-close");await pg.waitForTimeout(900);
  ok(await pg.locator("#lightbox.open").count()===0&&await pg.evaluate(()=>!document.querySelector("main").inert),name+" back closes");
  // 從列表中間點商品：打開時焦點在商品頁本身，關掉後列表停在原位（「最近看過」多出來的高度會補回來）
  await pg.evaluate(()=>{localStorage.removeItem("hs_recent_v1");document.dispatchEvent(new Event("hs:gridall"))});await pg.waitForTimeout(400);
  const card=pg.locator("#productsGrid .product-card[data-pid]").nth(8);
  await card.scrollIntoViewIfNeeded();await pg.waitForTimeout(600);
  const y0=await card.evaluate(e=>e.getBoundingClientRect().top);
  await card.locator(".product-img-wrap").click();await pg.waitForTimeout(1300);
  ok(await pg.evaluate(()=>document.activeElement?.id==="lightbox"),name+" focus is on the page, not on a button");
  await pg.keyboard.press("Escape");await pg.waitForTimeout(900);
  const y1=await card.evaluate(e=>e.getBoundingClientRect().top);
  ok(await pg.locator("#lightbox.open").count()===0&&Math.abs(y1-y0)<3,`${name} esc closes, the list stays put (${Math.round(y0)} → ${Math.round(y1)})`);
  // 只有一張照片：有尺寸的商品剩「照片＋尺寸對照」；尺寸沒填齊的沒有箭頭、圓點
  await pg.goto(ORIGIN+"/#product-"+noSize);await pg.reload();await pg.waitForTimeout(1800);
  ok(await pg.locator("#lbNext").isHidden()&&await pg.locator("#lbDots button").count()===0&&await pg.locator(".lb-cmp").count()===0,name+" one photo without sizes: no arrows, no dots");
  await ctx.close();
}));
ok(errs.length===0,"no JS errors "+errs.slice(0,2).join("|"));
ok.done();await b.close();
