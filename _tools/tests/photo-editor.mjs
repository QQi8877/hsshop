// 後台「編輯照片」視窗：構圖、調色、去背、標註，套用後存的照片、下次打開接著調；一次放好幾張照片（選檔案、貼上、拖進來）
import {launch,setup,seedStore,ORIGIN,checker,together} from "./lib.mjs";
const ok=checker(),b=await launch(),wait=ms=>new Promise(r=>setTimeout(r,ms));
const SITE="sitedata/hsshop-10bd9",ID="photo1",U=n=>`https://res.cloudinary.com/x/image/upload/v1/${n}.jpg`;
const BOX="#7a5a3c",CREAM=[255,250,243];
const svg=(body,w=800,h=800)=>`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`;
// 測試用的照片：dim 拍得太暗的、ink 白底的黑櫃子、clear 透明背景、white 白底的框（中間是空的，像椅子）、room 有牆有地板的實拍、wide 橫的實拍
const PHOTOS={
  dim:svg(`<rect width="800" height="800" fill="#4a4238"/><rect y="500" width="800" height="300" fill="#2c1e12"/><rect x="200" y="200" width="400" height="420" fill="#5a3d1f"/>`),
  ink:svg(`<rect width="800" height="800" fill="#fff"/><rect x="200" y="200" width="400" height="420" fill="#1d1c1b"/>`),
  clear:svg(`<rect x="300" y="120" width="200" height="560" fill="${BOX}"/>`),
  white:svg(`<rect width="800" height="800" fill="#fff"/><path d="M100 200h400v400h-400z m90 90v220h220v-220z" fill-rule="evenodd" fill="${BOX}"/>`),
  room:svg(`<rect width="800" height="800" fill="#9fb0b8"/><rect y="500" width="800" height="300" fill="#6d4a2c"/><rect x="260" y="180" width="280" height="460" fill="#c23b2e"/><circle cx="90" cy="90" r="50" fill="#222"/><rect x="640" width="160" height="500" fill="#d8c25a"/>`),
  wide:svg(`<rect width="1200" height="600" fill="#4d5d6b"/><rect x="400" y="150" width="400" height="400" fill="#c23b2e"/>`,1200,600)
};
const PNG=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC","base64");
const file=(name,mimeType="image/png")=>({name,mimeType,buffer:PNG});

