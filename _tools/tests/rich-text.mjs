// 商品說明從頭到尾：過濾（哪些格式可以用）、從 Word／Google 文件／AI 貼上、後台編輯和存檔、手機版面、前台顯示（影片、折疊、連結）。
// 編輯器每個動作（粗體、清單、表格…）在 rich-edit.mjs。
import {launch,setup,seedStore,ORIGIN,checker,together} from "./lib.mjs";
import {sanitizeRichHtml,productDescHtml,productDescText,productSearchDesc,youtubeOf,richHref,richTextIsEmpty} from "../../shop-render.js";
const ok=checker(),b=await launch(),SITE="sitedata/hsshop-10bd9",ID="note1",CLOUD="https://res.cloudinary.com/x/image/upload/";
const same=(got,want,name)=>ok(got===want,got===want?name:`${name}\n      得到 ${got}\n      應該 ${want}`);

/* ── 過濾 ─────────────────────────────────────────────────────── */
{
  const s=sanitizeRichHtml;
  same(s('<p onclick="x()">a<script>alert(1)</script><style>p{}</style>b</p>'),"<p>ab</p>","程式碼、事件拿掉，字留著");
  same(s(`<img src=x onerror=alert(1)><img src="https://evil.com/a.jpg"><img src="${CLOUD}f_auto,q_auto,w_1000/v12/a.jpg" onerror="x" width="800" height="600">`),`<img src="${CLOUD}v12/a.jpg" width="800" height="600" alt="">`,"照片只留圖床上的，存原圖的網址");
  same(s('<a href="java\nscript:alert(1)">一</a><a href="&#106;avascript:alert(1)">二</a><a href="//evil.com">三</a><a href="data:text/html,x">四</a>'),"一二三四","危險的連結拿掉，字留著");
  same(s('<a href="https://hsintong.cc/p/abc">一</a><a href="tel:02-2700-1234">二</a><a href="https://a.com/?a=1&amp;b=2">三</a>'),'<a href="/p/abc">一</a><a href="tel:02-2700-1234">二</a><a href="https://a.com/?a=1&amp;b=2" target="_blank" rel="noopener">三</a>',"自己網站的連結存成 / 開頭，外面的開新分頁");
  same(s('<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ?si=x"></iframe><iframe src="https://evil.com"></iframe>'),'<a class="rt-video" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"></a>',"YouTube 給的 <iframe> 變成影片，別的 <iframe> 拿掉");
  same(s('<div class="rt-tip evil" id="a" style="position:fixed;top:0;background:url(x)">字</div>'),'<div class="rt-tip">字</div>',"會蓋住整個網頁的寫法拿掉");
  same(s('<b style="font-weight:900">粗</b><span style="font-weight:bold">粗</span>').replace(/<\/?strong>/g,"").match(/\d{3}/g)?.join()||"","600,600","字重只有網站內嵌的那幾種");
  const all=`<h2>大標</h2><p class="rt-small">小字</p><ul class="rt-check"><li>一<ul><li>二</li></ul></li></ul><figure class="rt-pic rt-m"><img src="${CLOUD}v1/a.jpg"><figcaption>圖</figcaption></figure><table><tr><th>材質</th><td>實木</td></tr></table><details><summary>會搖嗎？</summary><p>不會</p></details><a class="rt-video" href="https://youtu.be/dQw4w9WgXcQ"></a><hr>完`;
  same(s(s(all)),s(all),"過濾兩次結果一樣");
  same(["https://youtu.be/dQw4w9WgXcQ?t=3","https://m.youtube.com/shorts/dQw4w9WgXcQ?feature=share","https://www.youtube.com/watch?app=desktop&v=dQw4w9WgXcQ","https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ"].map(u=>JSON.stringify(youtubeOf(u))).join(),'{"id":"dQw4w9WgXcQ","tall":false},{"id":"dQw4w9WgXcQ","tall":true},{"id":"dQw4w9WgXcQ","tall":false},null',"認得 YouTube 的各種網址");
  ok(richHref("www.a.com")==="https://www.a.com"&&richHref("餐椅")==="","少打 https:// 的補上；不是網址就不當網址");
  const text=productDescText({name:"椅子",desc:all});
  ok(/材質：實木/.test(text)&&/會搖嗎？/.test(text)&&!/播放影片|youtu/.test(text),`給搜尋用的純文字：表格寫成「材質：實木」，沒有影片的字：${text.replace(/\n/g,"／")}`);
  ok(/實木/.test(productSearchDesc({name:"椅子",desc:"<table><tr><th>材質</th><td>實木</td></tr></table>",dimensions:{}},[])),"Google 搜尋說明讀得到表格裡的字");
  ok(richTextIsEmpty("<p><br></p>")&&!richTextIsEmpty('<a class="rt-video" href="x"></a>')&&productDescHtml({desc:'<img src="https://x.com/a.png">'})==="","只剩空行＝沒寫說明；只有影片算有寫");
  ok(/alt="椅子"/.test(productDescHtml({name:"椅子",desc:`<img src="${CLOUD}v1/a.jpg">`})),"沒寫說明的照片，替代文字用商品名稱");
}

