// 商品說明編輯器的每一個編輯動作：樣式、標題、清單、表格、框、照片、刪除、復原、注音、貼上。
// 只開編輯器（admin/rich-text.js 的 createEditor），用真的按鈕和鍵盤操作，看存檔的 HTML 對不對。
// 後台存檔、前台顯示在 rich-text.mjs。
import {launch,setup,ORIGIN,checker,together} from "./lib.mjs";
const ok=checker(),b=await launch();
const PAGE=`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><link rel="stylesheet" href="/admin/manage.css"><body style="padding:12px;max-width:760px"><div class="modal" style="max-height:none;min-height:860px"><div class="rte-editor" id="ed" contenteditable="true" data-placeholder="寫在這裡"></div></div>
<script type="module">
import{createEditor}from"/admin/rich-text.js";
window.waiting=[];window.said=[];
const snippets=[];
window.ed=createEditor(document.getElementById("ed"),{
  toast:t=>said.push(t),upload:file=>new Promise((yes,no)=>waiting.push({name:file.name,yes,no})),photos:()=>[],facts:()=>[["尺寸","寬 60 cm"]],findLinks:()=>[],
  snippets:{list:()=>snippets,save:async l=>(snippets.splice(0,99,...l),true)}});
</script></body></html>`;
const CLOUD="https://res.cloudinary.com/x/image/upload/v1/";

async function open(){
  const ctx=await b.newContext({viewport:{width:900,height:900}});
  await setup(ctx);
  await ctx.route(ORIGIN+"/editor",r=>r.fulfill({contentType:"text/html",body:PAGE}));
  await ctx.route("https://i.ytimg.com/**",r=>r.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"/>'}));
  const pg=await ctx.newPage(),errors=[];
  pg.on("pageerror",e=>errors.push(e.message));
  pg.setDefaultTimeout(4000);
  await pg.goto(ORIGIN+"/editor");
  await pg.waitForFunction(()=>window.ed&&document.querySelector("style")?.textContent.includes(".lb-product-note"));
  return{ctx,pg,errors};
}
// 放進內容，[ ] ＝選起來的範圍，| ＝游標
const put=(pg,marked)=>pg.evaluate(h=>{
  const root=document.getElementById("ed"),box=document.createElement("div"),marks=[];
  ed.set(h.replace(/[\[\]|]/g,""));
  box.innerHTML=h;
  // 文字是一樣的：數記號前面有幾個字、在第幾段文字
  const texts=n=>{const w=document.createTreeWalker(n,NodeFilter.SHOW_TEXT),out=[];while(w.nextNode())out.push(w.currentNode);return out};
  let n=0,starts=[];
  for(const t of texts(box)){starts.push(n);for(const c of t.data){if("[]|".includes(c))marks.push([n,c,n===starts[starts.length-1]]);else n++}}
  root.focus();
  const real=texts(root),spot=([k,c,atHead])=>{
    let m=0;
    for(const t of real){const inside=c==="["||c==="|"&&atHead?k<m+t.length:k<=m+t.length;if(inside&&k>=m)return[t,k-m];m+=t.length}
    const last=real[real.length-1];return last?[last,last.length]:[root.firstElementChild,0];
  };
  const s=getSelection();
  if(!marks.length){const last=root.lastElementChild;last.textContent?(s.selectAllChildren(last),s.collapseToEnd()):s.collapse(last,0);return}
  const from=spot(marks[0]),to=marks[1]?spot(marks[1]):from;
  s.setBaseAndExtent(from[0],from[1],to[0],to[1]);
},marked).then(()=>pg.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>r())))); // 等游標的事件跑完
const html=pg=>pg.evaluate(()=>ed.html()),selected=pg=>pg.evaluate(()=>getSelection().toString()),picked=pg=>pg.evaluate(()=>document.querySelector("#ed [data-picked]")?.localName||"");
// 動作
const key=k=>pg=>pg.keyboard.press(k),type=t=>pg=>pg.keyboard.type(t);
const tap=(act,v="")=>async pg=>{await pg.click(`.rte [data-do="${act}"]${v?`[data-v="${v}"]`:""}`)};
const menu=(name,act,v="")=>async pg=>{await pg.click(`.rte-toolbar [data-do="${name}"]`);await pg.click(`.rte-pop [data-do="${act}"][data-v="${v}"]`)};
const kind=v=>menu("kind","setKind",v),list=v=>menu("list","setList",v),shift=v=>menu("list","shift",v),cells=v=>tap("cells",v),color=v=>menu("color","setColor",v),size=v=>menu("size","setSize",v),tip=v=>menu("tip","setTip",v),align=v=>menu("align","setAlign",v);
const link=v=>async pg=>{await pg.keyboard.press("Control+k");await pg.fill("[data-link]",v);await pg.keyboard.press("Enter")};
const paste=(rich,plain="")=>pg=>pg.evaluate(([h,t])=>{const d=new DataTransfer();if(h)d.setData("text/html",h);if(t)d.setData("text/plain",t);document.getElementById("ed").dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}))},[rich,plain]);
const own=h=>paste(`<!--hs-rte-->${h}`,"x"); // 從這個編輯器複製的
const zhuyin=(draft,word)=>async pg=>{const c=pg.cdp||=await pg.context().newCDPSession(pg);await c.send("Input.imeSetComposition",{text:draft,selectionStart:1,selectionEnd:1});await c.send("Input.insertText",{text:word})};
const point=(sel,opt={})=>pg=>pg.click(`#ed ${sel}`,opt);