// 開後台、打開一件商品（photos＝要放哪幾張測試照片）。傳到圖床的檔案留在 a.files（網址 → 內容），之後讀得回來
async function admin({photos=["clear"],phone=false,accept=true,ai=null}={}){
  const ctx=await b.newContext(phone?{viewport:{width:390,height:700},isMobile:true,hasTouch:true}:{viewport:{width:1280,height:860}}),store=await seedStore();
  const like=[...store].find(([k,v])=>/\/products\/[^/]+$/.test(k)&&v.mainCat==="cat-chair")[1];
  store.set(`${SITE}/products/${ID}`,{...structuredClone(like),id:ID,name:"測試照片的商品",variants:[],options:[],dimensions:{width:"60",depth:"30",height:"120"},photos:photos.slice(0,1).map(U),photoCount:photos.length,updatedAt:1000});
  store.set(`${SITE}/products/${ID}/gallery/full`,{photos:photos.map(U),photoOriginals:[],batchBackup:null});
  await setup(ctx,{store});
  const a={ctx,store,files:new Map(),asked:[],dialogs:[],errs:[],accept,aiCalls:0};
  await ctx.exposeBinding("__keep",(_,url,type,data)=>{a.files.set(url,{type,body:Buffer.from(data,"base64")})});
  await ctx.addInitScript(()=>{
    const real=window.fetch;let n=0;
    window.fetch=async function(url,opts){
      const f=String(url).includes("api.cloudinary.com")&&opts?.body instanceof FormData&&opts.body.get("file");
      if(!f||window.__failUpload)return real.apply(this,arguments);
      const link=`https://res.cloudinary.com/x/image/upload/v1/up${++n}-${Date.now()}.${f.type==="image/png"?"png":"jpg"}`;
      const data=await new Promise(done=>{const r=new FileReader();r.onload=()=>done(r.result.split(",")[1]||"");r.readAsDataURL(f)});
      await window.__keep(link,f.type,data);
      return new Response(JSON.stringify({secure_url:link}),{status:200});
    };
  });
  await ctx.route("https://res.cloudinary.com/**",async route=>{
    const url=route.request().url(),name=url.split("/").pop(),kept=[...a.files].find(([k])=>k.endsWith("/"+name)),headers={"access-control-allow-origin":"*"};
    if(url.includes("e_background_removal")){a.aiUrl=url;return route.fulfill({headers,...await ai(++a.aiCalls)})}
    if(kept)return route.fulfill({contentType:kept[1].type,body:kept[1].body,headers});
    const own=PHOTOS[name.replace(".jpg","")];
    return own?route.fulfill({contentType:"image/svg+xml",body:own,headers}):route.fallback();
  });
  const pg=a.pg=await ctx.newPage();
  pg.on("pageerror",e=>a.errs.push(e.message));
  pg.on("dialog",d=>{a.dialogs.push(d.message());return a.accept?d.accept():d.dismiss()});
  await pg.goto(ORIGIN+"/manage.html");await pg.waitForSelector("#tbody tr[data-id]");
  a.gallery=()=>store.get(`${SITE}/products/${ID}/gallery/full`);
  a.toast=()=>pg.textContent("#toast");
  // 跳出來的提示看得到、沒有蓋住任何按鈕
  a.noteClear=()=>pg.evaluate(()=>{
    const t=document.getElementById("toast"),r=t.getBoundingClientRect();
    const hit=[...document.querySelectorAll("#photoEditor button")].filter(b=>{const x=b.getBoundingClientRect();return x.width&&x.left<r.right&&x.right>r.left&&x.top<r.bottom&&x.bottom>r.top}).map(b=>b.textContent.trim());
    return t.classList.contains("show")&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&!hit.length||JSON.stringify([t.textContent,r.toJSON(),hit]);
  });
  a.edit=async()=>{await pg.evaluate(id=>openProductModal(id),ID);await pg.waitForSelector("#photoSlots .slot-img")};
  a.isOpen=()=>pg.locator("#photoEditor.open").count().then(n=>n===1);
  a.ready=()=>pg.waitForFunction(()=>{const e=document.querySelector("#photoEditor.open");return e&&e.querySelector(".pe-busy").hidden});
  a.open=async(slot=0)=>{await pg.locator("#photoSlots .photo-slot").nth(slot).locator(".slot-img").click();await a.ready();await wait(60)};
  a.tab=async t=>{await pg.click(`[data-tab="${t}"]`);await wait(60)};
  a.act=async(name,v)=>{await pg.click(`#photoEditor [data-act="${name}"]${v?`[data-v="${v}"]`:""}`);await wait(40);if(await a.isOpen())await a.ready();await wait(260)};
  a.bar=async(key,v)=>{await pg.evaluate(([key,v])=>{const i=document.querySelector(`#photoEditor [data-key="${key}"]`);i.value=v;for(const t of ["input","change"])i.dispatchEvent(new Event(t,{bubbles:true}))},[key,v]);await wait(40);await a.ready();await wait(60)};
  a.val=key=>pg.$eval(`#photoEditor [data-key="${key}"]`,i=>Number(i.value));
  a.apply=async()=>{const n=a.files.size;await pg.click('#photoEditor [data-act="apply"]');await pg.waitForSelector("#photoEditor.open",{state:"detached"}).catch(()=>{});await pg.waitForFunction(()=>!document.querySelector("#photoEditor.open")&&!document.querySelector(".slot-uploading-badge"));return[...a.files].slice(n)};
  a.save=async()=>{await pg.click("#productSaveBtn");await pg.waitForSelector("#productModal.open",{state:"hidden"})};
  // 照片上某幾個點的顏色（0～1）：from 沒給就看畫面上的預覽
  a.look=(points,from)=>pg.evaluate(async([points,data,type])=>{
    let c=document.querySelector("#photoEditor canvas");
    if(data){const bm=await createImageBitmap(await(await fetch(`data:${type};base64,${data}`)).blob());c=document.createElement("canvas");c.width=bm.width;c.height=bm.height;c.getContext("2d").drawImage(bm,0,0)}
    const x=c.getContext("2d");
    return points.map(([u,v])=>[...x.getImageData(Math.min(c.width-1,Math.floor(c.width*u)),Math.min(c.height-1,Math.floor(c.height*v)),1,1).data]);
  },[points,from?.body.toString("base64"),from?.type]);
  a.stage=async()=>{const s=await pg.locator(".pe-stage").boundingBox();return([u,v])=>[s.x+s.width*u,s.y+s.height*v]};
  a.drag=async(points,steps=6)=>{const at=await a.stage();await pg.mouse.move(...at(points[0]));await pg.mouse.down();for(const p of points.slice(1))await pg.mouse.move(...at(p),{steps});await pg.mouse.up();await wait(280)};
  a.done=async()=>{ok(!a.errs.length,"no page errors: "+a.errs.join(" | "));await ctx.close()};
  return a;
}
const near=(a,b,far=10)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2])<far,hex=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
const CORNERS=[[.02,.02],[.98,.02],[.02,.98],[.98,.98]];