// 後台：打開一件自己準備的商品
async function admin({desc="",phone=false,extra={}}={}){
  const ctx=await b.newContext(phone?{viewport:{width:390,height:780},isMobile:true,hasTouch:true}:{viewport:{width:1280,height:900}}),store=await seedStore();
  const chairs=[...store].filter(([k,v])=>/\/products\/[^/]+$/.test(k)&&v.mainCat==="cat-chair"&&v.status==="active").map(([,v])=>v);
  store.set(`${SITE}/products/${ID}`,{...structuredClone(chairs[0]),id:ID,name:"測試說明的小桌子",variants:[],options:[{name:"原木色"}],dimensions:{width:"60",depth:"45",height:"55"},photos:[CLOUD+"v1/one.jpg"],photoCount:2,seoDesc:"",desc,updatedAt:1000,...extra});
  store.set(`${SITE}/products/${ID}/gallery/full`,{photos:[CLOUD+"v1/one.jpg",CLOUD+"v1/two.jpg"],photoOriginals:[],batchBackup:null});
  await setup(ctx,{store});
  await ctx.route("https://i.ytimg.com/**",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"/>'}));
  const a={ctx,store,chairs,dialogs:[],errs:[],accept:true},pg=a.pg=await ctx.newPage();
  pg.setDefaultTimeout(5000);
  pg.on("pageerror",e=>a.errs.push(e.message));
  pg.on("dialog",d=>{a.dialogs.push(d.message());return a.accept?d.accept():d.dismiss()});
  await pg.goto(ORIGIN+"/manage.html");await pg.waitForSelector("#tbody tr[data-id]");
  a.edit=async(id=ID)=>{await pg.evaluate(id=>openProductModal(id),id);await pg.waitForSelector("#photoSlots .slot-img");await pg.evaluate(()=>document.querySelector(".desc-title").scrollIntoView({block:"start"}))};
  a.saved=()=>store.get(`${SITE}/products/${ID}`).desc;
  a.save=async()=>{await pg.click("#productSaveBtn");await pg.waitForSelector("#productModal.open",{state:"hidden"})};
  a.toast=()=>pg.textContent("#toast");
  a.shown=()=>pg.evaluate(()=>document.getElementById("pDesc").innerText);
  a.end=()=>pg.evaluate(()=>{const e=document.getElementById("pDesc");e.focus();const s=getSelection(),last=e.lastElementChild;if(last.textContent){s.selectAllChildren(last);s.collapseToEnd()}else s.collapse(last,0)});
  a.clear=async()=>{await pg.focus("#pDesc");await pg.keyboard.press("Control+a");await pg.keyboard.press("Backspace")};
  a.paste=(rich,plain="")=>pg.evaluate(([h,t])=>{const d=new DataTransfer();if(h)d.setData("text/html",h);if(t)d.setData("text/plain",t);document.getElementById("pDesc").dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}))},[rich,plain]);
  // 現在的內容存檔會是什麼樣子：用「看原始碼」讀（換行是排版用的，拿掉）
  a.html=async()=>{await pg.click('.rte-toolbar [data-do="source"]');const v=(await pg.inputValue(".rte-source")).replace(/\n/g,"");await pg.click('.rte-toolbar [data-do="source"]');return v};
  a.done=async()=>{ok(!a.errs.length,`沒有程式錯誤：${a.errs.join("；")}`);await ctx.close()};
  await a.edit();
  return a;
}

