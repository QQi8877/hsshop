/* ── 商品顯示規則（前台、後台、自動產生商品頁共用）──────────────────
   前台 index.html、後台 manage.html，還有每小時自動產生「每件商品一個網址」靜態頁的
   _tools/build-pages.mjs 都 import 這個檔案：價格、尺寸、商品說明的過濾、商品頁右側
   那一欄的內容，三邊用同一份規則，畫出來才會一模一樣。
   這個檔案不能用到 document／window／localStorage（Node 也要能直接執行），需要的資料
   （分類、標籤、聯繫資訊…）一律從參數傳進來。
   ⚠ 改了這個檔案，記得把 index.html、manage.html 裡 import 網址的 ?v= 數字加一，
   不然瀏覽器可能還在用快取裡的舊版。 */
import{dimFigureSvg,figureDimsOf,resolveDimFigureKey,autoDimFigureKey,parseDim,findSeatSpecIndex,sizeCompareSvg,sizeLineupSvg}from"./dim-figures.js?v=6";

export const SITE_ORIGIN="https://hsintong.cc";
export const SITE_NAME="信通家俱行";

export function escapeHTML(str=""){
  return String(str).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[ch]));
}

/* ── 網站文字（後台「網站文字」可以改的字）──────────────────────────────────
   每一項：key＝存在網站設定 pageText 裡的名字、group＝後台分組、label＝後台看到的名稱、def＝預設文字、
   long＝後台用多行的輸入框、hint＝後台輸入框下面的小提示、year＝裡面的年份自動換成今年。後台沒填（空白）就用預設文字。
   用法：HTML 上整段文字是固定的，元素加 data-page-field="key"（前台 site.js、每小時產生頁面時都會換成後台的字；
   改程式時 HTML 裡寫 def 的字，每小時更新會把根目錄 index.html 換成老闆的字，_tools/tests/site-texts.mjs 兩種都接受）；
   程式畫出來的字用 textOf()／textHtml() 取。換行、**粗體** 在兩種地方都有效。
   新增一項：這裡加一筆、HTML 或程式改用它，後台表單會自動多一格。分類介紹不在這裡，在「分類管理」每個分類裡。 */
export const TEXT_FIELDS=[
  {key:"heroTag",group:"首頁大圖",label:"英文小標",def:"HSIN TONG FURNITURE"},
  {key:"heroTitle",group:"首頁大圖",label:"大標題",def:"信通家俱行"},
  {key:"heroSub",group:"首頁大圖",label:"副標",def:"讓家，更有溫度"},
  {key:"heroDesc",group:"首頁大圖",label:"說明文字",def:"用心挑選每一件家具，陪伴您每一個家的日常。溫潤、可靠、實用、美學、安心。",long:true},
  {key:"heroCta",group:"首頁大圖",label:"按鈕",def:"探索商品"},
  {key:"navHome",group:"導覽列（最上面）",label:"首頁",def:"首頁"},
  {key:"navProducts",group:"導覽列（最上面）",label:"商品",def:"商品"},
  {key:"navBuy",group:"導覽列（最上面）",label:"購買須知",def:"購買須知"},
  {key:"navContact",group:"導覽列（最上面）",label:"聯繫",def:"聯繫"},
  {key:"navFav",group:"導覽列（最上面）",label:"收藏按鈕",def:"收藏"},
  {key:"picksTitle",group:"首頁",label:"本月選品標題",def:"本月選品"},
  {key:"emptyCategory",group:"商品列表",label:"分類裡沒有商品時",def:"此分類尚無商品"},
  {key:"introMore",group:"商品列表",label:"分類介紹「展開」",def:"更多"},
  {key:"introLess",group:"商品列表",label:"分類介紹「收起」",def:"收起"},
  {key:"recentTitle",group:"商品列表",label:"「最近看過」標題",def:"最近看過"},
  {key:"filterBtn",group:"商品列表",label:"「篩選」按鈕和標題",def:"篩選"},
  {key:"filterTags",group:"商品列表",label:"篩選：特色那一組",def:"特色（符合任一個）"},
  {key:"filterSort",group:"商品列表",label:"篩選：排序那一組",def:"排序"},
  {key:"sortDefault",group:"商品列表",label:"排序：預設",def:"店長推薦順序"},
  {key:"sortArrived",group:"商品列表",label:"排序：新到的商品",def:"新到的商品",hint:"照商品新增的日期，最新的在最前面"},
  {key:"sortNew",group:"商品列表",label:"排序：最近更新",def:"最近更新",hint:"改過價格、照片、說明的都算"},
  {key:"sortSmall",group:"商品列表",label:"排序：由小到大",def:"由小到大"},
  {key:"filterClear",group:"商品列表",label:"篩選：清除按鈕",def:"清除"},
  {key:"filterApply",group:"商品列表",label:"篩選：看結果按鈕（手機）",def:"看 {n} 件商品",hint:"{n} 會換成符合的件數"},
  {key:"filterEmpty",group:"商品列表",label:"篩選後沒有商品時",def:"沒有符合的商品，換個條件試試看"},
  {key:"sizeMore",group:"商品列表",label:"有好幾種規格的商品：卡片尺寸後面",def:"等 {n} 種",hint:"{n} 會換成規格的數量"},
  {key:"priceFrom",group:"商品列表",label:"規格價格不一樣時：卡片價格後面",def:"起"},
  {key:"favBar",group:"商品列表",label:"手機底部長條：有收藏時",def:"已收藏 {n} 件・一次問老闆",hint:"{n} 會換成收藏的件數"},
  {key:"photoNone",group:"商品列表",label:"商品還沒有照片時",def:"尚無圖片"},
  {key:"photoBroken",group:"商品列表",label:"照片載入不了時",def:"圖片暫時無法顯示"},
  {key:"loadFailed",group:"商品列表",label:"商品資料載入不了時",def:"商品資料暫時載入不了，請稍後重新整理頁面，或直接打電話詢問。",long:true},
  {key:"searchHint",group:"搜尋",label:"搜尋框裡的提示",def:"搜尋商品名稱、說明或分類…"},
  {key:"searchHintShort",group:"搜尋",label:"搜尋框裡的提示（手機、小螢幕）",def:"搜尋商品"},
  {key:"searchTitle",group:"搜尋",label:"搜尋時的列表標題",def:"搜尋「{q}」",hint:"{q} 會換成客人打的字"},
  {key:"searchCount",group:"搜尋",label:"標題旁邊的件數",def:"找到 {n} 件",hint:"{n} 會換成件數"},
  {key:"searchNear",group:"搜尋",label:"找不到、改列接近的商品時",def:"找不到「{q}」，下面是比較接近的商品。"},
  {key:"searchNone",group:"搜尋",label:"完全找不到時",def:"找不到符合「{q}」的商品，換個說法試試看。"},
  {key:"searchCat",group:"搜尋",label:"打字時的建議：分類後面的小字",def:"整個分類，{n} 件"},
  {key:"searchAll",group:"搜尋",label:"打字時的建議：最下面一行",def:"看全部 {n} 件"},
  {key:"lbBack",group:"商品頁",label:"最上面的返回按鈕",def:"回商品列表"},
  {key:"specOptTitle",group:"商品頁",label:"「規格」標題",def:"規格"},
  {key:"colorOptTitle",group:"商品頁",label:"「顏色」標題",def:"顏色"},
  {key:"specTitle",group:"商品頁",label:"「尺寸」標題",def:"尺寸"},
  {key:"sizeAxes",group:"商品頁",label:"「尺寸」標題後面的小字",def:"（寬 × 深 × 高）"},
  {key:"sizeAskTitle",group:"商品頁",label:"沒填尺寸時的標題",def:"尺寸請洽詢"},
  {key:"customNote",group:"商品頁",label:"可客製商品的說明",def:"這款可以依你家的空間訂做尺寸，收藏後在收藏清單的備註寫上需要的寬、深、高，再一起問老闆。",long:true},
  {key:"descTitle",group:"商品頁",label:"「商品說明」標題",def:"商品說明"},
  {key:"videoPlay",group:"商品頁",label:"商品說明裡的影片：播放按鈕",def:"播放影片"},
  {key:"askBtn",group:"商品頁",label:"收藏按鈕（深咖啡色框）",def:"收藏這件，選好一起問"},
  {key:"askBtnDone",group:"商品頁",label:"收藏按鈕（已收藏時）",def:"已收藏・看收藏清單（共 {n} 件）→",hint:"{n} 會換成收藏的件數"},
  {key:"similarTitle",group:"商品頁",label:"「同類商品」標題",def:"同類商品"},
  {key:"sizeCompare",group:"商品頁",label:"照片後面那張「尺寸對照」的名稱",def:"尺寸對照"},
  {key:"cmpDoor",group:"商品頁",label:"尺寸對照圖：房門",def:"房門"},
  {key:"cmpPerson",group:"商品頁",label:"尺寸對照圖：大人",def:"大人"},
  {key:"cmpThis",group:"商品頁",label:"尺寸對照圖：這件商品",def:"這件"},
  {key:"svcShipK",group:"商品頁",label:"收藏按鈕下面三行：第一行標題",def:"送貨"},
  {key:"svcShip",group:"商品頁",label:"收藏按鈕下面三行：第一行內容",def:"大型家具台北市大多免運，費用照品項和地址報價",hint:"填「-」就不顯示這一行"},
  {key:"svcSetupK",group:"商品頁",label:"收藏按鈕下面三行：第二行標題",def:"安裝"},
  {key:"svcSetup",group:"商品頁",label:"收藏按鈕下面三行：第二行內容",def:"大部分免組裝，也免安裝費",hint:"填「-」就不顯示這一行"},
  {key:"svcSeeK",group:"商品頁",label:"收藏按鈕下面三行：第三行標題",def:"看實品"},
  {key:"svcSee",group:"商品頁",label:"收藏按鈕下面三行：第三行內容",def:"部分商品店裡看得到",hint:"後面會自動接上店址和營業狀態；填「-」就不顯示這一行"},
  {key:"svcMap",group:"商品頁",label:"第三行後面的地圖連結",def:"地圖"},
  {key:"shareBtn",group:"商品頁",label:"商品名稱旁邊的分享圖示（滑鼠停著時的說明）",def:"分享"},
  {key:"shareCopied",group:"商品頁",label:"分享時連結複製好的提示",def:"連結已複製，可以貼給家人看"},
  {key:"productGone",group:"商品頁",label:"打開的商品已經下架時的提示",def:"這件商品已下架或不存在了"},
  {key:"dockAsk",group:"商品頁",label:"手機底部收藏列的按鈕",def:"收藏這件"},
  {key:"dockAskDone",group:"商品頁",label:"手機底部收藏列的按鈕（已收藏時）",def:"已收藏・看清單"},
  {key:"favPop",group:"按愛心之後的提示（畫面上方很快跳一下）",label:"收藏時",def:"已收藏"},
  {key:"favPopOff",group:"按愛心之後的提示（畫面上方很快跳一下）",label:"取消收藏時",def:"已取消收藏"},
  {key:"favTitle",group:"收藏清單",label:"標題",def:"收藏清單"},
  {key:"favEmpty",group:"收藏清單",label:"還沒收藏時的說明",def:"還沒有收藏。\n逛商品時按 ♡ 把想問的都收進來，\n選好後在這裡一次用 LINE 傳給老闆。",long:true,hint:"換行會照樣換行"},
  {key:"favSub",group:"收藏清單",label:"標題下面的小字",def:"{n} 項・共 {q} 件・這台裝置保留 4 小時",hint:"{n} 是幾項商品、{q} 是總共幾件"},
  {key:"favTotal",group:"收藏清單",label:"合計",def:"合計"},
  {key:"favTotalPart",group:"收藏清單",label:"合計後面：有些商品沒標價時",def:"{a} 件有標價，另外 {b} 件由老闆報價",hint:"{a} 是有標價的件數、{b} 是沒標價的件數"},
  {key:"favNoteHint",group:"收藏清單",label:"備註欄的提示",def:"＋ 備註（例如：想問能不能換顏色）"},
  {key:"favSizeTitle",group:"收藏清單",label:"把收藏的商品排在一起比大小：標題",def:"一起比大小"},
  {key:"favSend",group:"收藏清單",label:"送出按鈕",def:"整份用 LINE 詢價"},
  {key:"favMsgHead",group:"收藏清單",label:"傳給老闆的訊息第一行",def:"想詢問這幾件，麻煩幫我報價和運送時間：",long:true},
  {key:"favSent",group:"收藏清單",label:"按送出之後的標題",def:"已帶入 LINE，等你按送出"},
  {key:"favBackToList",group:"收藏清單",label:"按送出之後的返回鈕",def:"← 回到收藏清單"},
  {key:"favCopy",group:"收藏清單",label:"複製連結按鈕",def:"複製清單連結"},
  {key:"favLinkFailed",group:"收藏清單",label:"送出後清單連結沒存好時的提示",def:"清單連結沒存好，但訊息裡的商品名稱老闆一樣看得到；下面是改用完整連結的訊息，需要可以複製。",long:true},
  {key:"favCopyFailed",group:"收藏清單",label:"複製的清單連結沒存好時的提示",def:"清單連結沒存好，請再按一次「複製清單連結」。"},
  {key:"favCopied",group:"收藏清單",label:"連結複製好的提示",def:"清單連結已複製"},
  {key:"favCopyManual",group:"收藏清單",label:"手機不給複製時的提示",def:"複製失敗，請手動複製連結"},
  {key:"favNone",group:"收藏清單",label:"清單是空的還按送出時的提示",def:"收藏清單是空的"},
  {key:"favNoLine",group:"收藏清單",label:"店家還沒設定 LINE 時的提示",def:"店家尚未設定 LINE"},
  {key:"sharedTitle",group:"收藏清單",label:"老闆打開清單連結時的標題",def:"顧客的收藏清單"},
  {key:"sharedExpired",group:"收藏清單",label:"清單連結失效時",def:"這個連結已經失效了（超過 30 天，或連結有誤）。"},
  {key:"sharedMissing",group:"收藏清單",label:"清單裡的商品都不在了",def:"找不到這些商品，可能已下架。"},
  {key:"buyTitle",group:"購買須知",label:"標題",def:"購買須知"},
  {key:"contactTitle",group:"聯繫我們",label:"標題",def:"聯繫我們"},
  {key:"contactSub",group:"聯繫我們",label:"英文小標",def:"CONTACT US"},
  {key:"contactLead",group:"聯繫我們",label:"標題下面那句",def:"歡迎來門市看實品，或用下面的方式聯絡我們。",long:true},
  {key:"footerBrand",group:"頁尾",label:"第一行",def:"HSIN TONG FURNITURE｜信通家俱行｜讓家更有溫度"},
  {key:"footerCopy",group:"頁尾",label:"版權那行",def:"© 2026 信通家俱行",year:true,hint:"年份每年會自動換成今年，不用改"},
  {key:"statusOpen",group:"營業狀態（首頁大圖、聯繫我們；照「營業時間」自動算）",label:"營業中",def:"營業中・今天開到 {time}",hint:"{time} 會換成打烊時間"},
  {key:"statusLater",group:"營業狀態（首頁大圖、聯繫我們；照「營業時間」自動算）",label:"今天還沒開門",def:"今天 {time} 開門",hint:"{time} 會換成開門時間"},
  {key:"statusClosed",group:"營業狀態（首頁大圖、聯繫我們；照「營業時間」自動算）",label:"已經打烊",def:"已打烊・明天 {time} 開門",hint:"{time} 會換成開門時間"},
];
const TEXT_DEFAULTS=Object.fromEntries(TEXT_FIELDS.map(f=>[f.key,f.def]));
// 「© 2026」的年份換成今年（台北時間），老闆自己改過的字也一樣；2026 以前的（例如「© 1990–2026」的 1990）是創立年份，不動
const YEAR_KEYS=new Set(TEXT_FIELDS.filter(f=>f.year).map(f=>f.key));
function withThisYear(text,now){
  const year=new Date(now.getTime()+8*3600e3).getUTCFullYear();
  return text.replace(/(^|\D)(20\d\d)(?!\d)/g,(m,before,y)=>y>=2026&&y<year?before+year:m);
}
// 店家沒設定 LINE 時（收藏清單送不出去），這幾句的預設改成請客人直接聯絡（店家自己改過就照店家的）
const TEXT_DEFAULTS_NO_LINE={
  customNote:"這款可以依你家的空間訂做尺寸，歡迎告訴我們需要的寬、深、高。",
};
// 取一段字（純文字）：後台有填就用後台的，沒填用預設；vars 會把 {n} 這類換成值
export function textOf(pageText,key,{noLine=false,vars={},now=new Date()}={}){
  const own=pageText?.[key];
  let t=typeof own==="string"&&own.trim()?own:(noLine&&TEXT_DEFAULTS_NO_LINE[key])||TEXT_DEFAULTS[key]||"";
  for(const [k,v] of Object.entries(vars))t=t.split(`{${k}}`).join(String(v));
  return YEAR_KEYS.has(key)?withThisYear(t,now):t;
}
// 取一段字、直接放進畫面的 HTML：換行變 <br>、**字** 變粗體，其他照字面顯示（不能塞 HTML）
export function textHtml(pageText,key,opts){
  return escapeHTML(textOf(pageText,key,opts)).replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>").replace(/\r\n|\r|\n/g,"<br>");
}