const T="<table><tbody><tr><th>材質</th><td>實木</td></tr><tr><th>產地</th><td>台灣</td></tr></tbody></table>",T1=T.replace("實木","實木|");
const IMG=`<figure class="rt-pic"><img src="${CLOUD}a.jpg" alt=""></figure>`,VID='<a class="rt-video" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"></a>';
// [名稱, 一開始, 動作, 存檔的 HTML]
const CASES=[
  // 舊資料照樣進得來
  ["以前的說明：<br> 換行","第一行<br>第二行<br><br>• 重點",[],"<p>第一行<br>第二行<br><br>• 重點</p>"],
  ["CSV 匯入的純文字：換行留著","第一行\n第二行",[],"<p>第一行<br>第二行</p>"],
  ["以前的說明：div 分段","<div>一</div><div>二</div>",[],"<p>一</p><p>二</p>"],
  ["以前的說明：<b>、<font>",'<b>粗</b>一般<font color="red">紅</font>',[],'<p><strong>粗</strong>一般<span style="color:red">紅</span></p>'],
  ["空的說明存成空的","",[],""],
  // 文字樣式
  ["粗體","實木[書桌]很穩",[tap("bold")],"<p>實木<strong>書桌</strong>很穩</p>"],
  ["粗體再按一次拿掉","實木[書桌]很穩",[tap("bold"),tap("bold")],"<p>實木書桌很穩</p>"],
  ["粗體：Ctrl＋B","實木[書桌]",[key("Control+b")],"<p>實木<strong>書桌</strong></p>"],
  ["跨兩段的粗體","<p>第[一段</p><p>第二]段</p>",[tap("bold")],"<p>第<strong>一段</strong></p><p><strong>第二</strong>段</p>"],
  ["粗體中間拿掉一個字","<p>甲<strong>乙[丙]丁</strong>戊</p>",[tap("bold")],"<p>甲<strong>乙</strong>丙<strong>丁</strong>戊</p>"],
  ["沒選字先按粗體，接著打的字是粗的","<p>甲|乙</p>",[tap("bold"),type("粗"),tap("bold"),type("細")],"<p>甲<strong>粗</strong>細乙</p>"],
  ["底線、刪除線","一[二]三",[tap("under"),tap("strike")],"<p>一<u><s>二</s></u>三</p>"],
  ["顏色＋大小","一[二三]四",[color("#a3352a"),size("18px")],'<p>一<span style="color:rgb(163, 53, 42);font-size:18px">二三</span>四</p>'],
  ["拿掉顏色，大小留著","一[二三]四",[color("#a3352a"),size("18px"),color("")],'<p>一<span style="font-size:18px">二三</span>四</p>'],
  ["底色","一[二三]四",[menu("color","setBack","#fbeec2")],'<p>一<span style="background-color:rgb(251, 238, 194)">二三</span>四</p>'],
  ["清除格式",'<h3 style="text-align:center">一<span style="color:rgb(163, 53, 42)"><u>二|</u></span></h3>',[tap("clear")],"<p>一二</p>"],
  ["對齊","<p>一|</p>",[align("center")],'<p style="text-align:center">一</p>'],
  ["對齊：回到靠左",'<p style="text-align:center">一|</p>',[align("left")],"<p>一</p>"],
  // 標題、段落
  ["大標題","<p>前</p><p>重點[特色]</p><p>後</p>",[kind("h3")],"<p>前</p><h3>重點特色</h3><p>後</p>"],
  ["標題變回內文","<h3>重|點</h3>",[kind("p")],"<p>重點</p>"],
  ["小字","<p>重|點</p>",[kind("small")],'<p class="rt-small">重點</p>'],
  ["用換行隔開的舊說明：只有游標那一行變標題","第一行<br>標|題<br>第三行",[kind("h3")],"<p>第一行</p><h3>標題</h3><p>第三行</p>"],
  ["變標題時拿掉粗體（標題本來就粗）","<p>一<strong>二|</strong></p>",[kind("h3")],"<h3>一二</h3>"],
  ["引言留著顏色",'<p>一<span style="color:#a3352a">二|</span></p>',[kind("quote")],'<blockquote>一<span style="color:rgb(163, 53, 42)">二</span></blockquote>'],
  ["點三下選整段：只改那一段","<p>第一段</p><p>第二段</p><p>第三段</p>",[point("p:nth-child(2)",{clickCount:3}),kind("h4")],"<p>第一段</p><h4>第二段</h4><p>第三段</p>"],
  // 清單
  ["選兩行變清單","一<br>[二<br>三]<br>四",[list("ul")],"<p>一</p><ul><li>二</li><li>三</li></ul><p>四</p>"],
  ["換成勾勾","<ul><li>[二</li><li>三]</li></ul>",[list("check")],'<ul class="rt-check"><li>二</li><li>三</li></ul>'],
  ["清單再按一次變回段落","<ul><li>[二</li><li>三]</li></ul>",[list("ul")],"<p>二</p><p>三</p>"],
  ["縮排","<ul><li>一</li><li>二|</li><li>三</li></ul>",[shift("in")],"<ul><li>一<ul><li>二</li></ul></li><li>三</li></ul>"],
  ["縮排：Tab、Shift＋Tab","<ul><li>一</li><li>二|</li></ul>",[key("Tab"),key("Shift+Tab"),key("Tab")],"<ul><li>一<ul><li>二</li></ul></li></ul>"],
  ["往外一層，後面的跟著","<ul><li>一<ul><li>二|</li><li>三</li></ul></li><li>四</li></ul>",[shift("out")],"<ul><li>一</li><li>二<ul><li>三</li></ul></li><li>四</li></ul>"],
  ["最外層再往外＝離開清單","<ul><li>一</li><li>二|</li><li>三</li></ul>",[shift("out")],"<ul><li>一</li></ul><p>二</p><ul><li>三</li></ul>"],
  ["接在清單後面的變成同一個清單","<ul><li>一</li></ul><p>|二</p>",[list("ul")],"<ul><li>一</li><li>二</li></ul>"],
  // 打字、換行、刪除
  ["Enter 分段","你好|",[key("Enter"),type("第二段")],"<p>你好</p><p>第二段</p>"],
  ["Backspace 接回上一段，游標在接的地方","<p>你好</p><p>|第二段</p>",[key("Backspace"),type("X")],"<p>你好X第二段</p>"],
  ["Shift＋Enter 換行","你好|",[key("Shift+Enter"),type("後")],"<p>你好<br>後</p>"],
  ["標題後面按 Enter 回到內文","<h3>標題|</h3>",[key("Enter"),type("內文")],"<h3>標題</h3><p>內文</p>"],
  ["引言後面按 Enter 回到內文","<blockquote>引言|</blockquote>",[key("Enter"),type("內文")],"<blockquote>引言</blockquote><p>內文</p>"],
  ["清單連按兩次 Enter 離開清單","<ul><li>一|</li></ul>",[key("Enter"),type("二"),key("Enter"),key("Enter"),type("外面")],"<ul><li>一</li><li>二</li></ul><p>外面</p>"],
  ["清單最前面按 Backspace：離開清單，再按接到上一項","<ul><li>一</li><li>|二</li></ul>",[key("Backspace"),key("Backspace")],"<ul><li>一二</li></ul>"],
  ["跨兩段刪除","<p>第[一段</p><p>第二]段</p>",[key("Backspace")],"<p>第段</p>"],
  ["選了兩段直接打字","<p>第[一段</p><p>第二]段</p>",[type("新")],"<p>第新段</p>"],
  ["Delete 接下一段","<p>一二|</p><p>三</p>",[key("Delete")],"<p>一二三</p>"],
  // 注音
  ["注音選字","你|好",[zhuyin("ㄅ","爸")],"<p>你爸好</p>"],
  ["先按粗體再用注音打","一|",[tap("bold"),zhuyin("ㄅ","爸")],"<p>一<strong>爸</strong></p>"],
  ["選了兩段再用注音打","<p>第[一段</p><p>第二]段</p>",[zhuyin("ㄅ","爸")],"<p>第爸段</p>"],
  ["空的說明用注音打","",[zhuyin("ㄅ","爸")],"<p>爸</p>"],
  // 復原、重做
  ["復原：先復原標題，再復原打字","甲乙|",[type("丙"),kind("h3"),key("Control+z"),key("Control+z")],"<p>甲乙</p>"],
  ["重做","甲乙|",[type("丙"),kind("h3"),tap("undo"),tap("undo"),tap("redo"),tap("redo")],"<h3>甲乙丙</h3>"],
  ["注音打的字算一步","你|好",[zhuyin("ㄅ","爸"),key("Control+z")],"<p>你好</p>"],
  // 連結
  ["加連結（Ctrl＋K）","看[這張桌子]吧",[link("https://a.com/x")],'<p>看<a href="https://a.com/x" target="_blank" rel="noopener">這張桌子</a>吧</p>'],
  ["沒選字的連結：用網址當文字","看|吧",[link("www.a.com")],'<p>看<a href="https://www.a.com" target="_blank" rel="noopener">a.com</a>吧</p>'],
  ["連結包住粗體：只有一個連結","<p>一[二<strong>三</strong>四]五</p>",[link("https://a.com/")],'<p>一<a href="https://a.com/" target="_blank" rel="noopener">二<strong>三</strong>四</a>五</p>'],
  ["改連結",'看<a href="https://a.com/">這|張</a>',[link("https://b.com/")],'<p>看<a href="https://b.com/" target="_blank" rel="noopener">這張</a></p>'],
  ["拿掉連結",'看<a href="https://a.com/">這|張</a>',[tap("unlink")],"<p>看這張</p>"],
  // 表格
  ["表格：下面加一列",T1,[cells("rowDown"),type("新的")],T.replace("</tr><tr>","</tr><tr><th><br></th><td>新的</td></tr><tr>")],
  ["表格：刪這一列",T1,[cells("delRow")],"<table><tbody><tr><th>產地</th><td>台灣</td></tr></tbody></table>"],
  ["表格：右邊加一欄、最上面當標題",T1,[cells("colRight"),cells("headRow"),type("多")],"<table><tbody><tr><th>材質</th><th>實木</th><th>多</th></tr><tr><th>產地</th><td>台灣</td><td><br></td></tr></tbody></table>"],
  ["表格：刪一欄",T1,[cells("delCol")],"<table><tbody><tr><th>材質</th></tr><tr><th>產地</th></tr></tbody></table>"],
  ["表格：Tab 到下一格，最後一格再按就多一列",T1,[key("Tab"),key("Tab"),key("Tab"),type("保固")],T.replace("</tbody>","<tr><th>保固</th><td><br></td></tr></tbody>")],
  ["表格：格子裡按 Enter 是換行",T1,[key("Enter"),type("第二行")],T.replace("實木","實木<br>第二行")],
  ["表格：後面按兩次 Backspace 才刪掉",`<p>前</p>${T}<p>|後</p>`,[key("Backspace"),key("Backspace")],"<p>前</p><p>後</p>"],
  ["表格：選到一半只清空字，格子留著",`<p>前[面</p>${T.replace("實木","實木]")}`,[key("Delete")],"<p>前</p><table><tbody><tr><th><br></th><td><br></td></tr><tr><th>產地</th><td>台灣</td></tr></tbody></table>"],
  ["表格：插入 3 欄 2 列","",[menu("table","putTable","3,2"),type("寬")],"<table><tbody><tr><th>寬</th><th><br></th><th><br></th></tr><tr><td><br></td><td><br></td><td><br></td></tr></tbody></table>"],
  ["表格在最上面：第一格最前面按 Enter，上面多一行",T.replace("材質","|材質"),[key("Enter"),type("前言")],"<p>前言</p>"+T],
  // 提醒框、折疊段落
  ["選兩段放進提醒框","<p>一</p><p>注[意</p><p>第二]段</p><p>四</p>",[tip("rt-tip")],'<p>一</p><div class="rt-tip"><p>注意</p><p>第二段</p></div><p>四</p>'],
  ["提醒框：換顏色、往上移",'<p>一</p><div class="rt-tip"><p>注意|</p></div>',[tap("tipColor","rt-tip rt-warn"),tap("up")],'<div class="rt-tip rt-warn"><p>注意</p></div><p>一</p>'],
  ["提醒框：最後空行再按 Enter 離開",'<div class="rt-tip"><p>注意|</p></div>',[key("Enter"),type("第二行"),key("Enter"),key("Enter"),type("外面")],'<div class="rt-tip"><p>注意</p><p>第二行</p></div><p>外面</p>'],
  ["提醒框：拿掉框，字留著",'<div class="rt-tip"><p>注意|</p></div>',[tap("unframe")],"<p>注意</p>"],
  ["折疊段落：第一段當標題","<p>[問題</p><p>答案]</p><p>後</p>",[tap("fold")],'<details class="rt-fold"><summary>問題</summary><p>答案</p></details><p>後</p>'],
  ["折疊段落：標題按 Enter 寫內容","<p>怎麼保養？|</p>",[tap("fold"),key("Enter"),type("擦一擦")],'<details class="rt-fold"><summary>怎麼保養？</summary><p>擦一擦</p></details>'],
  ["折疊段落：再加一個、一打開就展開",'<details class="rt-fold"><summary>一|</summary><p>甲</p></details>',[tap("foldOpen"),tap("foldMore"),type("二"),key("Enter"),type("乙")],'<details class="rt-fold" open><summary>一</summary><p>甲</p></details><details class="rt-fold"><summary>二</summary><p>乙</p></details>'],
  // 整塊的東西：照片、影片、分隔線
  ["分隔線放在字中間","<p>前|後</p>",[tap("line"),type("X")],"<p>前</p><hr><p>X後</p>"],
  ["照片：點一下、按 Delete 刪掉",`<p>前</p>${IMG}<p>後</p>`,[point("figure img"),key("Delete")],"<p>前</p><p>後</p>"],
  ["照片：後面按 Backspace 先選起來，不會直接刪掉",`<p>前</p>${IMG}<p>|後</p>`,[key("Backspace")],`<p>前</p>${IMG}<p>後</p>`],
  ["照片：選起來按 Enter，後面多一段",`${IMG}<p>後</p>`,[point("figure img"),key("Enter"),type("新")],`${IMG}<p>新</p><p>後</p>`],
  ["照片在最上面：上面加字",`${IMG}<p>後</p>`,[point("figure img"),tap("lineUp"),type("前言")],`<p>前言</p>${IMG}<p>後</p>`],
  ["照片：大小、靠左、說明（說明也當替代文字）",`${IMG}<p>後</p>`,[point("figure img"),tap("figSize","rt-s"),tap("figAt","rt-left"),async pg=>{await pg.fill("[data-cap]","實拍");await pg.keyboard.press("Enter")}],`<figure class="rt-pic rt-s rt-left"><img src="${CLOUD}a.jpg" alt="實拍"><figcaption>實拍</figcaption></figure><p>後</p>`],
  ["照片：改成滿版時，靠左也一起拿掉",`<figure class="rt-pic rt-s rt-left"><img src="${CLOUD}a.jpg"></figure>`,[point("figure img"),pg=>pg.click('.rte-tools [data-do="figSize"]:not([data-v])')],IMG],
  ["照片：兩張並排、再拆開",`${IMG}${IMG.replace("a.jpg","b.jpg")}`,[point("figure img"),tap("join")],`<figure class="rt-pic rt-side"><img src="${CLOUD}a.jpg" alt=""><img src="${CLOUD}b.jpg" alt=""></figure>`],
  ["照片：拆開",`<figure class="rt-pic rt-side"><img src="${CLOUD}a.jpg"><img src="${CLOUD}b.jpg"></figure>`,[point("figure img"),tap("split")],`${IMG}${IMG.replace("a.jpg","b.jpg")}`],
  ["影片：貼網址","<p>前|</p>",[async pg=>{await pg.click('[data-do="video"]');await pg.fill("[data-video]","https://youtu.be/dQw4w9WgXcQ?si=abc");await pg.keyboard.press("Enter")},type("後")],`<p>前</p>${VID}<p>後</p>`],
  ["影片：直的（Shorts）","",[paste("","https://www.youtube.com/shorts/dQw4w9WgXcQ")],VID.replace("rt-video","rt-video rt-tall").replace("watch?v=","shorts/")],
  // 全選
  ["全選刪光，再打字是一般內文","<h3>標</h3><p>一</p>",[key("Control+a"),key("Backspace"),type("重寫")],"<p>重寫</p>"],
  ["全選刪光：最前面是照片",`${IMG}<p>字</p>`,[key("Control+a"),key("Backspace")],""],
  ["全選刪光：只有影片",VID,[key("Control+a"),key("Delete")],""],
  ["全選刪光：最前面是表格",`${T}<p>字</p>`,[key("Control+a"),key("Backspace")],""],
  ["全選刪光再復原",`<h3>標</h3>${T}<p>尾</p>`,[key("Control+a"),key("Backspace"),key("Control+z")],`<h3>標</h3>${T}<p>尾</p>`],
  ["全選直接打字",`${IMG}<p>字</p>`,[key("Control+a"),type("新的")],"<p>新的</p>"],
  ["全選變粗體：照片不受影響",`${IMG}<p>字</p>`,[key("Control+a"),tap("bold")],`${IMG}<p><strong>字</strong></p>`],
  // 複製、貼上（從這個編輯器複製的）
  ["貼一段：接在游標後面","<p>前|後</p>",[own("<p>中<strong>粗</strong></p>"),type("X")],"<p>前中<strong>粗X</strong>後</p>"],
  ["貼好幾段：放在中間","<p>前|後</p>",[own("<h3>標</h3><p>一</p><ul><li>a</li><li>b</li></ul>")],"<p>前</p><h3>標</h3><p>一</p><ul><li>a</li><li>b</li></ul><p>後</p>"],
  ["貼兩段：頭尾接起來","<p>前|後</p>",[own("<p>一</p><p>二</p>"),type("X")],"<p>前一</p><p>二X後</p>"],
  ["清單貼進清單","<ul><li>甲|</li></ul>",[own("<ul><li>a</li><li>b</li></ul>")],"<ul><li>甲</li><li>a</li><li>b</li></ul>"],
  ["貼進表格的格子：變成換行",T1,[own("<p>一</p><p>二</p>")],T.replace("實木","實木一<br>二")],
  ["貼進空的說明","",[own('<h3>標題</h3><p><span style="color:rgb(163, 53, 42)">紅</span></p>')],'<h3>標題</h3><p><span style="color:rgb(163, 53, 42)">紅</span></p>'],
  ["選起來再貼＝換掉","<p>全部[都換]</p>",[own("<p>新的</p>")],"<p>全部新的</p>"],
  ["複製有顏色的字，貼到下一行",'<p><span style="color:rgb(163, 53, 42)">紅|</span></p>',[key("Enter"),own('<p><span style="color:rgb(163, 53, 42)">紅</span></p>')],'<p><span style="color:rgb(163, 53, 42)">紅</span></p><p><span style="color:rgb(163, 53, 42)">紅</span></p>'],
];
const parts=Array.from({length:3},(_,i)=>async()=>{
  const {ctx,pg,errors}=await open();
  for(const [name,start,acts,want] of CASES.filter((_,k)=>k%3===i)){
    try{
      await put(pg,start);
      for(const act of acts)await act(pg);
      const got=await html(pg);
      ok(got===want,got===want?name:`${name}\n      得到 ${got}\n      應該 ${want}`);
    }catch(e){ok(false,`${name}：${String(e.message).split("\n")[0]}`)}
  }
  ok(!errors.length,`沒有程式錯誤：${errors.join("；")}`);
  await ctx.close();
});

