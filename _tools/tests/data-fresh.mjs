// 三件事：
// 1. 收藏清單「用 LINE 詢價」按下去當下就開 LINE（只開一個分頁），清單短碼在背後存；存不成功時改給完整網址
// 2. 本月選品不滿 4 件（只選幾件、選的商品下架）自動用排序最前面的補滿
// 3. 前台不重讀整份商品：以 site.json 為底，只拿之後改過的商品（改名、下架、新上架都要對）
import {launch,setup,seedStore,ORIGIN,checker,dbStats} from "./lib.mjs";
const ok=checker();
const b=await launch();const errs=[];
const SITE="sitedata/hsshop-10bd9";
const DESK={viewport:{width:1280,height:800}};

async function open(store,url="/",opts={}){
  const ctx=await b.newContext({...DESK,...opts.ctx});
  await setup(ctx,{store,blockSiteJson:!!opts.blockSiteJson});
  await ctx.route("https://line.me/**",r=>r.fulfill({contentType:"text/html",body:"<h1>LINE</h1>"}));
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto(ORIGIN+url);await pg.waitForTimeout(2500);
  return {ctx,pg};
}
const pickIds=pg=>pg.$$eval("#picksGrid .p-card",els=>els.map(e=>e.dataset.pid));
const pickNames=pg=>pg.$$eval("#picksGrid .p-card__title",els=>els.map(e=>e.textContent.trim()));
// 商品列表一共幾件：商品格是分批畫的，先請它全部畫完再數
const total=pg=>pg.evaluate(()=>{document.dispatchEvent(new Event("hs:gridall"));return document.querySelectorAll("#productsGrid .product-card:not(.grid-ghost)").length});