/* ── 商品說明的過濾（白名單）─────────────────────────────────────
   商品說明存的是後台編輯器輸出的 HTML。資料庫本身不會檢查內容，所以顯示前一定要過濾。
   原本是「黑名單」（拿掉 script、on 開頭的屬性…），但 HTML 能改變頁面的寫法太多，例如
   <meta http-equiv="refresh"> 不用任何程式就能把整頁轉到別的網站，黑名單永遠擋不完。
   現在改成白名單：只留下說明用得到的格式（文字樣式、清單、標題、連結、照片、表格、折疊段落…），其他標籤一律拿掉
   （裡面的文字保留），屬性也只留認得的：style 只留 CSS_RULES 那幾種、值要長得像顏色／大小才留；連結只能連到
   網頁、電話、信箱；照片只收圖床上的；影片只收 YouTube，而且只拿影片編號，畫面由這裡重新組。
   輸出是重新組出來的，不是把原本的字串挑掉幾段：文字一律跳脫，標籤一定成對、照順序
   關閉，所以就算原本的 HTML 寫得亂七八糟，也不會跑出說明框、影響到頁面其他地方。
   rt- 開頭的樣式名稱（提醒框、折疊段落、照片大小…）是後台說明編輯器（admin/rich-text.js）用的，
   長什麼樣子寫在 site.css 的 .lb-product-note 那一段；編輯器直接讀那一段，兩邊看起來一樣。 */
const RICH_TAGS=new Set(["b","strong","i","em","u","s","strike","del","ins","mark","small","sub","sup","br","hr","p","div","span","ul","ol","li","h3","h4","h5","h6","blockquote",
  "a","figure","figcaption","table","caption","thead","tbody","tfoot","tr","th","td","details","summary"]);