// 照片上傳：先出現、可以繼續寫，傳好才換成網址；沒傳成功就拿掉；換一件商品後才傳好的不會跑進來
parts.push(async()=>{
  const {ctx,pg}=await open(),files=n=>Array.from({length:n},(_,i)=>({name:`${i+1}.png`,mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==","base64")}));
  const choose=async n=>{await pg.click('.rte-toolbar [data-do="photo"]');await pg.setInputFiles('.rte-pop input[type="file"]',files(n))};
  const done=(i,url)=>pg.evaluate(([i,u])=>{u?waiting[i].yes(u):waiting[i].no(new Error("斷線"));return new Promise(r=>setTimeout(r,60))},[i,url]);
  const waiting=()=>pg.evaluate(()=>window.waiting.length);
  await put(pg,"<p>甲|</p>");
  await choose(3);
  await pg.waitForFunction(()=>window.waiting.length===2);
  ok(await pg.locator("#ed img[data-up]").count()===3&&await pg.evaluate(()=>ed.uploading),"選了三張：三張都先出現在編輯框裡，還在傳");
  ok(await html(pg)==="<p>甲</p>","還沒傳好的照片不會被存進去");
  await pg.keyboard.type("乙");
  ok(await html(pg)==="<p>甲</p><p>乙</p>","照片在傳的時候可以繼續寫");
  ok(/還有 3 張/.test(await pg.textContent(".rte-foot")),"編輯框下面寫還有幾張在傳");
  await done(0,CLOUD+"a.jpg");
  ok(await waiting()===3,"一次傳兩張，傳完一張才接下一張");
  await done(1,"");
  ok((await pg.evaluate(()=>said)).some(t=>/沒有傳成功/.test(t)),"沒傳成功會說");
  await done(2,CLOUD+"c.jpg");
  const pic=n=>`<figure class="rt-pic"><img src="${CLOUD}${n}.jpg" width="1" height="1" alt=""></figure>`;
  ok(await html(pg)===`<p>甲</p>${pic("a")}${pic("c")}<p>乙</p>`,`傳好的照片照順序，沒傳成功的拿掉：${await html(pg)}`);
  ok(!await pg.evaluate(()=>ed.uploading),"都傳完了");
  await pg.focus("#ed");await pg.keyboard.press("Control+z");
  ok(await html(pg)===`<p>甲</p>${pic("a")}${pic("c")}`,"復原之後，照片還是傳好的那張");
  // 換一張：沒傳成功就換回原本的
  await pg.click("#ed figure img");await pg.setInputFiles('.rte-tools input[type="file"]',files(1));await pg.waitForFunction(()=>window.waiting.length===4);
  await done(3,"");
  ok(await html(pg)===`<p>甲</p>${pic("a")}${pic("c")}`,"換一張沒傳成功：原本的照片還在");
  // 換一件商品
  await put(pg,"<p>第一件|</p>");await choose(1);await pg.waitForFunction(()=>window.waiting.length===5);
  await pg.evaluate(()=>ed.set("<p>第二件</p>"));
  ok(!await pg.evaluate(()=>ed.uploading),"換一件商品：上一件還在傳的不算");
  await done(4,CLOUD+"z.jpg");
  ok(await html(pg)==="<p>第二件</p>","上一件的照片不會跑進下一件");
  // 只有照片能放
  await pg.click('.rte-toolbar [data-do="photo"]');await pg.setInputFiles('.rte-pop input[type="file"]',[{name:"報價.pdf",mimeType:"application/pdf",buffer:Buffer.from("x")}]);
  ok((await pg.evaluate(()=>said)).some(t=>/不是照片/.test(t)),"選到不是照片的檔案會說");
  await ctx.close();
});

// 工具列、小視窗
parts.push(async()=>{
  const {ctx,pg}=await open();
  const on=act=>pg.getAttribute(`.rte-toolbar [data-do="${act}"]`,"aria-pressed").then(v=>v==="true"),frame=()=>pg.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await put(pg,'<h3>標題</h3><p>一<strong>粗|</strong></p>');await frame();
  ok(await on("bold")&&(await pg.textContent('[data-do="kind"]')).trim()==="內文","工具列跟著游標：粗體亮起來、寫著內文");
  await put(pg,"<h3>標|題</h3>");await frame();
  ok((await pg.textContent('[data-do="kind"]')).trim()==="大標題","游標在標題：寫著大標題");
  ok(await pg.isHidden(".rte-tools"),"沒選到照片、表格時，不多一排工具");
  await put(pg,T1);await frame();
  ok(await pg.isVisible('.rte-tools [data-do="cells"]'),"游標在表格：多一排表格的工具");
  // 編輯框還沒點過就按工具列
  await pg.evaluate(()=>{getSelection().removeAllRanges();document.activeElement.blur();ed.set("")});await tap("bold")(pg);await pg.keyboard.type("粗的");
  ok(await html(pg)==="<p><strong>粗的</strong></p>",`編輯框還沒點過就按粗體：接著打的字是粗的，前面沒有多一行：${await html(pg)}`);
  // 選起來的字，按完工具列還選著
  await put(pg,"實木[書桌]很穩");await tap("bold")(pg);
  ok(await selected(pg)==="書桌","按粗體之後，字還是選著的");
  // Esc：先關小視窗，再取消選取
  await pg.click('.rte-toolbar [data-do="kind"]');await pg.keyboard.press("Escape");
  ok(await pg.isHidden(".rte-pop"),"Esc 關掉小視窗");
  await pg.click('.rte-toolbar [data-do="kind"]');await pg.mouse.click(5,5);
  ok(await pg.isHidden(".rte-pop"),"點旁邊也會關");
  await put(pg,`<p>一</p>${IMG}<p>二</p>`);await pg.click("#ed figure img");
  ok(await picked(pg)==="figure","點照片：整張選起來");
  await pg.keyboard.press("ArrowUp");await pg.keyboard.type("X");
  ok(await html(pg)===`<p>一X</p>${IMG}<p>二</p>`,"選著照片按上：游標到上一段");
  await pg.click("#ed figure img");await pg.keyboard.press("Escape");await pg.keyboard.type("Y");
  ok(await html(pg)===`<p>一X</p>${IMG}<p>Y二</p>`,"選著照片按 Esc：游標到照片後面");
  // 影片網址打錯
  await pg.click('[data-do="video"]');await pg.fill("[data-video]","https://vimeo.com/1");await pg.keyboard.press("Enter");
  ok(/不是 YouTube/.test(await pg.textContent(".rte-pop")),"不是 YouTube 的網址：說清楚，不會放進去");
  await pg.keyboard.press("Escape");
  // 範本：〔…〕一個一個填
  await put(pg,"");await pg.click('[data-do="sample"]');await pg.click('.rte-pop [data-do="putSample"][data-v="0"]');
  ok(/^〔用一兩句話/.test(await selected(pg)),"放進範本：第一個要填的先選起來");
  await pg.keyboard.type("小桌子");await pg.keyboard.press("Tab");
  ok(await selected(pg)==="〔重點〕","按 Tab 跳到下一個要填的");
  ok(/<p>小桌子<\/p><h3>特色<\/h3>/.test(await html(pg))&&/<th>尺寸<\/th><td>寬 60 cm<\/td>/.test(await html(pg)),"直接打字就換掉；規格表先填好已經有的尺寸");
  ok(await pg.evaluate(()=>ed.showBlank()),"還有沒填的〔…〕，存檔時問得到");
  // 常用段落：存、放、刪
  await put(pg,"<p>送到家，[免費安裝]</p>");await pg.click('[data-do="sample"]');
  ok(/選起來的/.test(await pg.textContent('[data-do="keepMine"]')),"有選字：存選起來的那段");
  await pg.fill("[data-snippet]","安裝");await pg.keyboard.press("Enter");
  await put(pg,"");await pg.click('[data-do="sample"]');await pg.click('.rte-pop [data-do="putMine"]');
  ok(await html(pg)==="<p>免費安裝</p>","常用段落按一下就放進去");
  pg.once("dialog",d=>d.accept());await pg.click('[data-do="sample"]');await pg.click('.rte-pop [data-do="dropMine"]');
  ok(await pg.locator('.rte-pop [data-do="putMine"]').count()===0,"常用段落可以刪");
  await pg.keyboard.press("Escape");
  // HTML
  await put(pg,"<p>一</p>");await pg.click('[data-do="source"]');
  await pg.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))); // 哪些按鈕能按，下一個畫面才換
  ok(await pg.inputValue(".rte-source")==="<p>一</p>"&&await pg.isDisabled('.rte-toolbar [data-do="bold"]'),"看原始碼時，其他按鈕先不能按");
  await pg.fill(".rte-source",'<h2>標</h2><p onclick="x()">二</p><script>alert(1)</script><form>字</form>');
  await pg.click('[data-do="source"]');
  ok(await html(pg)==="<h3>標</h3><p>二</p><p>字</p>","改原始碼：網站不能放的拿掉，字留著");
  ok((await pg.evaluate(()=>said)).some(t=>/script/.test(t)&&/form/.test(t)&&!/h2/.test(t)),"說清楚拿掉了哪些標籤");
  await pg.keyboard.press("Control+z");
  ok(await html(pg)==="<p>一</p>","改原始碼也可以復原");
  // 放大
  await pg.click(".rte-big-btn");
  const full=await pg.evaluate(()=>{const r=document.querySelector(".rte").getBoundingClientRect();return r.top===0&&r.height===innerHeight});
  await pg.click('[data-do="width"][data-v="phone"]');
  const w=await pg.evaluate(()=>{const e=document.getElementById("ed"),s=getComputedStyle(e);return e.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight)});
  ok(full&&w===358,`放大：整個畫面，手機寬是 358（量到 ${w}）`);
  await pg.keyboard.press("Escape");
  ok(!await pg.evaluate(()=>document.querySelector(".rte").classList.contains("is-big")),"Esc 離開放大");
  // 編輯框的樣子跟客人看到的一樣（讀 site.css）
  await put(pg,'<h4>小標</h4><ul class="rt-check"><li>一</li></ul><div class="rt-tip"><p>二</p></div>');
  const look=await pg.evaluate(()=>{const s=q=>getComputedStyle(document.querySelector(q));return[s("#ed h4").color,s("#ed .rt-tip").backgroundColor,getComputedStyle(document.querySelector("#ed li"),"::before").borderBottomWidth]});
  ok(look[0]!=="rgb(34, 29, 24)"&&look[1]!=="rgba(0, 0, 0, 0)"&&parseFloat(look[2])>0,`小標、提醒框、勾勾有前台的樣子：${look}`);
  await ctx.close();
});
await together(parts,4);
await b.close();
ok.done();
