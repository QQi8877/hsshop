// 後台「調整照片」視窗遇到透明背景的 PNG（去背照）：預覽和套用後的照片都要是網站的米白底，不能變黑（2026-12 老闆反映）
import {launch,setup,ORIGIN,checker} from "./lib.mjs";
const ok=checker();
const b=await launch();const ctx=await b.newContext({viewport:{width:1400,height:900}});
await setup(ctx);
// 圖床上的照片換成「透明背景＋中間一個咖啡色櫃子」（沒有底色的 SVG 就是透明的）
const BOX="#7a5a3c";
await ctx.route("https://res.cloudinary.com/**",route=>route.fulfill({contentType:"image/svg+xml",
  body:`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect x="300" y="120" width="200" height="560" fill="${BOX}"/></svg>`,
  headers:{"access-control-allow-origin":"*"}}));
// 記下最後一次傳到圖床的檔案（套用之後會上傳裁好的照片）
await ctx.addInitScript(()=>{
  const orig=window.fetch;
  window.fetch=function(url,opts){
    if(String(url).includes("api.cloudinary.com")&&opts?.body instanceof FormData){const f=opts.body.get("file");if(f instanceof Blob)window.__lastUpload=f}
    return orig.apply(this,arguments);
  };
});
const pg=await ctx.newPage();const errs=[];
pg.on("pageerror",e=>errs.push(e.message));pg.on("console",m=>{if(m.type()==="error")errs.push(m.text())});
await pg.goto(ORIGIN+"/manage.html");await pg.waitForSelector("#tbody tr[data-id]");
const id=await pg.locator("#tbody tr[data-id]").first().getAttribute("data-id");
await pg.evaluate(id=>openProductModal(id),id);
await pg.waitForSelector("#productModal.open");await pg.waitForTimeout(500);
await pg.evaluate(()=>openCropEditor(0));
await pg.waitForSelector("#cropModal.open");
await pg.waitForFunction(()=>{const i=document.getElementById("cropImg");return i.complete&&i.naturalWidth>0&&i.style.transform!=="none"});
const vbg=await pg.evaluate(()=>getComputedStyle(document.getElementById("cropViewport")).backgroundColor);
ok(vbg==="rgb(255, 250, 243)",`crop preview background is the site cream, not black (${vbg})`);
await pg.click('#cropModal button:has-text("自動置中")');await pg.waitForTimeout(200);
await pg.click('#cropModal button:has-text("套用")');
await pg.waitForFunction(()=>window.__lastUpload,null,{timeout:10000});
const px=await pg.evaluate(async()=>{
  const bm=await createImageBitmap(window.__lastUpload);
  const c=document.createElement("canvas");c.width=bm.width;c.height=bm.height;const x=c.getContext("2d");x.drawImage(bm,0,0);
  const at=(fx,fy)=>[...x.getImageData(Math.floor(bm.width*fx),Math.floor(bm.height*fy),1,1).data];
  return {type:window.__lastUpload.type,w:bm.width,corners:[at(.02,.02),at(.98,.02),at(.02,.98),at(.98,.98)],center:at(.5,.5)};
});
console.log(JSON.stringify(px));
const cream=([r,g,bb])=>Math.hypot(r-255,g-250,bb-243)<10;
ok(px.corners.every(cream),"cropped photo: transparent area became the site cream (not black)");
const [r,g,bb]=px.center,want=[0x7a,0x5a,0x3c];
ok(Math.hypot(r-want[0],g-want[1],bb-want[2])<12,"cropped photo: the product colour is unchanged");
ok(errs.length===0,"no page errors "+errs.join(" | "));
await b.close();
ok.done();
