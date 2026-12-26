// 搜尋：
// 1. 搜尋中選分類、按「首頁」：離開搜尋，標題和商品對得上（以前標題寫桌子、下面還是搜尋結果）
// 2. 標題寫搜尋什麼、找到幾件；左邊分類跟著選「全部」；不同寫法也找得到（折疊／摺疊、籐／藤、60 公分、高腳椅）；
//    一件都沒有時改列接近的，連接近的都沒有才說找不到
// 3. 打字時搜尋框下面的建議：整個分類、幾件商品、看全部；↑↓ Enter Esc、點了會動；注音還沒選字之前不搜
import {launch,setup,seedStore,ORIGIN,checker} from "./lib.mjs";
const ok=checker();
const b=await launch();const errs=[];
const products=[...await seedStore()].filter(([k])=>/\/products\/[^/]+$/.test(k)).map(([,v])=>v);
const byId=id=>products.find(p=>p.id===id);
const state=pg=>pg.evaluate(()=>{
  const box=document.getElementById("searchSug");
  return {title:document.querySelector("#listingTitle").textContent.replace(/\s+/g,""),
    ids:[...document.querySelectorAll("#productsGrid .product-card[data-pid]:not(.grid-ghost)")].map(c=>c.dataset.pid),
    note:document.querySelector(".grid-note")?.textContent||"",empty:document.querySelector(".grid-empty")?.textContent||"",
    side:document.querySelector("#catSidebar .cat-side-btn.active")?.dataset.main,
    q:document.getElementById("productSearch").value,url:location.pathname,
    sug:box.hidden?null:[...box.children].map(r=>r.textContent),at:[...box.children].findIndex(r=>r.getAttribute("aria-selected")==="true")};
});
async function open(w,h,url="/"){
  const mob=w<761;
  const ctx=await b.newContext({viewport:{width:w,height:h},...(mob?{isMobile:true,hasTouch:true}:{})});await setup(ctx);
  const pg=await ctx.newPage();pg.on("pageerror",e=>errs.push(e.message));
  await pg.goto(ORIGIN+url);await pg.waitForTimeout(2000);
  const type=async(text,wait=700)=>{await pg.fill("#productSearch","");await pg.click("#productSearch");await pg.keyboard.insertText(text);await pg.waitForTimeout(wait)};
  const all=()=>pg.evaluate(()=>document.dispatchEvent(new Event("hs:gridall")));
  return {ctx,pg,type,all};
}
await Promise.all([
  // 1、2：搜尋結果和離開搜尋（電腦、手機）
  ...[[1366,820],[390,844]].map(async([w,h])=>{
    const n=w<761?"mob":"desk",{ctx,pg,type,all}=await open(w,h,w<761?"/c/cat-chair":"/");
    await type("藤椅");await all();
    let s=await state(pg);
    ok(s.title==="搜尋「藤椅」找到11件"&&s.ids.length===11&&s.side==="全部",`${n}: title says what was searched and how many ${JSON.stringify([s.title,s.ids.length,s.side])}`);
    await pg.keyboard.press("Enter");await pg.waitForTimeout(300);
    await pg.locator('#catSidebar [data-main="cat-table"]').first().click();await pg.waitForTimeout(700);await all();
    s=await state(pg);
    ok(s.title==="桌子"&&s.q===""&&s.ids.length>0&&s.ids.every(id=>byId(id).mainCat==="cat-table"),`${n}: choosing 桌子 leaves the search ${JSON.stringify([s.title,s.q,s.ids.length])}`);
    ok(!(await pg.textContent("#listingIntro")).includes("搜尋")&&await pg.locator("#searchClearBtn").isHidden(),`${n}: search box is cleared`);
    for(const [q,count] of [["折疊桌",9],["籐椅",11],["櫃子",13],["高腳椅",2],["60公分",10]]){
      await type(q,450);await all();s=await state(pg);
      ok(s.ids.length===count&&s.title.includes(`找到${count}件`),`${n}: 「${q}」 finds ${count} (${s.ids.length}, ${s.title})`);
    }
    await type("雙人沙發床",450);s=await state(pg);
    ok(s.note.includes("雙人沙發床")&&s.ids.length>0&&!s.title.includes("找到"),`${n}: nothing matches → says so and lists the closest ones ${JSON.stringify([s.note,s.ids.length])}`);
    await type("<b>zzz</b>",450);s=await state(pg);
    ok(s.ids.length===0&&s.empty.includes("<b>zzz</b>")&&await pg.locator("#listingTitle b,.grid-empty b").count()===0,`${n}: nothing at all → plain message, typed text is shown as text ${JSON.stringify(s.empty)}`);
    await pg.keyboard.press("Enter");
    if(n==="desk")await pg.click('nav a[data-home].nav-logo');
    else{await pg.click("#navHamburger");await pg.waitForTimeout(400);await pg.click("#navLinksMobile [data-home]")}
    await pg.waitForTimeout(900);s=await state(pg);
    ok(s.q===""&&s.url==="/"&&s.title==="全部"&&await pg.evaluate(()=>scrollY)===0&&await pg.locator("#picks").isVisible(),`${n}: 首頁 leaves the search and goes to the top ${JSON.stringify([s.q,s.url,s.title])}`);
    await ctx.close();
  }),
  // 3：建議清單，電腦用鍵盤
  (async()=>{
    const {ctx,pg,type}=await open(1366,820);
    await type("藤椅");let s=await state(pg);
    ok(s.sug?.length===6&&/^藤椅整個分類，11 件$/.test(s.sug[0])&&s.sug.at(-1)==="看全部 11 件"&&s.at===-1,"suggestions: category, 4 products, see all "+JSON.stringify(s.sug));
    ok(await pg.locator("#searchSug .sug-row mark").count()>=4,"suggestions mark the matching characters");
    await pg.keyboard.press("ArrowDown");await pg.keyboard.press("ArrowDown");s=await state(pg);
    ok(s.at===1&&await pg.getAttribute("#productSearch","aria-activedescendant")==="sug-1","↓ ↓ selects the first product");
    const pid=await pg.getAttribute("#sug-1","data-pid");
    await pg.keyboard.press("Enter");await pg.waitForTimeout(900);
    ok(await pg.locator("#lightbox.open").count()===1&&pg.url().endsWith("/p/"+pid),"Enter opens that product "+pg.url());
    await pg.keyboard.press("Escape");await pg.waitForTimeout(800);s=await state(pg);
    ok(!s.sug&&s.q==="藤椅"&&await pg.locator("#lightbox.open").count()===0,"closing the product goes back to the results, suggestions stay closed");
    await pg.click("#productSearch");await pg.waitForTimeout(200);ok((await state(pg)).sug?.length===6,"clicking the box shows them again");
    await pg.keyboard.press("ArrowUp");ok((await state(pg)).at===5,"↑ goes to the last row");
    await pg.keyboard.press("Escape");s=await state(pg);ok(!s.sug&&s.q==="藤椅","Esc closes the suggestions only");
    await type("摺疊");await pg.locator("#searchSug .sug-cat").click();await pg.waitForTimeout(700);s=await state(pg);
    ok(s.title==="桌子»摺疊桌"&&s.q===""&&!s.sug,"clicking the category row opens that category "+s.title);
    await type("書");await pg.mouse.click(700,700);await pg.waitForTimeout(300);ok(!(await state(pg)).sug,"clicking elsewhere closes them");
    await pg.keyboard.press("Escape");await ctx.close();
  })(),
  // 3：建議清單，手機用手指；注音還沒選字之前不搜
  (async()=>{
    const {ctx,pg,type}=await open(390,844);
    await pg.click("#productSearch");
    await pg.evaluate(()=>{const i=document.getElementById("productSearch");i.value="ㄊㄥˊ";i.dispatchEvent(new InputEvent("input",{isComposing:true,bubbles:true}))});await pg.waitForTimeout(400);
    let s=await state(pg);ok(s.title==="全部"&&!s.sug,"注音 still being typed: no search yet "+s.title);
    await pg.evaluate(()=>{const i=document.getElementById("productSearch");i.value="藤";i.dispatchEvent(new CompositionEvent("compositionend",{bubbles:true}))});await pg.waitForTimeout(500);
    s=await state(pg);ok(s.title.startsWith("搜尋「藤」")&&s.sug?.length>2,"after choosing the character it searches "+s.title);
    await type("櫃子");
    const fit=await pg.evaluate(()=>{const r=document.getElementById("searchSug").getBoundingClientRect(),i=document.querySelector(".search-bar").getBoundingClientRect(),rows=[...document.querySelectorAll(".sug-row")].map(e=>e.getBoundingClientRect().height);return {l:r.left,r:innerWidth-r.right,gap:r.top-i.bottom,min:Math.min(...rows),font:getComputedStyle(document.getElementById("productSearch")).fontSize,wide:document.documentElement.scrollWidth<=innerWidth}});
    ok(fit.l===12&&fit.r===12&&fit.gap>=0&&fit.min>=44&&fit.font==="16px"&&fit.wide,"phone: suggestions fit, rows are tall enough, 16px text "+JSON.stringify(fit));
    const pid=await pg.locator("#searchSug [data-pid]").first().getAttribute("data-pid");
    await pg.locator("#searchSug [data-pid]").first().tap();await pg.waitForTimeout(900);
    ok(await pg.locator("#lightbox.open").count()===1&&pg.url().endsWith("/p/"+pid),"tapping a suggestion opens the product");
    await pg.tap(".lb-close");await pg.waitForTimeout(900);s=await state(pg);
    ok(!s.sug&&await pg.evaluate(()=>document.activeElement?.id!=="productSearch"),"after closing, no keyboard and no suggestions");
    await type("藤椅");await pg.locator("#searchSug .sug-all").tap();await pg.waitForTimeout(600);s=await state(pg);
    const top=await pg.evaluate(()=>[Math.round(document.getElementById("listingTitle").getBoundingClientRect().top),Math.round(document.querySelector("nav").getBoundingClientRect().bottom)]);
    ok(!s.sug&&s.title==="搜尋「藤椅」找到11件"&&top[0]>=top[1]&&top[0]<top[1]+80,"看全部 shows the results from the title "+JSON.stringify([s.title,top]));
    await ctx.close();
  })(),
]);
ok(!errs.length,"no page errors "+errs.slice(0,2).join(" | "));
await b.close();ok.done();