/* ── 貼上 ─────────────────────────────────────────────────────── */
const word=(t,level=1,mark="·")=>`<p class=MsoListParagraph style='margin-left:${18*level}.0pt;text-indent:-18.0pt;mso-list:l0 level${level} lfo1'><![if !supportLists]><span style='font-family:Symbol;mso-list:Ignore'>${mark}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;</span></span><![endif]>${t}<o:p></o:p></p>`;
const PASTES=[
  ["Word：標題、粗體、兩層清單、編號、表格",`<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{margin:0cm}</style></head><body><!--StartFragment--><h1><span style='font-size:20pt'>實木邊桌<o:p></o:p></span></h1><p class=MsoNormal><span lang=EN-US>&nbsp;</span></p><p class=MsoNormal><b><span style='font-family:標楷體;color:red'>整塊實木</span></b><span style='font-family:標楷體'>，摸得到木紋。</span></p>${word("不佔位子")}${word("小客廳也放得下",2,"o")}${word("好整理")}<h2>規格</h2>${word("第一步",1,"1.")}${word("第二步",1,"2.")}<table class=MsoTableGrid border=1><tr><td><p class=MsoNormal>材質</p></td><td><p class=MsoNormal>橡膠木</p><p class=MsoNormal>實木</p></td></tr></table><!--EndFragment--></body></html>`,"實木邊桌",
    "<h3>實木邊桌</h3><p><strong>整塊實木</strong>，摸得到木紋。</p><ul><li>不佔位子<ul><li>小客廳也放得下</li></ul></li><li>好整理</li></ul><h4>規格</h4><ol><li>第一步</li><li>第二步</li></ol><table><tbody><tr><td>材質</td><td>橡膠木<br>實木</td></tr></tbody></table>"],
  ["Google 文件：不會整篇變粗，連結拿掉轉址",`<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-1"><h2 dir="ltr"><span style="font-size:16pt;font-weight:400;">標題</span></h2><p dir="ltr"><span style="font-weight:700;">粗體</span><span style="font-weight:400;text-decoration:underline">底線</span><span>一般</span></p><br><ul><li aria-level="1"><p role="presentation"><span>項目一</span></p></li><ul><li><p><span>裡面一層</span></p></li></ul></ul><p><a href="https://www.google.com/url?q=https://example.com/a?b%3D1&amp;sa=D"><span>連結</span></a></p></b><br class="Apple-interchange-newline">`,"標題",
    '<h3>標題</h3><p><strong>粗體</strong><u>底線</u>一般</p><ul><li>項目一<ul><li>裡面一層</li></ul></li></ul><p><a href="https://example.com/a?b=1" target="_blank" rel="noopener">連結</a></p>'],
  ["AI 聊天的網頁",`<meta charset='utf-8'><p data-start="1">一張小桌子。</p><h2>特色</h2><ul><li><p><strong>不佔位子</strong>：寬 60 公分</p></li></ul><hr><h3>保養</h3><p>用軟布擦。</p>`,"x",
    "<p>一張小桌子。</p><h3>特色</h3><ul><li><strong>不佔位子</strong>：寬 60 公分</li></ul><h4>保養</h4><p>用軟布擦。</p>"],
  ["Excel",`<html xmlns:x="urn:schemas-microsoft-com:office:excel"><body><table width=200><col width=64 span=2><tr height=20><td class=xl65>材質</td><td>實木</td></tr><tr><td colspan=2>台灣製</td></tr></table></body></html>`,"材質\t實木",
    "<table><tbody><tr><td>材質</td><td>實木</td></tr><tr><td>台灣製</td><td><br></td></tr></tbody></table>"],
  ["別的網站：只留字，別人的照片不拿",`<div style="color:red;font-size:30px"><div><span>特價</span>商品</div><div>第二行<img src="https://shop.example.com/a.jpg" width=300></div><script>alert(1)</script></div>`,"特價商品","<p>特價商品</p><p>第二行</p>"],
  ["AI 純文字（Markdown）","","一張小桌子。\n\n## 特色\n\n- **不佔位子**：寬 60*120\n- **好整理**\n  - 細項\n\n1. 第一步\n2. 第二步\n\n| 項目 | 內容 |\n| --- | --- |\n| 材質 | 實木 |\n\n---\n看[這裡](https://example.com)",
    '<p>一張小桌子。</p><h3>特色</h3><ul><li><strong>不佔位子</strong>：寬 60*120</li><li><strong>好整理</strong><ul><li>細項</li></ul></li></ul><ol><li>第一步</li><li>第二步</li></ol><table><tbody><tr><th>項目</th><th>內容</th></tr><tr><td>材質</td><td>實木</td></tr></tbody></table><p>看<a href="https://example.com" target="_blank" rel="noopener">這裡</a></p>'],
  ["LINE、記事本的純文字","","你好\n這張桌子\n\n• 寬 60\n• 深 45\n✓ 台灣製\n\n1. 只有一行不是清單",'<p>你好<br>這張桌子</p><ul><li>寬 60</li><li>深 45</li></ul><ul class="rt-check"><li>台灣製</li></ul><p>1. 只有一行不是清單</p>'],
  ["一個網址：變成連結","","https://www.example.com/abc",'<p><a href="https://www.example.com/abc" target="_blank" rel="noopener">example.com/abc</a></p>'],
];
const parts=[async()=>{
  const a=await admin(),{pg}=a;
  for(const [name,rich,plain,want] of PASTES){await a.clear();await a.paste(rich,plain);same(await a.html(),want,`貼上：${name}`)}
  await a.clear();await a.paste(PASTES[4][1],"特價");
  ok(/1 張照片沒辦法一起貼/.test(await a.toast()),"別的網站的照片沒辦法貼：會說");
  await a.clear();await a.paste("","## 特色\n- **一**：甲");await pg.click('.rte-note [data-do="onlyText"]');
  same(await a.html(),"<p>特色<br>• 一：甲</p>","整理好之後，也可以改成「只要文字」");
  await pg.click('.rte-toolbar [data-do="undo"]');await a.clear();
  // 貼上照片（截圖）
  await pg.evaluate(()=>{const d=new DataTransfer();d.items.add(new File([Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="),c=>c.charCodeAt(0))],"截圖.png",{type:"image/png"}));document.getElementById("pDesc").dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}))});
  await pg.waitForFunction(()=>document.querySelector("#pDesc figure img")&&!document.querySelector("#pDesc img[data-up]"));
  ok(/^<figure class="rt-pic"><img src="https:\/\/res\.cloudinary\.com\//.test(await a.html()),"直接貼截圖：傳到圖床再放進說明");
  await a.done();
}];

/* ── 後台編輯、存檔 ───────────────────────────────────────────── */
parts.push(async()=>{
  const a=await admin({desc:"以前的說明<br>第二行"}),{pg,store,chairs}=a;
  ok(await a.shown()==="以前的說明\n第二行","以前的說明照樣打得開");
  await pg.click('.rte-toolbar [data-do="source"]');
  await pg.click("#productModal .modal-close");
  ok(!a.dialogs.length&&await pg.locator("#productModal.open").count()===0,"只是打開看看（也看了原始碼），關掉時不會問要不要存");
  await a.edit();await a.end();await pg.keyboard.press("Enter");
  // 連到自己網站的商品：打名稱就找得到
  await pg.click('.rte-toolbar [data-do="link"]');
  const other=chairs.find(p=>p.id!==ID&&p.name.length>3);
  await pg.fill("[data-link]",other.name);
  const hit=pg.locator('.rte-found [data-do="putLink"]',{hasText:other.name}).first();
  same(await hit.getAttribute("data-v"),`/p/${other.id}`,"連結：打商品名稱就找到那件商品");
  await hit.click();
  const linked=await a.html();
  ok(linked.endsWith(`<p><a href="/p/${other.id}">${other.name.replace(/&/g,"&amp;")}</a></p>`),`連結放進去，字用商品名稱：${linked}`);
  await a.end();await pg.keyboard.press("Enter");await pg.click('.rte-toolbar [data-do="link"]');await pg.fill("[data-link]","椅");
  ok(/分類/.test(await pg.textContent(".rte-found")),"連結：也找得到分類");
  await pg.fill("[data-link]","完全沒有這個東西");
  ok(/找不到/.test(await pg.textContent(".rte-found")),"找不到會說，不會亂連");
  await pg.keyboard.press("Escape");
  // 用這件商品的照片
  await a.clear();await pg.click('.rte-toolbar [data-do="photo"]');
  ok(await pg.locator('.rte-thumbs [data-do="putPhoto"]').count()===2,"放照片：這件商品的照片可以直接選");
  await pg.click('.rte-thumbs [data-v="1"]');
  same(await a.html(),`<figure class="rt-pic"><img src="${CLOUD}v1/two.jpg" alt=""></figure>`,"選了商品照片就放進說明（存原圖的網址）");
  // 規格表先填好
  await a.clear();await pg.click('.rte-toolbar [data-do="table"]');await pg.click('.rte-pop [data-do="putSpecs"]');
  ok(/<th>尺寸<\/th><td>寬 60 × 深 45 × 高 55 cm<\/td><\/tr><tr><th>顏色<\/th><td>原木色<\/td>/.test(await a.html()),"規格表：尺寸、顏色先照表單填好");
  // 還有沒填的〔…〕：存檔前問
  a.accept=false;await pg.click("#productSaveBtn");
  await pg.waitForFunction(()=>getSelection().toString()==="〔填這裡〕");
  ok(/〔…〕/.test(a.dialogs.at(-1))&&await pg.locator("#productModal.open").count()===1,"規格表還有沒填的：存檔前會問，按取消就停在那一格");
  await pg.keyboard.type("橡膠木");await pg.keyboard.press("Tab");await pg.keyboard.type("台灣");await pg.keyboard.press("Tab");await pg.keyboard.type("不用組裝");
  await pg.waitForFunction(()=>/橡膠木/.test(document.getElementById("pSeoPreview").textContent));
  ok(true,"Google 搜尋預覽跟著說明更新");
  a.accept=true;const asked=a.dialogs.length;await a.save();
  ok(a.dialogs.length===asked,"都填好了就不問");
  const T=a.saved();
  ok(T==="<table><tbody><tr><th>材質</th><td>橡膠木</td></tr><tr><th>尺寸</th><td>寬 60 × 深 45 × 高 55 cm</td></tr><tr><th>顏色</th><td>原木色</td></tr><tr><th>產地</th><td>台灣</td></tr><tr><th>組裝</th><td>不用組裝</td></tr></tbody></table>",`存進資料庫的內容：${T}`);
  ok(await pg.locator(`#tbody tr[data-id="${ID}"] .missing-text:has-text("說明")`).count()===0,"表格裡的字也算說明的字數");
  await a.edit();same((await a.html()),T,"再打開，內容一樣");
  // 換一件商品：不會帶到上一件的復原紀錄
  await pg.click("#productModal .modal-close");await a.edit(other.id);
  ok(await pg.isDisabled('.rte-toolbar [data-do="undo"]'),"換一件商品：復原從頭開始");
  await pg.click("#productModal .modal-close");
  // 沒存就關
  await a.edit();await a.end();await pg.keyboard.type("改了");a.accept=false;await pg.click("#productModal .modal-close");
  ok(/沒有儲存/.test(a.dialogs.at(-1))&&await pg.locator("#productModal.open").count()===1,"改了說明沒存就關：會問");
  a.accept=true;await pg.click("#productModal .modal-close");await pg.waitForSelector("#productModal.open",{state:"hidden"});
  same(a.saved(),T,"按不存：資料庫沒變");
  // 常用段落存在網站設定，不會跑進公開的資料
  await a.edit();await pg.click('.rte-toolbar [data-do="sample"]');await pg.fill("[data-snippet]","規格表");await pg.click('[data-do="keepMine"]');
  await pg.waitForSelector(".rte-pop",{state:"hidden"});
  same(JSON.stringify(store.get(SITE).descSnippets),JSON.stringify([{name:"規格表",html:T}]),"常用段落存起來，每件商品都能用");
  // AI 提示詞
  await pg.evaluate(()=>copyAiPrompt());
  const prompt=await pg.inputValue("#aiPromptText");
  ok(/材質：橡膠木/.test(prompt)&&/## 特色/.test(prompt)&&/- \*\*重點\*\*：說明/.test(prompt),"AI 提示詞：帶上現在的說明，請它用貼得回來的格式寫");
  await a.done();
});

// 照片還在傳：不能存、關掉會問；斷線的照片拿掉
parts.push(async()=>{
  const a=await admin({desc:"<p>一</p>"}),{pg,ctx}=a;
  let go;const gate=new Promise(r=>{go=r});
  await ctx.route("https://api.cloudinary.com/**",async r=>{await gate;return r.fallback()});
  await a.end();await pg.click('.rte-toolbar [data-do="photo"]');
  await pg.setInputFiles('.rte-pop input[type="file"]',{name:"a.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==","base64")});
  await pg.waitForSelector("#pDesc img[data-up]");
  await pg.click("#productSaveBtn");
  ok(/照片正在上傳/.test(await a.toast())&&a.saved()==="<p>一</p>","說明的照片還在傳：先不存，說清楚");
  a.accept=false;await pg.click("#productModal .modal-close");
  ok(/照片正在上傳/.test(a.dialogs.at(-1)),"照片還在傳就關：會問");
  go();await pg.waitForFunction(()=>!document.querySelector("#pDesc img[data-up]"));
  a.accept=true;await a.save();
  ok(/^<p>一<\/p><figure class="rt-pic"><img src="https:\/\/res\.cloudinary\.com\/oqcmekau\//.test(a.saved()),"傳好就能存");
  await a.done();
});

/* ── 手機版面 ─────────────────────────────────────────────────── */
parts.push(async()=>{
  const a=await admin({phone:true,desc:`<p>一</p><table><tbody><tr><th>材質</th><td>實木</td></tr></tbody></table><figure><img src="${CLOUD}v1/one.jpg"></figure><figure><img src="${CLOUD}v1/two.jpg"></figure>`}),{pg}=a;
  const box=()=>pg.evaluate(()=>{const r=s=>{const e=document.querySelector(s)?.getBoundingClientRect();return e&&[e.left,e.top,e.right,e.bottom].map(Math.round)};return{rte:r(".rte"),bars:r(".rte-toolbar"),pop:r(".rte-pop"),modal:r("#productModal .modal"),wide:document.documentElement.scrollWidth,h:Math.round(document.querySelector("#productModal .modal-scroll").getBoundingClientRect().bottom)}});
  const m=await box();
  ok(m.bars[3]-m.bars[1]<=92&&m.bars[2]<=m.rte[2]&&m.wide<=390,`工具列兩排、左右滑，不會把畫面撐寬：${JSON.stringify(m)}`);
  const small=await pg.evaluate(()=>[...document.querySelectorAll(".rte-toolbar button")].filter(b=>{const r=b.getBoundingClientRect();return r.height<38||r.width<30}).map(b=>b.textContent.trim()));
  ok(!small.length,`按鈕夠大好按：${small}`);
  await pg.evaluate(()=>{document.querySelector("#pDesc").scrollIntoView({block:"end"})});
  ok(await pg.evaluate(()=>{const c=document.querySelector("#productModal .modal-close"),r=c.getBoundingClientRect();return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.closest(".modal-close")===c}),"工具列黏在上面時，不會蓋住關閉鈕");
  for(const name of ["photo","sample","link","table","color"]){
    await pg.locator(`.rte-toolbar [data-do="${name}"]`).scrollIntoViewIfNeeded();await pg.tap(`.rte-toolbar [data-do="${name}"]`);
    const at=await box(),font=await pg.evaluate(()=>[...document.querySelectorAll('.rte-pop input[type="text"]')].every(i=>parseFloat(getComputedStyle(i).fontSize)>=16));
    ok(at.pop[0]>=at.modal[0]&&at.pop[2]<=at.modal[2]&&at.pop[3]<=at.h&&font,`小視窗「${name}」整個看得到，欄位字夠大（iPhone 才不會自己放大）：${JSON.stringify(at)}`);
    await pg.tap(`.rte-toolbar [data-do="${name}"]`);
  }
  await pg.tap("#pDesc td");await pg.waitForSelector('.rte-tools [data-do="cells"]');
  ok(await pg.evaluate(()=>{const t=document.querySelector(".rte-tools").getBoundingClientRect();return t.height<=54}),"表格的工具一排，左右滑");
  await pg.tap("#pDesc figure img");
  ok(await pg.evaluate(()=>document.activeElement.id!=="pDesc"&&!!document.querySelector("#pDesc figure[data-picked]")),"點照片：整張選起來，鍵盤不會跳出來擋住");
  await pg.fill("[data-cap]","第一張");await pg.tap("#pDesc figure:nth-of-type(2) img");
  await pg.waitForFunction(()=>document.querySelector("[data-cap]")?.value==="");
  await pg.fill("[data-cap]","第二張");
  same(await pg.evaluate(()=>[...document.querySelectorAll("#pDesc figcaption")].map(c=>c.textContent).join()),"第一張,第二張","寫完一張的說明，直接點下一張接著寫，不會寫錯張");
  await pg.locator('.rte-tools [data-do="drop"]').scrollIntoViewIfNeeded();await pg.tap('.rte-tools [data-do="drop"]');
  ok(await pg.locator("#pDesc figure").count()===1,"按「刪除」拿掉選起來的那張");
  await a.done();
});

/* ── 客人看到的 ───────────────────────────────────────────────── */
const front=phone=>async()=>{
  const ctx=await b.newContext(phone?{viewport:{width:390,height:780},isMobile:true,hasTouch:true}:{viewport:{width:1280,height:900}}),store=await seedStore(),who=phone?"手機":"電腦";
  const [key,p]=[...store].find(([k,v])=>/\/products\/[^/]+$/.test(k)&&v.mainCat==="cat-chair"&&v.status==="active"),other=[...store.values()].find(v=>v.status==="active"&&v.id&&v.id!==p.id&&v.mainCat==="cat-chair");
  const desc=`<p>介紹</p><h3>特色</h3><ul class="rt-check"><li>好整理</li></ul><figure class="rt-pic rt-side"><img src="${CLOUD}v1/a.jpg"><img src="${CLOUD}v1/b.jpg"></figure><table><tbody><tr><th>材質</th><td>${"很長的內容".repeat(12)}</td><td>三</td><td>四</td></tr></tbody></table><a class="rt-video" href="https://youtu.be/dQw4w9WgXcQ"></a><details><summary>問題一</summary><p>答案一</p></details><details open><summary>問題二</summary><p>答案二</p></details><p>看<a href="/p/${other.id}">另一件</a>、<a href="https://example.com/">外面</a></p>`;
  store.set(key,{...p,desc,variants:[{name:"小",width:"40",depth:"40",height:"80"},{name:"大",width:"60",depth:"60",height:"90"}],updatedAt:Date.now()});
  await setup(ctx,{store,blockSiteJson:true});
  let players=0;
  await ctx.route("https://i.ytimg.com/**",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"/>'}));
  await ctx.route("https://www.youtube-nocookie.com/**",r=>{players++;return r.fulfill({contentType:"text/html",body:"<body>影片</body>"})});
  const pg=await ctx.newPage(),errs=[];pg.on("pageerror",e=>errs.push(e.message));pg.setDefaultTimeout(6000);
  await pg.goto(`${ORIGIN}/p/${p.id}`);await pg.waitForSelector(".lb-product-note .rt-video");
  const at=await pg.evaluate(()=>{const n=document.querySelector(".lb-product-note"),w=n.getBoundingClientRect().right,q=s=>document.querySelector(".lb-product-note "+s).getBoundingClientRect(),imgs=[...n.querySelectorAll(".rt-side img")].map(i=>i.getBoundingClientRect());
    return{over:[...n.querySelectorAll("*")].filter(e=>e.getBoundingClientRect().right>w+1&&!e.closest("table")).length,page:document.documentElement.scrollWidth<=innerWidth,side:Math.abs(imgs[0].top-imgs[1].top)<2&&imgs[1].left>imgs[0].right,tick:parseFloat(getComputedStyle(n.querySelector(".rt-check li"),"::before").borderBottomWidth)>0,video:Math.round(q(".rt-video").width/q(".rt-video").height*100)/100,play:q(".rt-video span").height}});
  ok(!at.over&&at.page&&at.side&&at.tick&&at.video===1.78&&at.play>=36,`${who}：照片並排、勾勾、影片 16:9、有播放鈕，沒有東西超出畫面：${JSON.stringify(at)}`);
  ok(!players&&await pg.textContent(".lb-product-note .rt-video span")==="播放影片","影片沒按之前，不會載入 YouTube");
  ok(await pg.evaluate(()=>[...document.querySelectorAll(".lb-product-note details")].map(d=>d.open).join())==="false,true","折疊段落：設定「一打開就展開」的先展開");
  await pg.click(".lb-product-note summary >> nth=0");
  await pg.locator(".lb-var").nth(1).click();
  ok(await pg.evaluate(()=>[...document.querySelectorAll(".lb-product-note details")].map(d=>d.open).join())==="true,true","換規格之後，展開的段落沒有收回去");
  await pg.click(".lb-product-note .rt-video");
  const frame=await pg.waitForSelector(".lb-product-note iframe");
  ok(/youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?autoplay=1/.test(await frame.getAttribute("src"))&&ctx.pages().length===1,"按影片：在商品頁裡直接播，不會跳走");
  ok(await pg.getAttribute('.lb-product-note a[href="https://example.com/"]',"target")==="_blank","外面的連結開新分頁");
  await pg.click(`.lb-product-note a[href="/p/${other.id}"]`);
  await pg.waitForFunction(id=>location.pathname==="/p/"+id,other.id);
  ok(await pg.evaluate(()=>!document.querySelector("#lbInfo iframe")),"連到別件商品：在這裡換過去，影片停掉");
  await pg.goBack();await pg.waitForFunction(id=>location.pathname==="/p/"+id,p.id);
  ok(await pg.locator(".lb-product-note .rt-video").count()===1,"按上一頁回到原本那件");
  ok(!errs.length,`沒有程式錯誤：${errs.join("；")}`);
  await ctx.close();
};
parts.push(front(false),front(true));
await together(parts,3);
await b.close();
ok.done();