await together([
async()=>{ // 自動調整：照片拍得太暗才大膽調亮；商品本來就是黑的，不會被調成灰的
  const a=await admin({photos:["dim","ink"]});
  await a.edit();await a.open();
  const [before]=await a.look([[.5,.5]]);
  await a.tab("tone");await a.act("auto");
  const [after]=await a.look([[.5,.5]]);
  ok(await a.val("bright")>45&&after[0]>before[0]*1.5,`自動調整 rescues an underexposed photo: ${before.slice(0,3)} → ${after.slice(0,3)}`);
  await a.act("cancel");await a.open(1);await a.tab("tone");await a.act("auto");
  const [ink]=await a.look([[.5,.5]]);
  ok(await a.val("bright")<=25&&ink[0]<70,"自動調整 keeps a black cabinet black: "+ink.slice(0,3));
  await a.done();
},
async()=>{ // 透明背景的去背照不能變黑（2026-12 老闆反映）；自動置中跟其他商品一樣大；看看就關不會重傳
  const a=await admin(),{pg}=a;
  await a.edit();await a.open();
  ok((await a.look(CORNERS)).every(c=>near(c,CREAM)),"a transparent photo previews on the site cream, not black");
  await a.drag([[.5,.5],[.7,.6]]);
  ok(!near((await a.look([[.5,.2]]))[0],hex(BOX),30),"dragging moves the photo");
  await a.act("subject");
  let [,done]=(await a.apply())[0];
  const px=await a.look([...CORNERS,[.5,.5],[.5,.13],[.5,.155],[.5,.845],[.5,.87]],done);
  ok(done.type==="image/jpeg"&&px.slice(0,4).every(c=>near(c,CREAM)),"saved photo: cream corners, JPEG "+done.type);
  ok(near(px[4],hex(BOX),14),"saved photo: the product colour is unchanged");
  ok(near(px[5],CREAM)&&near(px[6],hex(BOX),25)&&near(px[7],hex(BOX),25)&&near(px[8],CREAM),"自動置中 = 72% of the frame, centred");
  ok((await a.toast()).includes("儲存商品"),"says it still has to be saved");
  await a.save();
  const g=a.gallery();
  ok(g.photos[0]===[...a.files.keys()].pop()&&g.photoOriginals[0]===U("clear")&&JSON.parse(g.photoEdits[0]).v===1,"stored: the new photo, the untouched original, how it was adjusted");
  await a.edit();await a.open();const n=a.files.size;
  await pg.click('#photoEditor [data-act="apply"]');await wait(200);
  ok(!await a.isOpen()&&a.files.size===n,"opening it and pressing 套用 without a change uploads nothing");
  await a.done();
},
async()=>{ // 白底照：調色不動底色；一鍵去背（中間的洞也去掉）、影子、復原、下次打開接著調
  const a=await admin({photos:["white","room"]}),{pg}=a;
  await a.edit();await a.open();
  const where=[[.03,.03],[.18,.5],[.5,.5]]; // 角落、框、框中間的洞
  let px=await a.look(where);
  ok(near(px[0],CREAM)&&near(px[2],CREAM)&&near(px[1],hex(BOX),14),"white background becomes the site cream");
  await a.tab("tone");await a.bar("bright",60);await a.bar("warm",80);
  px=await a.look(where);
  ok(near(px[0],CREAM,4)&&near(px[2],CREAM,4)&&px[1][0]>150,"brighter product, the background stays exactly the site cream: "+px.map(c=>c.slice(0,3)).join(" / "));
  await a.act("undo");await a.act("undo");ok(await a.val("bright")===0&&await a.val("warm")===0,"undo twice");
  await a.act("redo");ok(await a.val("bright")===60&&await a.val("warm")===0,"redo once");await a.act("plainTone");
  await a.act("auto");ok(await a.val("bright")>10,"自動調整 brightens a dark product: "+await a.val("bright"));await a.act("plainTone");
  await a.tab("cut");ok(await pg.locator('[data-key="shadow"]').isDisabled(),"no shadow before the background is removed");
  await a.act("plain");await a.act("back","#3a3835");await a.bar("shadow",0);
  px=await a.look(where);
  ok(near(px[0],hex("#3a3835"),4)&&near(px[2],hex("#3a3835"),4)&&near(px[1],hex(BOX),14),"一鍵去背: background and the hole are gone: "+px.map(c=>c.slice(0,3)).join(" / "));
  await pg.click('[data-act="holes"]');await a.ready();await wait(80);
  ok(near((await a.look(where))[2],[255,255,255],12),"…unless the holes should stay");
  await pg.click('[data-act="holes"]');await a.ready();
  await a.act("back","#fffaf3");await a.bar("shadow",70);
  const under=(await a.look([[.5,.875]]))[0];ok(under[0]<250&&under[0]>150,"a soft shadow under the product: "+under);
  const up=await a.apply();
  ok(up.length===2&&up.some(([,f])=>f.type==="image/png"),"the photo and the cut-out mask are both uploaded");
  await a.save();
  const edit=JSON.parse(a.gallery().photoEdits[0]);
  ok(/\.png$/.test(edit.mask)&&edit.shadow===70&&a.gallery().photoEdits[1]==="","the adjustments are stored with their photo");
  await a.edit();await a.open();await a.tab("cut");
  ok(await a.val("shadow")===70&&near((await a.look([[.03,.03]]))[0],CREAM)&&await pg.locator('[data-act="uncut"]').isVisible(),"opening it again continues where it was left");
  // 擦掉、補回來
  await a.act("tool","erase");await a.bar("brush",60);await a.drag([[.18,.45],[.18,.55]]);
  await a.act("tool","erase");ok(near((await a.look([[.18,.5]]))[0],CREAM,12),"擦掉 removes what is painted over");
  await a.act("tool","restore");await a.drag([[.18,.45],[.18,.55]]);await a.act("tool","restore");
  ok(near((await a.look([[.18,.5]]))[0],hex(BOX),20),"補回來 brings it back");
  await a.act("uncut");ok(near((await a.look([[.5,.5]]))[0],CREAM),"把背景加回來");
  // 沒套用就關：先問
  a.accept=false;await pg.click('#photoEditor [data-act="cancel"]');ok(await a.isOpen()&&a.dialogs.pop()?.includes("還沒有套用"),"closing with changes asks first");
  a.accept=true;await pg.keyboard.press("Escape");await wait(80);ok(!await a.isOpen()&&await pg.locator("#productModal.open").count()===1,"Esc closes only the photo editor");
  // 換位置，調整紀錄跟著照片走
  await pg.evaluate(()=>{const s=i=>document.querySelectorAll("#photoSlots .photo-slot")[i].getBoundingClientRect();window.__s=[s(0),s(1)].map(r=>[r.x+r.width/2,r.y+r.height/2])});
  const [s0,s1]=await pg.evaluate(()=>window.__s);
  await pg.mouse.move(...s0);await pg.mouse.down();await pg.mouse.move(...s1,{steps:8});await pg.mouse.up();await wait(200);
  ok(!await a.isOpen(),"dragging a photo to another place does not open the editor");
  await a.save();ok(a.gallery().photoEdits[0]===""&&JSON.parse(a.gallery().photoEdits[1]).shadow===70,"after swapping two photos the adjustments follow their photo");
  await a.done();
},
async()=>{ // 實拍照：構圖、裁切框、背景太雜的說明、點一下去掉、描外框
  const a=await admin({photos:["room","wide"]}),{pg}=a;
  await a.edit();await a.open();
  await a.act("subject");ok((await a.toast()).includes("去背")&&!await a.val("zoom"),"自動置中 on a busy photo explains instead of guessing");
  await a.bar("tilt",20);ok(!(await a.look(CORNERS)).some(c=>near(c,CREAM,25)),"straightening zooms in so no corner shows");
  await a.act("reset");ok(await a.val("tilt")===0&&await a.val("zoom")===0,"全部還原");
  await a.act("turnR");ok(near((await a.look([[.95,.08]]))[0],hex("#9fb0b8"),20)||near((await a.look([[.89,.11]]))[0],[34,34,34],30),"turned 90°: the top-left lamp is at the top right");
  await a.act("reset");await a.act("flipX");ok(near((await a.look([[.89,.11]]))[0],[34,34,34],30)&&(await a.toast()).includes("相反"),"flipped, with a warning about handles");
  let clear=await a.noteClear();ok(clear===true,"the warning does not cover a button: "+clear);
  await a.act("reset");
  await a.drag([[.985,.5],[.6,.5]]); // 拉右邊的框
  let px=await a.look([[.05,.5],[.95,.5],[.5,.5]]);
  const [,cropped]=(await a.apply())[0];px=await a.look([[.05,.5],[.95,.5],[.5,.5]],cropped);
  ok(near(px[0],CREAM)&&near(px[1],CREAM)&&!near(px[2],CREAM,60),"dragging the crop frame: what is left is centred with cream on both sides");
  await a.open(1);await a.act("shape","photo");
  px=await a.look([[.5,.1],[.02,.5],[.98,.5],[.5,.9]]);ok(near(px[1],hex("#4d5d6b"),8)&&near(px[2],hex("#4d5d6b"),8),"照片原本的比例: the whole width is there");
  await a.act("cancel");
  await a.open(0);await a.act("reset");await a.tab("cut");await a.act("plain");
  ok((await a.toast()).includes("AI 去背")&&await pg.locator('[data-act="uncut"]').isHidden(),"一鍵去背 on a busy background says what to use instead");
  await a.act("tool","spot");const at=await a.stage();await pg.mouse.click(...at([.2,.4]));await wait(500);await a.ready();
  await a.act("tool","spot");px=await a.look([[.2,.4],[.5,.5],[.9,.3]]);
  ok(near(px[0],CREAM)&&near(px[1],hex("#c23b2e"),16)&&near(px[2],hex("#d8c25a"),16),"點一下去掉: only that area goes");
  await a.act("uncut");await a.act("tool","outline");
  ok(await pg.locator('[data-act="closeLine"]').isDisabled(),"an outline needs three points");
  for(const p of [[.33,.23],[.67,.23],[.67,.79],[.33,.79]]){await pg.mouse.click(...at(p));await wait(30)}
  await a.act("closeLine");
  px=await a.look([...CORNERS,[.5,.5],[.5,.16],[.5,.84]]);
  ok(px.slice(0,4).every(c=>near(c,CREAM))&&px.slice(4).every(c=>near(c,hex("#c23b2e"),20)),"描外框: only the product is left, centred at 72%");
  await a.done();
},
async()=>{ // 標註：尺寸線帶入商品的尺寸、改字、移動、刪掉；圖床壞掉時先存本機
  const a=await admin({photos:["clear","clear"]}),{pg}=a;
  await a.edit();await a.open();await a.tab("mark");
  ok(await pg.locator('.pe-panels [data-when="cover"]').isVisible(),"the cover photo is better without text: says so");
  ok((await pg.$$eval(".pe-dims button",b=>b.map(x=>x.textContent.trim()))).join()==="＋ 寬 60 cm,＋ 深 30 cm,＋ 高 120 cm","dimension buttons use this product's sizes");
  await a.act("dim","高");
  const text=()=>pg.$eval("[data-mark-text]",t=>t.value);
  ok(await text()==="高 120 cm","the height line is labelled");
  const line=await pg.$$eval(".pe-grip:not([hidden])",g=>g.map(x=>[parseFloat(x.style.left),parseFloat(x.style.top)]));
  ok(line.length===2&&line[0][0]===line[1][0]&&line[0][0]>62&&Math.abs(line[0][1]-14)<1.5&&Math.abs(line[1][1]-86)<1.5,"…and stands beside the product, top to bottom: "+JSON.stringify(line));
  await a.act("addText");await pg.fill("[data-mark-text]","實木");await wait(80);
  const before=await pg.$eval(".pe-box",b=>[parseFloat(b.style.left),parseFloat(b.style.top)]);
  await a.drag([[.5,.12],[.3,.4]]);const after=await pg.$eval(".pe-box",b=>[parseFloat(b.style.left),parseFloat(b.style.top)]);
  ok(Math.abs(after[0]-before[0]+20)<2&&Math.abs(after[1]-before[1]-28)<2,"text can be dragged: "+[before,after].join(" → "));
  await pg.keyboard.press("Delete");await wait(60);ok(await pg.locator(".pe-mark-edit").isHidden(),"Delete removes the selected one");
  await a.act("addArrow");await a.act("addRing");await a.act("addBlur");await a.act("addShop");ok(await text()==="信通家俱行","the shop name");
  await pg.evaluate(()=>{window.__failUpload=true});a.ctx.__failUpload=true;
  await pg.click('#photoEditor [data-act="apply"]');await pg.waitForFunction(()=>!document.querySelector("#photoEditor.open")&&!document.querySelector(".slot-uploading-badge"));
  ok((await a.toast()).includes("先存在本機")&&await pg.$eval("#photoSlots .slot-img",i=>i.src.startsWith("data:")),"photo host down: the edited photo is kept locally");
  await pg.evaluate(()=>{window.__failUpload=false});a.ctx.__failUpload=false;await a.save();
  ok(/^https:/.test(a.gallery().photos[0])&&JSON.parse(a.gallery().photoEdits[0]).marks.length===5,"…uploaded when saving, with the 5 labels remembered");
  // 照片編輯開著的時候關分頁要先問
  await a.edit();await a.open(1);ok(await pg.evaluate(()=>{const e=new Event("beforeunload",{cancelable:true});dispatchEvent(e);return e.defaultPrevented}),"leaving the page while editing a photo asks first");
  await a.done();
},
async()=>{ // AI 去背：等圖床做好、拿到遮罩；不能用的時候說原因
  const cut=svg(`<rect x="260" y="180" width="280" height="460" fill="#c23b2e"/>`),a=await admin({photos:["room"],ai:n=>n<2?{status:423,body:""}:{status:200,contentType:"image/svg+xml",body:cut}}),{pg}=a;
  await a.edit();await a.open();await a.tab("cut");
  await pg.click('[data-act="ai"]');await wait(120);ok(await pg.locator(".pe-busy").isVisible()&&(await pg.textContent(".pe-busy span")).includes("AI"),"waiting for the photo host");
  await a.ready();await wait(200);
  const px=await a.look([...CORNERS,[.5,.5]]);
  ok(a.aiCalls===2&&/c_limit,h_1400,w_1400\/e_background_removal\/f_png\/v1\/room\.jpg/.test(a.aiUrl),"asks again until it is done: "+a.aiUrl);
  ok(px.slice(0,4).every(c=>near(c,CREAM))&&near(px[4],hex("#c23b2e"),16),"AI 去背 keeps the original pixels of the product on the cream background");
  await a.done();
  const bad=await admin({photos:["room"],ai:()=>({status:401,body:""})});
  await bad.edit();await bad.open();await bad.tab("cut");await bad.act("ai");
  ok((await bad.toast()).includes("免費額度")&&await bad.pg.locator('[data-act="uncut"]').isHidden(),"not available: says why and what else to use");
  await bad.done();
},
async()=>{ // 手機：整個畫面、兩指放大、手指擦邊緣；一次放好幾張
  const a=await admin({photos:["white"],phone:true}),{pg}=a,cdp=await a.ctx.newCDPSession(pg);
  await a.edit();
  await pg.locator("#photoSlots .photo-slot").nth(1).locator("input[type=file]").setInputFiles([file("1.png"),file("2.png"),file("說明.pdf","application/pdf"),file("3.png")]);
  await wait(60);ok((await a.toast()).includes("1 個檔案不是照片"),"a file that is not a photo is left out: "+await a.toast());
  await pg.waitForFunction(()=>!document.querySelector(".slot-uploading-badge"));
  ok(await pg.locator("#photoSlots .slot-img").count()===4&&a.files.size===3,"three photos at once");
  await pg.locator("#photoSlots .photo-slot").nth(4).locator("input[type=file]").setInputFiles([file("4.png"),file("5.png"),file("6.png")]);
  await wait(60);ok((await a.toast()).includes("有 2 張沒有放進去"),"more than five: says how many did not fit");
  await pg.waitForFunction(()=>!document.querySelector(".slot-uploading-badge"));ok(await pg.locator("#photoSlots .slot-img").count()===5,"five photos at most");
  await pg.locator("#photoSlots").scrollIntoViewIfNeeded();await a.open(0);
  const fit=await pg.evaluate(()=>{
    const shown=[...document.querySelectorAll("#photoEditor button,#photoEditor input,#photoEditor canvas")].filter(e=>e.offsetParent&&!e.closest(".pe-frame"));
    const m=document.querySelector(".modal.pe").getBoundingClientRect();
    return{full:m.width===innerWidth&&Math.abs(m.height-innerHeight)<2,wide:shown.filter(e=>{const r=e.getBoundingClientRect();return r.right>innerWidth+1||r.left<-1}).length,small:shown.filter(e=>e.tagName==="BUTTON"&&e.getBoundingClientRect().height<31).map(e=>e.textContent),foot:document.querySelector('[data-act="apply"]').getBoundingClientRect().bottom<=innerHeight};
  });
  ok(fit.full&&!fit.wide&&!fit.small.length&&fit.foot,"phone: fills the screen, nothing sticks out, 套用 in view: "+JSON.stringify(fit));
  await a.act("flipX");const clear=await a.noteClear();ok(clear===true,"phone: a message does not cover a button: "+clear);await a.act("undo");
  const at=await a.stage(),touch=(type,points)=>cdp.send("Input.dispatchTouchEvent",{type,touchPoints:points.map(([x,y],id)=>({x,y,id}))}),zoom=await a.val("zoom");
  const pinch=async(from,to)=>{for(let i=0;i<=6;i++){const g=from+(to-from)*i/6;await touch(i?"touchMove":"touchStart",[at([.5-g,.5]),at([.5+g,.5])]);await wait(20)}await touch("touchEnd",[]);await wait(200)};
  await pinch(.1,.2);const big=await a.val("zoom");ok(Math.abs(big-zoom-100)<12,"pinching twice as far zooms to 200%: "+[zoom,big]);
  await a.act("undo");ok(await a.val("zoom")===zoom,"one pinch is one step to undo");
  await a.tab("cut");await a.act("plain");await a.act("tool","erase");await a.bar("brush",60);
  await touch("touchStart",[at([.18,.4])]);for(let i=1;i<=6;i++){await touch("touchMove",[at([.18,.4+.2*i/6])]);await wait(16)}await touch("touchEnd",[]);await wait(200);
  ok(near((await a.look([[.18,.5]]))[0],[255,250,243],90)&&!near((await a.look([[.18,.5]]))[0],hex(BOX),60),"painting with a finger removes");
  await pinch(.1,.25);ok(parseInt(await pg.textContent(".pe-view output"))>200,"two fingers zoom in to fix the edge: "+await pg.textContent(".pe-view output"));
  await a.done();
},
async()=>{ // 貼上、從資料夾拖進來；批次的「統一照片大小」不動自己編輯過的；備份帶著調整紀錄
  const a=await admin({photos:["white"]}),{pg}=a;
  await a.edit();
  const bring=(kind,target)=>pg.evaluate(([kind,target,b64])=>{
    const dt=new DataTransfer(),bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
    dt.items.add(new File([bytes],"a.png",{type:"image/png"}));
    const el=document.querySelector(target),e=kind==="paste"?new ClipboardEvent("paste",{clipboardData:dt,bubbles:true,cancelable:true}):new DragEvent(kind,{dataTransfer:dt,bubbles:true,cancelable:true});
    el.dispatchEvent(e);return e.defaultPrevented;
  },[kind,target,PNG.toString("base64")]);
  const loaded=()=>pg.waitForFunction(()=>!document.querySelector(".slot-uploading-badge"));
  ok(await bring("paste","#pName"),"pasting a photo");await loaded();ok(await pg.locator("#photoSlots .slot-img").count()===2,"…puts it in the next empty place");
  await bring("dragover","#photoSlots");ok(await pg.locator(".photos-section.is-dropping").count()===1,"dragging files over shows where they go");
  await bring("drop","#photoSlots");await loaded();ok(await pg.locator("#photoSlots .slot-img").count()===3&&await pg.locator(".is-dropping").count()===0,"dropping files adds them");
  ok(await bring("drop","#pName")&&await pg.locator("#photoSlots .slot-img").count()===3,"dropping beside it does nothing (and does not leave the page)");
  await a.open(0);await a.tab("tone");await a.bar("bright",30);await a.apply();await a.save();
  const mine=a.gallery().photos[0];
  await pg.evaluate(id=>{const keep=new Set([id]);document.querySelectorAll("#tbody tr[data-id]");window.__only=keep},ID);
  const [down]=await Promise.all([pg.waitForEvent("download"),pg.evaluate(()=>downloadFullBackup())]);
  const text=await (await import("node:fs/promises")).readFile(await down.path(),"utf8");
  ok(JSON.parse(JSON.parse(text).galleries[ID].photoEdits[0]).adj.bright===30,"the full backup carries the adjustments");
  ok(a.gallery().photos[0]===mine,"photo unchanged");
  await a.done();
}
]);
await b.close();
ok.done();
