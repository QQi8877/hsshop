// 全站思源黑體，數字和英文用 Inter（老闆選的）：
// 1. 瘦身後的小檔案、標點檔、字單都在，而且真的是小檔案（不會不小心把 1MB 的完整字型給客人下載）；
//    明體只收店名、首頁大標的字，只有十幾 KB
// 2. 網頁的字用的是內嵌的 "HS Inter"（數字、英文）＋"HS Sans"（中文），而且有載入；完整字型不會被下載
// 3. 畫面上看得到的每個字（列表、篩選、商品頁、收藏清單）都在字單裡，不會有字掉回裝置內建的字型
// 4. 打開網頁不會「字先小後大」（2026-11 老闆反映）：第一個畫面用到的字型檔都有 preload、而且都用得到；
//    思源字型用 font-display:block（下載完才顯示，不先用裝置內建的字）；網路很慢時 1.5 秒後改用內建字（fonts-late），
//    下載完再換回來；網路正常時不會出現 fonts-late。店名的明體也一樣（brand-late），不會空白到瀏覽器放棄的 3 秒
import {launch,setup,ORIGIN,ROOT,checker,openCard} from "./lib.mjs";
import {readFileSync,statSync,existsSync,readdirSync} from "node:fs";
import path from "node:path";
const ok=checker();
const F=f=>path.join(ROOT,"fonts",f);
const kb=f=>existsSync(f)?Math.round(statSync(f).size/1024):"-";
for(const w of [400,500,600]){
  const sub=F(`noto-sans-tc-${w}-sub.woff2`),punct=F(`noto-sans-tc-${w}-punct.woff2`),serif=F(`noto-serif-tc-${w}-sub.woff2`);
  ok(existsSync(sub)&&statSync(sub).size<250*1024,`sans ${w} subset exists and is small (${kb(sub)} KB)`);
  ok(existsSync(punct)&&statSync(punct).size<30*1024,`sans ${w} punctuation file exists and is small`);
  ok(existsSync(serif)&&statSync(serif).size<40*1024,`serif ${w} subset only has the shop-name characters (${kb(serif)} KB)`);
}
ok(existsSync(F("inter-latin.woff2"))&&statSync(F("inter-latin.woff2")).size<24*1024,`Inter only has digits, latin letters and half-width punctuation (${kb(F("inter-latin.woff2"))} KB)`);
const chars=new Set(readFileSync(F("site-chars.txt"),"utf8"));
ok(chars.size>500,"site-chars.txt lists the site's characters ("+chars.size+")");
const brandChars=new Set(readFileSync(F("heading-chars.txt"),"utf8"));
const heroTitle=JSON.parse(readFileSync(path.join(ROOT,"data/site.json"),"utf8")).meta?.pageText?.heroTitle||"";
ok([..."信通家俱行"+heroTitle].every(c=>brandChars.has(c)),"heading-chars.txt has the shop name and the hero title");
// 「本月選品」「購買須知」「聯繫我們」三個大標題也用明體（2026-12 B7），字要在字單裡（老闆改過標題就用他的字）
const pt=JSON.parse(readFileSync(path.join(ROOT,"data/site.json"),"utf8")).meta?.pageText||{};
const heads=(pt.picksTitle||"本月選品")+(pt.buyTitle||"購買須知")+(pt.contactTitle||"聯繫我們");
ok([...heads].every(c=>brandChars.has(c)),"heading-chars.txt has the three section headings ("+heads+")");
const missing=text=>[...new Set([...text].filter(c=>!/\s/.test(c)&&!chars.has(c)))].join("");