/* ── 1. 用 LINE 詢價 ── */
{
  const store=await seedStore();
  const {ctx,pg}=await open(store);
  await pg.locator("#productsGrid .favorite-btn").nth(0).click();
  await pg.locator("#productsGrid .favorite-btn").nth(1).click();await pg.waitForTimeout(300);
  await pg.evaluate(()=>toggleFavoritesPanel(true));await pg.waitForTimeout(500);
  const tabs=[];ctx.on("page",p=>tabs.push(p));
  await pg.click("#favoritesInquireBtn");await pg.waitForTimeout(1500);
  ok(tabs.length===1,"LINE：只開一個分頁（實際 "+tabs.length+"）");
  const url=tabs[0]?.url()||"";
  ok(url.startsWith("https://line.me/R/oaMessage/"),"LINE：開的是 LINE 詢問網址");
  const code=(decodeURIComponent(url).match(/#w=([a-z0-9]+)/)||[])[1];
  ok(!!code,"LINE：訊息裡帶清單短碼");
  const saved=store.get(`${SITE}/wishlists/${code}`);
  ok(saved&&Array.isArray(saved.ids)&&saved.ids.length===2,"LINE：清單短碼有存進資料庫（2 件）");
  ok((await pg.textContent("#favoritesPreviewBubble")).includes("#w="+code),"LINE：預覽訊息跟送出去的一樣");
  // 老闆打開客人傳來的連結
  const p2=await ctx.newPage();await p2.goto(`${ORIGIN}/#w=${code}`);await p2.waitForTimeout(2500);
  ok(await p2.locator("#wishlistItems .favorite-item").count()===2,"LINE：打開清單連結看得到 2 件");
  // 複製清單連結：當下複製，短碼存好
  // 測試網址不是 https，瀏覽器不給剪貼簿：換成記下來的假剪貼簿
  await pg.evaluate(()=>{window.__copied=null;Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async t=>{window.__copied=t}}})});
  await pg.evaluate(()=>resetFavoritesPreview());await pg.waitForTimeout(300);
  await pg.click(".favorites-copy-btn");await pg.waitForTimeout(1200);
  const copied=await pg.evaluate(()=>window.__copied)||"";
  const code2=(copied.match(/#w=([a-z0-9]+)$/)||[])[1];
  ok(!!code2&&store.has(`${SITE}/wishlists/${code2}`),"複製連結：複製到短碼連結，而且存進資料庫");
  ok((await pg.textContent("#toast")).includes("已複製"),"複製連結：提示已複製");
  await ctx.close();
}
/* ── 1b. 清單存不進資料庫 ── */
{
  const {ctx,pg}=await open(null);
  await pg.locator("#productsGrid .favorite-btn").nth(0).click();await pg.waitForTimeout(300);
  await pg.evaluate(()=>toggleFavoritesPanel(true));await pg.waitForTimeout(500);
  ctx.__failWrites=true;
  const tabs=[];ctx.on("page",p=>tabs.push(p));
  await pg.click("#favoritesInquireBtn");await pg.waitForTimeout(1500);
  ok(tabs.length===1,"存不進去：LINE 照樣馬上開、只開一個");
  const bubble=await pg.textContent("#favoritesPreviewBubble");
  ok(bubble.includes("#wishlist=")&&!bubble.includes("#w="),"存不進去：預覽換成完整網址的訊息");
  ok((await pg.textContent("#toast")).includes("沒存好"),"存不進去：有提示");
  // 之後再送：直接用完整網址，不再試短碼
  await pg.evaluate(()=>resetFavoritesPreview());await pg.waitForTimeout(300);
  await pg.click("#favoritesInquireBtn");await pg.waitForTimeout(1200);
  ok(decodeURIComponent(tabs[1]?.url()||"").includes("#wishlist="),"存不進去：第二次直接用完整網址");
  await ctx.close();
}

/* ── 2. 本月選品補滿 4 件 ── */
{
  const store=await seedStore();
  const meta=store.get(SITE);
  const chosen=meta.layout.picksProductIds.slice();
  meta.layout.picksProductIds=chosen.slice(0,2);
  let {ctx,pg}=await open(store);
  let ids=await pickIds(pg);
  ok(ids.length===4,"選品只選 2 件：還是顯示 4 件（實際 "+ids.length+"）");
  ok(ids[0]===chosen[0]&&ids[1]===chosen[1],"選品只選 2 件：選的排前面、照選的順序");
  ok(new Set(ids).size===4,"選品只選 2 件：補上的不重複");
  await ctx.close();
  // 選了 4 件，其中 1 件後來封存
  meta.layout.picksProductIds=chosen.slice();
  const gone=store.get(`${SITE}/products/${chosen[1]}`);
  store.set(`${SITE}/products/${chosen[1]}`,{...gone,status:"archived",updatedAt:Date.now()});
  ({ctx,pg}=await open(store));
  ids=await pickIds(pg);
  ok(ids.length===4&&!ids.includes(chosen[1]),"選的 1 件下架：還是 4 件、下架的不出現");
  ok(ids[0]===chosen[0]&&ids[1]===chosen[2]&&ids[2]===chosen[3],"選的 1 件下架：其他選的照順序排前面");
  await ctx.close();
}

/* ── 3. 讀資料庫的次數、改過的商品 ── */
{
  const store=await seedStore();
  const s=dbStats();
  let r0=s.reads;
  let {ctx,pg}=await open(store);
  const before=await total(pg);
  const reads=s.reads-r0;
  console.log("首頁讀取筆數：",reads);
  ok(reads<=2,"沒有改過的商品：首頁只讀 2 筆以內（實際 "+reads+"）");
  // 同一台瀏覽器再來一次：一樣只讀 2、3 筆（以前回訪會把整份商品重讀一遍）；資料沒變就不重畫，畫面不會閃
  await pg.addInitScript(()=>{
    new MutationObserver(()=>{window.__first??=document.querySelector("#productsGrid .product-card[data-pid]")||undefined}).observe(document,{childList:true,subtree:true});
  });
  r0=s.reads;await pg.reload();await pg.waitForTimeout(2500);
  ok(s.reads-r0<=3,"回訪：也只讀 3 筆以內（實際 "+(s.reads-r0)+"）");
  ok(await pg.evaluate(()=>window.__first?.isConnected===true)&&await total(pg)===before,"回訪：資料沒變，商品列表不重畫");
  await ctx.close();
  // 後台改了一件的名稱、封存一件、新上架一件
  const picks=store.get(SITE).layout.picksProductIds;
  const now=Date.now();
  const renamed=store.get(`${SITE}/products/${picks[0]}`);
  store.set(`${SITE}/products/${picks[0]}`,{...renamed,name:"改過的名字測試",updatedAt:now});
  const archived=store.get(`${SITE}/products/${picks[1]}`);
  store.set(`${SITE}/products/${picks[1]}`,{...archived,status:"archived",updatedAt:now});
  store.set(`${SITE}/products/newone01`,{...renamed,id:"newone01",name:"新上架測試",sortOrder:-1,updatedAt:now});
  r0=s.reads;
  ({ctx,pg}=await open(store));
  const reads2=s.reads-r0;
  console.log("改了 3 件後首頁讀取筆數：",reads2);
  ok(reads2<=4,"改了 3 件：只多讀改過的那幾筆（實際 "+reads2+"）");
  ok((await pickNames(pg))[0]==="改過的名字測試","改名：首頁馬上看到新名字");
  ok(!(await pickIds(pg)).includes(picks[1]),"封存：首頁選品馬上拿掉");
  ok(await total(pg)===before,"新上架＋封存各一件：總件數不變（"+before+"）");
  await pg.evaluate(()=>{const i=document.getElementById("productSearch");i.value="新上架測試";i.dispatchEvent(new Event("input",{bubbles:true}))});
  await pg.waitForTimeout(800);
  ok(await pg.locator('#productsGrid .product-card[data-pid="newone01"]').count()===1,"新上架：搜尋得到");
  await ctx.close();
  // site.json 讀不到：照舊整份讀，結果一樣
  ({ctx,pg}=await open(store,"/",{blockSiteJson:true}));
  ok((await pickNames(pg))[0]==="改過的名字測試"&&await total(pg)===before,"site.json 讀不到：整份讀，結果一樣");
  await ctx.close();
  // 商品頁：從 Google 直接進一件剛改名的商品
  ({ctx,pg}=await open(store,`/p/${picks[0]}`));
  ok((await pg.textContent("#lightbox")).includes("改過的名字測試"),"商品頁：顯示最新名字");
  await ctx.close();
  // 剛封存商品的舊網址：提示已下架
  ({ctx,pg}=await open(store,`/p/${picks[1]}`));
  ok(new URL(pg.url()).pathname==="/","剛封存商品的網址：回到首頁");
  await ctx.close();
}
ok(!errs.length,"沒有程式錯誤："+errs.join(" | "));
await b.close();
ok.done();
