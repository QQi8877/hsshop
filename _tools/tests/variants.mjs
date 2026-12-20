// 規格（2026-12）：同一件商品好幾種尺寸。商品頁先選規格再選顏色、尺寸排成一行跟著規格換、價格跟著換；
// 卡片寫最小規格＋「等 N 種」、價格不同加「起」；收藏清單記下選的規格／顏色；後台可以新增規格、寬深高自動用最小的
import {launch,setup,seedStore,ORIGIN,checker,ROOT} from "./lib.mjs";
import path from "node:path";
import {pathToFileURL} from "node:url";
const ok=checker();
const R=await import(pathToFileURL(path.join(ROOT,"shop-render.js")).href);
const SITE="sitedata/hsshop-10bd9";
const ID="3efss1uc"; // 四層附門收納櫃（有兩個顏色）
const store=await seedStore();
const P=store.get(`${SITE}/products/${ID}`);
Object.assign(P,{price:"2500",variants:[
  {name:"寬 60 cm",width:"60",depth:"30",height:"120",price:"3200"},
  {name:"寬 40 cm",width:"40",depth:"30",height:"120",price:""},
],dimensions:{width:"40",depth:"30",height:"120"},updatedAt:Date.now()+1e7});

// 1. 共用的顯示規則（產生靜態商品頁也用這份）
const site={catalog:store.get(SITE).catalog,pageText:{}};
const html=R.productInfoHtml(R.normalizeProduct(structuredClone(P)),site);
ok(html.indexOf("lb-vars")>0&&html.indexOf("lb-vars")<html.indexOf('class="lb-opts">'),"static page: 規格 comes before 顏色");
ok(html.includes("規格<span>：寬 60 cm")&&html.includes("60 × 30 × 120"),"static page: first spec selected, its size on one line");
ok(html.includes("（寬 × 深 × 高）")&&!html.includes('class="lb-dim-row"'),"size title has the axes note, no per-axis rows");
ok(html.includes("$ 3,200"),"static page: price follows the first spec");
ok(R.getSizeShort(P)==="40×30×120 cm 等 2 種","card size: smallest spec + 等 2 種");
ok(R.cardPriceHtml(P).includes("$ 2,500")&&R.cardPriceHtml(P).includes("起"),"card price: smallest spec's price + 起");
ok(R.getSizeShort({dimensions:{width:"56",depth:"46",height:"104"}})==="56×46×104 cm","products without specs unchanged");

const b=await launch();const errs=[];
const ctx=await b.newContext({viewport:{width:1366,height:860}});await setup(ctx,{store});
const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
pg.on("dialog",d=>d.accept());
await pg.goto(ORIGIN+"/#product-"+ID);
await pg.waitForSelector("#lightbox.open");await pg.waitForFunction(()=>document.querySelector("#lbInfo .lb-vars"),null,{timeout:10000});
const info=()=>pg.evaluate(()=>({label:document.querySelector("#lbInfo .lb-vars .lb-opts-k")?.textContent,
  line:document.querySelector("#lbInfo .lb-dim-line")?.textContent,price:document.querySelector("#lbInfo .lb-product-price")?.textContent}));
let s=await info();
ok(s.label==="規格：寬 60 cm"&&s.line.startsWith("60 × 30 × 120")&&s.price.includes("3,200"),"product page opens on the first spec: "+JSON.stringify(s));
await pg.click('#lbInfo .lb-var[data-var="1"]');await pg.waitForTimeout(200);
s=await info();
ok(s.label==="規格：寬 40 cm"&&s.line.startsWith("40 × 30 × 120")&&s.price.includes("2,500"),"click 寬 40: size and price change: "+JSON.stringify(s));
await pg.click('#lbInfo .lb-opt[data-opt="1"]');await pg.waitForTimeout(200);
await pg.click("#lbAskBtn");await pg.waitForTimeout(300);
const favOf=()=>pg.evaluate(id=>(JSON.parse(localStorage.getItem("xintong_favorites_v1")||"{}").items||[]).find(i=>i.id===id)||null,ID);
const item=await favOf();
ok(item&&item.spec==="寬 40 cm"&&item.color==="梧桐色","favorite remembers spec and colour: "+JSON.stringify(item));
await pg.click('#lbInfo .lb-var[data-var="0"]');await pg.waitForTimeout(200);
const fav2=await favOf();
ok(fav2?.spec==="寬 60 cm","changing spec after favoriting updates the favorite");
const choice=await pg.evaluate(()=>document.querySelector("#favoritesList .favorite-item-choice")?.textContent);
ok(choice==="寬 60 cm／梧桐色","favorites list shows the choice: "+choice);
const meta=await pg.evaluate(()=>document.querySelector("#favoritesList .favorite-item-meta")?.textContent||"");
ok(meta.includes("寬 60")&&meta.includes("高 120"),"favorites list shows the chosen spec's size: "+meta);
// 重新打開：照收藏的選好
await pg.goto(ORIGIN+"/p/"+ID);await pg.waitForSelector("#lightbox.open");await pg.waitForTimeout(1500);
s=await info();
ok(s.label==="規格：寬 60 cm","reopening a favorited product restores its spec");
// 列表卡片
await pg.goto(ORIGIN+"/c/cat-storage");await pg.waitForTimeout(1500);
const card=await pg.evaluate(name=>{const c=[...document.querySelectorAll("#productsGrid .product-card")].find(c=>c.querySelector(".product-name")?.textContent.trim()===name);
  return c?{size:c.querySelector(".product-size")?.textContent,price:c.querySelector(".product-price")?.textContent}:null},P.name);
ok(card&&card.size==="40×30×120 cm 等 2 種"&&card.price.includes("起"),"list card: "+JSON.stringify(card));

// 2. 後台：新增規格、寬深高自動用最小的、存檔
const apg=await ctx.newPage();apg.on("pageerror",e=>errs.push("admin: "+e.message));apg.on("dialog",d=>d.accept());
await apg.goto(ORIGIN+"/manage.html");await apg.waitForSelector("#tbody tr[data-id]");
const AID="4mluw50c";
await apg.evaluate(id=>openProductModal(id),AID);await apg.waitForSelector("#productModal.open");await apg.waitForTimeout(500);
const before=await apg.evaluate(()=>["pWidth","pDepth","pHeight"].map(id=>document.getElementById(id).value));
await apg.click('button:has-text("＋ 新增規格")');await apg.waitForTimeout(200);
const rows=apg.locator("#variantEditor .variant-row");
ok(await rows.count()===2,"first 新增規格 carries the current size into row 1 and adds row 2");
await rows.nth(0).locator('[data-k="name"]').fill("小");
await rows.nth(1).locator('[data-k="name"]').fill("大");
await rows.nth(1).locator('[data-k="width"]').fill("120");await rows.nth(1).locator('[data-k="depth"]').fill("50");await rows.nth(1).locator('[data-k="height"]').fill("60");
await rows.nth(1).locator('[data-k="price"]').fill("4800");
ok(await apg.locator("#pWidth").evaluate(e=>e.readOnly),"size boxes are locked while specs exist");
await apg.click("#productSaveBtn");await apg.waitForTimeout(1000);
const saved=store.get(`${SITE}/products/${AID}`);
ok(saved.variants?.length===2&&saved.variants[1].price==="4800"&&saved.variants[0].width===before[0],"variants saved: "+JSON.stringify(saved.variants));
ok(saved.dimensions.width===before[0]&&saved.dimensions.height===before[2],"product size = smallest spec");
ok(errs.length===0,"no page errors "+errs.join(" | "));
await b.close();
ok.done();