const EMBEDDED=/^"?HS Inter"?, ?"?HS Sans/; // 數字、英文先找 Inter，中文 Inter 沒有，用思源黑體
const b=await launch();const errs=[];
for(const [name,vp] of [["mob",{width:390,height:844}],["desk",{width:1280,height:900}]]){
  const ctx=await b.newContext({viewport:vp,hasTouch:name==="mob",isMobile:name==="mob"});await setup(ctx);
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto(ORIGIN+"/c/cat-chair");await pg.waitForTimeout(2500);
  const f=await pg.evaluate(async()=>{await document.fonts.ready;
    const faces=[...document.fonts].filter(x=>x.family.replace(/["']/g,"")==="HS Sans");
    return {body:getComputedStyle(document.body).fontFamily,title:getComputedStyle(document.getElementById("listingTitle")).fontFamily,
      loaded:faces.filter(x=>x.status==="loaded").map(x=>x.weight),
      res:performance.getEntriesByType("resource").map(e=>e.name).filter(n=>/\/fonts\//.test(n)).map(n=>n.replace(/^.*\/fonts\//,""))}});
  ok(EMBEDDED.test(f.body)&&EMBEDDED.test(f.title),`${name}: page text and titles use the embedded Inter + HS Sans (${f.body.slice(0,30)})`);
  ok(f.loaded.includes("400"),`${name}: HS Sans 400 is loaded (${f.loaded.join(",")})`);
  ok(f.res.some(n=>/noto-sans-tc-400-sub/.test(n))&&f.res.some(n=>/noto-sans-tc-\d+-punct/.test(n)),`${name}: subset + punctuation files downloaded (${f.res.join(" ")})`);
  ok(!f.res.some(n=>/^noto-sans-tc-\d+\.woff2/.test(n)),`${name}: the 1MB full sans font is not downloaded`);
  let text=await pg.evaluate(()=>document.body.innerText);
  if(name==="mob"){
    // 手機點商品直接開商品頁；在商品頁按收藏，順便收第一次收藏提示的字
    await openCard(pg,pg.locator("#productsGrid .product-card").nth(1),1300);
    await pg.evaluate(()=>document.getElementById("lbAskBtn").scrollIntoView({block:"center"}));await pg.waitForTimeout(300);
    await pg.locator("#lbAskBtn").click();await pg.waitForTimeout(400);
    text+=await pg.evaluate(()=>document.getElementById("favPop")?.innerText||"");
  }else{
    await openCard(pg,pg.locator("#productsGrid .product-card").nth(1),1300);
  }
  text+=await pg.evaluate(()=>document.getElementById("lightbox").innerText);
  await pg.evaluate(()=>toggleFavoritesPanel(true));await pg.waitForTimeout(500);
  text+=await pg.evaluate(()=>document.getElementById("favoritesPanel").innerText);
  await pg.evaluate(()=>toggleFavoritesPanel(false));await pg.waitForTimeout(300);
  await pg.click(".lb-close");await pg.waitForTimeout(700);
  if(name==="mob"){
    await pg.locator('#catSidebar .cat-side-btn[data-main="cat-storage"]').click();await pg.waitForTimeout(900);
    // 換分類後停在商品列表開頭：「篩選」鈕直接看得到（不用先往上捲）
    await pg.locator(".filter-fab.show").click({timeout:4000});await pg.waitForTimeout(500);
    text+=await pg.evaluate(()=>document.querySelector(".sheet.open")?.innerText||"");
  }
  const miss=missing(text);
  ok(!miss,`${name}: every character on screen is in the font's character list ${miss?"(missing: "+miss+")":""}`);
  await ctx.close();
}

// 4. 打開網頁時的字型：首頁、分類頁、商品頁（電腦）＋首頁（手機）
const WANT=["inter-latin","noto-serif-tc-600-sub","noto-sans-tc-400-sub","noto-sans-tc-500-sub","noto-sans-tc-600-sub","noto-sans-tc-400-punct","noto-sans-tc-600-punct"];
const prod="/p/"+readdirSync(path.join(ROOT,"p")).find(f=>f.endsWith(".html")).replace(/\.html$/,"");
const base=s=>s.replace(/^.*\/|\.woff2$/g,"");
// 記下 <html> 有沒有出現過 fonts-late／brand-late（這時 <html> 可能還沒建好，所以盯整份文件）
const watchLate=()=>{new MutationObserver(()=>{const c=document.documentElement?.classList;if(c?.contains("fonts-late"))window.__late=true;if(c?.contains("brand-late"))window.__brandLate=true})
  .observe(document,{subtree:true,attributes:true,attributeFilter:["class"]})};
// 分類頁、商品頁是照 index.html 產生的：還沒重新產生（專案資料夾裡的是舊的，每小時更新才會換）就跳過，
// 用 stage.mjs 做出來的資料夾測才準
const preloadsIn=f=>[...readFileSync(path.join(ROOT,f),"utf8").matchAll(/<link rel="preload" as="font"[^>]*href="([^"]+)"/g)].map(m=>m[1]).join(" ");
for(const [name,url] of [["desk","/"],["desk","/c/cat-chair"],["desk",prod],["mob","/"]]){
  if(url!=="/"&&preloadsIn(url.slice(1)+".html")!==preloadsIn("index.html")){console.log(`skip ${url}: not regenerated from the current index.html yet`);continue}
  const mob=name==="mob";
  const ctx=await b.newContext({viewport:mob?{width:390,height:844}:{width:1280,height:900},hasTouch:mob,isMobile:mob});await setup(ctx);
  await ctx.addInitScript(watchLate);
  const pg=await ctx.newPage();const warn=[];
  pg.on("pageerror",e=>errs.push(e.message));
  pg.on("console",m=>{if(/preload/i.test(m.text()))warn.push(m.text().slice(0,110))});
  await pg.goto(ORIGIN+url);await pg.waitForTimeout(4500);   // 沒用到的 preload，瀏覽器在網頁載入完幾秒後會提出警告
  const r=await pg.evaluate(()=>({
    preloads:[...document.querySelectorAll("link[rel=preload][as=font]")].map(l=>l.getAttribute("href")),
    fetched:performance.getEntriesByType("resource").filter(e=>/\/fonts\//.test(e.name)).map(e=>[e.name,e.initiatorType]),
    display:[...document.fonts].map(f=>[f.family.replace(/["']/g,""),f.display]),
    late:!!window.__late||document.documentElement.classList.contains("fonts-late"),
    brandLate:!!window.__brandLate||document.documentElement.classList.contains("brand-late")}));
  const tag=`${name} ${url}`;
  if(url==="/"&&!mob)ok(JSON.stringify(r.preloads.map(base).sort())===JSON.stringify(WANT.slice().sort()),"the fonts used on the first screen are preloaded ("+r.preloads.map(base).join(" ")+")");
  const notPre=WANT.filter(f=>!r.fetched.some(([n,how])=>base(n)===f&&how==="link"));
  ok(!notPre.length,`${tag}: first-screen fonts come from the preload ${notPre.length?"(not preloaded: "+notPre.join(" ")+")":""}`);
  ok(!warn.length,`${tag}: no unused / mismatched preload warnings ${warn.join(" | ")}`);
  if(url==="/"&&!mob){
    const bad=r.display.filter(([fam,d])=>/^HS (Sans|Serif|Inter)$/.test(fam)?d!=="block":fam==="Noto Serif TC"?d!=="swap":false);
    ok(!bad.length&&r.display.some(([f])=>f==="HS Sans"),"思源 fonts use font-display:block, the full serif fallback keeps swap "+JSON.stringify(bad.slice(0,3)));
  }
  ok(!r.late&&!r.brandLate,`${tag}: normal network never falls back to the device font (no fonts-late / brand-late)`);
  await ctx.close();
}
// 很慢的網路：黑體的小檔案晚 2.6 秒才到。1.5 秒後先用裝置內建的字顯示（不讓客人對著沒有字的畫面等），到了再換回來
{
  const ctx=await b.newContext({viewport:{width:1280,height:900}});await setup(ctx);
  await ctx.route(/\/fonts\/noto-sans-tc-\d+-sub\.woff2$/,async r=>{await new Promise(res=>setTimeout(res,2600));return r.fallback()});
  await ctx.addInitScript(watchLate);
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto(ORIGIN+"/",{waitUntil:"commit"});
  const at=async ms=>{await pg.waitForFunction(t=>performance.now()>t,ms,{timeout:15000});
    return pg.evaluate(()=>({late:document.documentElement.classList.contains("fonts-late"),hero:document.documentElement.classList.contains("hero-pending"),
      body:getComputedStyle(document.body).fontFamily,title:getComputedStyle(document.querySelector(".listing-title")||document.body).fontFamily}))}; // 用黑體的標題（「本月選品」2026-12 起改用明體）
  const early=await at(900);
  ok(!early.late,"slow network: still waiting for 思源黑體 before 1.5 s (no device font yet)");
  const mid=await at(1900);
  ok(await pg.evaluate(()=>window.__late===true),"slow network: the fonts-late watcher notices the switch (so the normal-network check above is meaningful)");
  ok(mid.late&&!/HS (Sans|Inter)/.test(mid.body)&&!/HS (Sans|Inter)/.test(mid.title),`slow network: after 1.5 s the text uses the device font (${mid.body.slice(0,24)})`);
  ok(!mid.hero,"slow network: the hero text is shown after 1.5 s");
  const end=await at(4200);
  ok(!end.late&&EMBEDDED.test(end.body)&&EMBEDDED.test(end.title),"slow network: once the fonts arrive it switches back to Inter + 思源黑體");
  await ctx.close();
}
// 店名的明體晚 2.6 秒才到：1.5 秒後店名、首頁大標先用裝置內建的明體（不會空白到瀏覽器放棄的 3 秒），到了再換回來
{
  const ctx=await b.newContext({viewport:{width:1280,height:900}});await setup(ctx);
  await ctx.route(/\/fonts\/noto-serif-tc-600-sub\.woff2$/,async r=>{await new Promise(res=>setTimeout(res,2600));return r.fallback()});
  await ctx.addInitScript(watchLate);
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto(ORIGIN+"/",{waitUntil:"commit"});
  const at=async ms=>{await pg.waitForFunction(t=>performance.now()>t,ms,{timeout:15000});
    return pg.evaluate(()=>({late:document.documentElement.classList.contains("brand-late"),sansLate:document.documentElement.classList.contains("fonts-late"),
      logo:getComputedStyle(document.querySelector(".nav-logo")).fontFamily,title:getComputedStyle(document.querySelector(".hero-title")).fontFamily}))};
  const early=await at(900);
  ok(!early.late,"slow serif: still waiting for the shop-name font before 1.5 s");
  const mid=await at(1900);
  ok(mid.late&&!mid.sansLate&&!/HS Serif/.test(mid.logo)&&!/HS Serif/.test(mid.title),`slow serif: after 1.5 s the shop name and hero title use the device serif (${mid.title.slice(0,26)}), body text keeps 思源黑體`);
  const end=await at(4200);
  ok(!end.late&&/^"?HS Serif/.test(end.title),"slow serif: once it arrives the shop name switches back to 思源明體");
  await ctx.close();
}
ok(!errs.length,"no page errors "+errs.slice(0,2).join(" | "));
ok.done();await b.close();