// 網頁語法裡常見、說明不直接用的標籤：換成意思一樣的
const RICH_SAME={h1:"h3",h2:"h3",font:"span",center:"div",section:"div",article:"div",header:"div",footer:"div",main:"div",pre:"div",dl:"div",dt:"div",dd:"div"};
const RICH_CLASSES={p:["rt-small"],ul:["rt-check"],div:["rt-tip","rt-ok","rt-warn"],figure:["rt-s","rt-m","rt-left","rt-right","rt-side"]};
const VOID_TAGS=new Set(["br","hr"]);
// 這些標籤連裡面的內容一起丟掉（程式碼、樣式、內嵌頁面、表單元件、向量圖…）
const DROP_WITH_CONTENT=new Set(["script","style","iframe","frame","frameset","object","embed","applet","template","noscript","noembed","noframes","textarea","title","xmp","plaintext","svg","math","select","head"]);
const COLOR_RE=/^(?:#[0-9a-f]{3,8}|rgba?\(\s*[\d.]+%?\s*(?:,\s*|\s+)[\d.]+%?\s*(?:,\s*|\s+)[\d.]+%?\s*(?:(?:,|\/)\s*[\d.]+%?\s*)?\)|[a-z]{3,20})$/;
const LEN="(?:0|\\d{1,3}(?:\\.\\d{1,3})?(?:px|pt|em|rem|%))",BOX=new RegExp(`^${LEN}(?: ${LEN}){0,3}$`); // 留白、外框：不收負的，才不會疊到別的地方
const LINE=new RegExp(`^(?:none|0|\\d{1,2}(?:\\.\\d)?px (?:solid|dashed|dotted|double) ${COLOR_RE.source.slice(1,-1)})$`);
const CSS_RULES={
  "color":COLOR_RE,
  "background-color":COLOR_RE,
  "font-size":/^(?:\d{1,3}(?:\.\d{1,3})?(?:px|pt|em|rem|%)|xx-small|x-small|small|medium|large|x-large|xx-large|smaller|larger)$/,
  "font-weight":/^(?:[456]00)$/,
  "font-style":/^(?:normal|italic|oblique)$/,
  "text-align":/^(?:left|right|center|justify|start|end)$/,
  "line-height":/^(?:normal|[1-3](?:\.\d{1,2})?)$/,
  "letter-spacing":/^(?:normal|0|0?\.\d{1,2}em|\d(?:\.\d)?px)$/,
  "vertical-align":/^(?:top|middle|bottom|baseline)$/,
  "margin":BOX,"margin-top":BOX,"margin-bottom":BOX,"padding":BOX,
  "border":LINE,"border-top":LINE,"border-bottom":LINE,"border-left":LINE,"border-right":LINE,
  "border-radius":new RegExp(`^${LEN}$`),
  "width":/^(?:auto|100%|\d{1,2}(?:\.\d{1,2})?%|\d{1,3}px)$/
};
// 字重只有 400／500／600 三種（字型只內嵌這三種）：其他的換成最接近的
const weightOf=v=>/^\d+$/.test(v)?String(Math.min(600,Math.max(400,+v))):({bold:"600",bolder:"600",normal:"400",lighter:"400"})[v]||v;
function decodeEntities(s){
  return s.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|quot|apos|amp|lt|gt|nbsp);?/gi,(m,e)=>{
    e=e.toLowerCase();
    if(e[0]==="#"){
      const code=e[1]==="x"?parseInt(e.slice(2),16):parseInt(e.slice(1),10);
      return code>0&&code<0x110000?String.fromCodePoint(code):"";
    }
    return {quot:"\"",apos:"'",amp:"&",lt:"<",gt:">",nbsp:" "}[e];
  });
}
function cleanStyle(value){
  if(!value)return "";
  const v=decodeEntities(value).replace(/\/\*[\s\S]*?\*\//g,"");
  return v.split(";").map(decl=>{
    const k=decl.indexOf(":");
    if(k<0)return "";
    let prop=decl.slice(0,k).trim().toLowerCase();
    let val=decl.slice(k+1).replace(/!\s*important/i,"").trim().toLowerCase().replace(/\s+/g," ");
    if(prop==="background")prop="background-color"; // 只寫一個顏色的才會過
    if(prop==="font-weight")val=weightOf(val);
    // 瀏覽器有時把底線存成「underline solid rgb(…)」：只留線的種類
    if(prop==="text-decoration"||prop==="text-decoration-line"){
      const lines=val.split(/\s+/).filter(t=>t==="underline"||t==="line-through"||t==="overline"||t==="none");
      return lines.length?`text-decoration:${lines.join(" ")}`:"";
    }
    const re=CSS_RULES[prop];
    return re&&re.test(val)?`${prop}:${val}`:"";
  }).filter(Boolean).join(";");
}
function escapeText(t){
  // 已經是合法實體（&amp;、&nbsp;、&#123;）的維持原樣，其他的 & < > 都跳脫
  return t.replace(/\0/g,"").replace(/&(?!(?:#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});)/gi,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}
// 連結的網址：網頁、電話、信箱才留，其他的（javascript:…）回傳空字串。自己網站的存成 / 開頭
export function richHref(raw){
  let v=decodeEntities(String(raw??"")).replace(/[\u0000-\u0020\u007f-\u00a0\u200b-\u200f\u2028-\u202e\ufeff]/g,"").slice(0,2000); // 瀏覽器會忽略夾在裡面的空白、換行
  const own=/^(?:https?:)?\/\/(?:www\.)?hsintong\.cc(?=[/?#]|$)/i.exec(v);
  if(own)v=v.slice(own[0].length).replace(/^(?!\/)/,"/");
  if(/^\/(?![/\\])/.test(v)||/^https?:\/\/[^/\\?#]/i.test(v)||/^tel:\+?[\d()-]+(?:[,;#*\d]*)$/i.test(v)||/^mailto:[^\s@]+@[^\s@]+$/i.test(v))return v;
  return /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i.test(v)?`https://${v}`:""; // 少打 https:// 的補上
}
// YouTube 網址 → {id,tall}（tall＝直的 Shorts），不是就回傳 null
export function youtubeOf(url){
  const m=/^(?:https?:)?\/\/(?:www\.|m\.|music\.)?(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|(embed|live|v|shorts)\/))([\w-]{11})(?![\w-])/i.exec(decodeEntities(String(url??"")).trim());
  return m?{id:m[2],tall:m[1]?.toLowerCase()==="shorts"}:null;
}
const youtubeUrl=v=>v.tall?`https://www.youtube.com/shorts/${v.id}`:`https://www.youtube.com/watch?v=${v.id}`;
// 說明裡的照片：只收圖床上的，存原圖的網址（去掉 w_1000 這類尺寸轉換），顯示時才照大小抓
const richPhoto=raw=>{
  const v=decodeEntities(String(raw??"")).trim();
  return /^https:\/\/res\.cloudinary\.com\/[\w-]+\/image\/upload\/[^\s"'<>\\]+$/i.test(v)?v.replace(/\/image\/upload\/(?:[^/]+\/)*?(?=v\d+\/)/i,"/image/upload/"):"";
};
const NOTE_IMG_SIZES="(max-width:760px) 92vw, 540px";
const TAG_OPEN=/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/y;
const ATTR_NAME=/[^\s"'>\/=]+/y;
const UNQUOTED=/[^\s>]*/y;
const SPACE=/[\s\/]*/y;
// 過濾商品說明。show 沒給＝存檔用的樣子（精簡，再過濾一次結果也一樣）；
// 給了 show＝要顯示給客人看：照片照大小抓、影片補上縮圖和播放鈕（show.alt 照片沒寫說明時用的字，show.play 播放鈕的字）
export function sanitizeRichHtml(html,show=null){
  const src=String(html??"");
  const n=src.length,stack=[]; // stack：還沒關的標籤 {name:原本寫的, tag:實際輸出的}
  const number=(v,max)=>/^\d{1,4}$/.test(v||"")&&+v>0&&+v<=max?+v:0;
  const photo=attrs=>{
    const url=richPhoto(attrs.src);
    if(!url)return "";
    const w=number(attrs.width,9999),h=number(attrs.height,9999),alt=decodeEntities(attrs.alt||"").replace(/\s+/g," ").trim().slice(0,200);
    return `<img src="${escapeHTML(show?normalizePhotoUrl(url,1000):url)}"${show?` srcset="${escapeHTML(buildSrcset(url,[500,750,1000,1500]))}" sizes="${NOTE_IMG_SIZES}" loading="lazy" decoding="async"`:""}${w&&h?` width="${w}" height="${h}"`:""} alt="${escapeHTML(alt||show?.alt||"")}">`;
  };
  const video=v=>`<a class="rt-video${v.tall?" rt-tall":""}" href="${youtubeUrl(v)}"${show?` target="_blank" rel="noopener" data-yt="${v.id}"><img src="https://i.ytimg.com/vi/${v.id}/hqdefault.jpg" alt="" loading="lazy" decoding="async"><span>${escapeHTML(show.play||"")}</span></a>`:"></a>"}`;
  // 跳到某個標籤的結尾後面（中間的內容不要了）
  const skipTo=(name,from)=>{
    const re=new RegExp(`</${name}(?=[\\s/>])`,"ig");
    re.lastIndex=from;
    const end=re.exec(src);
    if(!end)return n;
    const e=src.indexOf(">",end.index);
    return e<0?n:e+1;
  };
  let out="",i=0;
  while(i<n){
    const lt=src.indexOf("<",i);
    if(lt<0){out+=escapeText(src.slice(i));break}
    out+=escapeText(src.slice(i,lt));
    i=lt;
    if(src.startsWith("<!--",i)){const e=src.indexOf("-->",i+4);i=e<0?n:e+3;continue}
    if(src[i+1]==="!"||src[i+1]==="?"){const e=src.indexOf(">",i+2);i=e<0?n:e+1;continue}
    TAG_OPEN.lastIndex=i;
    const m=TAG_OPEN.exec(src);
    if(!m){out+="&lt;";i++;continue}
    const closing=m[1]==="/",name=m[2].toLowerCase();
    // 讀完這個標籤的屬性，直到標籤結尾的 >（引號裡的 > 不算）
    let j=TAG_OPEN.lastIndex;
    const attrs={};
    while(j<n){
      SPACE.lastIndex=j;SPACE.exec(src);j=SPACE.lastIndex;
      if(j>=n||src[j]===">")break;
      ATTR_NAME.lastIndex=j;
      const am=ATTR_NAME.exec(src);
      if(!am){j++;continue}
      const attrName=am[0].toLowerCase();
      j=ATTR_NAME.lastIndex;
      while(j<n&&/\s/.test(src[j]))j++;
      let value="";
      if(src[j]==="="){
        j++;
        while(j<n&&/\s/.test(src[j]))j++;
        const q=src[j];
        if(q==="\""||q==="'"){
          const e=src.indexOf(q,j+1);
          value=src.slice(j+1,e<0?n:e);
          j=e<0?n:e+1;
        }else{
          UNQUOTED.lastIndex=j;
          value=UNQUOTED.exec(src)[0];
          j=UNQUOTED.lastIndex;
        }
      }
      if(!(attrName in attrs))attrs[attrName]=value;
    }
    if(j>=n)break; // 標籤寫到一半就結束（沒有 >）：跟瀏覽器一樣整個不算
    i=j+1;
    const has=new Set(decodeEntities(attrs.class||"").split(/\s+/));
    // 影片：說明編輯器放的（class="rt-video"），或直接貼 YouTube 給的 <iframe> 程式碼
    const clip=!closing&&(name==="iframe"&&youtubeOf(attrs.src)||name==="a"&&has.has("rt-video")&&youtubeOf(attrs.href));
    if(clip){out+=video(clip);i=skipTo(name,i);continue}
    if(DROP_WITH_CONTENT.has(name)){if(!closing)i=skipTo(name,i);continue}
    if(name==="img"){if(!closing)out+=photo(attrs);continue}
    let tag=RICH_SAME[name]||name;
    if(!RICH_TAGS.has(tag))continue; // 不認得的標籤：標籤本身拿掉，裡面的文字留著
    if(closing){
      const k=stack.map(s=>s.name).lastIndexOf(name);
      if(k>=0)while(stack.length>k)out+=`</${stack.pop().tag}>`;
      continue;
    }
    if(VOID_TAGS.has(tag)){out+=`<${tag}>`;continue}
    if(stack.length>=40)continue;
    let more="",classes=(RICH_CLASSES[tag]||[]).filter(c=>has.has(c));
    if(tag==="a"){
      const href=stack.some(s=>s.tag==="a")?"":richHref(attrs.href);
      if(!href)continue;
      more=` href="${escapeHTML(href)}"${/^http/i.test(href)?' target="_blank" rel="noopener"':""}`;
    }
    if(tag==="div"&&has.has("rt-fold"))tag="details"; // 編輯的時候用 div，才不會一點就收起來
    if(tag==="details"){classes=["rt-fold"];if("open" in attrs||has.has("rt-open"))more=" open"}
    if(tag==="figure")classes=["rt-pic",...classes];
    if(tag==="th"||tag==="td")for(const k of ["colspan","rowspan"])if(number(attrs[k],20)>1)more+=` ${k}="${+attrs[k]}"`;
    // 舊的寫法：<font color size>、align="center"、<center>
    const old=[name==="center"?"text-align:center":attrs.align&&!/^(?:table|img)$/.test(tag)?`text-align:${attrs.align}`:"",
      name==="font"&&attrs.color?`color:${attrs.color}`:"",name==="font"&&/^[1-7]$/.test(attrs.size||"")?`font-size:${[12,13,15.5,18,22,28,36][attrs.size-1]}px`:""];
    const style=cleanStyle([...old,attrs.style].filter(Boolean).join(";"));
    out+=`<${tag}${classes.length?` class="${classes.join(" ")}"`:""}${style?` style="${escapeHTML(style)}"`:""}${more}>`;
    stack.push({name,tag});
  }
  while(stack.length)out+=`</${stack.pop().tag}>`;
  return out;
}
// 說明裡看得到的字都沒有（例如後台刪光後只剩一個 <br>）就當成沒寫，不顯示空白的「商品說明」
export function richTextIsEmpty(html){
  const s=String(html??"");
  if(/<img\b|<iframe\b|\brt-video\b/i.test(s))return false;
  return !s.replace(/<[^>]*>/g,"").replace(/&nbsp;|&#160;|&#xa0;/gi,"").replace(/[\s\u200b\ufeff]/g,"");
}
// 商品說明 → 可以直接放進畫面的 HTML（純文字的舊說明把換行變成 <br>）
export function productDescHtml(product,site={}){
  const raw=richTextIsEmpty(product.desc)?"":String(product.desc);
  if(!/<[a-z][\s\S]*>/i.test(raw))return escapeHTML(raw).replace(/\r\n|\r|\n/g,"<br>");
  const html=sanitizeRichHtml(raw,{alt:String(product.name||""),play:textOf(site.pageText,"videoPlay")});
  return richTextIsEmpty(html)?"":html; // 過濾掉不能放的東西之後什麼都沒剩
}
// 商品說明的純文字（給搜尋、Google 的介紹文字用）：一段一行，表格的「項目｜內容」寫成「項目：內容」
export function productDescText(product){
  const html=productDescHtml(product).replace(/<a class="rt-video[\s\S]*?<\/a>/g,"\n").replace(/<\/th>\s*<td\b/g,"：<td").replace(/<\/t[hd]>\s*(?=<t[hd]\b)/g," ");
  const lines=html.replace(/<br>|<hr>|<\/?(?:p|div|ul|ol|li|h[3-6]|blockquote|figure|figcaption|table|caption|tr|details|summary)\b[^>]*>/g,"\n");
  return decodeEntities(lines.replace(/<[^>]*>/g,"")).replace(/[ \t\u00a0\u200b]+/g," ").replace(/\s*\n\s*/g,"\n").trim();
}

/* ── Google 搜尋結果顯示的標題、說明 ─────────────────────────────
   每小時產生商品頁（_tools/build-pages.mjs）時用，後台商品視窗的「Google 搜尋預覽」也用同一份，
   後台看到的就是 Google 會拿到的。 */
export function clipText(text,max){
  const chars=[...String(text||"")];
  return chars.length>max?chars.slice(0,max-1).join("").trimEnd()+"…":chars.join("");
}
// 說明的每一行（清單的每一項）接成一段：行尾沒有標點的補一個逗號
export function flattenLines(text){
  return String(text||"").split(/\n+/).map(t=>t.replace(/\s+/g," ").trim()).filter(Boolean)
    .reduce((acc,line)=>acc+(acc&&!/[。！？；，、：.!?,;:]$/.test(acc)?"，":"")+line,"");
}
// 照片的替代文字（alt）：Google 圖片搜尋、讀螢幕軟體靠它知道照片裡是什麼。
// 不用另外填，自動用「商品名稱（分類）」；商品頁的大圖再加上第幾張。
export function photoAlt(product,catalog,n){
  const name=String(product?.name||"商品");
  const cat=subNameOf(catalog,product?.mainCat,product?.subCat)||(product?.mainCat?mainNameOf(catalog,product.mainCat):"");
  const base=cat&&!name.includes(cat)?`${name}（${cat}）`:name;
  return n?`${base} 商品照片 ${n}`:base;
}
export function productPageTitle(product,catalog){
  const name=String(product.name||"商品");
  const catLabel=subNameOf(catalog,product.mainCat,product.subCat)||mainNameOf(catalog,product.mainCat);
  return `${name}${catLabel&&!name.includes(catLabel)?`｜${catLabel}`:""}｜${SITE_NAME}`;
}
// 後台有填「Google 搜尋說明」就用那段；沒填就用商品說明的前幾句；說明也沒寫就用分類、名稱、尺寸湊一段
export function productSearchDesc(product,catalog){
  const custom=String(product.seoDesc||"").replace(/\s+/g," ").trim();
  if(custom)return clipText(custom,150);
  const descText=flattenLines(productDescText(product));
  const name=String(product.name||"商品");
  const catLabel=subNameOf(catalog,product.mainCat,product.subCat)||mainNameOf(catalog,product.mainCat);
  return clipText(descText||`${catLabel?`${catLabel}：`:""}${name}，${getSizeSummary(product)}。台北市大安區文昌街信通家俱行，歡迎來門市看實品或線上詢問。`,150);
}

/* ── 商品資料 ───────────────────────────────────────────────────── */
export function normalizeProduct(product){
  product.photos=product.photos||[product.img,product.img2].filter(Boolean);
  if(typeof product.photoCount!=="number")product.photoCount=product.photos.filter(Boolean).length;
  product.dimensions=product.dimensions||{width:"",depth:"",height:""};
  product.specs=Array.isArray(product.specs)?product.specs:[];
  product.status=!product.status||product.status==="active"?"active":product.status; // 封存、垃圾桶都不顯示
  product.badges=Array.isArray(product.badges)?product.badges:[];
  const hasDims=product.dimensions.width||product.dimensions.depth||product.dimensions.height;
  if(!product.specs.length&&product.size&&!hasDims){
    product.specs=[{label:"尺寸備註",value:product.size}];
  }
  return product;
}
/* ── 規格（2026-12 老闆要的，像蝦皮）─────────────────────────────────
   同一件商品有好幾種尺寸：後台在商品裡填 variants＝[{name:"寬 60 cm",width,depth,height,price}]。
   商品頁先選規格再選顏色，選了哪個規格，尺寸（和有填的價格）就換成那個規格的；一打開先選第一個。
   商品卡片寫最小的那個規格，後面加「等 N 種」；規格的價格不一樣時，價格後面加「起」。
   規格沒填價格就用商品本身的價格。後台存檔時會把最小規格的寬深高也寫進商品的 dimensions，
   排序、篩選、後台表格這些只看 dimensions 的地方照常運作。 */
export function productVariants(product){
  return (Array.isArray(product?.variants)?product.variants:[]).filter(v=>v&&typeof v==="object"&&String(v.name||"").trim());
}
// 這件商品選了第 i 個規格之後的樣子：寬深高換成規格的；規格有填價格就用規格的價格（特價只算商品本身的價格）
export function productWithVariant(product,i){
  const v=productVariants(product)[i];
  if(!v)return product;
  const own=String(v.price??"").trim();
  return {...product,dimensions:{width:String(v.width??""),depth:String(v.depth??""),height:String(v.height??"")},
    ...(own?{price:own,salePrice:"",saleEnd:""}:{})};
}
// 卡片用哪個規格：寬×深×高最小的（都沒填數字就用第一個）
export function smallestVariantIndex(product){
  const list=productVariants(product);
  let best=0,bestVol=Infinity;
  list.forEach((v,i)=>{
    const n=[v.width,v.depth,v.height].map(x=>parseFloat(String(x??"")));
    const vol=n.reduce((a,b)=>a*(Number.isFinite(b)&&b>0?b:1),1);
    if(n.some(x=>Number.isFinite(x)&&x>0)&&vol<bestVol){bestVol=vol;best=i}
  });
  return best;
}
// 規格的價格有沒有不一樣（不一樣時卡片價格後面加「起」）
function variantPricesDiffer(product){
  const prices=new Set(productVariants(product).map(v=>String(productWithVariant(product,productVariants(product).indexOf(v)).price||"").trim()));
  return prices.size>1;
}
export function productPath(id){return `/p/${encodeURIComponent(id)}`}
// 商品網址只用得到英數字、底線、連字號（後台產生的 id 都是這樣）；其他的不產生靜態頁
export const isSafeProductId=id=>/^[A-Za-z0-9_-]{1,64}$/.test(String(id||""));

/* ── 分類 ───────────────────────────────────────────────────────── */
export function mainCatOf(catalog,id){return (catalog||[]).find(c=>c.id===id)}
export function mainNameOf(catalog,id){return id==="全部"?"全部":(mainCatOf(catalog,id)?.name||(id?id:"待分類"))}
export function subNameOf(catalog,mainId,subId){return (mainCatOf(catalog,mainId)?.subs||[]).find(s=>s.id===subId)?.name||""}
// 後台「分類管理」把主分類或子分類設成隱藏：那個分類的商品不出現在任何列表、搜尋、
// 本月選品、分類磚、網站地圖（直接用商品網址打開還是看得到）
export function isListedProduct(product,catalog){
  if(product.status!=="active")return false;
  const main=mainCatOf(catalog,product.mainCat);
  if(main?.hidden)return false;
  if(main&&product.subCat&&(main.subs||[]).find(s=>s.id===product.subCat)?.hidden)return false;
  return true;
}
// 商品排列順序：照後台「分類管理」的分類順序（主分類、再子分類），同一個子分類裡照
// 後台拖曳出來的自訂順序。沒選子分類的排在那個主分類最前面；分類被刪掉的排最後。
// tieBreak：同一個子分類裡的排法（預設照自訂順序 sortOrder）
export function catalogOrderCompare(catalog,{tieBreak=(a,b)=>(a.sortOrder??0)-(b.sortOrder??0)}={}){
  const mainRank=new Map(),subRank=new Map();
  (catalog||[]).forEach((c,i)=>{
    mainRank.set(c.id,i);
    (c.subs||[]).forEach((s,k)=>subRank.set(`${c.id}\u0000${s.id}`,k));
  });
  const subOf=p=>p.subCat?(subRank.has(`${p.mainCat}\u0000${p.subCat}`)?subRank.get(`${p.mainCat}\u0000${p.subCat}`):Infinity):-1;
  return (a,b)=>{
    const ma=mainRank.has(a.mainCat)?mainRank.get(a.mainCat):Infinity,mb=mainRank.has(b.mainCat)?mainRank.get(b.mainCat):Infinity;
    if(ma!==mb)return ma<mb?-1:1;
    if(ma===Infinity&&a.mainCat!==b.mainCat)return String(a.mainCat||"").localeCompare(String(b.mainCat||""));
    const sa=subOf(a),sb=subOf(b);
    if(sa!==sb)return sa<sb?-1:1;
    return tieBreak(a,b);
  };
}

/* ── 照片網址 ───────────────────────────────────────────────────── */
function extractGdriveId(url){
  const patterns=[/\/file\/d\/([a-zA-Z0-9_-]+)/,/[?&]id=([a-zA-Z0-9_-]+)/,/\/d\/([a-zA-Z0-9_-]+)/];
  for(const pattern of patterns){
    const match=String(url).match(pattern);
    if(match)return match[1];
  }
  return null;
}
function convertGdriveUrl(url,width=1600){
  const id=extractGdriveId(url);
  return id?`https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${width}`:url;
}
// Cloudinary 網址固定長這樣：.../image/upload/（可以插入轉換參數的地方）/v123/xxx.jpg
// f_auto 讓 Cloudinary 依瀏覽器自動選最省流量的圖片格式（例如 WebP/AVIF），
// q_auto 自動抓一個「肉眼看不太出差異、但檔案盡量小」的畫質，
// w_<width> 只送剛好夠用的尺寸，列表縮圖不用每次都下載完整原圖。
function convertCloudinaryUrl(url,width){
  return url.replace(/\/image\/upload\//,`/image/upload/f_auto,q_auto,w_${width}/`);
}
export function normalizePhotoUrl(url,width=1600){
  if(/drive\.google\.com/i.test(url))return convertGdriveUrl(url,width);
  if(/res\.cloudinary\.com/i.test(url))return convertCloudinaryUrl(url,width);
  return url;
}
// LINE、Facebook 分享時的預覽圖：要 1200×630（橫的），商品照片放中間、兩邊補上網站的米白底色。
// 只有 Cloudinary 的照片做得到；其他的（Google Drive、舊的內嵌圖）回傳空字串，改用店家的預覽圖
export function shareImageUrl(url){
  if(!/^https:\/\/res\.cloudinary\.com\/.+\/image\/upload\//i.test(url||""))return "";
  return url.replace(/\/image\/upload\//,"/image/upload/c_pad,w_1200,h_630,b_rgb:fffaf3,f_jpg,q_auto/");
}

/* ── 標籤 ───────────────────────────────────────────────────────── */
export const DEFAULT_TAG_DEFS=[
  {key:"sale",label:"特價促銷",color:"#b84236"},
  {key:"limited",label:"限量",color:"#8c491a"},
  {key:"preorder",label:"預購",color:"#4d5d6b"},
  {key:"new",label:"新品",color:"#5b6746"},
  {key:"bestseller",label:"熱銷",color:"#905229"},
  {key:"multicolor",label:"多色",color:"#201e1d"},
  {key:"custom",label:"可客製化",color:"#696255"},
  {key:"madeintw",label:"台灣製造",color:"#645c50"},
];
export function tagDefsOf(tagDefs){return Array.isArray(tagDefs)&&tagDefs.length?tagDefs:DEFAULT_TAG_DEFS}
// 網站上的標籤：底色照後台選的顏色、但混進暖米色調淡（site.css 的 .tag-badge），字一律深咖啡色，跟頁面其他顏色才搭
function softBadgeHtml(def){
  const color=/^#[0-9a-f]{6}$/i.test(String(def.color||"").trim())?` style="--c:${def.color.trim()}"`:"";
  return `<span class="tag-badge"${color}>${escapeHTML(def.label)}</span>`;
}

/* ── 尺寸、價格的文字 ───────────────────────────────────────────── */
// 品名換行時不要拆開的幾塊：開頭的尺寸（「2 x 2尺」）和它後面的短名稱、最後的短括號跟前面兩個字（「立桌(電金腳)」）。
// 其他字太多、小手機一行放不下，就照一般換行。nb-end：整個名稱是用這種塊收尾的（樣式見 site.css 的 .nb）
export function nameHtml(name){
  const text=escapeHTML(name||""),block=(t,end)=>`<span class="nb${end?" nb-end":""}">${t}</span>`;
  return text.replace(/^([\d.]+(?: ?[xX×] ?[\d.]+)?(?:尺|公分))(\p{Script=Han}{2,5}$)?|\p{Script=Han}{2}[（(][^（()）]{1,3}[)）]|[（(][^（()）]{1,5}[)）]/gu,
    (m,size,rest,at)=>size?block(size)+(rest?block(rest,true):""):block(m,at+m.length===text.length));
}
export function withCm(value){
  const text=String(value||"").trim();
  if(!text)return "";
  if(/[a-zA-Z公分吋尺]/.test(text))return text;
  if(/^[\d\s.xX×*~\-–—]+$/.test(text))return `${text} cm`;
  return text;
}
export function getSizeSummary(product){
  const d=product.dimensions||{};
  const parts=[];
  if(d.width)parts.push(`寬 ${withCm(d.width)}`);
  if(d.depth)parts.push(`深 ${withCm(d.depth)}`);
  if(d.height)parts.push(`高 ${withCm(d.height)}`);
  if(!parts.length)return product.size||"尺寸洽詢";
  // "x" 前後用不斷行空格（ ）接起來，手機版窄螢幕換行時才不會斷在
  // "x" 後面、變成下一行開頭孤零零一個 x，讀起來卡卡的。
  return parts.join(" x ").replace(/ cm(?= x )/g,"");
}
// 商品卡片上的短尺寸（2026-11 A 版）：寬深高都有、而且都是數字時寫成「56×46×104 cm」（跟 IKEA 一樣照寬×深×高），
// 一行就放得下；少了其中一個或寫了文字（例如「約 60」）就照舊寫「寬 56 x 高 104 cm」，免得看不出哪個是哪個。
// 收藏清單、LINE 詢問訊息、商品頁還是用上面完整的寫法。
export function getSizeShort(product,pageText){
  const variants=productVariants(product);
  if(variants.length){
    const one=getSizeShort({...productWithVariant(product,smallestVariantIndex(product)),variants:[]});
    return variants.length>1?`${one} ${textOf(pageText,"sizeMore",{vars:{n:variants.length}})}`:one;
  }
  const d=product.dimensions||{};
  const v=[d.width,d.depth,d.height].map(x=>String(x??"").trim());
  if(v.every(x=>/^\d+(?:\.\d+)?$/.test(x)))return `${v.join("×")} cm`;
  return getSizeSummary(product);
}
// 特價：有填特價、而且沒設結束日或還沒過期（結束日當天整天都算）才生效，過期自動恢復原價
export function activeSalePrice(product,now=new Date()){
  const sale=String(product.salePrice||"").trim();
  if(!sale)return "";
  if(product.saleEnd&&!(new Date(`${product.saleEnd}T23:59:59`)>=now))return "";
  return sale;
}
// 特價結束日："2026-01-05" → "1/5"
export function saleEndText(end){const [,m,d]=String(end).split("-");return `${Number(m)}/${Number(d)}`}
// 純金額（可以已經有 $／NT$、千分位逗號、空格、全形數字或「元」）→ 只留數字；「洽詢」這類文字 → null
export function priceDigits(text){
  const t=String(text??"").replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0)).replace(/[\s,，]/g,"");
  const m=/^(?:NT\$|\$|＄)?(\d+)元?$/i.exec(t);
  return m?m[1].replace(/^0+(?=\d)/,""):null;
}
// 數字加千分位逗號："100000" → "100,000"（後台輸入價格時也用這個）
export const groupThousands=digits=>String(digits).replace(/\B(?=(\d{3})+(?!\d))/g,",");
export function formatPrice(price){
  const text=String(price||"").trim();
  if(!text)return "";
  // 金額一律顯示成「$ 3,200」（自動補 $ 和千分位），其他文字（例如「洽詢」）原樣顯示
  const digits=priceDigits(text);
  return digits!=null?`$ ${groupThousands(digits)}`:text;
}
// 商品卡片的價格：有規格的用最小規格的價格，規格價格不一樣時後面加「起」
export function cardPriceHtml(product,now=new Date(),pageText){
  if(!productVariants(product).length)return priceHtml(product,now);
  const html=priceHtml(productWithVariant(product,smallestVariantIndex(product)),now);
  return html&&variantPricesDiffer(product)?`${html}<span class="price-from">${textHtml(pageText,"priceFrom")}</span>`:html;
}
// 卡片、商品頁顯示的價格（HTML）：特價期間顯示特價＋劃掉的原價
export function priceHtml(product,now=new Date()){
  const sale=activeSalePrice(product,now),base=String(product.price||"").trim();
  // 特價：特價在前、原價加刪除線排在同一行後面（原價字比較小，見 index.html 的 .price-was）
  if(sale)return `<span class="price-now">${escapeHTML(formatPrice(sale))}</span>${base?`<s class="price-was">${escapeHTML(formatPrice(base))}</s>`:""}`;
  return base?escapeHTML(formatPrice(base)):"";
}

/* ── 商品頁的尺寸區塊 ─────────────────────────────────────────
   後台的寬深高、規格列（椅面、層板…）都是自由輸入的文字，這裡整理成「線稿示意圖＋
   逐列的寬／深／高」：桌子、櫃架、板凳的品名習慣用「尺」，多換算約幾台尺；椅子的
   「椅面」列拿出來變成座高；高度是範圍（例如 81~93）就標「可升降」；完全沒有尺寸
   就改成請洽詢，不再出現三格「—」；有「可客製化」標籤的提醒可以訂做。
   示意圖本身在 dim-figures.js（後台也用同一份），每件商品用哪張圖可以在後台指定。 */
const CM_PER_CHI=30.303; // 1 台尺 = 30.303 公分
function dimCmText(dim){
  const n=v=>String(Math.round(v*10)/10);
  return dim.min===dim.max?n(dim.min):`${n(dim.min)}–${n(dim.max)}`;
}
// 約幾尺的數字（範圍寫成 2.7–3.1），給尺寸那一行下面的「約 2 × 1 × 4 尺」用
function dimChiNum(dim){
  const chi=cm=>String(Math.round(cm/CM_PER_CHI*10)/10);
  const a=chi(dim.min),b=chi(dim.max);
  return a===b?a:`${a}–${b}`;
}
// 規格列（層板、椅面的寬深…）變成一行補充說明，例如「層板　寬 24 × 深 35 cm」
function dimExtraHtml(label,spec,axes){
  const bits=axes.map(([axis,key])=>({axis,key,dim:parseDim(spec[key])})).filter(bit=>bit.dim);
  if(!bits.length)return "";
  let body;
  // 舊格式的「尺寸備註」轉成規格列時，文字都放在寬那一格；只有這段文字就原樣顯示，不加「寬」
  if(bits.length===1&&bits[0].key==="w"&&bits[0].dim.text!==undefined)body=escapeHTML(bits[0].dim.text);
  else if(bits.every(bit=>bit.dim.text===undefined))body=`${bits.map(bit=>`${bit.axis} ${dimCmText(bit.dim)}`).join(" × ")} cm`;
  else body=bits.map(bit=>`${bit.axis} ${bit.dim.text!==undefined?escapeHTML(bit.dim.text):`${dimCmText(bit.dim)} cm`}`).join(" × ");
  return `<div class="lb-dim-extra"><span>${escapeHTML(label)}</span>${body}</div>`;
}
function customNoteHtml(product,site,hasLine){
  if(!(product.badges||[]).includes("custom"))return "";
  const def=tagDefsOf(site.tagDefs).find(d=>d.key==="custom");
  if(!def)return "";
  return `<div class="lb-dim-note">${softBadgeHtml(def)}<span>${textHtml(site.pageText,"customNote",{noLine:!hasLine})}</span></div>`;
}
// site：{catalog, tagDefs, contact}（後台存的網站設定）
const hasLineOf=site=>!!String(site?.contact?.line||"").trim();
export function productSizeHtml(product,site){
  const d=product.dimensions||{};
  const subName=subNameOf(site.catalog,product.mainCat,product.subCat),mainName=mainNameOf(site.catalog,product.mainCat);
  // 後台可以指定這件商品用哪張示意圖、或不顯示（dimFigure 欄位，空白＝依分類自動）；
  // 「約幾尺」跟著示意圖的種類走，選不顯示時改看依分類自動判斷的種類
  const specs=(product.specs||[]).filter(spec=>spec&&typeof spec==="object");
  const figureDims=figureDimsOf(d,specs,product.name); // 示意圖要用的比例跟品名（自動選圖也看這個）
  const figureKey=resolveDimFigureKey(product.dimFigure,subName,mainName,figureDims);
  const kind=figureKey||autoDimFigureKey(subName,mainName,figureDims);
  const W=parseDim(d.width),D=parseDim(d.depth),H=parseDim(d.height);
  const seatIndex=findSeatSpecIndex(specs);
  const seatH=seatIndex>=0?parseDim(specs[seatIndex].h):null;
  const hasSeatH=!!seatH&&seatH.text===undefined;
  // 其他規格列變成補充說明；「尺寸洽詢」這種列不是尺寸，parseDim 會略過
  const extraHtml=specs.map((spec,index)=>{
    if("part" in spec){
      const axes=index===seatIndex&&hasSeatH?[["寬","w"],["深","d"]]:[["寬","w"],["深","d"],["高","h"]];
      return dimExtraHtml(spec.part||"規格",spec,axes);
    }
    const value=String(spec.value||"").trim();
    return value&&!/洽詢/.test(value)?`<div class="lb-dim-extra"><span>${escapeHTML(spec.label||"尺寸備註")}</span>${escapeHTML(withCm(value))}</div>`:"";
  }).join("");
  const hasLine=hasLineOf(site);
  const chi=!["chair","armchair","foldchair"].includes(kind);
  // 尺寸排成一行「60 × 30 × 120 cm」（2026-12 老闆要的）：順序寫在標題後面的小字（寬 × 深 × 高），數字旁邊不再寫寬、深、高；
  // 沒填的那一個寫「—」；可以調整的（81–93 這種範圍）下面註明；椅子的座高另起一行；約幾尺放最下面（椅子類不寫）
  const axes=[W,D,H],hasAxes=axes.some(Boolean);
  let rows="";
  if(hasAxes||hasSeatH){
    if(hasAxes){
      const num=axes.every(d=>!d||d.text===undefined);
      rows+=`<div class="lb-dim-line">${axes.map(d=>!d?"—":d.text!==undefined?escapeHTML(d.text):dimCmText(d)).join(" × ")}${num?"<small>cm</small>":""}</div>`;
      const adj=[[W,"寬度可調整"],[D,"深度可調整"],[H,"高度可升降"]].filter(([d])=>d&&d.text===undefined&&d.min!==d.max).map(([,t])=>t);
      if(adj.length)rows+=`<div class="lb-dim-adjline">${adj.join("、")}</div>`;
    }
    if(hasSeatH)rows+=`<div class="lb-dim-seat">座高 ${dimCmText(seatH)} cm${seatH.min!==seatH.max?"（可升降）":""}</div>`;
    if(chi&&axes.every(d=>d&&d.text===undefined))rows+=`<div class="lb-dim-chi">約 ${axes.map(dimChiNum).join(" × ")} 尺</div>`;
  }
  let body;
  if(rows){
    // 示意圖照這件商品自己的寬深高比例畫（例如寬 60、深 90 的桌子會畫成比較深）
    const fig=figureKey?`<div class="lb-dim-fig">${dimFigureSvg(figureKey,{seat:hasSeatH,dims:figureDims})}</div>`:"";
    body=`<div class="lb-dim${fig?"":" no-fig"}">${fig}<div class="lb-dim-rows">${rows}</div></div>${extraHtml}`;
  }else if(extraHtml)body=extraHtml;
  // 沒填尺寸：只寫「尺寸請洽詢」，下面不再加說明（2026-12 老闆：收藏按鈕下面已經寫了怎麼問）
  else body=`<div class="lb-dim-ask"><strong>${textHtml(site.pageText,"sizeAskTitle")}</strong></div>`;
  const axesNote=hasAxes?`<small class="lb-spec-axes">${textHtml(site.pageText,"sizeAxes")}</small>`:"";
  return `<div class="lb-spec-title">${textHtml(site.pageText,"specTitle")}${axesNote}</div>${body}${customNoteHtml(product,site,hasLine)}`;
}

/* ── 顏色／款式 ─────────────────────────────────────────────────
   後台填的 options：點了會換到那個款式指定的照片，用 LINE 詢問時也會帶上選的款式 */
export function productOptions(product){return (Array.isArray(product.options)?product.options:[]).filter(o=>o&&String(o.name||"").trim())}
export function optionsHtml(product,selected=-1,pageText){
  const opts=productOptions(product);
  if(!opts.length)return "";
  const chosen=opts[selected];
  return `<div class="lb-opts">
    <div class="lb-opts-k">${textHtml(pageText,"colorOptTitle")}${chosen?`<span>：${escapeHTML(chosen.name)}</span>`:""}</div>
    <div class="lb-opts-list">${opts.map((o,i)=>`<button type="button" class="lb-opt${i===selected?" active":""}" data-opt="${i}" aria-pressed="${i===selected}"><span class="lb-opt-dot" style="background:${/^#[0-9a-f]{6}$/i.test(o.color||"")?o.color:"#d8cbb8"}"></span>${escapeHTML(o.name)}</button>`).join("")}</div>
  </div>`;
}

// 規格按鈕：樣式跟顏色一樣，只是沒有色點；一定有一個選著（預設第一個）
export function variantsHtml(product,selected=0,pageText){
  const list=productVariants(product);
  if(!list.length)return "";
  const chosen=list[selected];
  return `<div class="lb-opts lb-vars">
    <div class="lb-opts-k">${textHtml(pageText,"specOptTitle")}${chosen?`<span>：${escapeHTML(chosen.name)}</span>`:""}</div>
    <div class="lb-opts-list">${list.map((v,i)=>`<button type="button" class="lb-opt lb-var${i===selected?" active":""}" data-var="${i}" aria-pressed="${i===selected}">${escapeHTML(v.name)}</button>`).join("")}</div>
  </div>`;
}

/* ── 商品頁右側那一欄（分類、品名、價格、交期、款式、尺寸、說明、收藏按鈕、同類商品）────
   opts：{option:目前選的款式（-1＝沒選）, now:判斷特價有沒有過期用的時間, similar:同類商品} */
/* ── 詢問方式（2026-11 起的規則）─────────────────────────────────────
   網站上不到處放 LINE 按鈕。客人逛的時候按愛心收藏，選好後到收藏清單「整份用 LINE 詢價」一次問；
   直接用 LINE 的入口只留兩個：收藏清單裡的送出按鈕、頁尾「聯絡我們」。
   商品頁原本的「LINE 詢問這件商品」換成下面這顆收藏按鈕（商品頁裡收藏只有這一個入口，手機另外有底部收藏列；
   2026-12 老闆嫌「收藏」出現太多次，拿掉商品名稱旁邊的小愛心和按鈕下面的說明）。
   按鈕的字跟「已收藏」的樣子由 site.js 的 updateLbFavoriteBtn 接手更新。 */
export function askListHtml(pageText){
  return `<div class="lb-ask">
    <button type="button" class="lb-ask-btn" id="lbAskBtn" onclick="lbAskClick()">${HEART_SVG}<span>${textHtml(pageText,"askBtn")}</span></button>
  </div>`;
}
const HEART_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19.8 4.6 12.6a4.8 4.8 0 0 1 6.8-6.8l.6.6.6-.6a4.8 4.8 0 0 1 6.8 6.8z" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
/* ── 購買須知（後台「購買須知」填的問答：運送、安裝、付款、退換貨…）──────
   [{q:標題,a:內容}]，標題或內容空白的不顯示；內容是純文字，換行照樣換行 */
export function buyInfoItems(site){
  return (Array.isArray(site?.buyInfo)?site.buyInfo:[]).filter(i=>i&&String(i.q||"").trim()&&String(i.a||"").trim());
}
export function buyInfoListHtml(items){
  return items.map(i=>`<details class="buy-item"><summary>${escapeHTML(String(i.q).trim())}</summary><div class="buy-a">${escapeHTML(String(i.a).trim()).replace(/\r\n|\r|\n/g,"<br>")}</div></details>`).join("");
}

/* ── 同類商品：商品頁最下面放幾件同子分類（不夠再補同主分類）的其他商品 ──────
   照「分類管理」的順序，從這件商品的下一件開始往後取，每件商品推薦的不會都一樣 */
export function similarProducts(product,listed,catalog,n=4){
  const cmp=catalogOrderCompare(catalog);
  const rotate=(list)=>{const i=list.findIndex(p=>p.id===product.id);return i<0?list:[...list.slice(i+1),...list.slice(0,i)]};
  const same=listed.filter(p=>p.mainCat===product.mainCat&&p.subCat&&p.subCat===product.subCat).sort(cmp);
  const main=listed.filter(p=>p.mainCat===product.mainCat&&!(p.subCat&&p.subCat===product.subCat)).sort(cmp);
  return [...rotate(same),...main].filter(p=>p.id!==product.id).slice(0,n);
}
export function similarHtml(items,now=new Date(),pageText){
  if(!items.length)return "";
  return `<div class="lb-spec-title lb-similar-title">${textHtml(pageText,"similarTitle")}</div><div class="lb-similar">${items.map(p=>{
    const photo=(p.photos||[]).filter(Boolean)[0];
    const price=priceHtml(p,now);
    return `<a class="lb-sim" href="${productPath(p.id)}" data-similar="${escapeHTML(p.id)}"><span class="lb-sim-img">${photo?`<img src="${escapeHTML(normalizePhotoUrl(photo,300))}" alt="" loading="lazy">`:""}</span><span class="lb-sim-name">${nameHtml(p.name)}</span>${price?`<span class="lb-sim-price">${price}</span>`:""}</a>`;
  }).join("")}</div>`;
}

// 商品的標籤（可客製化、台製…）在商品頁顯示，商品列表的卡片上不放；順序照後台「標籤管理」
export function productBadgesHtml(product,tagDefs){
  const badges=product.badges||[];
  return tagDefsOf(tagDefs).filter(d=>badges.includes(d.key)).map(softBadgeHtml).join("");
}
function lbBadgesHtml(product,site){
  const html=productBadgesHtml(product,site.tagDefs);
  return html?`<div class="lb-badges">${html}</div>`:"";
}
// 品名上面的分類：連到那個分類頁（只收了 1、2 件的小分類也照樣連，這裡只是告訴客人它放在哪裡）
function productCatHtml(product,catalog){
  const main=mainCatOf(catalog,product.mainCat),sub=(main?.subs||[]).find(s=>s.id===product.subCat);
  const link=c=>c.hidden?`<span>${escapeHTML(c.name)}</span>`:`<a href="${escapeHTML(categoryPath(c.id))}">${escapeHTML(c.name)}</a>`;
  if(!main)return escapeHTML(mainNameOf(catalog,product.mainCat));
  return link(main)+(sub?`<span class="lt-sep" aria-hidden="true">»</span>${link(main.hidden?{...sub,hidden:true}:sub)}`:"");
}
const SHARE_SVG='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3.5M7.8 7.6 12 3.4l4.2 4.2"/><path d="M8 11H6a1.5 1.5 0 0 0-1.5 1.5V19A1.5 1.5 0 0 0 6 20.5h12a1.5 1.5 0 0 0 1.5-1.5v-6.5A1.5 1.5 0 0 0 18 11h-2"/></svg>';
/* 收藏按鈕下面三行：送貨、安裝、看實品。第三行接上店址、地圖連結和營業狀態（營業狀態由 site.js 填）。
   內容在後台「網站文字」改，填「-」就不顯示那一行 */
export function serviceLinesHtml(site){
  const c=site.contact||{},street=storeArea(c)?.street||"";
  const see=(street?`，${escapeHTML(street)}`:"")
    +(c.mapUrl?` <a href="${escapeHTML(c.mapUrl)}" target="_blank" rel="noopener">${textHtml(site.pageText,"svcMap")}</a>`:"")
    +` <span class="open-status" data-open-status hidden></span>`;
  const rows=[["svcShip",""],["svcSetup",""],["svcSee",see]].filter(([key])=>!/^[-－—]$/.test(textOf(site.pageText,key).trim()));
  return rows.length?`<dl class="lb-svc">${rows.map(([key,more])=>`<div><dt>${textHtml(site.pageText,key+"K")}</dt><dd>${textHtml(site.pageText,key)}${more}</dd></div>`).join("")}</dl>`:"";
}
// similar：同類商品（similarProducts 算好的）
export function productInfoHtml(product,site,{option=-1,variant=0,now=new Date(),similar=[]}={}){
  const desc=productDescHtml(product,site);
  const shown=productWithVariant(product,variant); // 選的規格：尺寸、價格用它的
  const price=priceHtml(shown,now);
  return `
      <div class="lb-product-cat">${productCatHtml(product,site.catalog)}</div>
      <div class="lb-title-row"><h1 class="lb-product-title" id="lbTitle">${nameHtml(product.name)}</h1><button type="button" class="lb-share" data-share aria-label="${escapeHTML(textOf(site.pageText,"shareBtn"))}" title="${escapeHTML(textOf(site.pageText,"shareBtn"))}">${SHARE_SVG}</button></div>
      ${price?`<div class="lb-product-price">${price}${activeSalePrice(shown,now)&&shown.saleEnd?`<span class="price-until">特價到 ${saleEndText(shown.saleEnd)}</span>`:""}</div>`:""}
      ${lbBadgesHtml(product,site)}
      ${product.leadTime?`<div class="lb-lead"><span class="lb-lead-k">交期</span><span>${escapeHTML(product.leadTime)}</span></div>`:""}
      ${variantsHtml(product,variant,site.pageText)}
      ${optionsHtml(product,option,site.pageText)}
      ${productSizeHtml(shown,site)}
      ${desc?`<div class="lb-spec-title lb-desc-title">${textHtml(site.pageText,"descTitle")}</div><div class="lb-product-note">${desc}</div>`:""}
      ${askListHtml(site.pageText)}
      ${serviceLinesHtml(site)}
      ${similarHtml(similar,now,site.pageText)}
    `;
}

/* ── 尺寸對照（商品頁照片最後一張、收藏清單「一起比大小」）──────────────────────
   照商品填的寬深高，用同一個比例跟房門、160 公分的大人畫在一起（畫圖在 dim-figures.js）。
   寬深高有一項沒填、讀不懂，或後台選「不顯示示意圖」的商品就不畫，回傳 "" */
function figureItemOf(product,catalog){
  const dims=product.dimensions||{},info=figureDimsOf(dims,product.specs,product.name);
  if(!(info.w&&info.d&&info.h))return null;
  const key=resolveDimFigureKey(product.dimFigure,subNameOf(catalog,product.mainCat,product.subCat),mainNameOf(catalog,product.mainCat),info);
  return key?{key,dims:info}:null;
}
export function sizeCompareHtml(product,site){
  const item=figureItemOf(product,site.catalog),t=key=>textOf(site.pageText,key);
  if(!item)return "";
  return sizeCompareSvg(item,{door:t("cmpDoor"),person:t("cmpPerson"),mine:t("cmpThis"),alt:`${t("sizeCompare")}：${t("cmpThis")} ${item.dims.h} cm、${t("cmpPerson")} 160 cm、${t("cmpDoor")} 210 cm`});
}
// items：[{product,n}]（n 是收藏清單上的第幾項）；畫得出來的不到兩件就不顯示
export function sizeLineupHtml(items,site){
  const list=items.map(({product,n})=>({n,item:figureItemOf(product,site.catalog)})).filter(x=>x.item);
  if(list.length<2)return "";
  const title=textOf(site.pageText,"favSizeTitle");
  return `<div class="fav-line"><div class="fav-line-h">${escapeHTML(title)}</div>${sizeLineupSvg(list.map(({n,item})=>({...item,label:String(n)})),{person:textOf(site.pageText,"cmpPerson"),alt:title})}</div>`;
}

/* ── 分類頁（/c/分類編號）──────────────────────────────────────────
   每個有商品的主分類、子分類各一頁，Google 才收得到「摺疊桌」「藤椅」這類搜尋。
   頁面一樣是首頁，只是一打開就選好那個分類；首頁的分類按鈕也是連到這些網址的連結。
   用分類編號當網址（後台改分類名稱，網址不會跟著變、舊連結不會壞）。 */
export function categoryPath(id){return `/c/${encodeURIComponent(id)}`}
export function categoryIdFromPath(path){
  const m=/^\/c\/([^/]+?)(?:\.html)?\/?$/.exec(path||"");
  if(!m)return null;
  try{return decodeURIComponent(m[1])}catch(e){return null}
}
// 分類編號 → {main, sub}（子分類編號也認得）；找不到回傳 null
export function categoryFromId(catalog,id){
  for(const c of catalog||[]){
    if(c.id===id)return {main:c.id,sub:null};
    const s=(c.subs||[]).find(s=>s.id===id);
    if(s)return {main:c.id,sub:s.id};
  }
  return null;
}
// 要有分類頁的分類：沒隱藏、底下有上架商品（listed 要先排好順序）
export function categoryPages(catalog,listed){
  const out=[];
  for(const c of catalog||[]){
    if(c.hidden)continue;
    const inMain=listed.filter(p=>p.mainCat===c.id);
    if(!inMain.length)continue;
    out.push({id:c.id,main:c.id,sub:null,name:c.name,mainName:c.name,products:inMain});
    for(const s of c.subs||[]){
      if(s.hidden)continue;
      const inSub=inMain.filter(p=>p.subCat===s.id);
      if(inSub.length)out.push({id:s.id,main:c.id,sub:s.id,name:s.name,mainName:c.name,products:inSub});
    }
  }
  return out;
}
// 地址裡的「○○市○○區」，分類頁的介紹、標題用（後台改地址就跟著變）
// 地址拆成縣市、區、街道；開頭的郵遞區號（例如「106 台北市…」）先拿掉，不然抓不到縣市
export function storeArea(contact){
  const raw=String(contact?.addr||"").trim(),zip=(raw.match(/^\d{3,6}/)||[""])[0];
  const addr=raw.slice(zip.length).trim();
  const m=addr.match(/^(.{2,3}?[市縣])(.{1,4}?[區鄉鎮市])/);
  return m?{city:m[1],district:m[2],street:addr.slice(m[0].length),zip}:null;
}
export function categoryPageTitle(page,contact){
  const area=storeArea(contact);
  const where=area?`${area.city.replace(/^臺/,"台").replace(/市$/,"")}${area.district}`:"";
  return `${page.name}${page.sub&&!page.name.includes(page.mainName)?`｜${page.mainName}`:""}｜${where?`${where} `:""}${SITE_NAME}`;
}
// 分類介紹：後台「分類管理」該分類有寫介紹就用它（子分類頁用子分類的），沒寫就自動湊一段
export function categoryIntro(page,contact,catalog){
  const main=mainCatOf(catalog,page.main);
  const own=page.sub?(main?.subs||[]).find(s=>s.id===page.sub)?.intro:main?.intro;
  if(typeof own==="string"&&own.trim())return own.trim();
  const area=storeArea(contact);
  const names=page.products.slice(0,3).map(p=>String(p.name||"").trim()).filter(Boolean);
  return `${SITE_NAME}的${page.name}共 ${page.products.length} 款${names.length>1?`，像是${names.join("、")}${page.products.length>names.length?"等":""}`:""}。`
    +`點商品可以看照片和尺寸${area?`；${area.city}${area.district}的門市可以看實品`:""}，喜歡的先按愛心收藏，選好再一次詢問。`;
}
// 店家的地址（不含郵遞區號），分類頁標題下面那一行用
export function storeAddress(contact){
  const area=storeArea(contact);
  return area?area.city+area.district+area.street:String(contact?.addr||"").trim();
}
// 看完一件商品、沒有「上一頁」可以回的時候（從 Google、別人傳的連結直接打開）要停在哪個分類：
// 子分類至少有 4 件才停在子分類，不然停在主分類；分類不見了或隱藏了回傳 null（就回首頁）
export function productListCategory(product,catalog,listed){
  const main=mainCatOf(catalog,product?.mainCat);
  if(!main||main.hidden)return null;
  const inMain=listed.filter(p=>p.mainCat===main.id);
  if(!inMain.length)return null;
  const sub=(main.subs||[]).find(s=>s.id===product.subCat&&!s.hidden);
  return {main:main.id,sub:sub&&inMain.filter(p=>p.subCat===sub.id).length>=4?sub.id:null};
}
// 商品列表的大標題：選了子分類時是「主分類 » 子分類」（主分類可以點，回到整個主分類）。
// 手機、電腦都一樣。前台、分類頁共用。
export function listingTitleHtml(catalog,main,sub){
  const mainName=escapeHTML(mainNameOf(catalog,main));
  if(!sub)return mainName;
  return `<a class="lt-main" href="${escapeHTML(categoryPath(main))}" data-main="${escapeHTML(main)}">${mainName}</a>`
    +`<span class="lt-sep" aria-hidden="true">»</span><span class="lt-sub">${escapeHTML(subNameOf(catalog,main,sub))}</span>`;
}
// 左邊的分類清單（手機、電腦共用）。都是連到分類頁的連結（Google 跟著連結找到分類頁），
// 前台點了不換頁，直接切換分類（site.js 攔下點擊）。
export function categoryNavHtml(catalog,listed,activeMain="全部",activeSub=null){
  const count=(main,sub)=>listed.filter(p=>(main==="全部"||p.mainCat===main)&&(!sub||p.subCat===sub)).length;
  const link=(cls,href,main,sub,label,n,active)=>
    `<a class="${cls}${active?" active":""}" href="${escapeHTML(href)}" data-main="${escapeHTML(main)}"${sub?` data-sub="${escapeHTML(sub)}"`:""}${active?' aria-current="page"':""}><span>${escapeHTML(label)}</span><span class="mono">${n}</span></a>`;
  let side="";
  for(const id of ["全部",...(catalog||[]).map(c=>c.id)]){
    const cat=id==="全部"?null:mainCatOf(catalog,id);
    const n=count(id,null);
    if(id!=="全部"&&(cat?.hidden||n===0))continue;
    const href=id==="全部"?"/":categoryPath(id);
    const label=mainNameOf(catalog,id);
    const isActive=activeMain===id;
    side+=link("cat-side-btn",href,id,null,label,n,isActive);
    if(isActive&&cat?.subs?.length){
      let subs="";
      for(const s of cat.subs){
        const sn=count(id,s.id);
        if(s.hidden||sn===0)continue;
        subs+=link("cat-sub-btn",categoryPath(s.id),id,s.id,s.name,sn,activeSub===s.id);
      }
      if(subs)side+=`<div class="cat-subs">${subs}</div>`;
    }
  }
  return side;
}
/* ── 搜尋 ───────────────────────────────────────────────────────
   照符合的程度排：名稱 > 小分類、規格 > 大分類 > 說明文字；一樣的照「分類管理」的順序。
   常見的不同寫法、不同說法也找得到（要加就加在這兩張表）；一件都沒有時改列最接近的幾件。 */
const SEARCH_SAME=[["折","摺"],["籐","藤"],["臺","台"],["傢俱","家具"],["傢具","家具"],["家俱","家具"],["櫃子","櫃"],["桌子","桌"],["椅子","椅"],["架子","架"],["椅凳","凳"],["凳子","凳"]];
const SEARCH_ALSO={"高腳椅":["吧檯椅","高腳"],"置物架":["鋁架","空架","電器架","鞋架"],"鐵架":["鋁架","空架"],"餐桌椅":["餐椅","立桌"],"茶几":["邊桌","小棋桌"],"沙發":["休閒椅"],"電腦椅":["辦公"]};
const halfWidth=s=>s.replace(/[！-～]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0)); // 全形的英數字換成半形
export function searchNorm(text){
  return SEARCH_SAME.reduce((t,[a,b])=>t.split(a).join(b),halfWidth(String(text??"")).toLowerCase().replace(/\s+/g,""));
}
// 每件商品要比對的字先整理好放著，打字時不用每個字都重算；商品或分類的資料換了會自己重算
const searchCache=new WeakMap();
function searchFields(p,catalog){
  const hit=searchCache.get(p);
  if(hit&&hit.catalog===catalog)return hit.fields;
  const variants=productVariants(p);
  const fields={
    name:searchNorm(p.name),sub:searchNorm(subNameOf(catalog,p.mainCat,p.subCat)),main:searchNorm(mainNameOf(catalog,p.mainCat)),
    vars:searchNorm(variants.map(v=>v.name).join(" ")),desc:searchNorm(productDescText(p)),
    sizes:[p.dimensions||{},...variants].flatMap(d=>[d.width,d.depth,d.height]).map(v=>parseFloat(String(v??""))).filter(Number.isFinite),
  };
  searchCache.set(p,{catalog,fields});
  return fields;
}
// 一個詞跟一件商品多符合：0＝不符合。「60」「60cm」這種數字會去比寬、深、高；一個字的詞不找說明文字（太容易碰巧有）
function wordScore(f,word,inDesc=true){
  if(!word)return 0;
  return Math.max(
    f.name.includes(word)?4:0,
    f.sub.includes(word)||f.vars.includes(word)?3:0,
    /^\d{2,3}(?:cm|公分)?$/.test(word)&&f.sizes.includes(parseInt(word,10))?3:0,
    f.main.includes(word)?2:0,
    inDesc&&word.length>1&&f.desc.includes(word)?1:0);
}
// 回傳 {list, near}；near＝沒有符合的，list 是比較接近的幾件
export function searchProducts(query,listed,catalog){
  const raw=String(query||"").trim(),whole=searchNorm(raw);
  if(!whole)return {list:[],near:false};
  const words=raw.split(/\s+/).map(searchNorm).filter(Boolean),also=(SEARCH_ALSO[whole]||[]).map(searchNorm);
  const sorted=[...listed].sort(catalogOrderCompare(catalog));
  const rank=score=>sorted.map(p=>[score(searchFields(p,catalog)),p]).filter(([s])=>s>0).sort((a,b)=>b[0]-a[0]).map(([,p])=>p);
  const list=rank(f=>{
    let s=wordScore(f,whole);
    if(words.length>1){const each=words.map(w=>wordScore(f,w));if(each.every(Boolean))s=Math.max(s,Math.min(...each)-.25)}
    for(const w of also)s=Math.max(s,wordScore(f,w,false)-.5);
    return s;
  });
  if(list.length)return {list,near:false};
  // 沒有符合的：打的字裡有「沙發」「茶几」這類說法就先列那些，再看有幾個字一樣（太常見的字不算）
  const like=Object.entries(SEARCH_ALSO).filter(([k])=>whole.includes(searchNorm(k))).flatMap(([,v])=>v.map(searchNorm));
  const chars=[...whole].filter(c=>/\p{Script=Han}/u.test(c)&&!"的家用式款型人大小尺雙單多".includes(c));
  return {near:true,list:rank(f=>{
    const t=f.name+f.sub+f.main;
    return (like.some(w=>t.includes(w))?6:0)+chars.reduce((s,c,i)=>s+(t.includes(c)?1:0)+(i&&t.includes(chars[i-1]+c)?2:0),0);
  }).slice(0,8)};
}
// 打的字就是（或包含在）某個分類的名稱時，建議清單第一行先給整個分類
export function searchCategory(query,catalog,listed){
  const q=searchNorm(query);
  if(!q)return null;
  const pages=categoryPages(catalog,listed),name=p=>searchNorm(p.name);
  const has=pages.filter(p=>name(p).includes(q)),subs=has.filter(p=>p.sub);
  return subs.find(p=>name(p)===q)||has.find(p=>name(p)===q)
    ||(subs.length===1?subs[0]:null)||has.find(p=>!p.sub) // 好幾個小分類都有這個字（「櫃」）：給大分類「收納櫃/架」
    ||subs.sort((a,b)=>b.products.length-a.products.length)[0]||null;
}
// 名稱裡符合的那幾個字標起來
export function searchMarkHtml(name,query){
  const one={"折":"摺","籐":"藤","臺":"台"},text=String(name||"");
  const fold=s=>[...halfWidth(String(s))].map(c=>one[c]||(c.toLowerCase().length===c.length?c.toLowerCase():c)).join("");
  const t=fold(text),raw=String(query||"").trim();
  for(const w of [fold(raw),searchNorm(raw)]){
    const i=w?t.indexOf(w):-1;
    if(i>=0)return escapeHTML(text.slice(0,i))+"<mark>"+escapeHTML(text.slice(i,i+w.length))+"</mark>"+escapeHTML(text.slice(i+w.length));
  }
  return escapeHTML(text);
}

// 照片的各種寬度（給瀏覽器照螢幕挑一張），不是網址的照片回傳空字串
export function buildSrcset(url,widths){
  return /^https?:\/\//i.test(url||"")?widths.map(w=>`${normalizePhotoUrl(url,w)} ${w}w`).join(", "):"";
}
// 首頁大圖：後台「首頁版面設定」上傳的照片，沒有就用列表第一件有照片的商品。每小時產生的首頁先寫好（一開始就會下載），前台再對一次
export const HERO_IMG_SIZES="(max-width:760px) 53vw, (max-aspect-ratio:1/1) 57vw, min(30vw, 360px)";
const HERO_IMG_WIDTHS=[200,300,400,500,700,900,1200];
export function heroPhotoAttrs(layout,listed,catalog){
  const custom=layout?.heroImage,first=custom?null:[...listed].sort(catalogOrderCompare(catalog)).find(p=>(p.photos||[]).length);
  const url=custom||first?.photos[0];
  if(!url)return null;
  return {src:normalizePhotoUrl(url,900),srcset:buildSrcset(url,HERO_IMG_WIDTHS),sizes:HERO_IMG_SIZES,alt:custom?"":photoAlt(first,catalog)};
}

// 分類頁一開始就畫好的商品格（沒跑程式的時候看得到、Google 也找得到每件商品的連結）。
// 前台程式載入後會用自己的版本（愛心、第二張照片…）整個換掉，所以這裡只要長得一樣就好。
const STATIC_GRID_WIDTHS=[200,280,400,500,600,800];
// 商品格照片實際顯示多寬（給瀏覽器挑哪一張尺寸的照片）：跟 site.css「視覺 3.0」商品格的欄數、左邊分類欄的寬度和空隙一起改。
// 手機：左邊分類欄 104px＋兩欄；電腦：左邊木色分類欄（含兩邊一樣寬的空隙），760～1099 三欄、～1499 四欄、～1899 五欄、再寬六欄。
// 數字是實際量出來的（2026-12 分類欄改成木色、加寬之後重量）：照片寬＝這裡算的寬，誤差 1px 內。
export const GRID_IMG_SIZES="(max-width:760px) calc(50vw - 66px), (max-width:1099px) calc(33.4vw - 107px), (max-width:1499px) calc(25vw - 87px), (max-width:1899px) calc(20vw - 74px), calc(16.67vw - 65px)";
export function staticProductCardHtml(product,catalog,now=new Date(),pageText){
  const photo=(product.photos||[]).filter(Boolean)[0];
  const srcset=buildSrcset(photo,STATIC_GRID_WIDTHS);
  const price=cardPriceHtml(product,now,pageText);
  return `<article class="product-card"><div class="product-img-wrap">${photo?`<img class="img-primary" loading="lazy" decoding="async" src="${escapeHTML(normalizePhotoUrl(photo,600))}"${srcset?` srcset="${escapeHTML(srcset)}" sizes="${GRID_IMG_SIZES}"`:""} alt="${escapeHTML(photoAlt(product,catalog))}">`:""}</div>`
    +`<div class="product-info"><div class="product-name"><a href="${escapeHTML(productPath(product.id))}">${nameHtml(product.name)}</a></div>`
    +`<div class="product-meta-row"><span class="product-size">${escapeHTML(getSizeShort(product,pageText))}</span></div>${price?`<span class="product-price">${price}</span>`:""}</div></article>`;
}

/* ── 聯繫資訊、給 Google 看的店家資料 ─────────────────────────────── */
// 聯繫資訊的小圖示（線條風格，跟網站其他圖示一致）
const CONTACT_ICONS={
  addr:'<path d="M12 21s-7-5.6-7-11.5a7 7 0 1 1 14 0C19 15.4 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  hours:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  phone:'<path d="M6.5 3.5h3l1.5 4-2 1.3a11 11 0 0 0 6.2 6.2l1.3-2 4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2z"/>',
  line:'<path d="M12 4.5c-4.7 0-8.5 3-8.5 6.8 0 3.4 3 6.2 7.1 6.7l-.4 2.5 3.6-2.6c3.6-.7 6.7-3.3 6.7-6.6 0-3.8-3.8-6.8-8.5-6.8z"/>',
  email:'<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m4 7 8 6 8-6"/>',
  fb:'<path d="M14 8.5h2.5V5H14a3.5 3.5 0 0 0-3.5 3.5V11H8v3.5h2.5V21H14v-6.5h2.5L17 11h-3V8.9c0-.2.2-.4.4-.4z"/>',
  map:'<path d="M9 4.5 3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 6.5z"/><path d="M9 4.5v13M15 6.5v13"/>'
};
const contactIcon=key=>`<svg class="contact-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${CONTACT_ICONS[key]}</svg>`;
// 聯繫資訊：一行一項（地址、營業時間、電話、LINE、信箱、Facebook），前台跟每小時產生的首頁共用
export function contactItemsHtml(c){
  const items=[
    {key:"addr",label:"地址",val:c?.addr,href:c?.mapUrl},
    {key:"hours",label:"營業時間",val:c?.hours},
    {key:"phone",label:"電話",val:c?.phone,href:c?.phone?`tel:${String(c.phone).replace(/[^\d+]/g,"")}`:null},
    {key:"line",label:"LINE",val:c?.line}, // 只顯示帳號：連到 LINE 的是上面的「LINE 詢問」大按鈕，同一區不放兩個入口
    {key:"email",label:"信箱",val:c?.email,href:c?.email?`mailto:${c.email}`:null},
    {key:"fb",label:"Facebook",val:c?.fbUrl?"信通家俱行 粉絲專頁":"",href:c?.fbUrl}
  ].filter(item=>item.val);
  return items.map(item=>{
    const sameTab=/^(tel|mailto):/.test(item.href||"");
    const lead=item.key==="phone"?"phone":item.key==="line"?"line_friend":"";
    const valueHtml=item.href?`<a href="${escapeHTML(item.href)}"${sameTab?"":' target="_blank" rel="noopener"'}${lead?` data-lead="${lead}"`:""}>${escapeHTML(item.val)}</a>`:escapeHTML(item.val);
    return `<div class="contact-row"><dt>${contactIcon(item.key)}${escapeHTML(item.label)}</dt><dd>${valueHtml}</dd></div>`;
  }).join("");
}
// 聯繫我們的大按鈕：LINE 詢問（主要）、打電話、Google 地圖導航；沒填的就不放
export function contactActionsHtml(c){
  return [
    c?.lineUrl&&`<a class="contact-btn contact-btn--primary" href="${escapeHTML(c.lineUrl)}" target="_blank" rel="noopener" data-lead="line_friend">${contactIcon("line")}LINE 詢問</a>`,
    c?.phone&&`<a class="contact-btn" href="${escapeHTML(`tel:${String(c.phone).replace(/[^\d+]/g,"")}`)}" data-lead="phone">${contactIcon("phone")}打電話</a>`,
    c?.mapUrl&&`<a class="contact-btn" href="${escapeHTML(c.mapUrl)}" target="_blank" rel="noopener">${contactIcon("map")}地圖導航</a>`
  ].filter(Boolean).join("");
}
// 台灣電話 → 國際格式（02-2705-3858 → +886-2-2705-3858），Google 比較好認
function intlPhone(phone){
  const d=String(phone||"").replace(/[^\d+]/g,"");
  if(!d)return undefined;
  if(d.startsWith("+"))return d;
  return d.startsWith("0")?`+886-${String(phone).trim().replace(/^0/,"").replace(/\s+/g,"-")}`:String(phone).trim();
}
// 營業時間：看得懂「全年無休／每天／每日 10:00-21:00」這種每天都一樣的寫法才回傳 {open:"10:00",close:"21:00"}；
// 看不懂（例如每天時間不一樣、有公休日）回傳 null。給 Google 的時間、網站上的「營業中」都用這一份，看不懂就都不放，不要給錯的
export function dailyHours(hours){
  const text=String(hours||"");
  const t=text.match(/(\d{1,2})[:：](\d{2})\s*[-–—~～至到]\s*(\d{1,2})[:：](\d{2})/);
  if(!t||!/全年無休|每天|每日|天天/.test(text)||/休(?!.*無休)|公休|店休/.test(text.replace(/全年無休/g,"")))return null;
  const [h1,m1,h2,m2]=t.slice(1).map(Number);
  if(h1>24||h2>24||m1>59||m2>59)return null;
  const hm=(h,m)=>`${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}`;
  return {open:hm(h1,m1),close:hm(h2,m2)};
}
function openingHoursSpec(hours){
  const d=dailyHours(hours);
  if(!d)return undefined;
  return [{"@type":"OpeningHoursSpecification",
    dayOfWeek:["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"],
    opens:d.open,closes:d.close}];
}
// 現在有沒有開（照台北時間算，客人在國外看也一樣）：回傳 {open:true/false, text:"營業中・今天開到 21:00"}；
// 營業時間看不懂就回傳 null（網站上就不顯示）。開到半夜過後（例如 10:00-02:00）也算得對
export function openStatus(hours,now=new Date(),pageText){
  const d=dailyHours(hours);
  if(!d)return null;
  const toMin=t=>{const [h,m]=t.split(":").map(Number);return h*60+m};
  const tw=new Date(now.getTime()+8*3600e3); // 台北是 UTC+8，沒有日光節約時間
  const cur=tw.getUTCHours()*60+tw.getUTCMinutes();
  const o=toMin(d.open),c=toMin(d.close);
  if(o===c)return {open:true,text:textOf(pageText,"statusOpen",{vars:{time:d.close}})}; // 24 小時
  const isOpen=o<c?cur>=o&&cur<c:cur>=o||cur<c;
  if(isOpen)return {open:true,text:textOf(pageText,"statusOpen",{vars:{time:d.close}})};
  // 沒開：還沒到今天的開門時間＝「今天幾點開門」；已經過了打烊時間＝「明天幾點開門」
  return {open:false,text:textOf(pageText,cur<o?"statusLater":"statusClosed",{vars:{time:d.open}})};
}
// 門市在地圖上的位置（Google 地圖上對著店按右鍵拿到的經緯度）。搬家的話記得改這裡
const STORE_GEO={latitude:25.032357,longitude:121.554016};
export function storeJsonLd(contact,{image}={}){
  const c=contact||{};
  const area=storeArea(c);
  const data={
    "@context":"https://schema.org",
    "@type":"FurnitureStore",
    "@id":`${SITE_ORIGIN}/#store`,
    name:SITE_NAME,
    alternateName:"HsinTong Furniture",
    url:`${SITE_ORIGIN}/`,
    image:image||`${SITE_ORIGIN}/og-image.jpg`,
    logo:`${SITE_ORIGIN}/icon-512.png`,
    telephone:intlPhone(c.phone),
    email:c.email||undefined,
    address:c.addr?{"@type":"PostalAddress",
      streetAddress:area?area.street:c.addr,
      addressLocality:area?.district,addressRegion:area?.city,postalCode:area?.zip||undefined,addressCountry:"TW"}:undefined,
    geo:{"@type":"GeoCoordinates",...STORE_GEO},
    openingHoursSpecification:openingHoursSpec(c.hours),
    hasMap:c.mapUrl||undefined,
    sameAs:[c.fbUrl,c.lineUrl].filter(Boolean)
  };
  const clean=v=>{
    if(Array.isArray(v))return v.length?v:undefined;
    if(v&&typeof v==="object"){
      const o=Object.fromEntries(Object.entries(v).map(([k,x])=>[k,clean(x)]).filter(([,x])=>x!==undefined));
      return o;
    }
    return v===""||v==null?undefined:v;
  };
  return clean(data);
}
