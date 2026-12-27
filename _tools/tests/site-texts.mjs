// 後台「網站文字」和「分類介紹」：
// 1. index.html 上標了 data-page-field 的字，跟 shop-render.js 的 TEXT_FIELDS 預設文字一樣（沒改過時畫面不會變）
// 2. 後台改過的字，前台、商品頁、收藏清單、分類介紹都換成新的
// 3. 每小時產生的靜態頁也直接寫好新的字
// 4. 後台「網站文字」表單照清單排出來，存了會寫進網站設定；分類管理的 📝 可以寫分類介紹
import {launch,setup,seedStore,ORIGIN,ROOT,checker} from "./lib.mjs";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {execSync,spawn} from "node:child_process";
import path from "node:path";
import os from "node:os";
const ok=checker();
const {TEXT_FIELDS,textOf,textHtml}=await import(path.join(ROOT,"shop-render.js"));

// 1. HTML 的字 = 預設文字，或每小時更新時寫進去的老闆文字（data/site.json 是同一次更新的資料）
const html=readFileSync(path.join(ROOT,"index.html"),"utf8");
const site0=JSON.parse(readFileSync(path.join(ROOT,"data/site.json"),"utf8"));
const keys=new Set(TEXT_FIELDS.map(f=>f.key));
ok(keys.size===TEXT_FIELDS.length,"text keys are unique");
const marks=[...html.matchAll(/<([a-zA-Z][\w-]*)(?=[^>]*\sdata-page-field="([^"]+)")[^>]*>(.*?)<\/\1>/g)];
ok(marks.length>=25,`index.html has the text markers (${marks.length})`);
const noYear=t=>t.replace(/20\d\d/g,"年"); // 過年後、每小時更新跑之前，HTML 上的年份會是去年的
const bad=marks.filter(m=>!keys.has(m[2])||![textHtml({},m[2]),textHtml(site0.meta.pageText,m[2])].map(noYear).includes(noYear(m[3]))).map(m=>m[2]);
ok(!bad.length,"every marked text is the default or the shop's own text "+bad.join(","));

// 頁尾「© 2026」每年自動換成今年（台北時間），老闆自己改過的字也一樣；創立年份、統編、電話裡的數字不動
{
  const at=(iso,own)=>textOf(own?{footerCopy:own}:{},"footerCopy",{now:new Date(iso)});
  ok(at("2026-12-31T15:59:00Z")==="© 2026 信通家俱行"&&at("2026-12-31T16:00:00Z")==="© 2027 信通家俱行","footer year changes at midnight Taipei time");
  ok(at("2028-03-01T00:00:00Z","© 1990–2026 信通・統編 20261234")==="© 1990–2028 信通・統編 20261234","footer year also follows in the shop's own words, other numbers stay");
}

// 店家改過的字（假資料庫）
const custom={navHome:"回首頁",picksTitle:"這個月推薦",lbBack:"返回列表",askBtn:"想要這件",askBtnDone:"清單裡有 {n} 件，去看看",
  favEmpty:"清單**空空的**\n快去逛逛",favSend:"用 LINE 問價",contactLead:"歡迎光臨門市",
  favPop:"收好了！",descTitle:"關於這件",footerCopy:"© 信通",contactLead:"歡迎光臨\n門市在文昌街",
  recentTitle:"剛剛看的"};
const CHAIR_INTRO="椅子介紹：各式餐椅、藤椅都有現貨。";
const SUB_INTRO="藤椅介紹：手工編織，透氣耐坐。";
const patchMeta=meta=>{
  meta.pageText={...(meta.pageText||{}),...custom};
  const chair=meta.catalog.find(c=>c.id==="cat-chair");chair.intro=CHAIR_INTRO;
  chair.subs.find(s=>s.id==="sub-4fkg0i44").intro=SUB_INTRO;
  return meta;
};

// 2. 前台
const b=await launch();const errs=[];
{
  const store=await seedStore();
  patchMeta(store.get("sitedata/hsshop-10bd9"));
  const ctx=await b.newContext({viewport:{width:390,height:844},hasTouch:true});await setup(ctx,{store,blockSiteJson:true});
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto(ORIGIN+"/c/cat-chair");await pg.waitForTimeout(2500);
  const t=await pg.evaluate(()=>({
    nav:[...document.querySelectorAll('[data-page-field="navHome"]')].map(e=>e.textContent),
    picks:document.querySelector('[data-page-field="picksTitle"]').textContent,
    lead:document.querySelector('[data-page-field="contactLead"]').textContent,
    copy:document.querySelector('[data-page-field="footerCopy"]').textContent,
    intro:document.getElementById("listingIntro").textContent}));
  ok(t.nav.length===2&&t.nav.every(x=>x==="回首頁"),"nav text (desktop + phone menu) "+t.nav);
  ok(t.picks==="這個月推薦"&&t.lead==="歡迎光臨門市在文昌街"&&t.copy==="© 信通","section texts replaced");
  ok((await pg.innerHTML('[data-page-field="contactLead"]'))==="歡迎光臨<br>門市在文昌街","line break in a page text shows as a new line");
  ok(t.intro===CHAIR_INTRO,"main category intro from admin: "+t.intro);
  await pg.locator('#catSidebar .cat-sub-btn[data-sub="sub-4fkg0i44"]').click();await pg.waitForTimeout(700);
  ok((await pg.textContent("#listingIntro"))===SUB_INTRO,"sub category intro from admin");
  // 收藏清單空的時候
  await pg.evaluate(()=>toggleFavoritesPanel(true));await pg.waitForTimeout(400);
  ok((await pg.innerHTML(".favorites-empty")).replace(/\s/g,"")==="清單<strong>空空的</strong><br>快去逛逛","empty favorites text keeps line breaks and bold");
  ok((await pg.textContent('[data-page-field="favSend"]'))==="用 LINE 問價","favorites send button");
  await pg.evaluate(()=>toggleFavoritesPanel(false));await pg.waitForTimeout(300);
  // 手機點商品直接開商品頁（沒有快速預覽）
  await pg.locator("#productsGrid .product-card").first().click();await pg.waitForTimeout(1200);
  ok(await pg.locator("#lightbox.open").count()===1&&!(await pg.locator(".sheet.open").count()),"phone: tapping a product opens the product page directly");
  const lb=await pg.evaluate(()=>({btn:document.querySelector("#lbAskBtn span").textContent,note:document.querySelector(".lb-ask-note"),favs:document.querySelectorAll("#lbInfo .lb-ask-btn,#lbInfo [onclick*='toggleLbFavorite']").length,
    back:document.querySelector(".lb-close").textContent,desc:document.querySelector(".lb-desc-title")?.textContent}));
  ok(lb.btn==="想要這件","ask button text");
  ok(!lb.note&&lb.favs===1,"product page has one favourite button and no explanation line under it (owner 2026-12)");
  ok(lb.back.includes("返回列表"),"back button text");
  ok(!lb.desc||lb.desc==="關於這件","description heading");
  await pg.click("#lbAskBtn");await pg.waitForTimeout(500);
  ok((await pg.textContent("#lbAskBtn span"))==="清單裡有 1 件，去看看","added state uses {n}");
  ok((await pg.textContent("#favPop span"))==="收好了！","已收藏 pop uses the shop's own words");
  await pg.click(".lb-close");await pg.waitForTimeout(700);
  ok((await pg.textContent("#recentStrip .recent-title"))==="剛剛看的","recently viewed title from admin");
  await ctx.close();
}
// 網站設定讀不到時：頁面上已經寫好的字（每小時更新寫進去的老闆文字）不能被換回預設
{
  const store=await seedStore();store.delete("sitedata/hsshop-10bd9");
  const ctx=await b.newContext({viewport:{width:390,height:844}});await setup(ctx,{store,blockSiteJson:true});
  await ctx.addInitScript(()=>document.addEventListener("DOMContentLoaded",()=>document.querySelectorAll('[data-page-field="navHome"]').forEach(e=>e.textContent="老闆的首頁")));
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto(ORIGIN+"/");await pg.waitForTimeout(2500);
  ok((await pg.textContent('[data-page-field="navHome"]'))==="老闆的首頁","texts already on the page are kept when site settings fail to load");
  await ctx.close();
}
// 過年之後打開（檔案上還是去年的年份）：頁尾換成新的一年
{
  const ctx=await b.newContext({viewport:{width:1280,height:900}});await setup(ctx);
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  await pg.clock.setFixedTime(new Date("2027-01-01T09:00:00+08:00"));
  await pg.goto(ORIGIN+"/");await pg.waitForTimeout(1800);
  ok((await pg.textContent('[data-page-field="footerCopy"]')).includes("© 2027"),"front page footer shows the new year");
  await ctx.close();
}
// 沒改過的店：還是原本的字
{
  const ctx=await b.newContext({viewport:{width:1366,height:900}});await setup(ctx);
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto(ORIGIN+"/c/cat-chair");await pg.waitForTimeout(2500);
  await pg.locator("#productsGrid .product-card").first().click();await pg.waitForTimeout(900);
  ok((await pg.textContent("#lbAskBtn span"))==="收藏這件，選好一起問","default ask button text unchanged");
  ok((await pg.textContent("#listingIntro")).startsWith("信通家俱行的椅子共"),"auto intro when admin left it blank");
  await ctx.close();
}

// 3. 每小時產生的頁面
{
  const tmp=mkdtempSync(path.join(os.tmpdir(),"hs-texts-"));
  const site=JSON.parse(readFileSync(path.join(ROOT,"data/site.json"),"utf8"));patchMeta(site.meta);
  writeFileSync(path.join(tmp,"site.json"),JSON.stringify(site));
  const port=String(8800+Math.floor(Math.random()*90));
  const db=spawn("node",[path.join(ROOT,"_tools/tests/fake-firestore.mjs"),path.join(tmp,"site.json"),port],{stdio:"ignore"});
  await new Promise(r=>setTimeout(r,800));
  try{execSync(`node _tools/build-pages.mjs --out "${tmp}/out"`,{cwd:ROOT,stdio:"ignore",env:{...process.env,FIRESTORE_BASE:`http://127.0.0.1:${port}`}})}finally{db.kill()}
  const cat=readFileSync(path.join(tmp,"out/c/cat-chair.html"),"utf8");
  const prod=readFileSync(path.join(tmp,"out/p",site.products.find(p=>p.status==="active").id+".html"),"utf8");
  ok(cat.includes(CHAIR_INTRO)&&cat.includes(`content="${CHAIR_INTRO}"`),"static category page has the intro (and Google description)");
  ok((cat.match(/data-page-field="navHome">回首頁</g)||[]).length===2,"static page nav text written in");
  ok(prod.includes(">想要這件<")&&!prod.includes("lb-ask-note")&&!prod.includes("lbFavoriteBtn"),"static product page has the ask button only");
  ok(cat.includes('data-page-field="contactLead">歡迎光臨<br>門市在文昌街<'),"static page keeps the line break");
  rmSync(tmp,{recursive:true,force:true});
}

// 4. 後台
{
  const ctx=await b.newContext({viewport:{width:1400,height:900}});const store=await setup(ctx);
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));pg.on("dialog",d=>d.accept());
  await pg.goto(ORIGIN+"/manage.html");await pg.waitForSelector("#tbody tr[data-id]");
  await pg.evaluate(()=>openPageTextManage());await pg.waitForTimeout(300);
  ok(await pg.locator("#pageTextFields [data-pt]").count()===TEXT_FIELDS.length,"admin form has every text");
  ok(await pg.getAttribute('#pageTextFields [data-pt="askBtn"]',"placeholder")==="收藏這件，選好一起問","placeholder shows the default");
  // 分組平常收起來：用搜尋框找到那一格（那一組會自己打開）
  ok(!(await pg.locator('#pageTextFields [data-pt="askBtn"]').isVisible()),"groups start collapsed");
  await pg.fill("#ptSearch","收藏這件");
  ok(await pg.locator('#pageTextFields [data-pt="askBtn"]').isVisible()&&await pg.locator("#pageTextFields .pt-field:visible").count()<6,"search finds the field and opens its group");
  await pg.fill('#pageTextFields [data-pt="askBtn"]',"喜歡就收藏");
  ok(await pg.locator('#pageTextFields .pt-field:has([data-pt="askBtn"]) .pt-changed').isVisible(),"the field is marked as changed");
  await pg.fill("#ptSearch","");
  ok(await pg.locator("#pageTextFields .pt-section[open]").count()===0,"clearing the search folds the groups again");
  await pg.check("#ptChangedOnly");
  const changedShown=await pg.locator("#pageTextFields .pt-field:visible [data-pt]").evaluateAll(els=>els.map(e=>e.value.trim()).every(Boolean));
  ok(changedShown&&await pg.locator('#pageTextFields [data-pt="askBtn"]').isVisible(),"「只看改過的」 shows only filled-in texts");
  await pg.uncheck("#ptChangedOnly");
  await pg.fill("#ptSearch","探索商品");
  await pg.fill('#pageTextFields [data-pt="heroCta"]',"");
  await pg.evaluate(()=>savePageTextManage());await pg.waitForTimeout(600);
  const meta=store.get("sitedata/hsshop-10bd9");
  ok(meta.pageText.askBtn==="喜歡就收藏"&&!("heroCta" in meta.pageText),"saved texts (blank = default, not stored)");
  ok(!("fbTitle" in meta.pageText)&&!("productsTitle" in meta.pageText),"old unused text fields are cleaned on save");
  // 分類介紹
  await pg.evaluate(()=>openCategoryManage());await pg.waitForTimeout(300);
  const row=pg.locator('.catmgr-main-row[data-cat-id="cat-table"]');
  await row.locator('.catmgr-row-top button[title^="分類介紹"]').click();
  const ta=row.locator(".catmgr-intro textarea").first();
  ok((await ta.getAttribute("placeholder")).startsWith("信通家俱行的桌子共"),"intro placeholder shows the automatic text");
  // 灰色那段要跟前台真的會顯示的自動介紹一字不差
  const front=await (async()=>{const c=await b.newContext();await setup(c);const p=await c.newPage();await p.goto(ORIGIN+"/c/cat-table");await p.waitForTimeout(2500);const t=await p.textContent("#listingIntro");await c.close();return t})();
  ok(await ta.getAttribute("placeholder")===front,"admin automatic intro = what the front shows");
  await ta.fill("桌子介紹測試");
  await pg.evaluate(()=>closeCategoryManage());await pg.waitForTimeout(600);
  ok(store.get("sitedata/hsshop-10bd9").catalog.find(c=>c.id==="cat-table").intro==="桌子介紹測試","category intro saved");
  // 分類列只有按住「⠿」才能拖（在輸入框裡反白文字不會變成拖動整列）
  await pg.evaluate(()=>openCategoryManage());await pg.waitForTimeout(300);
  const order=()=>pg.$$eval("#catmgrList .catmgr-main-row",r=>r.map(x=>x.dataset.catId).join());
  const drag=async (from,to)=>{const a=await from.boundingBox(),z=await to.boundingBox();await pg.mouse.move(a.x+a.width/2,a.y+a.height/2);await pg.mouse.down();await pg.mouse.move(z.x+z.width/2,z.y+z.height/2,{steps:8});await pg.mouse.up();await pg.waitForTimeout(150)};
  const cats=pg.locator("#catmgrList .catmgr-main-row"),before=await order();
  await drag(cats.nth(0).locator(".catmgr-row-top input"),cats.nth(0).locator(".catmgr-sub-row input").first());
  ok(await order()===before,"dragging inside a name box selects text, it does not move the category");
  await drag(cats.nth(0).locator(".catmgr-row-top .drag-handle"),cats.nth(1).locator(".catmgr-row-top .drag-handle"));
  const [first,second]=before.split(",");
  ok((await order()).startsWith(`${second},${first},`)||(await order())===`${second},${first}`,"dragging the ⠿ handle moves the category "+await order());
  await pg.evaluate(()=>closeModal("catMgrModal"));
  await ctx.close();
}
ok(!errs.length,"no page errors "+errs.join(" | "));
await b.close();ok.done();
