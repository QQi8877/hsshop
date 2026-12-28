// 後台「不能弄丟資料」的檢查（2026-12 後台檢查找到的問題）：照片清單讀不到就存檔、上傳到一半關掉、斷線、
// 兩台裝置同時改、設定視窗沒存就關、刪分類／標籤存失敗、CSV 匯入選錯檔案或少一欄…
import {readFileSync} from "node:fs";
import {launch,setup,seedStore,ORIGIN,checker,together} from "./lib.mjs";
const ok=checker(),b=await launch(),wait=ms=>new Promise(r=>setTimeout(r,ms));
const soon=async(fn,tries=100)=>{for(let i=0;i<tries;i++){if(await fn())return true;await wait(50)}return false}; // 等到成立為止（最多 5 秒），電腦忙的時候不會誤報
const SITE="sitedata/hsshop-10bd9",U=n=>`https://res.cloudinary.com/x/image/upload/v1/${n}.jpg`;
const PNG=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC","base64");
const file=name=>({name,mimeType:"image/png",buffer:PNG});
// 開後台。gate.gallery：讀照片清單時 "fail" 讀不到、數字＝慢幾毫秒、Promise＝等放行；gate.upload：上傳慢幾毫秒；gate.list="fail"：商品清單讀不到。
// a.accept：跳出來的詢問要按確定還是取消；a.dialogs 是問了什麼
async function admin({before,accept=true,answer="",phone=false}={}){
  const ctx=await b.newContext(phone?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1400,height:900},acceptDownloads:true}),store=await seedStore();
  await before?.(store);
  await setup(ctx,{store});
  const gate={gallery:0,upload:0,list:0},a={ctx,store,gate,accept,answer,dialogs:[],errs:[]};
  const broken=route=>route.fulfill({contentType:"application/json",body:JSON.stringify({error:"network down"})});
  await ctx.route("**/__db/get",async route=>{
    if(!/\/gallery\/full$/.test(JSON.parse(route.request().postData()).path))return route.fallback();
    if(gate.gallery==="fail")return broken(route);
    if(gate.gallery)await(typeof gate.gallery==="number"?wait(gate.gallery):gate.gallery);
    return route.fallback();
  });
  await ctx.route("**/__db/list",route=>gate.list==="fail"?broken(route):route.fallback());
  await ctx.route("https://api.cloudinary.com/**",async route=>{if(gate.upload)await wait(gate.upload);return route.fallback()});
  const pg=a.pg=await ctx.newPage();
  pg.on("pageerror",e=>a.errs.push(e.message));
  pg.on("dialog",d=>{a.dialogs.push(d.message());return a.accept?d.accept(d.type()==="prompt"?a.answer:undefined):d.dismiss()});
  await pg.goto(ORIGIN+"/manage.html");await pg.waitForSelector("#tbody tr[data-id]");
  a.products=(fn=()=>true)=>[...store].filter(([k,v])=>/\/products\/[^/]+$/.test(k)&&v).map(([,v])=>v).filter(fn);
  a.product=id=>store.get(`${SITE}/products/${id}`);
  a.gallery=id=>store.get(`${SITE}/products/${id}/gallery/full`);
  a.site=()=>store.get(SITE);
  a.toast=()=>pg.textContent("#toast");
  a.isOpen=async id=>await pg.locator(`#${id}.open`).count()===1;
  a.edit=async id=>{await pg.evaluate(id=>openProductModal(id),id);await wait(250)};
  a.save=async(ms=350)=>{await pg.click("#productSaveBtn");await wait(ms)};
  a.done=async()=>{ok(!a.errs.length,"no page errors: "+a.errs.join(" | "));await ctx.close()};
  return a;
}
const ID="p3test";
// 一件三張照片的商品（顏色指定第 2 張），跟現有的商品同一個分類
const addThree=store=>{
  const like=[...store].find(([k,v])=>/\/products\/[^/]+$/.test(k)&&v.mainCat==="cat-chair")[1];
  store.set(`${SITE}/products/${ID}`,{...structuredClone(like),id:ID,name:"三張照片的商品",variants:[],photos:[U("a")],photoCount:3,options:[{name:"黑",color:"#111111",photo:1}],updatedAt:1000});
  store.set(`${SITE}/products/${ID}/gallery/full`,{photos:[U("a"),U("b"),U("c")],photoOriginals:[U("a0"),"",U("c0")],batchBackup:null});
};
const dragTo=async(pg,from,to)=>{
  const f=await from.boundingBox(),t=await to.boundingBox();
  await pg.mouse.move(f.x+f.width/2,f.y+f.height/2);await pg.mouse.down();
  await pg.mouse.move(t.x+t.width/2,t.y+t.height/2,{steps:8});await pg.mouse.up();await wait(400);
};
await together([
async()=>{ // 照片清單還在讀就按儲存：等讀完才存，照片一張都不能少
  const a=await admin({before:addThree});let letGo;a.gate.gallery=new Promise(r=>letGo=r);
  await a.edit(ID);await a.pg.fill("#pPrice","1000");await a.save(300);
  ok(await a.isOpen("productModal")&&a.product(ID).price!=="1000","saving while the photos are still loading waits for them");
  letGo();
  await a.pg.waitForSelector("#productModal.open",{state:"hidden"});
  ok(a.gallery(ID).photos.join()===[U("a"),U("b"),U("c")].join()&&a.product(ID).photoCount===3&&a.product(ID).price==="1000","all 3 photos survive a quick save: "+a.gallery(ID).photos.length);
  ok(a.gallery(ID).photoOriginals.join()===[U("a0"),"",U("c0")].join(),"the uncropped originals stay next to their photo");
  // 讀不到：其他欄位照樣存得進去，照片完全不動
  a.gate.gallery="fail";
  await a.edit(ID);
  ok(await a.pg.locator(".photo-load-note").count()===1&&await a.pg.locator("#photoSlots input[type=file]").count()===0,"unreadable photos: the editor says so and offers no photo slots");
  await a.pg.fill("#pPrice","2000");await a.save();
  ok(a.gallery(ID).photos.length===3&&a.product(ID).photoCount===3&&a.product(ID).price==="2000"&&a.product(ID).options[0].photo===1,"unreadable photos: other fields are saved, photos stay as they were");
  ok((await a.toast()).includes("照片沒讀到"),"…and the message says the photos were left alone");
  await a.pg.evaluate(id=>duplicateProductRow(id),ID);await wait(200);await a.save();
  ok(await a.isOpen("productModal")&&!a.products(p=>/（複製）/.test(p.name)).length,"copying a product needs its photos, so it is not saved without them");
  a.gate.gallery=0;await a.pg.click(".photo-load-note button");await wait(250);
  ok(await a.pg.locator("#photoSlots .slot-img").count()===3,"「再讀一次照片」 brings the photos back");
  await a.save();
  ok(a.products(p=>p.name==="三張照片的商品（複製）").length===1,"then the copy is saved");
  await a.done();
},
async()=>{ // 上傳中：換位置、刪前面的照片、關掉視窗，照片都不能跑錯
  const a=await admin({before:addThree});a.gate.upload=500;
  await a.edit(ID);
  const slot=i=>a.pg.locator("#photoSlots .photo-slot").nth(i);
  await slot(1).locator("input[type=file]").setInputFiles(file("b2.png"));await wait(80);
  await a.save(100);ok((await a.toast()).includes("上傳中")&&await a.isOpen("productModal"),"not saved while a photo is uploading");
  await slot(0).locator(".slot-del").dispatchEvent("click");
  await a.pg.waitForFunction(()=>!document.querySelector(".is-uploading"));
  await a.save();
  const now=a.gallery(ID).photos;
  ok(now.length===2&&/test_/.test(now[0])&&now[1]===U("c")&&a.product(ID).options[0].photo===0,"replace b, delete a while uploading → [new, c], and the colour follows its photo: "+now);
  // 拖曳換順序：顏色指定的照片跟著走
  await a.edit(ID);await dragTo(a.pg,slot(1).locator(".slot-img"),slot(0).locator(".slot-img"));await a.save();
  ok(a.gallery(ID).photos[0]===U("c")&&a.product(ID).photos[0]===U("c")&&a.product(ID).options[0].photo===1,"dragging a photo swaps the two, the cover and the colour follow");
  // 上傳到一半關掉：先問；上一件的照片不會跑進下一件
  a.dialogs.length=0;await a.pg.evaluate(()=>openProductModal(null));
  await slot(0).locator("input[type=file]").setInputFiles(file("old.png"));await wait(80);
  await a.pg.click("#productModal .modal-close");await wait(80);
  ok(a.dialogs.length===1&&a.dialogs[0].includes("正在上傳"),"closing during an upload asks first");
  await a.pg.evaluate(()=>openProductModal(null));await wait(900);
  ok(await a.pg.locator("#photoSlots .slot-img").count()===0,"a photo from the closed product does not land in the next one");
  await a.done();
},
async()=>{ // 存失敗：視窗留著、再按一次就好，不會變成兩件；沒名稱的規格、顏色先擋下來
  const a=await admin(),n=a.products().length;
  await a.pg.evaluate(()=>openProductModal(null));await wait(100);
  await a.pg.fill("#pName","存兩次的商品");await a.pg.selectOption("#pMainCat",{index:1});
  a.ctx.__failWrites=true;await a.save();
  ok(await a.isOpen("productModal")&&(await a.toast()).includes("儲存失敗")&&await a.pg.inputValue("#pName")==="存兩次的商品","a failed save keeps the window and what was typed");
  await a.pg.click('button:has-text("＋ 新增規格")');await a.pg.fill('#variantEditor [data-k="width"]',"60");
  a.ctx.__failWrites=false;await a.save(150);
  ok(await a.isOpen("productModal")&&(await a.toast()).includes("規格還沒有名稱"),"a size option with numbers but no name is not dropped silently");
  await a.pg.click("#variantEditor .spec-del-btn");
  await a.pg.evaluate(()=>{document.getElementById("advFields").open=true;addOptionRow()});
  await a.pg.selectOption("#optionEditor select",{index:0});await a.pg.fill("#optionEditor input[type=color]","#ff0000");await a.save(150);
  ok(await a.isOpen("productModal")&&(await a.toast()).includes("顏色還沒有名稱"),"a colour without a name is not dropped silently");
  await a.pg.click("#optionEditor .spec-del-btn");await a.save();
  ok(a.products().length===n+1&&a.products(p=>p.name==="存兩次的商品").length===1,"saving again after a failure makes one product, not two");
  // 正在讀照片時打的字，關掉也要問
  const id=a.products(p=>p.photoCount>0)[0].id;a.gate.gallery=400;a.accept=false;a.dialogs.length=0;
  await a.pg.evaluate(id=>openProductModal(id),id);await a.pg.fill("#pName","改到一半");await wait(600);
  await a.pg.click("#productModal .modal-close");await wait(80);
  ok(a.dialogs.length===1&&await a.isOpen("productModal"),"text typed while photos load counts as unsaved");
  a.accept=true;await a.done();
},
async()=>{ // 刪標籤、刪分類：商品沒存成功，就不能說刪掉了
  const a=await admin(),pg=a.pg,tag=a.site().tagDefs.find(t=>a.products(p=>(p.badges||[]).includes(t.key)).length),used=()=>a.products(p=>(p.badges||[]).includes(tag.key)).length,n=used();
  const delTag=()=>pg.evaluate(label=>[...document.querySelectorAll(".tagmgr-row")].find(r=>r.querySelector("input[type=text]").value===label).querySelector(".danger").click(),tag.label);
  const tagShown=()=>pg.evaluate(label=>[...document.querySelectorAll(".tagmgr-row input[type=text]")].some(i=>i.value===label),tag.label);
  await pg.evaluate(()=>openTagManage());
  a.ctx.__failWrites=true;await delTag();
  ok(await soon(async()=>(await a.toast()).includes("標籤沒有刪除"))&&await tagShown()&&used()===n,"deleting a tag that could not be saved leaves the tag there");
  a.ctx.__failWrites=false;await delTag();await soon(async()=>!await tagShown());await pg.click("#tagMgrModal .btn-primary");
  ok(await soon(async()=>used()===0&&!a.site().tagDefs.some(t=>t.key===tag.key)&&!await a.isOpen("tagMgrModal")),`trying again removes it from ${n} products and from the list`);
  // 名稱空白不能存；沒改東西不用寫資料庫
  await pg.evaluate(()=>openTagManage());const stamp=a.site().updatedAt;
  await pg.click("#tagMgrModal .btn-primary");await wait(200);ok(a.site().updatedAt===stamp&&!await a.isOpen("tagMgrModal"),"nothing changed → nothing written");
  await pg.evaluate(()=>openTagManage());await pg.locator('.tagmgr-row input[type="text"]').first().fill(" ");
  await pg.click("#tagMgrModal .btn-primary");await wait(200);ok(await a.isOpen("tagMgrModal")&&a.site().updatedAt===stamp,"a blank tag name is not saved");
  await pg.locator('.tagmgr-row input[type="text"]').first().fill("好清潔");await pg.click("#tagMgrModal .btn-primary");await wait(300);
  // 分類
  const main=a.site().catalog.find(c=>a.products(p=>p.mainCat===c.id).length>3),inMain=()=>a.products(p=>p.mainCat===main.id),m=inMain().length;
  const delCat=()=>pg.evaluate(name=>[...document.querySelectorAll(".catmgr-row-top")].find(r=>r.querySelector("input").value===name).querySelector(".danger").click(),main.name);
  await pg.evaluate(()=>openCategoryManage());await delCat();await wait(100);
  await pg.check("#catDelArchive");a.ctx.__failWrites=true;await pg.click("#catDeleteModal .btn-primary");await wait(400);
  ok((await a.toast()).includes("分類沒有刪除")&&inMain().length===m&&a.products(p=>p.status==="archived").length===0&&(await pg.textContent("#fc-archived")).trim()==="0","deleting a category that could not be saved changes nothing");
  a.ctx.__failWrites=false;await pg.check("#catDelMove");
  const to=await pg.$eval("#catDelTarget",s=>s.value);await pg.click("#catDeleteModal .btn-primary");await wait(400);
  await pg.click("#catMgrModal .btn-primary");await wait(300);
  ok(!inMain().length&&a.products(p=>p.mainCat===to).length>=m&&!a.site().catalog.some(c=>c.id===main.id),`its ${m} products move to the chosen category, then the category goes`);
  await a.done();
},
async()=>{ // 裡面只剩封存商品的分類也要問；還原上架時提醒沒有分類；從畫面左邊選著的分類被刪掉
  const a=await admin({before:st=>{for(const [k,v] of st)if(/\/products\/[^/]+$/.test(k)&&v.mainCat==="cat-table")v.status="archived"}}),pg=a.pg;
  const n=a.products(p=>p.mainCat==="cat-table").length;
  await pg.evaluate(()=>{setCatFilter("cat-table",null);openCategoryManage()});
  await pg.evaluate(name=>[...document.querySelectorAll(".catmgr-row-top")].find(r=>r.querySelector("input").value===name).querySelector(".danger").click(),a.site().catalog.find(c=>c.id==="cat-table").name);await wait(100);
  ok(n>0&&await a.isOpen("catDeleteModal")&&(await pg.textContent("#catDeleteDesc")).includes(`已封存 ${n} 件`),"a category with only archived products asks where they should go");
  await pg.check("#catDelArchive");await pg.click("#catDeleteModal .btn-primary");await wait(400);await pg.click("#catMgrModal .btn-primary");await wait(300);
  ok((await pg.textContent(".cat-row.active .cat-label")).trim()==="全部分類","the deleted category is no longer the selected filter");
  await pg.evaluate(()=>setFilter("archived"));
  ok((await pg.textContent("#tbody tr[data-id] .cell-cat")).trim()==="待分類","archived products show 待分類, not a raw code");
  await pg.locator('#tbody button:has-text("還原上架")').first().click();await wait(300);
  ok((await a.toast()).includes("還沒有分類"),"publishing a product without a category says so");
  await a.done();
},
async()=>{ // 拖曳順序：存失敗要換回來；只能跟同一個子分類的換；另一台改過的名稱不能被蓋掉
  const a=await admin(),pg=a.pg,rows=()=>pg.$$eval("#tbody tr[data-id]",r=>r.map(x=>x.dataset.id));
  const row=id=>pg.locator(`#tbody tr[data-id="${id}"] .drag-handle`);
  await pg.evaluate(()=>setCatFilter("cat-chair",null));await pg.click('th[data-sort="order"]');await wait(100);
  const [x,y,z]=await rows(),sub=a.product(x).subCat,other=(await rows()).find(id=>a.product(id).subCat!==sub);
  ok(a.product(y).subCat===sub&&a.product(z).subCat===sub&&other,"seed has 3 chairs of one kind first");
  a.ctx.__failWrites=true;await dragTo(pg,row(x),row(z));
  ok((await rows()).slice(0,3).join()===[x,y,z].join()&&(await a.toast()).includes("順序沒有存成功"),"a drag that could not be saved goes back");
  a.ctx.__failWrites=false;
  a.store.set(`${SITE}/products/${x}`,{...a.product(x),name:"另一台改的名字",updatedAt:Date.now()}); // 另一台裝置剛改了名稱
  await dragTo(pg,row(x),row(z));
  ok((await rows()).slice(0,3).join()===[y,z,x].join()&&a.product(x).name==="另一台改的名字","dragging saves the order only, the other device's name stays");
  await a.edit(x);ok(await pg.inputValue("#pName")==="另一台改的名字","…and the editor now opens with that name");
  await pg.click("#productModal .modal-close");
  const far=row(other);await far.scrollIntoViewIfNeeded();
  const near=(await rows())[(await rows()).indexOf(other)-1],before=(await rows()).join();
  await dragTo(pg,row(other),row(near));
  ok((await rows()).join()===before&&(await a.toast()).includes("同一個子分類"),"dropping on another kind explains why nothing moved");
  await pg.click('th[data-sort="name"]');ok(await pg.locator("tr.reorderable").count()===0,"no dragging while sorted by another column");
  // 另一台已經永久刪除的商品：加標籤時不能變出一件空的
  const gone=y;a.store.delete(`${SITE}/products/${gone}`);
  await pg.evaluate(()=>{setCatFilter(null,null);toggleQuickCatMode(true)});
  for(const id of [gone,z])await pg.check(`#tbody tr[data-id="${id}"] .qc-cell input`);
  await pg.selectOption("#bulkAction","figure");await pg.click('#bulkFigure [data-value="none"]');await pg.click('#quickCatBar button:has-text("套用")');await wait(400);
  ok(!a.product(gone)&&a.product(z).dimFigure==="none"&&!(await rows()).includes(gone),"a product deleted on another device is not brought back as an empty one");
  await a.done();
},
async()=>{ // 設定視窗：沒存就關先問；沒存成功的內容，之後存別的設定時不能偷偷跟著寫進去
  const a=await admin({accept:false}),pg=a.pg,phone=a.site().contact.phone;
  for(const [fn,id,sel] of [["openPageTextManage","pageTextModal","#pageTextFields [data-pt]"],["openContactManage","contactModal","#cPhone"],["openBuyInfoManage","buyInfoModal","#buyInfoRows input"],["openLayoutSettings","layoutModal","#layoutShowPicks"]]){
    a.dialogs.length=0;await pg.evaluate(f=>window[f](),fn);await wait(60);
    await pg.keyboard.press("Escape");await wait(60);ok(!a.dialogs.length&&!await a.isOpen(id),id+" closes without a question when nothing changed");
    await pg.evaluate(f=>window[f](),fn);await wait(60);
    await pg.evaluate(s=>{const el=document.querySelector(s);if(el.type==="checkbox")el.click();else{el.value="打到一半";el.dispatchEvent(new Event("input",{bubbles:true}))}},sel);
    await pg.keyboard.press("Escape");await wait(60);
    ok(a.dialogs.length===1&&await a.isOpen(id),id+" asks before throwing away changes");
    a.accept=true;await pg.keyboard.press("Escape");await wait(60);a.accept=false;
    ok(!await a.isOpen(id),id+" closes after confirming");
  }
  await pg.evaluate(()=>openContactManage());await pg.fill("#cPhone","00000");
  a.ctx.__failWrites=true;await pg.click("#contactModal .btn-primary");await wait(250);
  ok(await a.isOpen("contactModal")&&await pg.inputValue("#cPhone")==="00000","a failed save keeps the settings window open");
  a.ctx.__failWrites=false;a.accept=true;await pg.click("#contactModal .modal-close");await wait(60);
  await pg.evaluate(()=>openTagManage());await pg.locator('.tagmgr-row input[type="text"]').first().fill("改標籤");await pg.click("#tagMgrModal .btn-primary");await wait(300);
  ok(a.site().tagDefs[0].label==="改標籤"&&a.site().contact.phone===phone,"the failed phone number is not written along with the next setting: "+a.site().contact.phone);
  // 營業時間看不看得懂、網址寫錯
  await pg.evaluate(()=>openContactManage());
  await pg.fill("#cHours","每天 10:00-21:00");ok((await pg.textContent("#cHoursHint")).includes("看得懂"),"opening hours the site understands");
  await pg.fill("#cHours","早上到晚上");ok((await pg.textContent("#cHoursHint")).includes("不會顯示"),"opening hours it cannot use: says so");
  await pg.fill("#cHours","");ok(!(await pg.textContent("#cHoursHint")),"no hint for an empty field");
  await pg.fill("#cFb","我的粉專");await pg.click("#contactModal .btn-primary");await wait(80);
  ok(await a.isOpen("contactModal")&&(await a.toast()).includes("不是網址"),"a link that is not a link is not saved");
  await pg.fill("#cFb","facebook.com/shop");await pg.click("#contactModal .btn-primary");await wait(250);
  ok(a.site().contact.fbUrl==="https://facebook.com/shop","https:// is added when it is missing");
  await a.done();
},
async()=>{ // 手機：按住 ⠿ 可以拖（標籤、照片），在名稱上往上滑是捲動、不是拖曳；照片上的按鈕看得到
  const a=await admin({before:addThree,phone:true}),pg=a.pg,cdp=await a.ctx.newCDPSession(pg);
  const swipe=async(from,to)=>{
    const f=await from.boundingBox(),t=await to.boundingBox(),x=f.x+f.width/2,y=f.y+f.height/2,dx=t.x+t.width/2-x,dy=t.y+t.height/2-y;
    await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x,y}]});
    for(let i=1;i<=8;i++){await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:x+dx*i/8,y:y+dy*i/8}]});await wait(16)}
    await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});await wait(250);
  };
  await pg.evaluate(()=>openTagManage());
  const names=()=>pg.$$eval('.tagmgr-row input[type="text"]',i=>i.map(x=>x.value)),row=i=>pg.locator(".tagmgr-row").nth(i),was=await names();
  await swipe(row(0).locator(".drag-handle"),row(2).locator(".drag-handle"));
  ok((await names()).slice(0,3).join()===[was[1],was[2],was[0]].join(),"phone: dragging ⠿ moves a tag: "+(await names()).slice(0,3));
  const now=await names();await swipe(row(3).locator('input[type="text"]'),row(0).locator('input[type="text"]'));
  ok((await names()).join()===now.join(),"phone: swiping over a name does not move it");
  await pg.click("#tagMgrModal .btn-primary");await wait(250);
  await a.edit(ID);await pg.locator("#photoSlots").scrollIntoViewIfNeeded();
  const slot=i=>pg.locator("#photoSlots .photo-slot").nth(i);
  for(const s of [".slot-edit",".slot-del",".slot-swap"])ok(await slot(1).locator(s).isVisible(),"phone: the photo buttons are visible: "+s);
  await swipe(slot(1).locator(".slot-drag-handle"),slot(0).locator(".slot-drag-handle"));await a.save();
  ok(a.gallery(ID).photos.join()===[U("b"),U("a"),U("c")].join(),"phone: dragging a photo by its handle swaps the two");
  await a.done();
},
async()=>{ // 首頁版面的照片：存圖床的網址，不塞進資料庫；上傳完之前不能存
  const a=await admin(),pg=a.pg;a.gate.upload=300;
  await pg.evaluate(()=>openLayoutSettings());
  await pg.setInputFiles("#heroImageSlotWrap input[type=file]",file("h.png"));await pg.locator("#catTileImagesWrap input[type=file]").first().setInputFiles(file("t.png"));
  await pg.click("#layoutModal .btn-primary");await wait(60);ok(await a.isOpen("layoutModal")&&(await a.toast()).includes("上傳中"),"layout photos: not saved while uploading");
  await pg.waitForFunction(()=>!document.querySelector("#layoutModal .is-uploading"));await pg.click("#layoutModal .btn-primary");await wait(300);
  const tile=a.site().catalog.map(c=>c.image).find(Boolean)||"";
  ok(/^https:/.test(a.site().layout.heroImage)&&/^https:/.test(tile),"hero and tile photos are stored as links: "+tile.slice(0,40));
  ok(await pg.evaluate(()=>document.getElementById("migrateMenu").hidden),"nothing left to move to the photo host");
  await a.done();
},
async()=>{ // 商品清單讀不到：上面的設定先不能按（不然會拿空的內容蓋掉），可以再試一次
  const a=await admin(),pg=a.pg;a.gate.list="fail";
  await pg.reload();await pg.waitForSelector("#tbody .empty-state button");
  ok(await pg.evaluate(()=>[...document.querySelectorAll("header .needs-data")].every(e=>e.inert))&&/網路不穩/.test(await pg.textContent("#tbody")),"nothing loaded → settings and 新增商品 are off, the reason is in Chinese");
  a.gate.list=0;await pg.click("#tbody .empty-state button");await pg.waitForSelector("#tbody tr[data-id]");
  ok(await pg.evaluate(()=>[...document.querySelectorAll("header .needs-data")].every(e=>!e.inert)),"「再試一次」 loads and turns them back on");
  // 搜尋跟前台同一套；列表縮圖抓小張的
  const find=async q=>{await pg.fill("#searchBox",q);await wait(50);return pg.$$eval("#tbody tr[data-id]",r=>r.map(x=>x.dataset.id).sort().join())};
  ok(await find("摺疊")&&await find("摺疊")===await find("折疊"),"摺疊／折疊 find the same products");
  ok(await find("藤椅")&&await find("藤椅")===await find("籐椅"),"藤椅／籐椅 find the same products");
  const one=a.products()[5].id;ok(await find(`https://hsintong.cc/p/${one}`)===one,"pasting a product link finds that product");
  await pg.fill("#searchBox","");ok((await pg.$$eval(".cell-thumb",i=>i.map(x=>x.src))).every(s=>/w_240/.test(s)),"the list loads small thumbnails");
  await a.done();
},
async()=>{ // CSV：少一欄、換順序、舊編碼、定位字元、選錯檔案都不能亂改；套用失敗預覽留著
  const V="有規格的商品",a=await admin({before:st=>{Object.assign([...st].find(([k,v])=>/\/products\/[^/]+$/.test(k)&&v.dimensions?.width)[1],{name:V,variants:[{name:"小",width:"40",depth:"30",height:"50",price:"1000"},{name:"大",width:"60",depth:"30",height:"50",price:""}],dimensions:{width:"40",depth:"30",height:"50"},size:"40×30×50 cm"})}}),pg=a.pg;
  const [dl]=await Promise.all([pg.waitForEvent("download"),pg.evaluate(()=>exportProductsCSV())]);
  const {parseCSV,csvEscapeCell}=await import("../../admin/csv.js"),rows=parseCSV(readFileSync(await dl.path(),"utf8").replace(/^\uFEFF/,"")),head=rows[0],col=t=>head.findIndex(h=>h.startsWith(t));
  const text=(list,sep=",")=>list.map(r=>r.map(csvEscapeCell).join(sep)).join("\r\n");
  const load=async(buffer,name="a.csv")=>{await pg.setInputFiles("#csvFileInput",{name,mimeType:"text/csv",buffer:Buffer.isBuffer(buffer)?buffer:Buffer.from(buffer)});await wait(200)};
  const changed=()=>pg.$$eval("#csvImportPreview .csv-diff-row:not(.is-skipped)",r=>r.map(x=>x.innerText.replace(/\s+/g," ")));
  const close=()=>pg.evaluate(()=>closeModal("csvImportModal"));
  const utf16=t=>Buffer.concat([Buffer.from([0xFF,0xFE]),Buffer.from(t,"utf16le")]);
  for(const [name,buffer] of [["unchanged",text(rows)],["the 價格 column removed",text(rows.map(r=>r.filter((_,i)=>i!==col("價格"))))],["columns in another order",text(rows.map(r=>[...r].reverse()))],["saved by Excel as Unicode text",utf16(text(rows,"\t"))]]){
    await load(buffer);ok(await a.isOpen("csvImportModal")&&!(await changed()).length,`CSV ${name}: no changes proposed `+(await changed()).slice(0,2));await close();
  }
  await load("名稱,價錢\n書桌,100");ok(!await a.isOpen("csvImportModal")&&(await a.toast()).includes("商品ID"),"an unrelated file: says what is wrong, no preview");
  // 真的有改：價格、尺寸（含引號裡的換行）、封存；有規格的尺寸不動
  const body=rows.slice(1),v=body.find(r=>r[1]===V),p=body.find(r=>r[1]!==V&&r[col("寬")]),q=body.filter(r=>r!==v&&r!==p)[0];
  p[col("價格")]="NT$ 3,210";p[col("寬")]="77";p[1]="名稱\n有換行";q[col("狀態")]="封存";v[col("寬")]="99";
  await load(text([head,p,q,v,p]));
  const list=await changed();ok(list.length===2&&list[0].includes("3,210")&&list[1].includes("封存"),"CSV with real changes: "+list.join(" | "));
  ok(/規格/.test(await pg.textContent("#csvImportPreview"))&&/只看第一列/.test(await pg.textContent("#csvImportPreview")),"sizes of a product with options and repeated rows are skipped, with the reason");
  a.ctx.__failWrites=true;await pg.click("#csvImportConfirmBtn");await wait(300);
  ok(await a.isOpen("csvImportModal")&&(await a.toast()).includes("沒有套用成功")&&!(await pg.textContent(`#tbody tr[data-id="${p[0]}"] .cell-price`)).includes("3,210"),"import that could not be saved: preview stays, the list goes back");
  a.ctx.__failWrites=false;await pg.click("#csvImportConfirmBtn");await wait(300);
  ok(a.product(p[0]).price==="3210"&&a.product(p[0]).dimensions.width==="77"&&a.product(p[0]).size.includes("77")&&a.product(q[0]).status==="archived"&&a.product(v[0]).dimensions.width==="40"&&a.product(p[0]).name!==p[1],"import writes exactly those fields");
  await a.done();
}
],4);
await b.close();
ok.done();
