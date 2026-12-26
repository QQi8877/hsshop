// Broad regression over the admin: every menu opens, product edit saves, bulk + filters + CSV export work, no JS errors.
import {launch,setup,ORIGIN,checker,dbStats} from "./lib.mjs";
const ok=checker();
const b=await launch();const ctx=await b.newContext({viewport:{width:1400,height:900},acceptDownloads:true});
const store=await setup(ctx);
const pg=await ctx.newPage();const errs=[];
pg.on("pageerror",e=>errs.push(e.message));pg.on("console",m=>{if(m.type()==="error")errs.push(m.text())});
pg.on("dialog",d=>d.accept());
await pg.goto(ORIGIN+"/manage.html");
await pg.waitForSelector("#tbody tr[data-id]");
const rows=()=>pg.locator("#tbody tr[data-id]").count();
// 商品數跟著測試資料（data/site.json，每小時更新）走，不寫死
const activeN=[...store].filter(([k,v])=>/\/products\/[^/]+$/.test(k)&&v.status==="active").length;
ok(activeN>0&&await rows()===activeN,`${activeN} rows`);
const openCount=()=>pg.locator(".modal-overlay.open").count();
for(const [menu,label,id] of [["settingsDropdown","分類管理","catMgrModal"],["settingsDropdown","標籤管理","tagMgrModal"],["settingsDropdown","聯繫資訊","contactModal"],["settingsDropdown","網站文字","pageTextModal"],["settingsDropdown","購買須知","buyInfoModal"],["settingsDropdown","首頁版面","layoutModal"],["toolsDropdown","詢價熱度","heatModal"]]){
  await pg.click(`#${menu} > button`);
  await pg.click(`#${menu} .dropdown-menu button:has-text("${label}")`);
  await pg.waitForTimeout(300);
  ok(await pg.locator(`#${id}.open`).count()===1,`${label} opens`);
  await pg.keyboard.press("Escape");await pg.waitForTimeout(250);
  if(await openCount()){await pg.evaluate(id=>closeModal(id),id)}
}
// filters/search
const noSizeN=Number(await pg.textContent("#fc-noSize"));
await pg.click('[data-filter="noSize"]');ok(noSizeN>0&&noSizeN<activeN&&await rows()===noSizeN,`noSize filter ${noSizeN}`);
await pg.click('[data-filter="all"]');
await pg.fill("#searchBox","鋁架");ok(await rows()>0&&await rows()<59,"search narrows");
await pg.fill("#searchBox","");
// edit product
const id=await pg.locator("#tbody tr[data-id]").first().getAttribute("data-id");
await pg.evaluate(id=>openProductModal(id),id);
await pg.waitForSelector("#productModal.open");await pg.waitForTimeout(500);
await pg.fill("#pName","測試改名商品");
await pg.click("#productSaveBtn");await pg.waitForTimeout(800);
ok(store.get(`sitedata/hsshop-10bd9/products/${id}`).name==="測試改名商品","product saved to store");
ok(await pg.locator("#productModal.open").count()===0,"modal closed after save");
// new product
await pg.evaluate(()=>openProductModal(null));await pg.waitForSelector("#productModal.open");await pg.waitForTimeout(300);
await pg.fill("#pName","全新測試商品");await pg.fill("#pPrice","1234");
await pg.click("#productSaveBtn");await pg.waitForTimeout(300);
ok(await pg.locator("#productModal.open").count()===1&&(await pg.textContent("#toast")).includes("主分類"),"a new product without a category is not saved, it says what is missing");
await pg.selectOption("#pMainCat",{index:1});
await pg.click("#productSaveBtn");await pg.waitForTimeout(800);
ok([...store.values()].some(v=>v&&v.name==="全新測試商品"),"new product stored");
ok(await rows()===activeN+1,`${activeN+1} rows after adding one`);
// bulk archive one
await pg.evaluate(()=>toggleQuickCatMode(true));
await pg.locator("#tbody tr[data-id] .qc-cell input").first().check();
await pg.selectOption("#bulkAction","archive");
await pg.click('#quickCatBar button:has-text("套用")');await pg.waitForTimeout(600);
ok(await pg.textContent("#fc-archived").then(t=>t.trim())==="1","archived count 1");
await pg.evaluate(()=>toggleQuickCatMode(false));
// CSV export
const [dl]=await Promise.all([pg.waitForEvent("download"),pg.evaluate(()=>exportProductsCSV())]);
{const fs=await import("node:fs");const t=fs.readFileSync(await dl.path(),"utf8");ok(t.split("\n").length>=60&&t.includes("測試改名商品"),"csv content "+t.split("\n").length);}
// drag-mode sort sync button
await pg.click("#toolsDropdown > button");await pg.click("#syncBtn");await pg.waitForTimeout(600);
// 2026-11 後台第二輪：說明太短或重複、列表直接改價格、儲存並編輯下一件、左右兩欄、粗體、沒有「貼照片連結」
await pg.evaluate(()=>closeHeaderDropdowns());await pg.mouse.move(5,890);
ok(await pg.locator('.toolbar-todo [data-filter="descFix"]').count()===1&&await pg.locator('.toolbar:not(.toolbar-todo) [data-filter="archived"]').count()===1,"filters are in two rows (status / things to fill in)");
const descFixN=Number(await pg.textContent("#fc-descFix"));
await pg.click('[data-filter="descFix"]');
ok(descFixN>0&&await rows()===descFixN&&await pg.locator("#tbody .missing-text:has-text('說明')").count()===descFixN,`「說明太短或重複」 lists ${descFixN} products, each with the reason`);
// 儲存並編輯下一件：照篩選後的順序
const ids=await pg.locator("#tbody tr[data-id]").evaluateAll(trs=>trs.map(t=>t.dataset.id));
await pg.evaluate(id=>openProductModal(id),ids[0]);await pg.waitForSelector("#productModal.open");await pg.waitForTimeout(400);
ok(await pg.locator("#productSaveNextBtn").isVisible(),"「儲存並編輯下一件」 shows when there is a next product");
await pg.click("#productSaveNextBtn");await pg.waitForTimeout(1200);
const nowEditing=await pg.evaluate(()=>document.getElementById("pName").value);
const expectName=store.get(`sitedata/hsshop-10bd9/products/${ids[1]}`).name;
ok(await pg.locator("#productModal.open").count()===1&&nowEditing===expectName,`after saving it opens the next product in the filtered list (${nowEditing})`);
// 左右兩欄、粗體、沒有貼照片連結
const lay=await pg.evaluate(()=>{const a=document.querySelector(".pm-side").getBoundingClientRect(),b=document.querySelector(".pm-main").getBoundingClientRect();return {side:a.right<=b.left+1,top:Math.abs(a.top-b.top)<40}});
ok(lay.side&&lay.top,"product editor: photos on the left, fields on the right (wide screens)");
ok(await pg.locator("#urlInput").count()===0&&await pg.locator(".upload-method-btn:has-text('貼照片連結')").count()===0,"the 「貼照片連結」 option is gone");
await pg.evaluate(()=>{const ed=document.getElementById("pDesc");ed.innerHTML="測試粗體字";ed.focus();const r=document.createRange();r.selectNodeContents(ed);const s=getSelection();s.removeAllRanges();s.addRange(r);ed.dispatchEvent(new MouseEvent("mouseup",{bubbles:true}))});
await pg.click('.rte-toolbar button:has-text("粗體")');
ok(await pg.evaluate(()=>document.querySelector("#pDesc strong")?.textContent)==="測試粗體字","the 粗體 button makes the selected text bold");
await pg.evaluate(()=>requestCloseProductModal());
await pg.click('[data-filter="all"]');
// 列表直接改價格
const pid=ids[2]||ids[0];
await pg.locator(`#tbody tr[data-id="${pid}"] .cell-price`).click();
await pg.locator(".price-inline").fill("12800");await pg.keyboard.press("Enter");await pg.waitForTimeout(700);
ok(store.get(`sitedata/hsshop-10bd9/products/${pid}`).price==="12800"&&(await pg.textContent(`#tbody tr[data-id="${pid}"] .cell-price`)).includes("12,800"),"clicking a price in the list lets you type a new one (saved as 12800, shown as $ 12,800)");
await pg.locator(`#tbody tr[data-id="${pid}"] .cell-price`).click();
await pg.locator(".price-inline").fill("999");await pg.keyboard.press("Escape");await pg.waitForTimeout(400);
ok(store.get(`sitedata/hsshop-10bd9/products/${pid}`).price==="12800","Esc cancels the price edit");
ok(errs.length===0,"no js errors: "+errs.join(" | "));
await b.close();ok.done();
