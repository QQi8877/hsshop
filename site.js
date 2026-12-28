/* ═══ site.js：前台主程式（首頁、商品頁 p/*.html、分類頁 c/*.html 共用）═══════════════════
   原本整段寫在 index.html 裡，2026-11 抽出來：每個自動產生的頁面不用再各帶一份，瀏覽器可以快取，
   改程式也只要讀這一個檔。樣式在 site.css（2026-12 從 index.html 的 <style> 搬出來）。
   規則與「改哪裡」對照見 _docs/ARCHITECTURE.md。改了這個檔案，index.html 裡引用它的 ?v= 要加一。
   HTML 上的 onclick 只能呼叫掛在 window 上的函式：新增時加進下面 Object.assign(window,{...}) 那份清單。 */
// 價格、尺寸、商品說明、商品頁右側那一欄的顯示規則跟後台、自動產生的商品頁共用同一份：shop-render.js
// （尺寸示意圖在它 import 的 dim-figures.js；改了這兩個檔案要把 ?v= 加一，見檔案開頭說明）。
// 網址用 / 開頭：每件商品的網頁在 /p/ 底下，相對路徑會找錯地方。
import{listingTitleHtml,textOf,textHtml,nameHtml,SITE_NAME,SITE_ORIGIN,escapeHTML,normalizeProduct,productPath,isListedProduct,catalogOrderCompare,mainNameOf,subNameOf,normalizePhotoUrl,buildSrcset,heroPhotoAttrs,tagDefsOf,getSizeSummary,getSizeShort,activeSalePrice,productVariants,productWithVariant,cardPriceHtml,priceDigits,productOptions,productInfoHtml,buyInfoItems,buyInfoListHtml,similarProducts,photoAlt,categoryPath,categoryIdFromPath,categoryFromId,categoryPageTitle,categoryIntro,categoryNavHtml,productListCategory,searchProducts,searchCategory,searchMarkHtml,sizeCompareHtml,sizeLineupHtml,storeAddress,contactItemsHtml,contactActionsHtml,openStatus,GRID_IMG_SIZES}from"/shop-render.js?v=30";

const firebaseConfig={
  apiKey:"AIzaSyBssTXYLERqDDcuW62MkGxdydPR_hfMBrw",
  authDomain:"hsshop-10bd9.firebaseapp.com",
  projectId:"hsshop-10bd9",
  storageBucket:"hsshop-10bd9.firebasestorage.app",
  messagingSenderId:"693625648338",
  appId:"1:693625648338:web:7460e5aa1c5e9e55b1a90b"
};
/* ── Firebase Firestore 整合 ────────────────────────────────────────
   Firebase 的程式（www.gstatic.com）等真的要讀資料時才載入（上面 <head> 的 modulepreload 已經提早
   開始下載）：下面的程式不用等它就能先跑，回訪客人的快取、第一次來的客人的 site.json 馬上就能畫出
   商品；Firebase 載不下來時也只是拿不到最新資料，網頁其他部分照常運作。
   前台只需要「讀一次、顯示」，不需要即時監聽也不需要離線快取，所以用
   firebase-firestore-lite（純 REST 呼叫，沒有 WebChannel 長輪詢）：完整版 SDK
   為了維持背景即時同步／離線快取會開一條 Listen/channel 長連線，在慢速網路
   下這條連線的交握可能拖到 10~20 秒以上，直接卡住首頁大圖（LCP）；lite 版
   沒有這條連線，一個 fetch 打完就結束，換到的代價是回訪客人不會有本機快取
   （每次都重新下載），但對於這種偶爾才逛一次的傢俱型錄網站，換取穩定的首次
   載入速度比較划算。 */
const SITE_DOC="hsshop-10bd9";
let firestorePromise=null;
function firestore(){
  if(!firestorePromise)firestorePromise=Promise.all([
    import("https://www.gstatic.com/firebasejs/11.8.1/firebase-app.js"),
    import("https://www.gstatic.com/firebasejs/11.8.1/firebase-firestore-lite.js")
  ]).then(([app,fs])=>({fs,db:fs.getFirestore(app.initializeApp(firebaseConfig))}));
  return firestorePromise;
}
const siteDoc=({fs,db},...path)=>fs.doc(db,"sitedata",SITE_DOC,...path);
const WISHLIST_TTL_MS=30*24*60*60*1000; // 心願清單短碼超過 30 天視為過期
// 清單裡的一件（存進資料庫、從資料庫或網址讀回來都過一次）：只留認得的欄位、限制長度，數量 1～99
function wishlistItem(raw){
  if(!raw||typeof raw!=="object")return null;
  const id=String(raw.id??"").trim().slice(0,64);
  if(!id)return null;
  const str=(v,max)=>String(v??"").trim().slice(0,max);
  const qty=Math.min(99,Math.max(1,parseInt(raw.qty,10)||1));
  return {id,qty,note:str(raw.note,200),spec:str(raw.spec,60),color:str(raw.color,60)};
}
const Storage={
  // 心願清單打包連結：把收藏清單存成一筆短碼文件，網址只要帶短碼，
  // 不管收藏幾件商品，連結長度都固定很短。短碼由呼叫的地方先產生（見 wishlistLink）。
  // 文件內容：ids（商品 id，後台「詢價熱度」看這個）＋ items（每件的數量、備註、選的規格和顏色，打開連結時照客人選的顯示）。
  // 資料庫的權限設定如果只收 ids、createdAt（items 被擋）：退回只存 ids，連結照樣能用，只是看不到數量那些。
  async saveWishlist(code,items){
    const f=await firestore();
    const ref=siteDoc(f,"wishlists",code),ids=items.map(i=>i.id);
    try{
      await f.fs.setDoc(ref,{ids,items,createdAt:Date.now()});
    }catch(e){
      if(!/permission/i.test(`${e.code||""} ${e.message||""}`))throw e;
      await f.fs.setDoc(ref,{ids,createdAt:Date.now()});
    }
  },
  // 回傳 [{id,qty,note,spec,color}]（舊的清單只有 ids：數量當 1、其他空白）；過期或找不到回傳 null
  async getWishlist(code){
    try{
      const f=await firestore();
      const snap=await f.fs.getDoc(siteDoc(f,"wishlists",code));
      if(!snap.exists())return null;
      const data=snap.data();
      if(!data.createdAt||Date.now()-data.createdAt>WISHLIST_TTL_MS)return null;
      if(Array.isArray(data.items)&&data.items.length)return data.items.map(wishlistItem).filter(Boolean);
      return Array.isArray(data.ids)?data.ids.map(id=>wishlistItem({id})).filter(Boolean):null;
    }catch(e){
      console.warn("心願清單讀取失敗",e);
      return null;
    }
  },
  // 商品各自存成一份文件（sitedata/{SITE_DOC}/products/{id}），避免全站塞進單一文件撞到
  // Firestore 每份文件 1MB 的上限（商品一多、照片一多很容易超過）。
  // catalog／contact／pageText 資料量小，仍合併存在主文件裡。
  // 商品文件本身只存封面照（photos[0]）＋ photoCount，完整的多張照片另外存在
  // products/{id}/gallery/full 子文件，只有真的需要看全部照片時（滑鼠移過、開燈箱、
  // 編輯商品）才讀取，避免首頁一次把所有商品的所有照片都抓下來拖慢載入。
  async getGallery(id){
    try{
      const f=await firestore();
      const snap=await f.fs.getDoc(siteDoc(f,"products",id,"gallery","full"));
      return snap.exists()?(snap.data().photos||[]).filter(Boolean):[];
    }catch(e){
      console.warn("圖庫讀取失敗",e);
      return [];
    }
  },
  // meta（catalog/contact/pageText/layout）跟商品清單分開抓：meta 文件很小，不用被商品
  // 這個大集合卡住——meta 一回來就能先把首頁大圖、聯繫資訊等畫面準備好，不用整頁等
  // 商品資料到齊才有東西可以畫，改善首次有內容顯示的速度。
  async getMeta(){
    try{
      const f=await firestore();
      const snap=await f.fs.getDoc(siteDoc(f));
      return snap.exists()?snap.data():null;
    }catch(e){
      console.warn("網站設定讀取失敗",e);
      return null;
    }
  },
  // 注意：只回傳 status=="active" 的商品，不是完整商品清單（封存、垃圾桶裡的都不會拿到）。
  async getActiveProducts(){
    try{
      // 前台只顯示上架中的商品，已下架（status:"archived"）的一律不需要，直接在
      // 伺服器端濾掉，不用把它們的資料（含縮圖）也下載下來、進了瀏覽器才丟棄。
      const f=await firestore();
      const snap=await f.fs.getDocs(f.fs.query(f.fs.collection(f.db,"sitedata",SITE_DOC,"products"),f.fs.where("status","==","active")));
      return snap.docs.map(d=>d.data());
    }catch(e){
      console.warn("商品清單讀取失敗",e);
      return null;
    }
  },
  // since 之後改過的商品（上架、封存、垃圾桶都會拿到，呼叫的地方自己分）。後台每次存商品都會記 updatedAt。
  async getProductsChangedSince(since){
    try{
      const f=await firestore();
      const snap=await f.fs.getDocs(f.fs.query(f.fs.collection(f.db,"sitedata",SITE_DOC,"products"),f.fs.where("updatedAt",">",since)));
      return snap.docs.map(d=>d.data());
    }catch(e){
      console.warn("商品更新讀取失敗",e);
      return null;
    }
  }
};
/* 最新的上架商品清單。
   /data/site.json 是每小時從資料庫匯出一次的全部上架商品（_tools/build-pages.mjs）：拿它當底，
   只向資料庫要「它之後改過的商品」，換掉、補上、拿掉（封存或丟垃圾桶）。這樣每位客人只讀 1～2 筆，
   不用每次把整份商品清單重讀一遍（資料庫按讀取筆數算免費額度，以前一位客人就要讀 60 多筆）；
   老闆在後台改的東西照樣馬上看得到。
   比對用的是 site.json 裡最新的 updatedAt（後台存檔那台裝置的時間）。極少數情況會晚一點才看到：
   老闆用兩台時間差很多的裝置前後改、或在後台永久刪除上架中的商品（後台只能刪垃圾桶裡的）；
   最晚到下次每小時更新就會對。
   site.json 讀不到、格式不對時，照舊整份讀。失敗回傳 null。 */
async function loadFreshProducts(){
  const snap=window.__siteData?await window.__siteData.catch(()=>null):null;
  const base=snap&&Array.isArray(snap.products)&&snap.products.length?snap.products.filter(p=>p&&p.id&&p.status==="active"):null;
  const since=base?Math.max(0,...base.map(p=>typeof p.updatedAt==="number"?p.updatedAt:0)):0;
  if(!base||!since)return Storage.getActiveProducts();
  const changed=await Storage.getProductsChangedSince(since);
  if(!changed)return null;
  const byId=new Map(base.map(p=>[p.id,p]));
  for(const p of changed){
    if(!p||!p.id)continue;
    // 新增日期（createdAt）：以前建立的商品自己沒有記，是每小時更新時從資料庫查出來寫進 site.json 的，換成最新內容時要留著
    if(p.status==="active")byId.set(p.id,{createdAt:byId.get(p.id)?.createdAt??0,...p});else byId.delete(p.id);
  }
  return [...byId.values()];
}
/* ─────────────────────────────────────────────────────────────── */
// firestore-lite 刻意不做離線快取（見下方啟動流程註解），這裡自己補一層很輕量的
// stale-while-revalidate：回訪客人先看到「上次抓到的樣子」，Firebase 資料回來後
// 再原地換新，不用整頁乾等。
const SWR_CACHE_KEY="xintong_furniture_swr_cache_v1";
const SWR_CACHE_MAX_AGE_MS=7*24*60*60*1000; // 快取超過 7 天就不用，避免久久沒改版的舊資料被誤當最新
const DEFAULT_CATALOG=[
  {id:"cat-bed",name:"寢具",subs:[{id:"sub-bed-frame",name:"床架"},{id:"sub-bed-mattress",name:"床墊"},{id:"sub-bed-head",name:"床頭板"},{id:"sub-bed-side",name:"床邊桌"}]},
  {id:"cat-table",name:"桌子",subs:[{id:"sub-tbl-dining",name:"餐桌"},{id:"sub-tbl-coffee",name:"茶几／邊桌"},{id:"sub-tbl-desk",name:"書桌／工作桌"},{id:"sub-tbl-dressing",name:"梳妝台"}]},
  {id:"cat-chair",name:"椅子",subs:[{id:"sub-chr-dining",name:"餐椅"},{id:"sub-chr-sofa",name:"沙發"},{id:"sub-chr-lounge",name:"單人休閒椅"},{id:"sub-chr-office",name:"辦公椅"}]},
  {id:"cat-storage",name:"收納櫃／架",subs:[{id:"sub-sto-wardrobe",name:"衣櫃"},{id:"sub-sto-bookshelf",name:"書架／展示架"},{id:"sub-sto-tv",name:"電視櫃"},{id:"sub-sto-shoe",name:"鞋櫃"}]}
];
function sampleSvg(title,color1,color2){
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="675" viewBox="0 0 900 675">
    <rect width="900" height="675" fill="${color1}"/>
    <rect x="0" y="460" width="900" height="215" fill="#ded0bd"/>
    <rect x="160" y="290" width="580" height="145" rx="26" fill="${color2}"/>
    <rect x="205" y="225" width="210" height="125" rx="24" fill="#a4937d"/>
    <rect x="485" y="225" width="210" height="125" rx="24" fill="#bba886"/>
    <rect x="210" y="426" width="36" height="94" rx="10" fill="#5b5144"/>
    <rect x="654" y="426" width="36" height="94" rx="10" fill="#5b5144"/>
    <text x="450" y="590" fill="#4f463a" font-family="Arial" font-size="36" text-anchor="middle">${title}</text>
  </svg>`;
  return "data:image/svg+xml;charset=UTF-8,"+encodeURIComponent(svg);
}
function uid(){return Math.random().toString(36).slice(2,10)}
const DEFAULT_STATE={
  catalog:structuredClone(DEFAULT_CATALOG),
  activeMain:"全部",
  activeSub:null,
  favorites:[],
  // 商品一律從 Firebase 讀取；讀取失敗時顯示「暫時載入不了」，不顯示任何範例商品
  products:[],
  // 平常以後台「聯繫資訊」存的資料為準；這裡只有 Firebase 讀取失敗時才會用到，
  // 所以放真實的店家資訊（後台改了聯繫資訊時記得也更新這裡），避免客人看到錯的電話或 LINE
  contact:{
    addr:"台北市大安區文昌街184號",
    phone:"02-2705-3858",
    line:"@833pzizi",
    hours:"全年無休，每天 10:00-21:00",
    email:"service@hsintong.cc",
    fbUrl:"https://www.facebook.com/people/%E4%BF%A1%E9%80%9A%E5%AE%B6%E4%BF%B1%E8%A1%8C-HsinTong/100063577046106/?locale=zh_TW",
    lineUrl:"https://lin.ee/YiaZm7f",
    mapUrl:"https://maps.app.goo.gl/YVk7GoeiY2WKJWA86"
  },
  pageText:{},
  tagDefs:[]
};
let state=structuredClone(DEFAULT_STATE);
/* ── 分類頁（/c/分類編號）：一打開就選好那個分類 ───────────────────
   分類資料（後台的分類管理）要等讀進來才知道編號是哪個分類，所以先記著，畫分類按鈕前再套用 */
const routeCategoryId=categoryIdFromPath(location.pathname)||(location.hash.match(/^#cat-(.+)$/)||[])[1]||null;
let routeCategoryDone=!routeCategoryId;
function applyRouteCategory(){
  if(routeCategoryDone)return;
  const hit=categoryFromId(state.catalog,routeCategoryId);
  if(!hit)return;
  routeCategoryDone=true;
  state.activeMain=hit.main;
  state.activeSub=hit.sub;
  // 舊格式（#cat-分類編號，分類頁還沒產生好時 404 頁轉過來的）換成正式網址
  if(location.hash.startsWith("#cat-")){try{history.replaceState(history.state,"",categoryPath(routeCategoryId))}catch(e){}}
}
// 目前選的分類對應的網址、網頁標題（「全部」就是首頁）
function currentCategoryPage(){
  if(state.activeMain==="全部")return null;
  const id=state.activeSub||state.activeMain;
  const name=state.activeSub?getSubName(state.activeMain,state.activeSub):getMainName(state.activeMain);
  const products=listedProducts().filter(p=>p.mainCat===state.activeMain&&(!state.activeSub||p.subCat===state.activeSub)).sort(catalogOrderCompare(state.catalog));
  return {id,main:state.activeMain,sub:state.activeSub,name,mainName:getMainName(state.activeMain),products};
}
function listUrl(){const page=currentCategoryPage();return page?categoryPath(page.id):"/"}
function listTitle(){const page=currentCategoryPage();return page?categoryPageTitle(page,state.contact):HOME_TITLE}
// 客人自己點分類：換分類、網址跟著換（分享、重新整理都還在這個分類），不另外記一筆瀏覽紀錄
function setCategory(main,sub=null){
  resetSearchBox(); // 選了分類就離開搜尋，不然標題寫桌子、下面還是搜尋結果
  state.activeMain=main;
  state.activeSub=sub;
  listFilter={tags:[],sort:"default"}; // 篩選只對這一頁，換分類就清掉
  if(main==="全部"&&document.body.classList.contains("cat-landing")){document.body.classList.remove("cat-landing");renderHeroPhoto()}
  renderCategories();
  renderProducts();
  rerunScrollJobs();
  if(isLightboxOpen())return;
  const url=listUrl();
  if(location.pathname!==url||location.hash)replaceView(url);
  document.title=listTitle();
}
let searchQuery="";
let productsLoadFailed=false;
// 依實際版面大小提供多種寬度，讓瀏覽器依裝置螢幕寬度/DPR自己挑最合適的檔案，
// 避免手機版小卡片還是抓桌面版用的大尺寸圖（PageSpeed「圖片解析度過大」建議）。
// 商品卡片（列表封面／滑鼠移過的第二張）跟首頁大圖分別對應兩組不同的顯示尺寸，
// 各自的呼叫點共用同一份陣列，之後要調整最小寬度只要改這裡一個地方。
// sizes：照片在畫面上實際顯示的寬度（實測各種螢幕寬度量出來的），瀏覽器依這個加上螢幕解析度挑剛好夠用的尺寸，
// 寫太大會下載用不到的大圖（PageSpeed「圖片大小適中」）。版面改了寬度要跟著改。
const GRID_IMG_WIDTHS=[200,280,400,500,600,800]; // 商品格的 sizes（GRID_IMG_SIZES）跟分類頁靜態商品格共用，在 shop-render.js
const PICK_IMG_WIDTHS=[200,300,450,600,800];
// 本月選品、首頁大圖：首頁第二塊／大圖跟著畫面高度縮放（index.html「首頁四大區塊」），直立的平板也是上下排、兩欄（2026-11 實測）
const PICK_IMG_SIZES="(max-width:760px) 38vw, (max-width:860px) 41vw, (max-aspect-ratio:1/1) 41vw, min(22vw, 290px)";
// 有滑鼠的裝置才先下載商品卡片的第二張照片（滑鼠移過去才看得到）；手機沒有「移過去」，
// 不先下載，省一半的照片流量
const CAN_HOVER=window.matchMedia("(hover:hover)").matches;
function getMainName(id){return mainNameOf(state.catalog,id)}
function getSubName(mainId,subId){return subNameOf(state.catalog,mainId,subId)}
function toast(msg,dur=2200){
  const el=document.getElementById("toast");
  el.textContent=msg;
  // 收藏清單打開時放在它下面那排按鈕的上方，才不會被蓋住
  el.style.bottom=isFavoritesOpen()?document.getElementById("favoritesFooter").offsetHeight+16+"px":"";
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer=setTimeout(()=>el.classList.remove("show"),dur);
}
function openModal(id){document.getElementById(id).classList.add("open")}
function closeModal(id){document.getElementById(id).classList.remove("open")}
// HTML 上標了 data-page-field 的字換成後台「網站文字」填的（沒填＝預設文字，清單在 shop-render.js 的 TEXT_FIELDS）
function applyPageText(){
  document.querySelectorAll("[data-page-field]").forEach(el=>{
    const key=el.dataset.pageField,val=textOf(state.pageText,key);
    // 有換行或 **粗體** 的字要用 HTML 寫（換行變 <br>）；一般的字照舊用純文字寫
    if(/\n|\*\*/.test(val)){const html=textHtml(state.pageText,key);if(el.innerHTML!==html)el.innerHTML=html;return}
    // 值跟畫面上現有的文字一樣就不要動：textContent= 就算寫入相同的字串，
    // 也會整個文字節點砍掉重建，逼瀏覽器重新畫一次——如果這時候自架字型
    // 剛好已經下載完成，就會從「開頁瞬間的備援字體」變成「Noto 字型」，
    // 造成沒有實際內容變化、卻看起來像字體中途切換的閃爍。
    if(el.textContent!==val)el.textContent=val;
  });
  fitSearchHint();
}
function applyLayoutVisibility(){
  // 後台「首頁版面設定」的顯示/隱藏開關；沒設定過（undefined）一律預設顯示
  const picks=document.getElementById("picks");
  const catTiles=document.getElementById("catTiles");
  const showPicks=state.layout?.showPicks!==false,showTiles=state.layout?.showCatTiles!==false;
  if(picks)picks.style.display=showPicks?"":"none";
  if(catTiles)catTiles.style.display=showTiles?"":"none";
  // 首頁第二塊（index.html「首頁四大區塊」）：只剩一樣時另一樣的空間讓出來，兩樣都關就整塊不放
  const b2=document.getElementById("homeB2");
  if(b2){b2.classList.toggle("b2-no-picks",!showPicks);b2.classList.toggle("b2-no-tiles",!showTiles);b2.classList.toggle("b2-none",!showPicks&&!showTiles)}
}

// 顧客看得到的商品：上架中，而且主分類、子分類都沒有在後台「分類管理」設成隱藏。
// 隱藏分類的商品不出現在任何列表、搜尋、本月選品、分類磚（直接用商品網址打開還是看得到）
function listedProducts(){return state.products.filter(p=>isListedProduct(p,state.catalog))}
function mainCount(id){return listedProducts().filter(p=>p.mainCat===id).length}
function renderCategories(){
  applyRouteCategory();
  // 分類按鈕是連到分類頁的連結（shop-render.js，跟每小時產生的分類頁同一份），點擊在下面統一攔下來
  const searching=!!searchQuery.trim(); // 搜尋的是全部商品，左邊就選「全部」
  document.getElementById("catSidebar").innerHTML=categoryNavHtml(state.catalog,listedProducts(),searching?"全部":state.activeMain,searching?null:state.activeSub);
  scheduleTabPill();
}
// 左邊分類清單選中的底色：記住上一次的位置，重畫之後從舊位置滑到新點的那顆。
// 滑動用 Web Animations 播，不用先放回舊位置再逼瀏覽器重排（Google 的 INP 指標看的就是點下去到畫面更新要多久）
let tabPillPos=null;
function syncTabPill(animate){
  const side=document.getElementById("catSidebar"),active=side.querySelector(":scope > .cat-side-btn.active");
  let pill=side.querySelector(":scope > .tab-pill");
  if(!active||!side.offsetWidth){
    pill?.remove();
    side.classList.remove("has-pill");
    tabPillPos=null;
    return;
  }
  const pos={x:active.offsetLeft,y:active.offsetTop,w:active.offsetWidth,h:active.offsetHeight},prev=tabPillPos;
  const radius=getComputedStyle(active).borderRadius;
  if(!pill){
    pill=document.createElement("span");
    pill.className="tab-pill";
    pill.setAttribute("aria-hidden","true");
    side.prepend(pill);
  }
  const frame=p=>({transform:`translate(${p.x}px,${p.y}px)`,width:p.w+"px",height:p.h+"px"});
  Object.assign(pill.style,frame(pos),{borderRadius:radius});
  side.classList.add("has-pill");
  tabPillPos=pos;
  if(!animate||!prev||prefersReducedMotion())return;
  if(prev.x!==pos.x||prev.y!==pos.y||prev.w!==pos.w||prev.h!==pos.h)pill.animate([frame(prev),frame(pos)],{duration:250,easing:"cubic-bezier(.22,1,.36,1)"});
}
// 等這次點擊的工作（含重畫商品格）做完、下一個畫面要畫之前才量位置，不在點擊當下逼瀏覽器排版
let tabPillFrame=0;
function scheduleTabPill(){
  if(!tabPillFrame)tabPillFrame=requestAnimationFrame(()=>{tabPillFrame=0;syncTabPill(true)});
}
// 視窗大小變了、字型載入完，按鈕寬度位置會變：直接對齊，不播滑動
let tabPillResizeTimer=null;
window.addEventListener("resize",()=>{clearTimeout(tabPillResizeTimer);tabPillResizeTimer=setTimeout(()=>syncTabPill(false),120)});
document.fonts?.ready.then(()=>syncTabPill(false));
/* ── 搜尋 ─────────────────────────────────────────────────────────
   停手 0.18 秒後，下面的列表換成結果（標題寫「搜尋「○○」找到 N 件」），搜尋框下面同時跳出建議（整個分類、最符合的幾件）。
   選了分類、按「首頁」就離開搜尋；注音還沒選好字之前先不搜。找得到什麼、怎麼排在 shop-render.js 的 searchProducts。 */
const searchInput=document.getElementById("productSearch"),searchClearBtn=document.getElementById("searchClearBtn");
let searchTimer=0,searchWasEmpty=true,searchTrackTimer=0,lastTrackedSearch="";
// 手機上搜尋框很窄，完整的提示字放不下（會被切成「搜尋商品名」），換短的
const searchNarrow=window.matchMedia("(max-width:760px)");
function fitSearchHint(){
  const hint=textOf(state.pageText,searchNarrow.matches?"searchHintShort":"searchHint");
  if(searchInput.placeholder!==hint)searchInput.placeholder=hint;
}
searchNarrow.addEventListener?.("change",fitSearchHint);
fitSearchHint();
function onSearchInput(event){
  if(event?.isComposing&&/[\u3105-\u312f]/.test(searchInput.value))return; // 注音還在拼
  if(!searchTimer)searchWasEmpty=!searchQuery.trim(); // 這一波打字之前是空的，才要把畫面帶到商品列表
  searchClearBtn.style.display=searchInput.value?"block":"none";
  clearTimeout(searchTimer);
  searchTimer=setTimeout(runSearch,180); // 重畫商品格不便宜，停手後才畫，打字才不會卡
  // 停手 1.5 秒才記一次搜尋，打字途中的半個詞不算
  clearTimeout(searchTrackTimer);
  searchTrackTimer=setTimeout(()=>{
    const term=searchQuery.trim();
    if(term&&term!==lastTrackedSearch){lastTrackedSearch=term;track("search",{search_term:term})}
  },1500);
}
searchInput.addEventListener("input",onSearchInput);
searchInput.addEventListener("compositionend",()=>onSearchInput());
function runSearch(){
  clearTimeout(searchTimer);searchTimer=0;
  const was=!!searchQuery.trim();
  searchQuery=searchInput.value;
  const now=!!searchQuery.trim();
  if(was!==now){listFilter={tags:[],sort:"default"};renderCategories()} // 開始搜尋、清空：篩選從頭來，左邊分類跟著換
  renderProducts();
  suggest.show();
  if(now&&searchWasEmpty)document.getElementById("categories").scrollIntoView({behavior:"smooth"});
}
// 清掉搜尋框（不重畫列表，呼叫的地方自己畫）
function resetSearchBox(){
  clearTimeout(searchTimer);clearTimeout(searchTrackTimer);searchTimer=0;
  searchQuery="";searchInput.value="";searchClearBtn.style.display="none";
  suggest.close();
}
function clearSearch(){
  resetSearchBox();
  listFilter={tags:[],sort:"default"};
  renderCategories();
  renderProducts();
}
/* 打字時的建議：第一行是整個分類，接著最符合的幾件商品，最後一行看全部。↑↓ 選、Enter 打開、Esc 收起，離開搜尋框也會收起來 */
const suggest=(()=>{
  const box=document.createElement("div");
  box.className="search-sug";box.id="searchSug";box.hidden=true;box.setAttribute("role","listbox");box.setAttribute("aria-label",searchInput.getAttribute("aria-label")||"");
  document.querySelector("nav").append(box);
  const rows=()=>[...box.children],isOpen=()=>!box.hidden;
  let at=-1;
  function mark(i){
    at=i;rows().forEach((row,k)=>row.setAttribute("aria-selected",String(k===i)));
    if(i<0)searchInput.removeAttribute("aria-activedescendant");
    else{searchInput.setAttribute("aria-activedescendant",rows()[i].id);rows()[i].scrollIntoView({block:"nearest"})}
  }
  function close(){if(!isOpen())return;box.hidden=true;box.textContent="";searchInput.setAttribute("aria-expanded","false");mark(-1)}
  function show(){
    const q=searchInput.value.trim();
    if(!q||document.activeElement!==searchInput){close();return}
    const listed=listedProducts(),{list,near}=searchProducts(q,listed,state.catalog),cat=searchCategory(q,state.catalog,listed);
    if(!cat&&(near||!list.length)){close();return}
    const t=(key,vars)=>escapeHTML(textOf(state.pageText,key,{vars}));
    const row=(cls,data,inner)=>`<div class="sug-row${cls}" role="option" aria-selected="false"${data}>${inner}</div>`;
    let html=cat?row(" sug-cat",` data-main="${escapeHTML(cat.main)}"${cat.sub?` data-sub="${escapeHTML(cat.sub)}"`:""}`,`<span class="sug-name">${searchMarkHtml(cat.name,q)}</span><small>${t("searchCat",{n:cat.products.length})}</small>`):"";
    if(!near&&list.length)html+=list.slice(0,cat?4:5).map(p=>{
      const photo=(p.photos||[]).filter(Boolean)[0];
      return row("",` data-pid="${escapeHTML(p.id)}"`,`<span class="sug-img thumb-studio">${photo?`<img src="${escapeHTML(normalizePhotoUrl(photo,200))}" alt="">`:""}</span><span class="sug-name">${searchMarkHtml(p.name,q)}</span><small>${escapeHTML(getSizeShort(p,state.pageText))}</small>`);
    }).join("")+row(" sug-all","",t("searchAll",{n:list.length}));
    box.innerHTML=html;rows().forEach((r,i)=>{r.id="sug-"+i});
    box.hidden=false;box.scrollTop=0;searchInput.setAttribute("aria-expanded","true");mark(-1);
  }
  // 按 Enter、「看全部」：收起建議，看下面的列表（手機順便收起鍵盤）
  function submit(){
    if(searchTimer)runSearch();
    close();
    if(!CAN_HOVER)searchInput.blur();
    if(searchQuery.trim())scrollToListingTop();
  }
  function pick(row){
    const {pid,main,sub}=row.dataset;
    if(!pid&&!main){submit();return}
    searchInput.blur(); // 先離開搜尋框：關掉商品頁時才不會又跳出建議、叫出鍵盤
    if(pid)openFromList(null,pid,null);
    else{setCategory(main,sub||null);scrollToListingTop()}
  }
  searchInput.addEventListener("keydown",e=>{
    if(e.isComposing||e.keyCode===229)return; // 注音選字時按的 Enter、方向鍵不算
    if(e.key==="Enter"){e.preventDefault();if(isOpen()&&at>=0)pick(rows()[at]);else submit();return}
    if(!isOpen()||(e.key!=="ArrowDown"&&e.key!=="ArrowUp"))return;
    e.preventDefault();
    const n=rows().length;mark(e.key==="ArrowDown"?(at+1)%n:(at<=0?n:at)-1);
  });
  searchInput.addEventListener("focus",show);
  searchInput.addEventListener("blur",close);
  box.addEventListener("mousedown",e=>e.preventDefault()); // 點建議時搜尋框不要先失去焦點（失去焦點就收起來了）
  box.addEventListener("mousemove",e=>{const row=e.target.closest(".sug-row"),i=row?rows().indexOf(row):-1;if(i>=0&&i!==at)mark(i)});
  box.addEventListener("click",e=>{const row=e.target.closest(".sug-row");if(row)pick(row)});
  return {show,close,isOpen};
})();
function toggleMobileNav(force){
  const menu=document.getElementById("navLinksMobile");
  const btn=document.getElementById("navHamburger");
  const open=typeof force==="boolean"?force:!menu.classList.contains("open");
  menu.classList.toggle("open",open);
  btn.setAttribute("aria-expanded",String(open));
}
// 選單打開時點旁邊就收起來
document.addEventListener("pointerdown",e=>{
  if(document.getElementById("navLinksMobile").classList.contains("open")&&!e.target.closest?.("#navLinksMobile,#navHamburger"))toggleMobileNav(false);
});
/* 「首頁」和店名：回到首頁最上面。在分類頁、搜尋中先換回「全部」，不用重新載入；按著 Ctrl／⌘ 點照一般連結開新分頁 */
function goHome(){
  toggleMobileNav(false);
  const home=state.activeMain==="全部"&&!searchInput.value&&!document.body.classList.contains("cat-landing");
  if(!home)setCategory("全部");
  else if(location.pathname!=="/"||location.hash)replaceView("/");
  scrollTo({top:0,behavior:home&&!prefersReducedMotion()?"smooth":"instant"});
}
document.addEventListener("click",event=>{
  if(!event.target.closest?.("[data-home]")||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  goHome();
});
/* ── 捲動：整份程式只有這一組在聽（2026-12 整合，原本五個地方各聽各的）──────────────
   導覽列變色、手機「篩選」鈕、進度條／回到頂端／收藏長條、首頁整頁對齊、右邊小圓點都用 onScrollFrame 登記，
   每個畫面最多一起跑一次（requestAnimationFrame），不會每個 scroll 事件都去改畫面造成掉幀。
   之後加新的捲動效果也在這裡登記，不要再自己 addEventListener("scroll")。
   onScrollFrame(fn,{resize:true})：視窗大小改變時也跑。某一個出錯不會讓其他的停掉。 */
const scrollJobs=[];
let scrollPending=false,resizePending=false,scrollFrame=0;
function flushScrollJobs(){
  scrollFrame=0;
  const scrolled=scrollPending,resized=resizePending;
  scrollPending=resizePending=false;
  for(const job of scrollJobs){
    if(!scrolled&&!(resized&&job.resize))continue;
    try{job.fn()}catch(e){console.warn("捲動效果出錯",e)}
  }
}
const queueScrollJobs=()=>{if(!scrollFrame)scrollFrame=requestAnimationFrame(flushScrollJobs)};
addEventListener("scroll",()=>{scrollPending=true;queueScrollJobs()},{passive:true});
addEventListener("resize",()=>{resizePending=true;queueScrollJobs()});
function onScrollFrame(fn,{resize=false}={}){scrollJobs.push({fn,resize})}
// 畫面換了內容、但位置沒動（在最上面從分類頁回首頁、看完商品停在分類頁）：不會有捲動事件，底部那一條、小圓點、整頁對齊要自己重算一次
function rerunScrollJobs(){scrollPending=true;queueScrollJobs()}
// 導覽列捲動效果：往下捲超過一點距離就縮小、加深陰影，回到頂部時恢復原狀。
(function initNavScrollEffect(){
  const navEl=document.querySelector("nav");
  if(!navEl)return;
  onScrollFrame(()=>navEl.classList.toggle("nav--scrolled",scrollY>40));
})();
/* 商品格分批畫：一次只先畫前 GRID_FIRST_BATCH 件，捲到接近最後一件時（還差約兩個畫面高）再畫下
   一批。全部 58 件一次畫出來有一千多個網頁元素，手機光是算版面就要花上半秒以上；客人通常只會看
   前面幾排，後面的等快捲到再畫，看起來一樣是一路接著出現。 */
const GRID_FIRST_BATCH=20,GRID_NEXT_BATCH=24;
let gridMoreObserver=null,gridRenderRest=null,gridShown=0;
// 往下跳過商品列表的連結（選單的「購買須知」「聯繫」、購買須知裡的「到聯絡我們詢問」）和右邊小圓點（siteFx 送 hs:gridall）：
// 跳之前先把還沒畫的商品一次畫完。不然捲過去的途中會多畫一批、把後面的區塊往下推，停在商品列表中間
document.addEventListener("click",e=>{if(e.target.closest?.('a[href="#buyInfo"],a[href="#contact"]'))gridRenderRest?.()},true);
document.addEventListener("hs:gridall",()=>gridRenderRest?.());
/* 重新整理、按「上一頁」回來、手機切去 LINE 再回來（分頁被瀏覽器收掉、重新載入）：回到離開時看到的位置；
   網址帶 #categories／#buyInfo／#contact 進來：商品畫好再跳過去（不然途中多畫的商品會把目標推走，停在列表中間）。
   開頁第一次把商品畫出來之後做（landOnce），做完送 hs:landed，siteFx 才打開首頁的整頁對齊——
   對齊先開著的話，瀏覽器會把「回到原位」當成從大圖往下捲，停在第二塊（2026-11 審查找到的問題）。
   位置存在 sessionStorage（只在這個分頁，關掉分頁就沒了），每個網址各記一個。 */
const SCROLL_KEY="hs_scroll_v1";
const scrollUrl=()=>location.pathname+location.search;
function saveScroll(){
  try{
    const all=JSON.parse(sessionStorage.getItem(SCROLL_KEY)||"{}");
    delete all[scrollUrl()];
    all[scrollUrl()]=Math.round(scrollY);
    const keys=Object.keys(all);keys.slice(0,Math.max(0,keys.length-20)).forEach(k=>delete all[k]); // 最多記 20 個網址
    sessionStorage.setItem(SCROLL_KEY,JSON.stringify(all));
  }catch(e){}
}
addEventListener("pagehide",saveScroll);
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")saveScroll()});
let landed=false,userMoved=false;
// 客人在商品畫出來之前就自己動了（捲、點、按鍵）：不要再把他拉走
["wheel","touchstart","keydown","mousedown"].forEach(t=>addEventListener(t,()=>{userMoved=true},{once:true,passive:true,capture:true}));
function landOnce(){
  if(landed)return;
  landed=true;
  requestAnimationFrame(()=>{
    const nav=(performance.getEntriesByType?.("navigation")?.[0]||{}).type;
    let y=null;
    if(!userMoved&&!isLightboxOpen()&&(nav==="reload"||nav==="back_forward"||document.wasDiscarded)){
      try{const v=JSON.parse(sessionStorage.getItem(SCROLL_KEY)||"{}")[scrollUrl()];if(typeof v==="number"&&v>0)y=v}catch(e){}
    }
    const target=y===null&&!userMoved&&!isLightboxOpen()&&/^#(categories|buyInfo|contact)$/.test(location.hash)?document.querySelector(location.hash):null;
    if(y!==null&&y>document.documentElement.scrollHeight-innerHeight*2||target&&target.id!=="categories")gridRenderRest?.();
    if(y!==null)scrollTo({top:y,behavior:"instant"});
    else if(target&&!target.hidden)target.scrollIntoView({block:"start",behavior:"instant"});
    document.dispatchEvent(new Event("hs:landed"));
  });
}
// 分類連結：一般點擊就地切換分類；按著 Ctrl／⌘ 或中鍵點，照一般連結在新分頁打開
document.getElementById("categories").addEventListener("click",event=>{
  const link=event.target.closest("a[data-main]");
  if(!link||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  setCategory(link.dataset.main,link.dataset.sub||null);
  scrollToListingTop();
});
// 左邊分類欄會跟著畫面固定：往下逛到一半換分類，跟一般購物網站一樣把畫面帶回這個分類的標題，
// 商品從第一件開始看（手機、電腦都一樣）。標題本來就看得到時不動，免得畫面跳一下。
function scrollToListingTop(){
  const head=document.querySelector(".cat-toolbar");
  if(!head)return;
  const navBottom=document.querySelector("nav")?.getBoundingClientRect().bottom||0;
  const top=head.getBoundingClientRect().top;
  // 標題在畫面上面（往下逛到一半）、或被擠到畫面下面去了（分類頁換回「全部」，上面多出首頁的大圖那幾塊）：帶回標題
  if(top>=navBottom&&top<=innerHeight*.6)return;
  const y=scrollY+top-navBottom;
  scrollTo({top:y>40?y:0,behavior:"instant"}); // 分類頁的標題就在網頁最上面：直接回到頂（離頂不到 40px 時導覽列會變高，蓋住標題）
}
/* ── 換分類的轉場（2026-12 B8）：換分類、搜尋、篩選時，以前整個商品格淡入一次（像整片閃一下）；現在
   同一件商品還在的，從原本的位置滑到新位置；不見的留在原位淡出；新出現的在自己的位置長出來（淡入、從 94% 放大）。
   只算畫面上看得到的卡片（最多 36 張）。換完當下就把動畫排好（不等下一個畫面，免得先閃一格沒動畫的新畫面）；
   呼叫的地方接著捲到列表開頭的話，下一個畫面再把起點補上捲動的距離，滑動的起點仍是客人眼睛看到的位置。
   客人設定「減少動態效果」時不播 */
const GRID_MORPH_MAX=36;
function gridSnapshot(){
  const grid=document.getElementById("productsGrid");
  if(prefersReducedMotion()||!grid||!grid.offsetParent)return null;
  const snap=new Map();
  for(const card of grid.querySelectorAll(".product-card[data-pid]")){
    const r=card.getBoundingClientRect();
    if(r.top>=innerHeight)break; // 照順序排，後面的都在畫面下面了
    if(r.bottom<=0||!r.width)continue;
    snap.set(card.dataset.pid,{rect:r,node:card});
    if(snap.size>=GRID_MORPH_MAX)break;
  }
  return snap;
}
function playGridMorph(before){
  const grid=document.getElementById("productsGrid");
  const ease="cubic-bezier(.2,.8,.2,1)",stay=new Set(),moves=[],ghosts=[];
  const y0=scrollY;
  let born=0;
  const slide=(card,dx,dy)=>card.animate([{translate:`${dx}px ${dy}px`},{translate:"0 0"}],{duration:420,easing:ease});
  for(const card of grid.querySelectorAll(".product-card[data-pid]")){
    const r=card.getBoundingClientRect();
    if(r.top>=innerHeight)break;
    if(r.bottom<=0)continue;
    const old=before.get(card.dataset.pid);
    if(old){
      stay.add(card.dataset.pid);
      const dx=old.rect.left-r.left,dy=old.rect.top-r.top;
      if(Math.abs(dx)>1||Math.abs(dy)>1)moves.push({card,dx,dy,anim:slide(card,dx,dy)});
    }else{
      card.animate([{opacity:0,scale:.94},{opacity:1,scale:1}],{duration:320,delay:Math.min(born++,8)*30,easing:ease,fill:"backwards"});
    }
  }
  // 不見的：把原本那張卡片放回原位（疊在上面、不佔位置），淡出後拿掉
  const g=grid.getBoundingClientRect();
  for(const [pid,{rect,node}] of before){
    if(stay.has(pid))continue;
    node.classList.add("grid-ghost");
    node.setAttribute("aria-hidden","true");
    const top=rect.top-g.top;
    Object.assign(node.style,{left:rect.left-g.left+"px",top:top+"px",width:rect.width+"px",height:rect.height+"px"});
    grid.appendChild(node);
    ghosts.push({node,top});
    node.animate([{opacity:1,scale:1},{opacity:0,scale:.96}],{duration:200,easing:"ease-out",fill:"forwards"})
      .finished.catch(()=>{}).then(()=>node.remove());
  }
  // 呼叫的地方接著捲動了（換分類後回到列表開頭）：起點補上捲動的距離
  requestAnimationFrame(()=>{
    const shift=scrollY-y0;
    if(!shift)return;
    for(const m of moves){m.anim.cancel();slide(m.card,m.dx,m.dy+shift)}
    for(const gh of ghosts)gh.node.style.top=gh.top+shift+"px";
  });
}
function renderProducts(animate=true){
  applyRouteCategory();
  // 開頁自動重畫（animate=false：先畫快取、Firebase 新資料回來再畫一次）時，已經畫出來的件數要留著：
  // 不然客人已經捲到後面（或剛回到重新整理前的位置），重畫只剩第一批，頁面變短、位置跳掉
  const keep=animate?0:gridShown;
  const grid=document.getElementById("productsGrid");
  const before=animate?gridSnapshot():null; // 換之前畫面上的卡片在哪（轉場用）
  grid.innerHTML="";
  gridMoreObserver?.disconnect();
  gridMoreObserver=null;gridRenderRest=null;
  const q=searchQuery.trim();
  // 搜尋涵蓋全部商品、全部分類，不受目前選取的分類侷限；照符合的程度排
  const found=q?searchProducts(q,listedProducts(),state.catalog):null;
  let list=found?found.list:listedProducts();
  if(!found&&state.activeMain!=="全部")list=list.filter(p=>p.mainCat===state.activeMain&&(!state.activeSub||p.subCat===state.activeSub));
  // 照後台「分類管理」排好的分類順序：先主分類、再子分類，同一個子分類內才用後台拖曳出來的
  // 自訂順序——不同分類的商品不會混在一起穿插，子分類裡排好的順序，看主分類或「全部」的
  // 時候也照樣套用。後台商品表格的「前台順序」用的是同一個規則（shop-render.js）。
  if(!found)list.sort(catalogOrderCompare(state.catalog));
  // 篩選（特色標籤、排序）：這一頁原本有哪些商品（篩選面板算件數用）→ 套用篩選
  const pageList=list;
  list=applyListFilter(list);
  renderListingTitle(found);
  renderFilterControls(pageList,list.length);
  if(found?.near&&list.length){
    const note=document.createElement("p");
    note.className="grid-note";
    note.textContent=textOf(state.pageText,"searchNear",{vars:{q}});
    grid.appendChild(note);
  }
  if(!list.length){
    const empty=document.createElement("div");
    empty.className="grid-empty";
    if(pageList.length&&filterActive()){
      // 這一頁有商品、只是篩選後一件都不剩：給一顆「清除」直接回到全部
      empty.innerHTML=`<p>${escapeHTML(textOf(state.pageText,"filterEmpty"))}</p><button type="button" class="grid-empty-clear">${escapeHTML(textOf(state.pageText,"filterClear"))}</button>`;
      empty.querySelector("button").addEventListener("click",()=>setListFilter({tags:[],sort:"default"}));
    }else{
      empty.textContent=q?textOf(state.pageText,"searchNone",{vars:{q}})
        :productsLoadFailed?textOf(state.pageText,"loadFailed"):textOf(state.pageText,"emptyCategory");
    }
    grid.appendChild(empty);
  }
  // 「全部分類」瀏覽（沒有搜尋、也沒選特定分類）才加分區標題：商品本來就已經照
  // 主分類排序好了，只是滑下去看不出分界，加個標題列把同一主分類的商品圈出來。
  // 有搜尋或已經篩選到單一分類時，畫面上只有一組商品，不需要再多一層標題；
  // 換了排序（最近更新、由小到大）不同分類會穿插，也不加。
  const showSections=state.activeMain==="全部"&&!q&&listFilter.sort==="default";
  let lastSectionMain=null;
  const addCard=(product,idx)=>{
    if(showSections&&product.mainCat!==lastSectionMain){
      lastSectionMain=product.mainCat;
      const head=document.createElement("div");
      head.className="products-section-head"+(idx===0?" first":"");
      const count=list.filter(p=>p.mainCat===product.mainCat).length;
      head.innerHTML=`<span class="products-section-title">${escapeHTML(getMainName(product.mainCat))}</span><span class="products-section-count">${count} 件</span>`;
      grid.appendChild(head);
    }
    const photos=(product.photos||[]).filter(Boolean);
    const card=document.createElement("article");
    card.className="product-card";
    card.dataset.pid=product.id;
    const wrap=document.createElement("div");
    wrap.className="product-img-wrap";
    const fav=document.createElement("button");
    fav.className="favorite-btn";
    fav.dataset.favId=product.id;
    paintHeart(fav);
    fav.innerHTML='<svg viewBox="0 0 24 24"><path d="M12 19.8 4.6 12.6a4.8 4.8 0 0 1 6.8-6.8l.6.6.6-.6a4.8 4.8 0 0 1 6.8 6.8z" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
    fav.addEventListener("click",event=>{
      event.stopPropagation();
      toggleFavorite(product.id,fav);
    });
    card.appendChild(fav);
    const totalCount=product.photoCount??photos.length;
    if(photos.length){
      const cover=document.createElement("img");
      cover.loading="lazy"; // 要在設定 src 之前：先給 src 的話瀏覽器會馬上下載，lazy 就沒作用了
      cover.src=normalizePhotoUrl(photos[0],600);
      cover.srcset=buildSrcset(photos[0],GRID_IMG_WIDTHS);
      cover.sizes=GRID_IMG_SIZES;
      cover.alt=photoAlt(product,state.catalog);
      cover.className="img-primary"+(totalCount>1?" has-secondary":"");
      fadeInOnLoad(cover,wrap);
      cover.onerror=()=>showBrokenImage(wrap,cover);
      wrap.appendChild(cover);
      if(totalCount>1){
        let hoverImg=null,galleryLoading=false;
        const showHover=src=>{
          hoverImg=document.createElement("img");
          hoverImg.loading="lazy"; // 要在設定 src 之前：先給 src 的話瀏覽器會馬上下載，lazy 就沒作用了
          hoverImg.src=normalizePhotoUrl(src,600);
          hoverImg.srcset=buildSrcset(src,GRID_IMG_WIDTHS);
          hoverImg.sizes=GRID_IMG_SIZES;
          hoverImg.alt=""; // 滑過去才出現的第二張照片，跟封面是同一件商品，不用再念一次
          hoverImg.className="img-secondary";
          hoverImg.onerror=()=>hoverImg.style.display="none";
          markSecondReady(hoverImg,wrap);
          wrap.appendChild(hoverImg);
        };
        if(photos.length>1&&CAN_HOVER){
          showHover(photos[1]);
        }else{
          // 首頁列表只讀封面照，第二張以後的照片要滑鼠移過去才抓，避免一次載入太多照片
          wrap.addEventListener("mouseenter",async()=>{
            if(hoverImg||galleryLoading)return;
            if(photos.length>1){showHover(photos[1]);return}
            galleryLoading=true;
            const full=await Storage.getGallery(product.id);
            galleryLoading=false;
            if(full.length>1)showHover(full[1]);
          });
        }
      }
    }else{
      wrap.innerHTML=placeholderMarkup(textOf(state.pageText,"photoNone"));
    }
    card.appendChild(wrap);
    const info=document.createElement("div");
    info.className="product-info";
    const price=cardPriceHtml(product,undefined,state.pageText);
    info.innerHTML=`
      <div class="product-name"><a href="${escapeHTML(productPath(product.id))}">${nameHtml(product.name)}</a></div>
      <div class="product-meta-row">
        <span class="product-size">${escapeHTML(getSizeShort(product,state.pageText))}</span>
      </div>
      ${price?`<span class="product-price">${price}</span>`:""}
    `;
    card.appendChild(info);
    card.addEventListener("click",event=>openFromList(event,product.id,wrap));
    grid.appendChild(card);
  };
  let next=0;
  const sentinel=document.createElement("div");
  sentinel.className="grid-more";
  sentinel.setAttribute("aria-hidden","true");
  const renderMore=()=>{
    const end=Math.min(list.length,next+(next?GRID_NEXT_BATCH:GRID_FIRST_BATCH));
    for(;next<end;next++)addCard(list[next],next);
    gridShown=next;
    if(next<list.length)grid.appendChild(sentinel); // 移到最後面，捲到它附近再畫下一批
    else{sentinel.remove();gridMoreObserver?.disconnect();gridMoreObserver=null;gridRenderRest=null}
  };
  renderMore();
  while(next<Math.min(keep,list.length))renderMore();
  if(next<list.length)gridRenderRest=()=>{while(next<list.length)renderMore()};
  if(next<list.length){
    if("IntersectionObserver" in window){
      gridMoreObserver=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))renderMore()},{rootMargin:"0px 0px 1600px 0px"});
      gridMoreObserver.observe(sentinel);
    }else{
      while(next<list.length)renderMore();
    }
  }
  // 切換分類／搜尋／篩選時播轉場（見上面「換分類的轉場」）。
  // animate=false 只給開頁自動執行的那兩次呼叫用（先畫本機快取、Firebase 資料回來後再畫一次真正的資料）——
  // 這兩次都不是客人主動切換，不該播，不然開頁的一兩秒內商品區塊會動兩次。
  renderRecent();
  if(before)playGridMorph(before);
}
// found：搜尋的結果（searchProducts），沒在搜尋就是 null
function renderListingTitle(found){
  const el=document.getElementById("listingTitle");
  if(!el)return;
  const t=(key,vars)=>escapeHTML(textOf(state.pageText,key,{vars}));
  const html=found?`<span class="lt-sub">${t("searchTitle",{q:searchQuery.trim()})}</span>${found.near?"":`<span class="listing-count">${t("searchCount",{n:found.list.length})}</span>`}`
    :listingTitleHtml(state.catalog,state.activeMain,state.activeSub);
  if(el.innerHTML!==html)el.innerHTML=html;
  // 分類的簡介（跟分類頁一開始寫好的同一段，shop-render.js）；「全部」、搜尋中不放
  const intro=document.getElementById("listingIntro");
  const page=found?null:currentCategoryPage();
  const text=page&&page.products.length?categoryIntro(page,state.contact,state.catalog):"";
  if(intro.textContent!==text)intro.textContent=text;
  intro.hidden=!text;
  syncIntroMore();
}
/* ══ 商品列表的體驗（2026-11 A 版「清爽型錄」）════════════════════════════════
   樣式在 site.css 最後「視覺 3.0」那段。手機、電腦是同一套功能，只差擺的位置（RWD）：
   - 篩選（特色標籤＋排序）：電腦放在左邊分類清單下面，點了馬上換；手機在畫面底部那一條
     （#listBar：篩選｜已收藏 N 件｜回到頂端），點了從下面滑出面板。換分類就清掉。
   - 最近看過：分類標題下面一排小照片，只記在這台裝置（localStorage），點了就打開那件。
   - 分類介紹先顯示兩行，超過才出現「更多」。
   - 點商品：手機、電腦都直接開整頁式商品頁（手機原本先跳「快速預覽」，2026-12 老闆要求拿掉）。
   - 手機商品頁底部的收藏列：往下讀說明時「收藏這件」一直在手邊；看得到原本那顆收藏鈕時自動收起來。
   篩選面板會記一筆瀏覽紀錄：手機按「上一頁」是關掉面板，不會離開網頁。 */
const MOBILE_MQ=window.matchMedia("(max-width:760px)");
const HEART_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19.8 4.6 12.6a4.8 4.8 0 0 1 6.8-6.8l.6.6.6-.6a4.8 4.8 0 0 1 6.8 6.8z" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

/* ── 從下面滑上來的面板（手機篩選）：點背景、按 ×、往下拉、按 Esc、按上一頁都會關 ── */
const sheet=(()=>{
  let bd=null,el=null,body=null,kind=null,returnFocus=null;
  function ensure(){
    if(el)return;
    bd=document.createElement("div");bd.className="sheet-backdrop";
    el=document.createElement("div");el.className="sheet";el.setAttribute("role","dialog");el.setAttribute("aria-modal","true");el.tabIndex=-1;
    el.innerHTML='<div class="sheet-grip" aria-hidden="true"></div><button type="button" class="sheet-close" aria-label="關閉">×</button><div class="sheet-body"></div>';
    body=el.querySelector(".sheet-body");
    document.body.append(bd,el);
    bd.addEventListener("click",()=>close());
    el.querySelector(".sheet-close").addEventListener("click",()=>close());
    // 抓著上面的小橫條往下拉超過 90px 就關
    const grip=el.querySelector(".sheet-grip");let y0=null,dy=0;
    grip.addEventListener("pointerdown",e=>{y0=e.clientY;dy=0;el.classList.add("dragging");try{grip.setPointerCapture(e.pointerId)}catch(_){}});
    grip.addEventListener("pointermove",e=>{if(y0===null)return;dy=Math.max(0,e.clientY-y0);el.style.transform=`translateY(${dy}px)`});
    const end=()=>{if(y0===null)return;y0=null;el.classList.remove("dragging");el.style.transform="";if(dy>90)close()};
    grip.addEventListener("pointerup",end);grip.addEventListener("pointercancel",end);
  }
  function open(k,html,label){
    ensure();
    const wasOpen=isOpen();
    kind=k;body.innerHTML=html;body.scrollTop=0;
    el.dataset.kind=k;
    el.setAttribute("aria-label",label||"");
    if(!wasOpen){
      returnFocus=document.activeElement;
      document.documentElement.classList.add("sheet-lock");
      requestAnimationFrame(()=>{bd.classList.add("open");el.classList.add("open")});
      el.focus({preventScroll:true});
    }
    return body;
  }
  // history："back"＝這次是客人按 × 之類關的，退回打開前那一筆；"replace"＝接著要開商品頁，把這一筆改成沒有面板；
  // false＝上一頁／下一頁本身造成的，不再動瀏覽紀錄
  function close({history:mode="back"}={}){
    if(!isOpen())return;
    bd.classList.remove("open");el.classList.remove("open");el.style.transform="";
    document.documentElement.classList.remove("sheet-lock");
    const was=kind;kind=null;
    if(returnFocus instanceof HTMLElement&&document.contains(returnFocus))returnFocus.focus({preventScroll:true});
    returnFocus=null;
    if(mode==="back"){if(canStepBack()&&history.state?.sheet)history.back();else replaceView(location.href)}
    else if(mode==="replace")replaceView(location.href);
  }
  function isOpen(k){return !!el&&el.classList.contains("open")&&(!k||kind===k)}
  return {open,close,isOpen,get kind(){return kind},get body(){return body}};
})();
// 平板轉向、視窗拉寬變成電腦版：手機才有的面板直接收掉
MOBILE_MQ.addEventListener?.("change",e=>{if(!e.matches&&sheet.isOpen())sheet.close()});

/* ── 點商品：手機、電腦都直接開完整的商品頁 ─────────────────────────
   以前手機會先從下面滑出「快速預覽」，再按「看完整介紹」才進商品頁；2026-12 老闆要直接看完整介紹，拿掉了。 */
function openFromList(event,id,sourceWrap){
  const product=state.products.find(p=>p.id===id);
  if(product)track("select_item",gaItemParams(product));
  openProductDetail(id,sourceWrap);
}

/* ── 篩選：特色標籤（符合任一個）＋排序 ───────────────────────────── */
let listFilter={tags:[],sort:"default"};
let filterPageList=[],filterShown=0;
const SORT_KEYS=[["default","sortDefault"],["arrived","sortArrived"],["new","sortNew"],["small","sortSmall"]];
function filterActive(){return listFilter.tags.length>0||listFilter.sort!=="default"}
function widthOf(p){const n=parseFloat(String(p.dimensions?.width??"").replace(/[^\d.]/g,""));return Number.isFinite(n)?n:Infinity}
function applyListFilter(list){
  let out=list;
  if(listFilter.tags.length)out=out.filter(p=>(p.badges||[]).some(k=>listFilter.tags.includes(k)));
  // 排序是穩定的：一樣的（例如都沒填寬度）照原本的店長順序
  if(listFilter.sort==="arrived")out=[...out].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
  else if(listFilter.sort==="new")out=[...out].sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0));
  else if(listFilter.sort==="small")out=[...out].sort((a,b)=>widthOf(a)-widthOf(b));
  return out;
}
function setListFilter(next,{scroll=true}={}){
  listFilter={tags:[...next.tags],sort:SORT_KEYS.some(([k])=>k===next.sort)?next.sort:"default"};
  renderProducts();
  if(scroll)scrollToListingTop();
}
function filterGroupsHtml(pageList){
  const count={};
  pageList.forEach(p=>(p.badges||[]).forEach(k=>{count[k]=(count[k]||0)+1}));
  const defs=tagDefsOf(state.tagDefs).filter(d=>count[d.key]||listFilter.tags.includes(d.key));
  const t=k=>escapeHTML(textOf(state.pageText,k));
  const tags=defs.length?`<div class="filter-group"><div class="filter-k">${t("filterTags")}</div><div class="filter-chips">${defs.map(d=>`<button type="button" class="filter-chip" data-filter-tag="${escapeHTML(d.key)}" aria-pressed="${listFilter.tags.includes(d.key)}">${escapeHTML(d.label)}<span class="filter-n">${count[d.key]||0}</span></button>`).join("")}</div></div>`:"";
  const sorts=`<div class="filter-group"><div class="filter-k">${t("filterSort")}</div><div class="filter-chips">${SORT_KEYS.map(([k,label])=>`<button type="button" class="filter-chip" data-filter-sort="${k}" aria-pressed="${listFilter.sort===k}">${t(label)}</button>`).join("")}</div></div>`;
  return tags+sorts;
}
function filterSheetHtml(){
  const t=k=>escapeHTML(textOf(state.pageText,k));
  return `<div class="filter-sheet"><h2 class="sheet-title">${t("filterBtn")}</h2>${filterGroupsHtml(filterPageList)}
    <div class="filter-actions"><button type="button" class="filter-clear" data-filter-clear${filterActive()?"":" disabled"}>${t("filterClear")}</button><button type="button" class="filter-apply" data-filter-apply>${escapeHTML(textOf(state.pageText,"filterApply",{vars:{n:filterShown}}))}</button></div></div>`;
}
// renderProducts 每畫一次就更新：電腦左邊的篩選、手機的篩選鈕（有篩選時顯示幾件）、開著的手機篩選面板
function renderFilterControls(pageList,shown){
  filterPageList=pageList;filterShown=shown;
  const side=document.getElementById("catSidebar");
  if(side){
    let box=document.getElementById("sideFilter");
    if(!box||box.parentNode!==side){box=document.createElement("div");box.id="sideFilter";box.className="side-filter";side.appendChild(box)}
    const t=k=>escapeHTML(textOf(state.pageText,k));
    box.innerHTML=`<div class="side-filter-head"><span>${t("filterBtn")}</span>${filterActive()?`<button type="button" class="filter-clear-link" data-filter-clear>${t("filterClear")}</button>`:""}</div>${filterGroupsHtml(pageList)}`;
  }
  const fab=filterFab();
  fab.querySelector(".filter-fab-label").textContent=textOf(state.pageText,"filterBtn");
  fab.querySelector(".filter-fab-n").textContent=filterActive()?String(shown):"";
  fab.classList.toggle("is-active",filterActive());
  if(sheet.isOpen("filter"))sheet.body.innerHTML=filterSheetHtml();
}
let fabEl=null;
function filterFab(){
  if(fabEl)return fabEl;
  fabEl=document.createElement("button");fabEl.type="button";fabEl.className="filter-fab";
  fabEl.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg><span class="filter-fab-label"></span><span class="filter-fab-n"></span>';
  fabEl.addEventListener("click",()=>{
    sheet.open("filter",filterSheetHtml(),textOf(state.pageText,"filterBtn"));
    pushView(location.href);
  });
  document.getElementById("listBar").prepend(fabEl); // 手機底部那一條的第一格（其他兩格、整條的開關在 siteFx）
  // 商品格在畫面上才出現
  const set=on=>{fabEl.classList.toggle("show",on);document.dispatchEvent(new Event("hs:listbar"))};
  if("IntersectionObserver" in window)new IntersectionObserver(es=>set(es[es.length-1].isIntersecting),{rootMargin:"-30% 0px -10% 0px"}).observe(document.getElementById("productsGrid"));
  else set(true);
  return fabEl;
}
// 篩選的按鈕（電腦左邊、手機面板都是同一種），一律在這裡處理
document.addEventListener("click",e=>{
  const chip=e.target.closest("[data-filter-tag],[data-filter-sort],[data-filter-clear],[data-filter-apply]");
  if(!chip||!chip.closest("#sideFilter,.sheet"))return;
  if(chip.dataset.filterApply!==undefined){sheet.close();scrollToListingTop();return}
  let next={tags:[...listFilter.tags],sort:listFilter.sort};
  if(chip.dataset.filterClear!==undefined)next={tags:[],sort:"default"};
  else if(chip.dataset.filterTag){const k=chip.dataset.filterTag;next.tags=next.tags.includes(k)?next.tags.filter(x=>x!==k):[...next.tags,k]}
  else if(chip.dataset.filterSort)next.sort=chip.dataset.filterSort;
  // 手機面板裡：後面的商品先換好（也先捲回這一頁的標題），面板留著，按「看 N 件商品」再關
  setListFilter(next);
});

/* ── 最近看過（只記在這台裝置）──────────────────────────────────── */
const RECENT_KEY="hs_recent_v1",RECENT_MAX=12;
function loadRecent(){try{const v=JSON.parse(localStorage.getItem(RECENT_KEY)||"[]");return Array.isArray(v)?v.filter(x=>typeof x==="string"):[]}catch(e){return []}}
function pushRecent(id){try{localStorage.setItem(RECENT_KEY,JSON.stringify([id,...loadRecent().filter(x=>x!==id)].slice(0,RECENT_MAX)))}catch(e){}}
// keepView（關掉商品頁時）：正看到列表中間、「最近看過」第一次冒出來會把商品往下推，跟著捲一樣的距離，畫面才不會動
function renderRecent({keepView=false}={}){
  const box=document.getElementById("recentStrip");
  if(!box)return;
  const listed=new Map(listedProducts().map(p=>[p.id,p]));
  const items=loadRecent().map(id=>listed.get(id)).filter(Boolean).slice(0,10);
  const grid=document.getElementById("productsGrid"),root=document.documentElement,was=keepView?grid.getBoundingClientRect().top:0;
  if(was<0)root.style.overflowAnchor="none"; // 有些瀏覽器自己也會補捲，兩邊一起補會跳過頭
  box.hidden=!items.length;
  const html=items.map(p=>{
    const ph=(p.photos||[]).filter(Boolean)[0];
    return `<button type="button" class="recent-item thumb-studio" data-recent="${escapeHTML(p.id)}" aria-label="${escapeHTML(p.name||"")}" title="${escapeHTML(p.name||"")}">${ph?`<img src="${escapeHTML(normalizePhotoUrl(ph,200))}" alt="" loading="lazy">`:""}</button>`;
  }).join("");
  const row=box.querySelector(".recent-row");
  if(row&&row.innerHTML!==html)row.innerHTML=html;
  if(was>=0)return;
  const moved=grid.getBoundingClientRect().top-was;
  if(moved)scrollBy({top:moved,behavior:"instant"});
  requestAnimationFrame(()=>requestAnimationFrame(()=>{root.style.overflowAnchor=""}));
}
document.getElementById("recentStrip")?.addEventListener("click",e=>{
  const item=e.target.closest("[data-recent]");
  if(item){openFromList(e,item.dataset.recent,null);return}
  if(e.target.closest(".recent-clear")){try{localStorage.removeItem(RECENT_KEY)}catch(_){}renderRecent()}
});

/* ── 分類介紹先兩行，超過才有「更多」────────────────────────────── */
function syncIntroMore(){
  const intro=document.getElementById("listingIntro");
  if(!intro)return;
  let btn=document.getElementById("introMore");
  if(!btn){
    btn=document.createElement("button");btn.type="button";btn.id="introMore";btn.className="intro-more";btn.hidden=true;
    btn.setAttribute("aria-controls","listingIntro");
    btn.addEventListener("click",()=>{const open=intro.classList.toggle("is-open");btn.setAttribute("aria-expanded",String(open));btn.textContent=textOf(state.pageText,open?"introLess":"introMore")});
    intro.insertAdjacentElement("afterend",btn);
  }
  // 換了分類（文字換了）就收回兩行，再量一次有沒有超過
  if(intro.dataset.introFor!==intro.textContent){intro.dataset.introFor=intro.textContent;intro.classList.remove("is-open")}
  const open=intro.classList.contains("is-open");
  btn.textContent=textOf(state.pageText,open?"introLess":"introMore");
  btn.setAttribute("aria-expanded",String(open));
  requestAnimationFrame(()=>{btn.hidden=intro.hidden||!intro.textContent.trim()||(!open&&intro.scrollHeight<=intro.clientHeight+2)});
}
let introResizeTimer=0;
addEventListener("resize",()=>{clearTimeout(introResizeTimer);introResizeTimer=setTimeout(syncIntroMore,150)});

/* ── 手機商品頁底部的收藏列 ──────────────────────────────────────── */
let dockEl=null,dockAskSeen=true,dockAskEl=null,dockIO=null;
function syncDock(){
  if(!dockEl){
    dockEl=document.createElement("div");dockEl.className="lb-dock";
    dockEl.innerHTML=`<span class="lb-dock-img thumb-studio"><img alt=""></span><span class="lb-dock-name"></span><button type="button" class="lb-dock-btn">${HEART_ICON}<span></span></button>`;
    dockEl.querySelector("button").addEventListener("click",e=>lbAskClick(e.currentTarget));
    document.body.appendChild(dockEl);
    if("IntersectionObserver" in window)dockIO=new IntersectionObserver(es=>{es.forEach(en=>{if(en.target===dockAskEl)dockAskSeen=en.isIntersecting});syncDock()});
  }
  const ask=document.getElementById("lbAskBtn");
  if(ask!==dockAskEl&&dockIO){if(dockAskEl)dockIO.unobserve(dockAskEl);dockAskEl=ask;dockAskSeen=!!ask;if(ask)dockIO.observe(ask)}
  const open=isLightboxOpen()&&!!lbProduct;
  dockEl.classList.toggle("show",open&&!dockAskSeen);
  if(!open)return;
  const ph=(lbProduct.photos||[]).filter(Boolean)[0];
  const img=dockEl.querySelector("img"),src=ph?normalizePhotoUrl(ph,200):"";
  if(img.getAttribute("src")!==src){if(src)img.setAttribute("src",src);else img.removeAttribute("src")}
  dockEl.querySelector(".lb-dock-name").textContent=lbProduct.name||"";
  const fav=isFavorite(lbProduct.id);
  dockEl.querySelector(".lb-dock-btn").classList.toggle("active",fav);
  dockEl.querySelector(".lb-dock-btn").title=fav?textOf(state.pageText,"heartOff"):"";
  dockEl.querySelector(".lb-dock-btn span").textContent=textOf(state.pageText,fav?"dockAskDone":"dockAsk");
}

// 商品照片載入完成才淡入。這一輪已經載入過的網址（切換分類、Firebase 資料回來後
// 重畫列表）直接顯示、不重播淡入，不然每次重畫整排照片都會閃一下。
const loadedPhotoSrcs=new Set();
// 照片框真的出現在畫面上、照片又還沒載好，才放那塊會呼吸的底（.photo-skel）。
// 畫面外的照片（往下捲才會開始載）不先放：幾十塊在背景一直跑的動畫，會讓每次點按都慢一點
const skelWaiting=new Set();
let skelCleanupTimer=null;
const photoSkelObserver=("IntersectionObserver" in window)?new IntersectionObserver(entries=>{
  entries.forEach(({target,isIntersecting})=>{
    if(!isIntersecting)return;
    photoSkelObserver.unobserve(target);
    if(!skelWaiting.delete(target))return;
    const skel=document.createElement("span");
    skel.className="photo-skel";
    target.prepend(skel);
  });
}):null;
// host：照片所在的框（商品卡片）。載好後底色模糊淡出、照片從模糊變清楚，淡完就把那塊底拿掉
function fadeInOnLoad(img,host){
  const key=img.src;
  img.classList.add("img-fade");
  if(loadedPhotoSrcs.has(key)){img.classList.add("is-loaded");return}
  if(host&&photoSkelObserver){
    skelWaiting.add(host);
    photoSkelObserver.observe(host);
    // 商品格重畫後，舊的框不會再出現：過一下把它們從觀察清單拿掉，不要一直留在記憶體
    clearTimeout(skelCleanupTimer);
    skelCleanupTimer=setTimeout(()=>skelWaiting.forEach(h=>{if(!h.isConnected){photoSkelObserver.unobserve(h);skelWaiting.delete(h)}}),1000);
  }
  const done=ok=>{
    if(ok)loadedPhotoSrcs.add(key);
    img.classList.add("is-loaded");
    if(!host)return;
    skelWaiting.delete(host);
    photoSkelObserver?.unobserve(host);
    const skel=host.querySelector(":scope > .photo-skel");
    if(!skel)return;
    if(!ok||prefersReducedMotion()){skel.remove();return}
    skel.animate({opacity:0,filter:"blur(2px)"},{duration:400,easing:"ease-in-out",fill:"forwards"}).finished.catch(()=>{}).then(()=>skel.remove());
    img.animate([{filter:"blur(2px)"},{filter:"blur(0)"}],{duration:400,easing:"ease-in-out"});
  };
  img.addEventListener("load",()=>done(true),{once:true});
  img.addEventListener("error",()=>done(false),{once:true});
}
/* ── 捲動進場動畫：見上方 .reveal CSS ─────────────────────────── */
const revealObserver=("IntersectionObserver" in window)?new IntersectionObserver(entries=>{
  entries.forEach(entry=>{
    if(entry.isIntersecting){
      const el=entry.target;
      el.classList.add("is-visible");
      revealObserver.unobserve(el);
      // 播完就回到平常的樣子（拿掉進場用的 class），按下、滑過的動畫才不會被進場的延遲拖慢
      setTimeout(()=>el.classList.remove("will-reveal","is-visible"),1400);
    }
  });
},{threshold:.2,rootMargin:"0px 0px -40px 0px"}):null;
function initRevealOnScroll(){
  const els=document.querySelectorAll(".reveal:not(.reveal-bound)");
  els.forEach(el=>{
    el.classList.add("reveal-bound");
    if(!revealObserver){el.classList.add("is-visible");return}
    if(el.getBoundingClientRect().top<innerHeight*.9){
      el.classList.add("is-visible");
    }else{
      el.classList.add("will-reveal");
      revealObserver.observe(el);
    }
  });
}
const PICKS_COUNT=4; // 本月選品固定 4 件（後台最多也只能選 4 件）
function renderPicks(){
  const grid=document.getElementById("picksGrid");
  const countEl=document.getElementById("picksTotalCount");
  if(!grid)return;
  const all=listedProducts().sort((a,b)=>(a.sortOrder??0)-(b.sortOrder??0));
  if(countEl)countEl.textContent=all.length;
  // 後台「首頁版面設定」手動挑選的商品優先（照選好的順序顯示），不滿 4 件（只選了幾件、選的商品後來下架）
  // 用排序最前面的商品補滿：這一塊的版面是照 4 件排的，少了會空一格
  const picked=(state.layout?.picksProductIds||[]).map(id=>all.find(p=>p.id===id)).filter(Boolean);
  const picks=[...new Set([...picked,...all])].slice(0,PICKS_COUNT);
  grid.innerHTML="";
  picks.forEach((product,idx)=>{
    const photos=(product.photos||[]).filter(Boolean);
    const card=document.createElement("article");
    card.className="p-card reveal";
    card.dataset.pid=product.id;
    card.style.setProperty("--i",idx); // 一張接一張出現（site.css「捲動進場動畫」）
    const price=cardPriceHtml(product,undefined,state.pageText);
    card.innerHTML=`
      <div class="p-card__media"></div>
      <div class="p-card__title"><a href="${escapeHTML(productPath(product.id))}">${nameHtml(product.name)}</a></div>
      <div class="p-card__foot">
        <span class="mono">${escapeHTML(getSizeShort(product,state.pageText))}</span>
        ${price?`<span class="price">${price}</span>`:""}
      </div>
      <button class="p-card__fav" type="button" data-fav-id="${escapeHTML(product.id)}">
        <svg viewBox="0 0 24 24" data-icon><path d="M12 19.8 4.6 12.6a4.8 4.8 0 0 1 6.8-6.8l.6.6.6-.6a4.8 4.8 0 0 1 6.8 6.8z" fill="none" stroke="currentColor" stroke-width="2"/></svg>
      </button>
    `;
    // 首張照片先放，第二張照片存在才補上 img-secondary，滑鼠移過去用 CSS
    // 淡入切換（跟 #productsGrid 的 .product-card 是同一套做法，見 renderProducts）。
    const media=card.querySelector(".p-card__media");
    const totalCount=product.photoCount??photos.length;
    if(photos.length){
      const cover=document.createElement("img");
      cover.loading="lazy"; // 要在設定 src 之前：先給 src 的話瀏覽器會馬上下載，lazy 就沒作用了
      cover.src=normalizePhotoUrl(photos[0],500);
      cover.srcset=buildSrcset(photos[0],PICK_IMG_WIDTHS);
      cover.sizes=PICK_IMG_SIZES;
      cover.alt=photoAlt(product,state.catalog);
      cover.className="img-primary"+(totalCount>1?" has-secondary":"");
      fadeInOnLoad(cover,media);
      media.appendChild(cover);
      if(totalCount>1){
        const showHover=src=>{
          const hoverImg=document.createElement("img");
          hoverImg.loading="lazy"; // 要在設定 src 之前：先給 src 的話瀏覽器會馬上下載，lazy 就沒作用了
          hoverImg.src=normalizePhotoUrl(src,500);
          hoverImg.srcset=buildSrcset(src,PICK_IMG_WIDTHS);
          hoverImg.sizes=PICK_IMG_SIZES;
          hoverImg.alt=""; // 滑過去才出現的第二張照片，跟封面是同一件商品，不用再念一次
          hoverImg.className="img-secondary";
          hoverImg.onerror=()=>hoverImg.style.display="none";
          markSecondReady(hoverImg,media);
          media.appendChild(hoverImg);
        };
        if(photos.length>1&&CAN_HOVER){
          showHover(photos[1]);
        }else{
          let galleryLoading=false,loaded=false;
          media.addEventListener("mouseenter",async()=>{
            if(loaded||galleryLoading)return;
            if(photos.length>1){loaded=true;showHover(photos[1]);return}
            galleryLoading=true;
            const full=await Storage.getGallery(product.id);
            galleryLoading=false;loaded=true;
            if(full.length>1)showHover(full[1]);
          });
        }
      }
    }
    paintHeart(card.querySelector(".p-card__fav"));
    card.querySelector(".p-card__fav").addEventListener("click",event=>{
      event.stopPropagation();
      toggleFavorite(product.id,event.currentTarget);
    });
    card.addEventListener("click",event=>openFromList(event,product.id,media));
    grid.appendChild(card);
  });
  initRevealOnScroll();
}
function renderCategoryTiles(){
  const grid=document.getElementById("catTilesGrid");
  if(!grid)return;
  // 照「分類管理」的順序取前 4 個顧客看得到、而且有商品的主分類（隱藏的、空的不放，
  // 不然點進去是空的）；分類少於 4 個時欄數跟著變少，不會留空格
  const listed=listedProducts().sort(catalogOrderCompare(state.catalog));
  const cats=state.catalog.filter(c=>!c.hidden&&listed.some(p=>p.mainCat===c.id)).slice(0,4);
  // 最後一格綠色「喜歡的先按 ♡ 收藏」2026-12 拿掉了（老闆嫌「收藏」的說明出現太多次，第一次按愛心時的提示就夠了）
  grid.style.setProperty("--cols",cats.length);
  grid.innerHTML=cats.map((cat,i)=>{
    // 後台「首頁版面設定」為這個分類上傳的縮圖優先；沒有的話自動抓分類底下第一件商品的照片
    // 縮圖實際只顯示約 56px 寬：給 120／200 兩種尺寸讓瀏覽器依螢幕解析度挑，不要每台都下載 200px
    const thumbUrl=cat.image||listed.find(p=>p.mainCat===cat.id&&(p.photos||[]).length)?.photos?.[0]||"";
    const thumbSrc=thumbUrl&&normalizePhotoUrl(thumbUrl,200);
    const thumbSet=buildSrcset(thumbUrl,[120,200]);
    return `
      <a class="cat-tile reveal" href="${escapeHTML(categoryPath(cat.id))}" data-cat="${escapeHTML(cat.id)}" style="--i:${i}">
        <span class="cat-tile__thumb">${thumbSrc?`<img loading="lazy" decoding="async" src="${escapeHTML(thumbSrc)}"${thumbSet?` srcset="${escapeHTML(thumbSet)}" sizes="56px"`:""} alt="">`:""}</span>
        <span class="cat-tile__name">${escapeHTML(cat.name)}</span>
        <span class="cat-tile__count">${mainCount(cat.id)} 件</span>
      </a>
    `;
  }).join("");
  grid.querySelectorAll(".cat-tile[data-cat]").forEach(link=>{
    link.addEventListener("click",event=>{
      if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
      event.preventDefault();
      setCategory(link.dataset.cat);
      document.getElementById("categories").scrollIntoView({behavior:"smooth",block:"start"});
    });
  });
  grid.querySelectorAll(".cat-tile__thumb img").forEach(img=>fadeInOnLoad(img));
  initRevealOnScroll();
}
// 首頁大圖：網址、尺寸跟每小時產生的首頁寫好的是同一份（shop-render.js 的 heroPhotoAttrs），一樣就不動、不會重新下載。
// 分類頁不放大圖、商品頁蓋著時先不下載，等換回首頁（setCategory）、關掉商品頁再放
function renderHeroPhoto(){
  const img=document.getElementById("heroPhotoImg");
  if(!img||isLightboxOpen()||document.body.classList.contains("cat-landing"))return;
  const photo=heroPhotoAttrs(state.layout,listedProducts(),state.catalog);
  if(!photo)return;
  img.alt=photo.alt;
  if(img.getAttribute("src")===photo.src&&(img.getAttribute("srcset")||"")===photo.srcset){
    if(img.complete&&img.naturalWidth)img.classList.add("is-loaded"); // 平常由 index.html 的 onload 加，這裡補「已經在快取裡」的
    return;
  }
  img.sizes=photo.sizes;
  img.srcset=photo.srcset;
  img.src=photo.src;
}
const FAVORITES_KEY="xintong_favorites_v1";
const FAVORITES_TTL_MS=4*60*60*1000; // 收藏清單超過 4 小時沒更新就視為過期
// 滑過去的第二張照片下載完才在照片框加 .second-ready，CSS 才把封面換成它（沒載好、載不到都維持封面）
function markSecondReady(img,host){
  const ready=()=>{if(img.naturalWidth)host.classList.add("second-ready")};
  if(img.complete)ready();else img.addEventListener("load",ready,{once:true});
}
function placeholderMarkup(text){
  return `<div class="placeholder"><div><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 15l5-5 4 4 3-3 6 6"/></svg><div>${escapeHTML(text)}</div></div></div>`;
}
function showBrokenImage(wrap,img){
  img.style.display="none";
  if(!wrap.querySelector(".broken-note"))wrap.insertAdjacentHTML("afterbegin",`<div class="placeholder broken-note"><div>${textHtml(state.pageText,"photoBroken")}</div></div>`);
}
// 這台裝置存的收藏；沒存過、過期、讀不到回傳 null
function readFavorites(){
  try{
    const data=JSON.parse(localStorage.getItem(FAVORITES_KEY)||"null");
    if(!data||!Array.isArray(data.items)||!data.savedAt)return null; // 舊格式或缺時間戳記一律視為過期
    if(Date.now()-data.savedAt>FAVORITES_TTL_MS)return null;
    // 舊格式是純 id 字串陣列，升級成 {id,qty,note,addedAt} 物件，數量預設 1
    return data.items.map(item=>typeof item==="string"?{id:item,qty:1,note:"",addedAt:data.savedAt}:item);
  }catch(e){return null}
}
function loadFavoritesLocal(){return readFavorites()||[]}
// 同時開兩個分頁：改之前先拿最新的那一份，不然後按的會把另一頁剛收藏的蓋掉；讀不到就用畫面上這份
function syncFavorites(){const latest=readFavorites();if(latest)state.favorites=latest}
// 另一個分頁改了收藏、從 LINE 切回來（瀏覽器把整頁留著）：愛心、件數、清單跟著換成最新的
function refreshFavorites(){
  const was=JSON.stringify(state.favorites);
  state.favorites=loadFavoritesLocal();
  if(JSON.stringify(state.favorites)===was)return;
  document.querySelectorAll("[data-fav-id]").forEach(btn=>paintHeart(btn));
  if(document.activeElement?.classList.contains("favorite-item-note"))showFavCount(); // 正在打備註：不重畫清單，打字才不會中斷
  else renderFavorites();
}
addEventListener("storage",e=>{if(e.key===FAVORITES_KEY||e.key===null)refreshFavorites()});
addEventListener("pageshow",e=>{if(e.persisted)refreshFavorites()});
function saveFavoritesLocal(){
  try{localStorage.setItem(FAVORITES_KEY,JSON.stringify({items:state.favorites,savedAt:Date.now()}))}catch(e){}
}
function isFavorite(id){return state.favorites.some(f=>f.id===id)}
function getFavorite(id){return state.favorites.find(f=>f.id===id)}
// 只切換該商品在畫面上（主清單＋本月選品）對應的愛心按鈕樣式，不整個重繪
// 商品區塊——原本呼叫 renderProducts()/renderPicks() 會讓整個網格重新排版、
// 重播一次進場動畫，使用者只是點一顆愛心，畫面卻整塊閃一下、跳一下。
// 跟燈箱裡 updateLbFavoriteBtn() 是同一種「只改該改的按鈕」做法。
function updateFavoriteButtons(id){
  document.querySelectorAll(`[data-fav-id="${CSS.escape(id)}"]`).forEach(btn=>paintHeart(btn));
}
// 愛心的樣子和說明一起換：滑鼠停著（和念畫面的軟體）說的是再按會怎樣，已收藏的就是「取消收藏」
function paintHeart(btn){
  const active=isFavorite(btn.dataset.favId);
  btn.classList.toggle("active",active);
  btn.title=textOf(state.pageText,active?"heartOff":"heartAdd");
  btn.setAttribute("aria-label",btn.title);
}
const prefersReducedMotion=()=>window.matchMedia("(prefers-reduced-motion: reduce)").matches;
// 飛行中的愛心數量：大於 0 時 renderFavorites() 先不更新導覽列的收藏數字，
// 等愛心飛到收藏按鈕才更新，數字跳動的時間點才會跟愛心「落地」對得上。
let favCountHolds=0;
// 收藏時愛心往內縮一下再彈回來，同時往外噴 8 顆小點點；取消收藏只把顏色退掉，不彈也不噴
// （動態參考 transitions.dev 的 Like button）
// 點點飛多遠：商品卡片 overflow:hidden，飛太遠會被切掉。這裡刻意不讀 getComputedStyle，
// 按下去的當下不要逼瀏覽器重算整頁樣式，按鈕反應才快（Google 的 INP 指標看的就是這個）
const LIKE_DIST={"favorite-btn":18,"p-card__fav":22};
function popFavoriteButton(btn,adding){
  if(!adding||prefersReducedMotion())return;
  const pop="cubic-bezier(.34,1.96,.64,1)";
  // .favorite-btn 滑鼠移上去本來就放大 1.1：從 1.1 彈，結束時才不會跳一下
  const base=CAN_HOVER&&btn.classList.contains("favorite-btn")&&btn.matches(":hover")?1.1:1;
  btn.animate([{transform:`scale(${base})`,easing:pop},{transform:`scale(${base*.82})`,offset:.3,easing:pop},{transform:`scale(${base})`}],{duration:350});
  const dist=LIKE_DIST[Object.keys(LIKE_DIST).find(c=>btn.classList.contains(c))]||20;
  const wrap=document.createElement("span");
  wrap.className="like-particles";
  const anims=[];
  for(let i=0;i<8;i++){
    // 每顆的角度、距離、大小、速度都抖一點，噴起來才自然
    const angle=i/8*Math.PI*2+(Math.random()-.5)*.5,d=dist*(.85+Math.random()*.4);
    const x=Math.cos(angle)*d,y=Math.sin(angle)*d,size=3*(.8+Math.random()*.5);
    const duration=600*(.85+Math.random()*.3),delay=Math.random()*40;
    const dot=document.createElement("i");
    dot.style.width=dot.style.height=size+"px";
    dot.style.margin=`${-size/2}px 0 0 ${-size/2}px`;
    wrap.appendChild(dot);
    anims.push(dot.animate([{opacity:0,transform:"translate(0,0) scale(.4)"},{opacity:1,transform:`translate(${x*.25}px,${y*.25}px) scale(1)`,offset:.2},{opacity:0,transform:`translate(${x}px,${y}px) scale(${.4+Math.random()*.4})`}],{duration,delay,easing:"ease-out",fill:"forwards"}));
  }
  btn.appendChild(wrap);
  Promise.allSettled(anims.map(a=>a.finished)).then(()=>wrap.remove());
}
// 收藏件數顯示在哪一顆按鈕上：平常是導覽列的；商品頁蓋住導覽列時，是商品頁右上角的 ♡
const favCounter=()=>document.querySelector(isLightboxOpen()?"#lightbox .lb-bar-fav":".favorites-fab");
function bumpFavoritesFab(){
  if(prefersReducedMotion())return;
  favCounter()?.animate([{transform:"scale(1)"},{transform:"scale(1.1)",offset:.35},{transform:"scale(1)"}],{duration:380,easing:"ease-out"});
}
// 導覽列、商品頁右上角的件數一起換
function showFavCount(n=favoriteProductsWithMeta().length){
  const bar=document.getElementById("lbBarFavCount");
  if(bar)bar.textContent=n;
  setFavoritesCount(n);
}
// 導覽列的收藏數字：數字有變才換；第一次顯示（剛打開網站）不播動畫
// （動態參考 transitions.dev 的 Number pop-in）
let favCountShown=false;
function setFavoritesCount(n){
  document.dispatchEvent(new CustomEvent("hs:favcount",{detail:{n,text:textOf(state.pageText,"favBar",{vars:{n}})}})); // 手機底部那一條的「已收藏 N 件」（siteFx）聽這個
  const el=document.getElementById("favoritesCount");
  if(!el)return;
  const text=String(n),prev=Number(el.textContent)||0;
  if(favCountShown&&el.textContent===text)return;
  const animate=favCountShown&&!prefersReducedMotion();
  favCountShown=true;
  if(!animate){el.textContent=text;return}
  // 每次都換成新的數字元素，動畫自己會從頭播，不用逼瀏覽器先重排版面
  el.style.setProperty("--digit-dir",n>prev?"1":"-1");
  el.innerHTML=`<span class="num-digits">${[...text].map((ch,i,all)=>`<span class="num-digit"${all.length>1&&i===all.length-1?' data-stagger="1"':""}>${ch}</span>`).join("")}</span>`;
}
function flyHeartToFab(btn){
  if(prefersReducedMotion())return;
  const target=favCounter()?.querySelector("svg");
  if(!target)return;
  const a=btn.getBoundingClientRect(),b=target.getBoundingClientRect();
  if(!a.width||!b.width)return;
  const x0=a.left+a.width/2,y0=a.top+a.height/2;
  const dx=b.left+b.width/2-x0,dy=b.top+b.height/2-y0;
  const fly=document.createElement("div");
  fly.className="fav-fly";
  if(btn.classList.contains("favorite-btn"))fly.style.color="var(--danger)";
  else if(isLightboxOpen())fly.style.color="var(--brand)";
  fly.style.left=x0+"px";
  fly.style.top=y0+"px";
  fly.innerHTML='<div><div><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19.8 4.6 12.6a4.8 4.8 0 0 1 6.8-6.8l.6.6.6-.6a4.8 4.8 0 0 1 6.8 6.8z"/></svg></div></div>';
  document.body.appendChild(fly);
  const moveY=fly.firstElementChild,scale=moveY.firstElementChild,dur=680;
  favCountHolds++;
  // 水平先慢後快、垂直先快後慢，兩者疊起來就是一條先往上、再轉向收藏按鈕的弧線
  fly.animate([{transform:"translateX(0)"},{transform:`translateX(${dx}px)`}],{duration:dur,easing:"cubic-bezier(.5,0,.75,.5)",fill:"forwards"});
  scale.animate([{transform:"scale(1)",opacity:1},{transform:"scale(1.4)",opacity:1,offset:.18},{transform:"scale(.55)",opacity:.95,offset:.9},{transform:"scale(.4)",opacity:0}],{duration:dur,fill:"forwards"});
  moveY.animate([{transform:"translateY(0)"},{transform:`translateY(${dy}px)`}],{duration:dur,easing:"cubic-bezier(.2,.8,.35,1)",fill:"forwards"})
    .finished.catch(()=>{}).then(()=>{
      fly.remove();
      favCountHolds--;
      if(!favCountHolds)showFavCount();
      bumpFavoritesFab();
    });
}
// sourceBtn：使用者實際點的那顆愛心，有傳才播按鈕回饋；加入收藏時再飛一顆小愛心到導覽列
function toggleFavorite(id,sourceBtn){
  syncFavorites();
  const adding=!isFavorite(id);
  if(adding){
    state.favorites.push({id,qty:1,note:"",addedAt:Date.now()});
  }else{
    state.favorites=state.favorites.filter(f=>f.id!==id);
  }
  favPop(adding);
  saveFavoritesLocal();
  updateFavoriteButtons(id);
  if(adding){const product=state.products.find(p=>p.id===id);if(product)track("add_to_wishlist",gaItemParams(product))}
  if(sourceBtn){
    popFavoriteButton(sourceBtn,adding);
    if(adding)flyHeartToFab(sourceBtn);
    else bumpFavoritesFab();
  }
  renderFavorites();
}
function setFavoriteQty(id,qty){
  syncFavorites();
  if(qty<=0){
    state.favorites=state.favorites.filter(f=>f.id!==id);
  }else{
    const fav=getFavorite(id);
    if(fav)fav.qty=qty;
  }
  saveFavoritesLocal();
  updateFavoriteButtons(id);
  renderFavorites();
}
function setFavoriteNote(id,note){
  syncFavorites();
  const fav=getFavorite(id);
  if(!fav)return;
  fav.note=note;
  saveFavoritesLocal();
}
function parsePriceNumber(price){
  const digits=priceDigits(price);
  if(digits!=null)return Number(digits);
  const n=parseFloat(String(price||"").replace(/[,，]/g,"").trim());
  return Number.isFinite(n)?n:null;
}
// history:false 是「上一頁／下一頁」本身造成的開關（見下面 popstate），不再另外記瀏覽紀錄
function toggleFavoritesPanel(force,{history:useHistory=true}={}){
  const panel=document.getElementById("favoritesPanel");
  const open=typeof force==="boolean"?force:!panel.classList.contains("open");
  if(open===panel.classList.contains("open"))return;
  panel.classList.toggle("open",open);
  document.dispatchEvent(new CustomEvent("hs:favpanel",{detail:open}));
  if(!useHistory)return;
  if(open)pushView(location.href);
  else if(canStepBack()&&history.state.fav&&!history.state.product)history.back();
  else replaceView(location.href);
}
// 收藏清單裡的每件商品：有記下選的規格就換成那個規格的尺寸和價格；_choice 是「寬 60 cm／白橡色」這樣的說明
function favoriteProductsWithMeta(){
  return state.favorites.map(f=>{
    const product=state.products.find(p=>p.id===f.id);
    if(!product||product.status!=="active")return null;
    const vi=productVariants(product).findIndex(v=>v.name===f.spec);
    const shown=vi>=0?productWithVariant(product,vi):productVariants(product).length?productWithVariant(product,0):product;
    const color=productOptions(product).some(o=>o.name===f.color)?f.color:"";
    const spec=vi>=0?f.spec:productVariants(product)[0]?.name||"";
    const choice=[spec,color].filter(Boolean).join("／");
    return {...shown,_qty:f.qty||1,_note:f.note||"",_choice:choice,_spec:spec,_color:color};
  }).filter(Boolean);
}
// 商品頁上收藏（或已收藏時換了規格、顏色）：把目前選的記到收藏清單
function rememberLbChoice(){
  syncFavorites();
  const fav=lbProduct&&getFavorite(lbProduct.id);
  if(!fav)return;
  fav.spec=productVariants(lbProduct)[lbVariant]?.name||"";
  fav.color=productOptions(lbProduct)[lbOption]?.name||"";
  saveFavoritesLocal();
  renderFavorites();
}
function renderFavorites(){
  const list=document.getElementById("favoritesList");
  const footer=document.getElementById("favoritesFooter");
  const subtitle=document.getElementById("favoritesSubtitle");
  document.getElementById("favoritesPreview").style.display="none";
  list.style.display="";
  const allProducts=favoriteProductsWithMeta();
  const totalQty=allProducts.reduce((sum,p)=>sum+p._qty,0);
  if(!favCountHolds)showFavCount(allProducts.length);
  updateLbFavoriteBtn(); // 在收藏清單裡移除了正在看的那件，商品頁的按鈕要跟著變回來
  subtitle.textContent=allProducts.length?textOf(state.pageText,"favSub",{vars:{n:allProducts.length,q:totalQty}}):"";
  if(!allProducts.length){
    footer.style.display="none";
    list.innerHTML=`<div class="favorites-empty">${textHtml(state.pageText,"favEmpty")}</div>`;
    return;
  }
  footer.style.display="block";
  const products=allProducts;
  // 合計只算有標價的；有的沒標價就寫清楚幾件有標、幾件要老闆報價，不要讓人以為是全部的價錢
  const priceOf=p=>parsePriceNumber(activeSalePrice(p)||p.price),t=(key,vars)=>escapeHTML(textOf(state.pageText,key,{vars}));
  const total=products.reduce((sum,p)=>sum+(priceOf(p)??0)*p._qty,0),priced=products.reduce((sum,p)=>sum+(priceOf(p)!=null?p._qty:0),0);
  document.getElementById("favoritesTotal").innerHTML=total>0?`<span>${t("favTotal")}${priced<totalQty?`<small>${t("favTotalPart",{a:priced,b:totalQty-priced})}</small>`:""}</span><span>$ ${total.toLocaleString()}</span>`:"";
  list.innerHTML="";
  products.forEach((product,i)=>{
    const item=document.createElement("div");
    item.className="favorite-item";
    const photo=normalizePhotoUrl((product.photos||[])[0]||"",200);
    const price=priceOf(product);
    const subtotal=price!=null?`$ ${(price*product._qty).toLocaleString()}`:"";
    item.innerHTML=`
      <img src="${escapeHTML(photo)}" alt="">${products.length>1?`<span class="fav-no" aria-hidden="true">${i+1}</span>`:""}
      <div>
        <div class="favorite-item-name">${escapeHTML(product.name)}</div>
        ${product._choice?`<div class="favorite-item-choice">${escapeHTML(product._choice)}</div>`:""}
        <div class="favorite-item-meta">${escapeHTML(getSizeSummary(product))}</div>
        <div class="favorite-item-row">
          <div class="favorite-item-qty">
            <button class="qty-btn" data-dir="-1" aria-label="少一件">−</button>
            <span>${product._qty}</span>
            <button class="qty-btn" data-dir="1" aria-label="多一件">+</button>
          </div>
          ${subtotal?`<div class="favorite-item-subtotal">${subtotal}</div>`:""}
        </div>
        <input class="favorite-item-note" type="text" placeholder="${t("favNoteHint")}" value="${escapeHTML(product._note)}">
      </div>
      <button class="favorite-item-remove" title="移除"><svg viewBox="0 0 24 24" width="14" height="14" data-icon><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>
    `;
    item.querySelector("img").onclick=()=>openProductDetail(product.id);
    item.querySelector(".favorite-item-name").onclick=()=>openProductDetail(product.id);
    item.querySelector(".favorite-item-remove").onclick=()=>setFavoriteQty(product.id,0);
    item.querySelectorAll(".qty-btn").forEach(btn=>{
      btn.onclick=()=>setFavoriteQty(product.id,product._qty+parseInt(btn.dataset.dir,10));
    });
    item.querySelector(".favorite-item-note").addEventListener("input",e=>setFavoriteNote(product.id,e.target.value));
    list.appendChild(item);
  });
  list.insertAdjacentHTML("beforeend",sizeLineupHtml(products.slice(0,12).map((product,i)=>({product,n:i+1})),state)); // 一起比大小
}

/* ── 每件商品的網址、手機的「上一頁」───────────────────────────
   打開商品時網址換成這件商品自己的網址（/p/商品編號）：分享、加書籤、重新整理都會回到這件商品，
   每小時自動產生的靜態頁（_tools/build-pages.mjs）也讓 Google 能一件一件收錄、LINE／FB 分享時
   顯示這件商品的照片跟名稱。
   打開商品頁、收藏清單時各多記一筆瀏覽紀錄，手機按「上一頁」就是把它關掉、不會直接離開網站，
   按「下一頁」會再打開。從商品網址直接進來的沒有上一筆可以退，關掉時停在那件商品的分類頁、不多記一筆。 */
const PAGE_LOAD_ID=Math.random().toString(36).slice(2); // 分辨哪幾筆瀏覽紀錄是這次打開網頁之後自己加的
const HOME_TITLE=document.querySelector("title")?.dataset.homeTitle||document.title;
const isLightboxOpen=()=>document.getElementById("lightbox").classList.contains("open");
const isFavoritesOpen=()=>document.getElementById("favoritesPanel").classList.contains("open");
// 網址 /p/商品編號（或 /p/商品編號.html）→ 商品編號
function productIdFromPath(path){
  const m=/^\/p\/([^/]+?)(?:\.html)?\/?$/.exec(path);
  if(!m)return null;
  try{return decodeURIComponent(m[1])}catch(e){return null}
}
// 網址現在是不是某件商品（從 Google、別人傳的連結直接打開的）
const atProductUrl=()=>!!productIdFromPath(location.pathname)||location.hash.startsWith("#product-");
// 目前畫面要記進瀏覽紀錄的樣子：哪件商品開著、收藏清單開著沒
// lbDepth：從打開商品頁到現在，連續點了幾件商品（同類商品）——關掉時一次退回打開前
// sheet：手機的篩選面板開著沒，按上一頁要先關面板
function viewState(pushed,lbDepth=0){return {hs:PAGE_LOAD_ID,pushed,product:isLightboxOpen()&&lbProduct?lbProduct.id:null,fav:isFavoritesOpen(),lbDepth,sheet:sheet.isOpen()?sheet.kind:null}}
// 這一筆是這次自己加的：上一筆也還在這個網頁裡，可以直接退回去
const canStepBack=()=>history.state?.hs===PAGE_LOAD_ID&&history.state.pushed===true;
function pushView(url,lbDepth=0){try{history.pushState(viewState(true,lbDepth),"",url)}catch(e){}}
function replaceView(url){try{history.replaceState(viewState(canStepBack(),canStepBack()?history.state.lbDepth||0:0),"",url)}catch(e){}}
let closingProduct=false; // 按 × 關商品頁、一次退好幾筆的途中
window.addEventListener("popstate",event=>{
  const s=event.state||{};
  // 篩選面板：退到沒有面板的那一筆就關掉；往前回到有面板的那一筆就再打開
  if(!s.sheet&&sheet.isOpen())sheet.close({history:false});
  else if(s.sheet==="filter"&&!sheet.isOpen("filter"))sheet.open("filter",filterSheetHtml(),textOf(state.pageText,"filterBtn"));
  if(closingProduct){
    // 按 × 退回打開商品頁前那一筆：商品頁已經關了；退到的那筆如果是從商品網址直接進來的，停在那件商品的分類頁
    closingProduct=false;
    if(isLightboxOpen())closeLightbox({history:false});
    if(s.product){if(atProductUrl())landOnProductCategory(state.products.find(p=>p.id===s.product));else replaceView(location.href)}
    if(!!s.fav!==isFavoritesOpen())toggleFavoritesPanel(!!s.fav,{history:false});
    return;
  }
  const want=s.product||null;
  if(want){
    if(!isLightboxOpen()||lbProduct?.id!==want){
      if(state.products.some(p=>p.id===want))openProductDetail(want,null,{history:false});
      else if(isLightboxOpen())closeLightbox({history:false});
    }
  }else if(isLightboxOpen())closeLightbox({history:false});
  if(!!s.fav!==isFavoritesOpen())toggleFavoritesPanel(!!s.fav,{history:false});
});
let lbPhotos=[],lbFull=false,lbCurrent=0,lbZoomed=null,lbProduct=null,lastFocusedElement=null; // lbPhotos：照片原本的網址；lbFull：大張的到了沒；lbZoomed：正在放大的那張
let lbOption=-1; // 商品頁目前選的顏色（-1＝沒選）
let lbVariant=0; // 商品頁目前選的規格（有規格的商品一打開先選第一個）
// ── 點商品卡片時照片從卡片飛進燈箱 ─────────────────────────────
// 只有動畫期間會用一張照片複本（.lb-fly）代替燈箱照片；照片落定之後就是原本的
// 燈箱，滑鼠移上去放大、手機左右滑換照片都照舊。
let lbFlip=null;        // 進行中的「飛進去」動畫
let lbFlipSource=null;  // 這次燈箱是從哪張卡片的圖框開的，關閉時飛回那裡
const LB_STAGE_SHADOW="0 24px 70px rgba(0,0,0,.18)",LB_NO_SHADOW="0 0 0 rgba(0,0,0,0)";
function canFlipLightbox(){
  // 使用者雙指放大整個網頁時座標會偏掉，這種情況直接用原本的開關方式
  return !prefersReducedMotion()&&(!window.visualViewport||Math.abs(visualViewport.scale-1)<.01);
}
function lbSourceShape(wrap){
  // 本月選品的照片佔圖框 88%（四周各留 6%）、圓角 16px；主清單的照片四周留 5px、直角
  const rect=wrap.getBoundingClientRect();
  const isPick=wrap.classList.contains("p-card__media");
  return {rect,radius:isPick?16:0,pad:isPick?rect.width*.06:5};
}
function lbFlyFrame(rect,radius,shadow){
  return {left:rect.left+"px",top:rect.top+"px",width:rect.width+"px",height:rect.height+"px",borderRadius:radius+"px",boxShadow:shadow};
}
function makeLbFly(rect,radius,pad,srcs){
  const box=document.createElement("div");
  box.className="lb-fly";
  Object.assign(box.style,{left:rect.left+"px",top:rect.top+"px",width:rect.width+"px",height:rect.height+"px",borderRadius:radius+"px"});
  srcs.forEach(src=>{
    const img=new Image();
    img.alt="";
    img.src=src;
    img.style.padding=pad+"px";
    box.appendChild(img);
  });
  document.body.appendChild(box);
  return box;
}
function setWrapImagesHidden(wrap,hidden){
  wrap.querySelectorAll("img").forEach(img=>{img.style.visibility=hidden?"hidden":""});
}
// 燈箱打開前先量卡片圖框的位置（打開後桌面版捲軸消失，版面會左右位移）
function prepareLbFlip(wrap){
  if(!wrap||!canFlipLightbox())return null;
  const primary=wrap.querySelector("img.img-primary");
  if(!primary||!primary.complete||!primary.naturalWidth)return null;
  const shape=lbSourceShape(wrap);
  const srcs=[primary.currentSrc||primary.src];
  // 桌面版滑鼠移在卡片上時顯示的是第二張照片，飛行時先疊著它再淡出成封面照
  const secondary=wrap.querySelector("img.img-secondary");
  if(secondary&&secondary.complete&&secondary.naturalWidth&&parseFloat(getComputedStyle(secondary).opacity)>.5){
    srcs.push(secondary.currentSrc||secondary.src);
  }
  return {wrap,shape,srcs};
}
function finishLbFlipOpen(){
  if(!lbFlip)return;
  const {box,wrap}=lbFlip;
  lbFlip=null;
  box.remove();
  setWrapImagesHidden(wrap,false);
  document.getElementById("lightbox").classList.remove("lb-flip");
}
function startLbFlipOpen(prep){
  const lightbox=document.getElementById("lightbox");
  lightbox.classList.add("lb-flip");
  const to=document.getElementById("lbStage").getBoundingClientRect();
  const {shape,srcs,wrap}=prep;
  const box=makeLbFly(shape.rect,shape.radius,shape.pad,srcs);
  setWrapImagesHidden(wrap,true);
  lbFlip={box,wrap};
  const dur=460,easing="cubic-bezier(.2,.8,.2,1)";
  const move=box.animate([lbFlyFrame(shape.rect,shape.radius,LB_NO_SHADOW),lbFlyFrame(to,8,LB_STAGE_SHADOW)],{duration:dur,easing,fill:"forwards"});
  box.querySelectorAll("img").forEach(img=>img.animate([{padding:shape.pad+"px"},{padding:"0px"}],{duration:dur,easing,fill:"forwards"}));
  if(srcs.length>1)box.lastElementChild.animate([{opacity:1},{opacity:0}],{duration:dur*.55,easing:"ease",fill:"forwards"});
  document.getElementById("lbInfo").animate([{transform:"translateY(24px)"},{transform:"none"}],{duration:480,delay:120,easing:"cubic-bezier(.16,.84,.44,1)",fill:"backwards"});
  const mine=lbFlip;
  move.finished.catch(()=>{}).then(()=>{
    if(lbFlip!==mine)return;
    mine.landed=true;
    // 燈箱照片還沒載入完就先讓複本留在原位，等照片到了再換，避免中間空白一下
    const img=document.getElementById("lbImg");
    const ready=()=>!img.classList.contains("lb-img-loading")&&img.complete&&img.naturalWidth>0;
    if(ready()){finishLbFlipOpen();return}
    const giveUp=setTimeout(finishLbFlipOpen,2500);
    img.addEventListener("load",()=>{clearTimeout(giveUp);if(lbFlip===mine)finishLbFlipOpen()},{once:true});
  });
}
function flyBackToCard(wrap,from,src){
  const lightbox=document.getElementById("lightbox");
  const shape=lbSourceShape(wrap);
  const box=makeLbFly(from,8,0,[src]);
  setWrapImagesHidden(wrap,true);
  const dur=400,easing="cubic-bezier(.4,0,.2,1)";
  box.querySelector("img").animate([{padding:"0px"},{padding:shape.pad+"px"}],{duration:dur,easing,fill:"forwards"});
  box.animate([lbFlyFrame(from,8,LB_STAGE_SHADOW),lbFlyFrame(shape.rect,shape.radius,LB_NO_SHADOW)],{duration:dur,easing,fill:"forwards"})
    .finished.catch(()=>{}).then(()=>{
      setWrapImagesHidden(wrap,false);
      box.remove();
      // 這段時間內又打開了燈箱（例如又點了一張卡片）就不要把新的狀態拿掉
      if(!lightbox.classList.contains("open"))lightbox.classList.remove("lb-flip");
    });
}
// 商品頁蓋住整個畫面時，後面的網頁不能用 Tab 跳進去、螢幕報讀也不唸
function setPageInert(on){document.querySelectorAll("nav,#navLinksMobile,main,footer,#listBar,.modal-overlay").forEach(el=>{el.inert=on})}
// 從商品網址直接進來（Google、別人傳的連結），看完關掉：停在這件商品的分類頁最上面，不是首頁
function landOnProductCategory(product){
  const hit=productListCategory(product,state.catalog,listedProducts());
  if(!hit){replaceView(listUrl());return}
  document.body.classList.add("cat-landing");
  setCategory(hit.main,hit.sub);
  scrollTo({top:0,behavior:"instant"});
}
// options.history："auto"＝點商品打開（多記一筆瀏覽紀錄，商品頁已經開著就換掉那一筆）、
// "replace"＝從商品網址進來（換掉目前這筆）、false＝上一頁／下一頁造成的（不動瀏覽紀錄）
function openProductDetail(id,sourceWrap,{history:mode="auto"}={}){
  const product=state.products.find(p=>p.id===id);
  if(!product)return;
  if(sheet.isOpen())sheet.close({history:"replace"});
  pushRecent(id);
  const wasOpen=isLightboxOpen();
  finishLbFlipOpen();
  const flipPrep=prepareLbFlip(sourceWrap);
  lbFlipSource=flipPrep?sourceWrap:null;
  const isProductSwitch=lbProduct!==product;
  lbOption=-1; // 每次打開都從「還沒選顏色」開始，跟照片從第 1 張開始一致
  lbVariant=0; // 規格先選第一個，尺寸馬上看得到
  // 已經收藏過、而且記著選了哪個規格／顏色：打開時照收藏的選好
  const favChoice=getFavorite(product.id);
  if(favChoice){
    const vi=productVariants(product).findIndex(v=>v.name===favChoice.spec);if(vi>=0)lbVariant=vi;
    const oi=productOptions(product).findIndex(o=>o.name===favChoice.color);if(oi>=0)lbOption=oi;
  }
  lbProduct=product;
  const cover=(product.photos||[]).filter(Boolean);
  lbFull=false;
  lbPhotos=cover.length?cover:[sampleSvg(product.name||"商品圖片","#8a7b68","#5b5448")];
  lbCurrent=0;
  if(!wasOpen)lastFocusedElement=document.activeElement;
  const lightbox=document.getElementById("lightbox");
  // 從商品網址進來的靜態頁（_tools/build-pages.mjs 產生）一開始就畫好了這件商品、照片也是同一張：
  // 不要先蓋住照片再顯示，不然畫面會閃一下
  const prerendered=lightbox.dataset.prerendered===id;
  delete lightbox.dataset.prerendered;
  // 每次打開、換一件商品都從最上面開始看（商品頁本身和右邊資訊欄都會捲，不然會停在上一件捲到的地方）
  // 例外：一打開就畫好的商品靜態頁（從 Google 點進來），客人可能已經往下捲了，資料到了不要把他拉回頂端
  if(!prerendered&&(!wasOpen||isProductSwitch)){lightbox.scrollTop=0;document.getElementById("lbInfo").scrollTop=0}
  lightbox.classList.add("open");
  lightbox.setAttribute("aria-hidden","false");
  document.body.classList.add("lightbox-open");
  // 換了商品才需要先蓋住畫面：不然新照片還沒下載完之前，畫面會繼續顯示
  // 上一個商品的照片，容易讓人誤以為切換失敗或卡住。
  renderLbPhotos(isProductSwitch&&!prerendered);
  renderLbInfo();
  setPageInert(true);
  lightbox.focus({preventScroll:true}); // 焦點放在商品頁本身：按 Tab 從第一顆按鈕開始，按鈕上不會先有一圈藍框
  if(flipPrep)startLbFlipOpen(flipPrep);
  // 分頁標題先換（瀏覽紀錄、流量統計記的是換網址那一刻的標題），再換網址
  document.title=`${product.name||"商品"}｜${SITE_NAME}`;
  if(mode==="replace"||(mode==="auto"&&wasOpen))replaceView(productPath(id));
  else if(mode==="auto"||mode==="push")pushView(productPath(id),(wasOpen&&canStepBack()?history.state.lbDepth||0:0)+1);
  track("view_item",gaItemParams(product));
  // 商品文件的封面只是縮圖，燈箱一律要換成 gallery 子文件裡的原始畫質照片
  const totalCount=product.photoCount??cover.length;
  if(totalCount>0){
    Storage.getGallery(id).then(full=>{
      if(!full.length||lbProduct?.id!==product.id)return;
      lbPhotos=full;lbFull=true;
      renderLbPhotos();
    });
  }
}
function closeLightbox({history:useHistory=true}={}){
  const lightbox=document.getElementById("lightbox");
  if(!lightbox.classList.contains("open"))return;
  // 照片飛回卡片的條件：從卡片打開、還停在第一張照片（卡片上顯示的就是這張）、
  // 沒有放大中、卡片還在畫面上。其他情況（例如放大中按 ESC、已經換到第 2 張照片）
  // 維持原本的淡出，照片才不會在落回卡片時突然換成另一張或跳一下。
  const wrap=lbFlipSource;
  lbFlipSource=null;
  // 飛進來的途中就關掉：直接淡出。已經落定、只是在等燈箱照片載入：用那張複本飛回去
  const midFlight=!!lbFlip&&!lbFlip.landed;
  const lbImgEl=document.getElementById("lbImg");
  const backSrc=lbFlip?lbFlip.box.querySelector("img").src:(lbImgEl.naturalWidth?lbImgEl.currentSrc||lbImgEl.src:"");
  finishLbFlipOpen();
  let from=null;
  if(wrap&&!midFlight&&backSrc&&lbCurrent===0&&!lbZoomed&&document.contains(wrap)&&lightbox.classList.contains("open")&&canFlipLightbox()){
    const r=wrap.getBoundingClientRect();
    if(r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth){
      from=document.getElementById("lbStage").getBoundingClientRect();
      lightbox.classList.add("lb-flip");
    }
  }
  lightbox.classList.remove("open");
  lightbox.setAttribute("aria-hidden","true");
  document.querySelectorAll("#lbInfo iframe").forEach(f=>f.remove()); // 說明裡的影片還在播：關掉商品頁就停
  document.body.classList.remove("lightbox-open");
  resetZoom();
  setPageInert(false);
  if(lastFocusedElement instanceof HTMLElement)lastFocusedElement.focus({preventScroll:true});
  lastFocusedElement=null;
  document.title=listTitle();
  if(useHistory){
    if(canStepBack()&&history.state.product){closingProduct=true;history.go(-(history.state.lbDepth||1))}
    else if(atProductUrl())landOnProductCategory(lbProduct);
    else replaceView(location.href);
  }
  syncDock();
  renderRecent({keepView:true});
  renderHeroPhoto(); // 從商品網址直接進來的，首頁大圖到這時候才需要下載
  // 捲軸回來之後才量卡片的落點
  if(from)flyBackToCard(wrap,from,backSrc);
}
function updateLbFavoriteBtn(){
  if(!lbProduct)return;
  const active=isFavorite(lbProduct.id);
  // 商品頁的收藏按鈕（shop-render.js 的 askListHtml）：還沒收藏＝收藏這件；收藏了＝已收藏，再按一次取消
  const ask=document.getElementById("lbAskBtn");
  if(ask){
    ask.classList.toggle("is-added",active);
    ask.title=active?textOf(state.pageText,"heartOff"):"";
    ask.querySelector("span").textContent=active?textOf(state.pageText,"askBtnDone",{vars:{n:favoriteProductsWithMeta().length}}):textOf(state.pageText,"askBtn");
  }
  syncDock();
}
/* 商品頁的收藏：大按鈕、手機底部那顆都走這裡，按一次收藏、再按一次取消（2026-12 老闆：以前第二下會跳到收藏清單，沒辦法取消）。
   清單從右上角的 ♡ 打開，所以收藏時愛心會飛到那裡，客人才知道收到哪裡去了 */
function lbAskClick(btn=document.getElementById("lbAskBtn")){
  if(!lbProduct)return;
  syncFavorites();
  const adding=!isFavorite(lbProduct.id),heart=btn?.querySelector("svg");
  if(adding&&heart)flyHeartToFab(heart);else bumpFavoritesFab();
  toggleFavorite(lbProduct.id);
  rememberLbChoice(); // 記下選的規格、顏色（取消收藏時找不到就不做）
  if(adding){bounceHeart(document.getElementById("lbAskBtn"));bounceHeart(dockEl?.querySelector(".lb-dock-btn"))}
}
/* 按了愛心之後：畫面上方（選單、商品頁頂端那條的下面）很快跳一個小小的「已收藏」，一秒多就收起來；
   取消收藏是「已取消收藏」。2026-12 老闆：底部不要兩條重複的提示——手機底部已經有「已收藏 N 件・一次問老闆」長條，
   所以這裡只說「收好了」，不放說明、不放按鈕，也不擋到手指（點不到它，點下去是底下的東西）。字在後台「網站文字」改 */
let favPopTimer=0;
function favPop(added){
  let el=document.getElementById("favPop");
  if(!el){
    el=document.createElement("div");
    el.id="favPop";el.className="fav-pop";el.setAttribute("role","status");
    el.innerHTML=HEART_ICON+"<span></span>";
    document.body.appendChild(el);
  }
  el.classList.toggle("is-off",!added);
  el.querySelector("span").textContent=textOf(state.pageText,added?"favPop":"favPopOff");
  const bar=isLightboxOpen()?document.querySelector("#lightbox .lb-bar"):document.querySelector("nav");
  el.style.top=Math.max(10,Math.round(bar?.getBoundingClientRect().bottom||0)+10)+"px";
  el.classList.remove("show");void el.offsetWidth; // 連按時從頭再跳一次
  el.classList.add("show");
  clearTimeout(favPopTimer);
  favPopTimer=setTimeout(()=>el.classList.remove("show"),1100);
}
// 商品頁的收藏大按鈕（手機底部收藏列也是）：收藏時按鈕裡的愛心彈一下（B5；卡片上的愛心另有 popFavoriteButton）
function bounceHeart(btn){
  const svg=btn?.querySelector("svg");
  if(!svg||prefersReducedMotion())return;
  svg.animate([{transform:"scale(1)"},{transform:"scale(1.34)",offset:.35},{transform:"scale(.9)",offset:.7},{transform:"scale(1)"}],{duration:440,easing:"ease-out"});
}
/* 商品頁右側那一欄（尺寸區塊、款式、說明、LINE 詢問）的內容在 shop-render.js，
   自動產生的商品靜態頁也用同一份，兩邊畫出來一樣。 */
// 規格（後台填的 variants）：點了尺寸跟著換；顏色（後台填的 options）：點了會換到那個顏色指定的照片。
// 選的規格、顏色會記在收藏清單裡，用 LINE 詢問時一起帶上
// 再按一次同一個款式就取消選取
document.getElementById("lbInfo").addEventListener("click",e=>{
  if(e.target.closest("[data-share]")){shareProduct();return}
  // 同類商品：在商品頁裡換成那件商品，多記一筆瀏覽紀錄（上一頁回到原本這件）；按住 Ctrl／⌘ 照樣開新分頁
  const sim=e.target.closest("a[data-similar]");
  if(sim){
    if(e.ctrlKey||e.metaKey||e.shiftKey||e.button!==0)return;
    if(!state.products.some(p=>p.id===sim.dataset.similar))return;
    e.preventDefault();
    openProductDetail(sim.dataset.similar,null,{history:"push"});
    return;
  }
  // 商品說明裡的影片：按了才載入 YouTube；連到別件商品的連結：跟同類商品一樣在這裡換過去
  if(e.button===0&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey){
    const clip=e.target.closest("a.rt-video[data-yt]"),link=e.target.closest(".lb-product-note a[href^='/p/']");
    const id=link&&productIdFromPath(link.pathname);
    if(clip){e.preventDefault();playNoteVideo(clip);return}
    if(id&&id!==lbProduct?.id&&state.products.some(p=>p.id===id)){e.preventDefault();openProductDetail(id,null,{history:"push"});return}
  }
  // 規格：一定有一個選著，點了就換尺寸（和價格）
  const vbtn=e.target.closest(".lb-var");
  if(vbtn&&lbProduct){
    const i=Number(vbtn.dataset.var);
    if(!productVariants(lbProduct)[i])return;
    lbVariant=i;
    rememberLbChoice();
    renderLbInfo();
    renderLbCompare();
    document.querySelector(`#lbInfo .lb-var[data-var="${i}"]`)?.focus({preventScroll:true});
    return;
  }
  const btn=e.target.closest(".lb-opt");
  if(!btn||!lbProduct)return;
  const i=Number(btn.dataset.opt),opt=productOptions(lbProduct)[i];
  if(!opt)return;
  lbOption=lbOption===i?-1:i;
  rememberLbChoice();
  renderLbInfo();
  if(lbOption>=0&&Number.isInteger(opt.photo)&&opt.photo>=0&&opt.photo<lbPhotos.length)lbGo(opt.photo);
  document.querySelector(`#lbInfo .lb-opt[data-opt="${i}"]`)?.focus({preventScroll:true});
});
/* ── 商品頁的照片：一格一張橫著排，手機手指直接滑，電腦按兩邊箭頭或鍵盤 ← →，到頭就停、不繞圈。
   最後一格是「尺寸對照」（跟房門、大人畫在一起，shop-render.js 的 sizeCompareHtml；尺寸沒填齊的商品沒有這一格）。
   第一張先用列表那個大小（多半有快取，馬上看得到）再換成大張的；其他張滑到附近才下載 */
const lbTrack=document.getElementById("lbTrack"),lbDots=document.getElementById("lbDots"),lbThumbs=document.getElementById("lbThumbs");
let lbImgToken=0,lbDotsKey="",lbScrollLock=0,lbScrollTimer=0,lbTrackW=0;
const lbSlides=()=>[...lbTrack.children];
const lbOnCompare=()=>!!lbSlides()[lbCurrent]?.classList.contains("lb-cmp");
const lbSrc=i=>normalizePhotoUrl(lbPhotos[i]||"",lbFull?1600:600);
// reset：換到別的商品。不是的話（大張的到了、資料更新）只換網址，不重建格子，客人正在滑也不會被打斷
function renderLbPhotos(reset=false){
  const img=document.getElementById("lbImg"),src=lbSrc(0),token=++lbImgToken,onCompare=lbOnCompare();
  // 只有「換到別的商品」才需要先蓋住舊照片；同一件稍後換成大張的，內容一樣，維持顯示舊的就好
  if(reset)img.classList.add("lb-img-loading");
  const preload=new Image();
  preload.onload=preload.onerror=()=>{
    if(token!==lbImgToken)return; // 已經換到別的商品了，這次載入結果不算數
    img.src=src;
    img.classList.remove("lb-img-loading");
  };
  preload.src=src;
  img.alt=photoAlt(lbProduct,state.catalog,1);
  const more=lbSlides().slice(1).filter(slide=>!slide.classList.contains("lb-cmp"));
  more.splice(reset?0:Math.max(0,lbPhotos.length-1)).forEach(slide=>slide.remove());
  for(let i=1;i<lbPhotos.length;i++){
    let slide=more[i-1];
    if(!slide){
      slide=document.createElement("div");slide.className="lb-stage";
      slide.append(document.createElement("img"));
      lbTrack.insertBefore(slide,lbTrack.querySelector(".lb-cmp"));
    }
    const photo=slide.firstElementChild;
    photo.alt=photoAlt(lbProduct,state.catalog,i+1);
    photo.dataset.src=lbSrc(i); // 滑到附近才真的下載（syncLbDots）
  }
  renderLbCompare();
  lbGo(onCompare&&!reset?lbSlides().length-1:lbCurrent,false);
}
// 「尺寸對照」那一格（換規格時跟著換）、照片下面的小圓點和小圖
function renderLbCompare(){
  const html=sizeCompareHtml(productWithVariant(lbProduct,lbVariant),state);
  let slide=lbTrack.querySelector(".lb-cmp");
  if(!html)slide?.remove();
  else{
    if(!slide){slide=document.createElement("div");slide.className="lb-stage lb-cmp";lbTrack.append(slide)}
    if(slide.innerHTML!==html)slide.innerHTML=html;
  }
  const n=lbPhotos.length,key=[lbProduct.id,!!html,...lbPhotos].join("|"),label=i=>`第 ${i+1} 張照片`;
  if(key!==lbDotsKey){
    lbDotsKey=key;
    lbDots.innerHTML=html||n>1?lbPhotos.map((_,i)=>`<button type="button" data-slide="${i}" aria-label="${label(i)}"></button>`).join("")+(html?`<button type="button" class="is-cmp" data-slide="${n}">${textHtml(state.pageText,"sizeCompare")}</button>`:""):"";
    lbThumbs.innerHTML=n>1?lbPhotos.map((url,i)=>`<img class="lb-thumb" data-slide="${i}" src="${escapeHTML(normalizePhotoUrl(url,200))}" alt="${label(i)}">`).join(""):"";
  }
  if(lbCurrent>lbTrack.children.length-1)lbGo(lbCurrent,false); // 這個規格沒有尺寸對照：退回最後一張照片
  else syncLbDots();
}
function syncLbDots(){
  const slides=lbSlides(),last=slides.length-1;
  slides.forEach((slide,i)=>{ // 現在這張和前後各一張才下載
    const photo=Math.abs(i-lbCurrent)<=1&&slide.querySelector("img[data-src]");
    if(photo){photo.src=photo.dataset.src;photo.removeAttribute("data-src")}
  });
  lbDots.querySelectorAll("button").forEach((d,i)=>d.setAttribute("aria-current",String(i===lbCurrent)));
  lbThumbs.querySelectorAll(".lb-thumb").forEach((t,i)=>t.classList.toggle("active",i===lbCurrent));
  [["lbPrev",0],["lbNext",last]].forEach(([id,end])=>{const b=document.getElementById(id);b.style.display=last>0?"grid":"none";b.disabled=lbCurrent===end});
}
function renderLbInfo(){
  const info=document.getElementById("lbInfo"),folds=()=>[...info.querySelectorAll(".lb-product-note .rt-fold")];
  const open=(info.dataset.product||lbProduct.id)===lbProduct.id?folds().map(f=>f.open):[]; // 換規格、收到最新資料會整塊重畫：說明裡已經展開的段落不要收回去
  info.innerHTML=productInfoHtml(lbProduct,state,{option:lbOption,variant:lbVariant,similar:similarProducts(lbProduct,listedProducts(),state.catalog)});
  info.dataset.product=lbProduct.id;
  folds().forEach((f,i)=>{if(i in open)f.open=open[i]});
  updateLbFavoriteBtn();
}
// 說明裡的影片：縮圖換成 YouTube 播放器（不留追蹤 cookie 的網址），馬上開始播
function playNoteVideo(link){
  const box=document.createElement("div");
  box.className=link.className;
  box.innerHTML=`<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(link.dataset.yt)}?autoplay=1&playsinline=1&rel=0" title="${escapeHTML(link.textContent)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
  link.replaceWith(box);
}
// 分享這件：手機跳出系統的分享選單，電腦直接複製連結
async function shareProduct(){
  if(!lbProduct)return;
  const url=SITE_ORIGIN+productPath(lbProduct.id),done=method=>track("share",{method,content_type:"product",item_id:lbProduct.id});
  if(navigator.share&&window.matchMedia("(pointer:coarse)").matches){
    try{await navigator.share({title:lbProduct.name,url});done("system");return}catch(e){if(e.name==="AbortError")return}
  }
  try{await navigator.clipboard.writeText(url)}catch(e){toast(textOf(state.pageText,"favCopyManual"));return}
  toast(textOf(state.pageText,"shareCopied"));
  done("copy_link");
}
/* ── 流量統計的事件（Google Analytics 4，設定在 <head> 的 GA_ID；沒設定、或不是正式網站時 track() 什麼都不做）──
   view_item 看了哪件商品、add_to_wishlist 收藏、generate_lead 按了詢問（LINE／電話）、
   search 搜尋了什麼、share 複製收藏清單連結。generate_lead 在 GA 後台設成「重要事件」就是轉換。 */
function track(name,params){try{window.hsTrack?.(name,params)}catch(e){}}
function gaItem(product,qty){
  const price=parsePriceNumber(activeSalePrice(product)||product.price);
  return {item_id:product.id,item_name:product.name||"",item_category:getMainName(product.mainCat),
    ...(getSubName(product.mainCat,product.subCat)?{item_category2:getSubName(product.mainCat,product.subCat)}:{}),
    ...(price!=null?{price}:{}),...(qty?{quantity:qty}:{})};
}
function gaItemParams(product){
  const item=gaItem(product);
  return {currency:"TWD",value:item.price||0,items:[item]};
}
// 網頁上有 data-lead 的連結（商品頁的 LINE 詢問、加 LINE 好友、電話）被按：記一次「詢問」
document.addEventListener("click",event=>{
  const el=event.target.closest?.("[data-lead]");
  if(!el)return;
  const params={method:el.dataset.lead};
  if(el.dataset.lead==="line"&&lbProduct&&isLightboxOpen())Object.assign(params,gaItemParams(lbProduct));
  track("generate_lead",params);
},true);
/* 收藏清單的分享連結。短碼在這裡當場產生、網址馬上就有，存進資料庫放到背後做：
   開 LINE、複製到剪貼簿都要在客人按下去的當下做，先等資料庫存好再開，手機（特別是 iPhone）
   會把晚開的 LINE 當成彈出視窗擋掉、剪貼簿也會拒絕。
   存失敗的話（網路斷了、資料庫不能用）：之後改用不需要資料庫的完整網址（只帶得了商品，數量、規格這些看 LINE 訊息）。
   products 是 favoriteProductsWithMeta() 的結果；回傳 {url, saved}：saved 存好是 true、失敗是 false。 */
let wishlistCodeBroken=false;
function wishlistLink(products){
  const items=products.map(p=>wishlistItem({id:p.id,qty:p._qty,note:p._note,spec:p._spec,color:p._color})).filter(Boolean);
  const fullUrl=`${location.origin}/#wishlist=${items.map(i=>i.id).join(",")}`;
  if(wishlistCodeBroken)return {url:fullUrl,fullUrl,saved:Promise.resolve(true)};
  const code=uid().slice(0,6);
  const saved=Storage.saveWishlist(code,items).then(()=>true,e=>{
    console.warn("心願清單短碼建立失敗，之後改用完整網址",e);
    wishlistCodeBroken=true;
    return false;
  });
  return {url:`${location.origin}/#w=${code}`,fullUrl,saved};
}
function buildFavoritesMessage(products,wishlistUrl){
  const lines=products.map((p,i)=>{
    let line=`${i+1}. ${p.name}${p._choice?`（${p._choice}）`:""} ${getSizeSummary(p)} × ${p._qty}`;
    if(p._note)line+=`\n　　備註：${p._note}`;
    return line;
  });
  return `${textOf(state.pageText,"favMsgHead")}\n\n${lines.join("\n")}\n\n${wishlistUrl}`;
}
function inquireAllFavorites(){
  const lineId=(state.contact?.line||"").trim();
  if(!lineId){toast(textOf(state.pageText,"favNoLine"));return}
  const products=favoriteProductsWithMeta();
  if(!products.length){toast(textOf(state.pageText,"favNone"));return}
  const link=wishlistLink(products);
  const msg=buildFavoritesMessage(products,link.url);
  // 按下去的當下就開 LINE（不能先等資料庫，原因見 wishlistLink 上面）
  window.open(`https://line.me/R/oaMessage/${encodeURIComponent(lineId)}/?${encodeURIComponent(msg)}`,"_blank","noopener");
  const items=products.map(p=>gaItem(p,p._qty));
  track("generate_lead",{method:"line_wishlist",currency:"TWD",value:items.reduce((sum,i)=>sum+(i.price||0)*(i.quantity||1),0),items});
  showFavoritesPreview(msg);
  // 短碼沒存成：訊息裡的商品名稱老闆照樣看得到，只是連結打不開；這裡換成完整網址的版本，客人要的話可以複製
  link.saved.then(ok=>{
    if(ok)return;
    showFavoritesPreview(buildFavoritesMessage(products,link.fullUrl));
    toast(textOf(state.pageText,"favLinkFailed"),5000);
  });
}
function showFavoritesPreview(msg){
  document.getElementById("favoritesList").style.display="none";
  document.getElementById("favoritesFooter").style.display="none";
  document.getElementById("favoritesPreviewBubble").textContent=msg;
  document.getElementById("favoritesPreview").style.display="block";
}
function resetFavoritesPreview(){
  renderFavorites();
}
async function copyFavoritesLink(){
  const products=favoriteProductsWithMeta();
  if(!products.length){toast(textOf(state.pageText,"favNone"));return}
  const link=wishlistLink(products);
  try{
    // 按下去的當下就複製（不能先等資料庫，原因見 wishlistLink 上面）
    await navigator.clipboard.writeText(link.url);
  }catch(e){
    toast(textOf(state.pageText,"favCopyManual"));
    return;
  }
  track("share",{method:"copy_link",content_type:"wishlist",item_id:link.url.split("#")[1]||""});
  if(await link.saved)toast(textOf(state.pageText,"favCopied"));
  else toast(textOf(state.pageText,"favCopyFailed"),5000);
}
// 打開客人傳來的清單連結：items 是 [{id,qty,note,spec,color}]（見 Storage.getWishlist），照客人選的規格顯示尺寸
function renderSharedWishlist(items){
  const container=document.getElementById("wishlistItems");
  if(!items){
    container.innerHTML=`<div class="favorites-empty">${textHtml(state.pageText,"sharedExpired")}</div>`;
    openModal("wishlistModal");
    return;
  }
  const products=items.map(it=>{
    const product=state.products.find(p=>p.id===it.id);
    if(!product||product.status!=="active")return null;
    const vi=it.spec?productVariants(product).findIndex(v=>v.name===it.spec):-1;
    const color=it.color&&productOptions(product).some(o=>o.name===it.color)?it.color:"";
    return {...(vi>=0?productWithVariant(product,vi):product),_qty:it.qty||1,_note:it.note||"",
      _choice:[vi>=0?it.spec:"",color].filter(Boolean).join("／")};
  }).filter(Boolean);
  if(!products.length){
    container.innerHTML=`<div class="favorites-empty">${textHtml(state.pageText,"sharedMissing")}</div>`;
  }else{
    // 數量、備註的寫法跟 LINE 詢問訊息一樣（buildFavoritesMessage）
    container.innerHTML=products.map(p=>{
      const photo=normalizePhotoUrl((p.photos||[])[0]||"",200);
      return `
        <div class="favorite-item" data-id="${escapeHTML(p.id)}" style="cursor:pointer">
          <img src="${escapeHTML(photo)}" alt="">
          <div>
            <div class="favorite-item-name">${escapeHTML(p.name||"")}${p._qty>1?` <span class="favorite-item-times">× ${p._qty}</span>`:""}</div>
            ${p._choice?`<div class="favorite-item-choice">${escapeHTML(p._choice)}</div>`:""}
            <div class="favorite-item-meta">${escapeHTML(getSizeSummary(p))}</div>
            ${p._note?`<div class="favorite-item-shared-note">備註：${escapeHTML(p._note)}</div>`:""}
          </div>
          <button class="favorite-item-goto" title="查看商品">→</button>
        </div>`;
    }).join("");
    container.querySelectorAll(".favorite-item").forEach(el=>{
      el.addEventListener("click",()=>openProductDetail(el.dataset.id));
    });
  }
  openModal("wishlistModal");
}
// 換到第幾格（從 0 開始）；smooth=false 直接跳過去（打開商品、重畫、手機轉向時）
function lbGo(i,smooth=true){
  const glide=smooth&&!prefersReducedMotion();
  lbCurrent=Math.max(0,Math.min(lbTrack.children.length-1,i));
  resetZoom();
  lbTrackW=lbTrack.clientWidth;
  const left=lbCurrent*lbTrackW;
  if(Math.abs(lbTrack.scrollLeft-left)>1){
    lbScrollLock=performance.now()+(glide?600:60);
    lbTrack.scrollTo({left,behavior:glide?"smooth":"instant"});
  }
  syncLbDots();
}
function lbNav(dir){lbGo(lbCurrent+dir)}
// 手指滑過去的：照停的位置換小圓點。按箭頭、點小圖是程式在捲，捲完才對一次，途中不要換來換去
lbTrack.addEventListener("scroll",()=>{
  clearTimeout(lbScrollTimer);
  const settle=()=>{
    const i=Math.min(lbTrack.children.length-1,Math.round(lbTrack.scrollLeft/Math.max(1,lbTrack.clientWidth)));
    if(i!==lbCurrent){lbCurrent=i;resetZoom();syncLbDots()}
  };
  const wait=lbScrollLock-performance.now();
  if(wait>0)lbScrollTimer=setTimeout(settle,wait+30);else settle();
},{passive:true});
for(const box of [lbDots,lbThumbs])box.addEventListener("click",e=>{const d=e.target.closest("[data-slide]");if(d)lbGo(Number(d.dataset.slide))});
addEventListener("resize",()=>{if(isLightboxOpen()&&lbTrack.clientWidth!==lbTrackW)lbGo(lbCurrent,false)}); // 每一格的寬度變了，重新對齊
/* 滑鼠移到照片上放大。只給真正有滑鼠的電腦：觸控裝置點一下瀏覽器有時會補送滑鼠事件，手機會誤觸放大。
   滾輪照常捲頁面 */
function resetZoom(){
  if(!lbZoomed)return;
  lbZoomed.style.transform="";lbZoomed.style.transformOrigin="";
  lbZoomed=null;
}
if(window.matchMedia("(hover:hover) and (pointer:fine)").matches){
  lbTrack.addEventListener("mousemove",e=>{
    const stage=e.target.closest(".lb-stage:not(.lb-cmp)"),img=stage?.querySelector("img")||null;
    if(img!==lbZoomed)resetZoom();
    if(!img||performance.now()<lbScrollLock)return;
    const r=stage.getBoundingClientRect();
    img.style.transformOrigin=`${((e.clientX-r.left)/r.width*100).toFixed(2)}% ${((e.clientY-r.top)/r.height*100).toFixed(2)}%`;
    img.style.transform="scale(2.35)";
    lbZoomed=img;
  });
  lbTrack.addEventListener("mouseleave",resetZoom);
}
/* ── 鍵盤（整個網站只有這一個）：Esc 一次只關最上面那一層；商品頁按 ← → 換照片，正在打字時不算 ── */
document.addEventListener("keydown",e=>{
  if(e.isComposing||e.keyCode===229)return;
  if(e.key==="Escape"){
    const modal=document.querySelector(".modal-overlay.open");
    if(isFavoritesOpen())toggleFavoritesPanel(false);
    else if(isLightboxOpen())closeLightbox();
    else if(sheet.isOpen())sheet.close();
    else if(modal)modal.classList.remove("open");
    else if(suggest.isOpen())suggest.close();
    else if(document.getElementById("navLinksMobile").classList.contains("open"))toggleMobileNav(false);
    else return;
    e.preventDefault();
    return;
  }
  const dir=e.key==="ArrowRight"?1:e.key==="ArrowLeft"?-1:0;
  if(!dir||e.altKey||e.ctrlKey||e.metaKey||!isLightboxOpen()||isFavoritesOpen()||e.target.closest?.("input,textarea,select"))return;
  e.preventDefault();
  lbNav(dir);
});

function renderBuyInfo(){
  const items=buyInfoItems(state);
  const section=document.getElementById("buyInfo");
  const html=buyInfoListHtml(items);
  const list=document.getElementById("buyInfoList");
  if(list.innerHTML!==html)list.innerHTML=html; // 內容沒變就不重畫，展開中的不會被收起來
  section.hidden=!items.length;
  document.querySelectorAll(".nav-buy").forEach(li=>{li.hidden=!items.length}); // 選單的「購買須知」跟著這一區
}
/* 購買須知點問題：答案平滑往下展開、收起（2026-12 B10），右邊的「＋」轉成「－」（樣式在 site.css .buy-item）。
   每小時產生的頁面也是同一份 HTML（<details>），沒有這段程式也照樣點得開，只是沒有動畫 */
document.getElementById("buyInfoList")?.addEventListener("click",event=>{
  const summary=event.target.closest(".buy-item>summary");
  if(!summary||prefersReducedMotion())return;
  const item=summary.parentElement,answer=item.querySelector(".buy-a");
  if(!answer||!answer.animate)return;
  event.preventDefault();
  // 動畫還在跑的時候又點：從現在的高度接著往回走，不會跳一下
  const running=item._anim,from=answer.getBoundingClientRect().height;
  running?.cancel();
  const closing=item.open&&!item.classList.contains("is-closing");
  const pad=getComputedStyle(answer).paddingBottom; // 答案底下的留白也一起收，收到 0 才不會剩一條空白
  if(closing){
    item.classList.add("is-closing");
    const anim=item._anim=answer.animate([{height:from+"px",paddingBottom:pad,opacity:1},{height:"0px",paddingBottom:"0px",opacity:0}],{duration:260,easing:"cubic-bezier(.4,0,.2,1)"});
    anim.onfinish=()=>{item.open=false;item.classList.remove("is-closing");item._anim=null};
  }else{
    item.classList.remove("is-closing");
    item.open=true;
    const to=answer.scrollHeight;
    const anim=item._anim=answer.animate([{height:(running?from:0)+"px",paddingBottom:running?pad:"0px",opacity:running?1:0},{height:to+"px",paddingBottom:pad,opacity:1}],{duration:320,easing:"cubic-bezier(.2,.8,.2,1)"});
    anim.onfinish=()=>{item._anim=null};
  }
});
function renderContact(){
  renderBuyInfo();
  const c=state.contact;
  const actionsHtml=contactActionsHtml(c);
  const actionsEl=document.getElementById("contactActions");
  if(actionsEl.innerHTML!==actionsHtml)actionsEl.innerHTML=actionsHtml;
  const contactHtml=contactItemsHtml(c);
  // 跟 applyPageText 同一個理由：內容沒變就不要重寫 innerHTML，避免砍掉重建
  // 文字節點造成不必要的重繪（開頁時 SWR 快取跟 Firebase 資料各跑一次 renderContact，
  // 兩次資料通常相同）。
  const contactItemsEl=document.getElementById("contactItems");
  if(contactItemsEl.innerHTML!==contactHtml)contactItemsEl.innerHTML=contactHtml;
  // 分類頁標題上面那一行店址，點了開地圖（沒填地圖連結就到聯繫我們）
  const addr=document.getElementById("catStoreAddr"),text=storeAddress(c);
  if(addr.textContent!==text)addr.textContent=text;
  addr.href=c?.mapUrl||"#contact";
  addr.target=c?.mapUrl?"_blank":"";
  renderOpenStatus();
}
/* ── 營業中／幾點開門（2026-12 B1）：首頁大圖按鈕旁、聯繫我們標題下（[data-open-status]）。
   照聯繫資訊的「營業時間」用台北時間算（shop-render.js 的 openStatus）；看不懂營業時間就不顯示。
   每分鐘重算一次，開著網頁跨過開門、打烊時間也會換。字可以在後台「網站文字」的「營業狀態」改 */
let openStatusTimer=0;
function renderOpenStatus(){
  const st=openStatus(state.contact?.hours,new Date(),state.pageText);
  document.querySelectorAll("[data-open-status]").forEach(el=>{
    el.hidden=!st;
    if(!st)return;
    if(el.textContent!==st.text)el.textContent=st.text;
    el.classList.toggle("is-open",st.open);
  });
  clearTimeout(openStatusTimer);
  if(st)openStatusTimer=setTimeout(renderOpenStatus,60000-Date.now()%60000+50); // 對齊到整分鐘
}
document.querySelectorAll(".modal-overlay").forEach(overlay=>{
  overlay.addEventListener("click",event=>{if(event.target===overlay)overlay.classList.remove("open")});
});

// 商品卡片上的商品名稱是連結（給 Google、也能按 Ctrl／⌘ 開新分頁）：一般點擊不換頁，交給卡片打開商品
document.addEventListener("click",event=>{
  const link=event.target.closest(".product-card a[href^='/p/'], .p-card a[href^='/p/']");
  if(!link)return;
  if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey){event.stopPropagation();return}
  event.preventDefault();
},true);

/* ── 將函式掛到 window，讓 HTML onclick 可以呼叫（module 作用域限制）── */
Object.assign(window,{
  lbAskClick,
  toggleFavoritesPanel,
  closeLightbox,
  lbNav,
  closeModal,
  inquireAllFavorites,
  clearSearch,
  toggleMobileNav,
  copyFavoritesLink,
  resetFavoritesPreview,
});
window.__shopReady=true; // 商品頁的臨時關閉鈕（見 #lightbox 後面那段）交棒給上面的 closeLightbox
/* ── 啟動：先畫手邊有的資料，再換成 Firebase 的最新資料 ───────────────
   回訪客人：用上次存在這台瀏覽器的資料（stale-while-revalidate 快取）先畫。
   第一次來的客人：用 /data/site.json 先畫——每小時自動從 Firebase 匯出一次的商品資料
   （_tools/build-pages.mjs），放在網站本身的主機上，<head> 一開始就去抓，不用等 Firebase 的
   程式下載完、連線、查詢，商品通常可以早好幾秒出現。
   Firebase 的最新資料回來後，用同一套 render 函式原地換新，不會有額外閃爍或版面跳動；任何一步
   失敗（沒快取、site.json 還沒產生、格式壞掉、瀏覽器擋 localStorage）都直接跳過，照樣等 Firebase。 */
function paintSnapshot(meta,products){
  Object.assign(state,meta);
  applyPageText();
  applyLayoutVisibility();
  renderContact();
  state.products=products.map(p=>({...p,photos:p.photos||[p.img,p.img2].filter(Boolean)})).map(normalizeProduct);
  state.products.forEach((p,i)=>{if(typeof p.sortOrder!=="number")p.sortOrder=i});
  state.favorites=loadFavoritesLocal();
  renderCategories();
  renderProducts(false);
  renderPicks();
  renderCategoryTiles();
  renderHeroPhoto();
  renderFavorites();
}
// 兩份資料一不一樣（欄位、商品的先後不算）：畫面上的跟最新的一樣，就不用整頁重畫一次
const META_KEYS=["catalog","contact","pageText","layout","tagDefs","buyInfo"];
function dataKey(meta,products){
  const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
  return JSON.stringify([META_KEYS.map(k=>stable(meta?.[k]??null)),[...products].sort((a,b)=>a.id<b.id?-1:1).map(stable)]);
}
// 從商品網址（/p/商品編號，或舊格式的 #product-商品編號）進來：有資料就打開那件商品
const routeProductId=productIdFromPath(location.pathname)||(location.hash.match(/^#product-(.+)$/)||[])[1]||null;
let routeHandled=!routeProductId;
function openRoutedProduct(final){
  if(routeHandled)return;
  // 資料到之前客人已經把商品頁關掉了（網址換回首頁）：不要再打開
  if(productIdFromPath(location.pathname)!==routeProductId&&location.hash!==`#product-${routeProductId}`){routeHandled=true;return}
  if(state.products.some(p=>p.id===routeProductId)){
    routeHandled=true;
    openProductDetail(routeProductId,null,{history:"replace"});
    return;
  }
  if(!final)return;
  routeHandled=true;
  // 連不上 Firebase 不代表商品下架了：不要亂提示（商品靜態頁的內容就留著給客人看）
  if(productsLoadFailed)return;
  // 商品已下架或網址打錯：跟收藏清單分享連結一樣提示一下，不然看起來像連結壞了
  closeLightbox({history:false});
  replaceView("/");
  toast(textOf(state.pageText,"productGone"));
}
(async()=>{
  // 分享出去的心願清單短碼（例如 LINE 詢問訊息裡帶的網址）提早發出讀取請求，
  // 跟商品資料一起平行載入，不用等商品載完才開始等心願清單。
  const wishlistCodeMatch=location.hash.match(/^#w=(.+)$/);
  const wishlistPromise=wishlistCodeMatch?Storage.getWishlist(wishlistCodeMatch[1]):null;
  // meta 跟商品清單各自平行發出請求，但分開等待：meta 文件小、通常很快回來，
  // 不用被商品那個大集合拖住——meta 一到就先把首頁大圖／聯繫資訊等畫面渲染出來。
  // 最先發出去，下面先畫快取／site.json 的時候它們在背景跑。
  const metaPromise=Storage.getMeta();
  const productsPromise=loadFreshProducts();
  let painted=""; // 已經畫在畫面上的是哪一份資料（dataKey），還沒畫就是空的
  try{
    const cached=JSON.parse(localStorage.getItem(SWR_CACHE_KEY)||"null");
    if(cached&&cached.savedAt&&Date.now()-cached.savedAt<SWR_CACHE_MAX_AGE_MS&&cached.meta&&cached.products&&cached.products.length){
      paintSnapshot(cached.meta,cached.products);
      painted=dataKey(cached.meta,cached.products);
    }
  }catch(e){}
  if(!painted&&window.__siteData){
    // Firebase 比 site.json 先回來就不用 site.json 了
    const snap=await Promise.race([window.__siteData,productsPromise.then(()=>null)]);
    try{
      if(snap&&snap.meta&&Array.isArray(snap.products)&&snap.products.length){
        paintSnapshot(snap.meta,snap.products);
        painted=dataKey(snap.meta,snap.products);
      }
    }catch(e){console.warn("site.json 格式不對，略過",e)}
  }
  if(painted){openRoutedProduct(false);landOnce()}

  const meta=await metaPromise;
  if(meta)Object.assign(state,meta,{products:state.products,favorites:state.favorites}); // 網站設定裡可能還留著舊版存的這兩項，不要蓋掉畫面上正在用的
  // 網站設定讀不到時不要動：頁面上的字已經是每小時更新時寫好的老闆文字，換成預設反而不對
  if(meta)applyPageText();
  applyLayoutVisibility();
  renderContact();
  renderHeroPhoto();

  const products=await productsPromise;
  const same=!!painted&&!!meta&&!!products?.length&&dataKey(meta,products)===painted;
  if(products&&products.length){
    if(!same)state.products=products.map(p=>({...p,photos:p.photos||[p.img,p.img2].filter(Boolean)}));
    // Firebase 資料確實拿到了（meta 跟 products 都有），才更新 stale-while-revalidate 快取，
    // 避免把不完整的資料存起來，下次回訪反而看到殘缺畫面。
    if(meta){
      try{localStorage.setItem(SWR_CACHE_KEY,JSON.stringify({savedAt:Date.now(),meta,products}))}catch(e){}
    }
  }else if(!products){
    // 商品讀取失敗（網路斷線、Firebase 暫時不能用等）：畫面上沒有快取的商品時顯示「暫時載入不了」
    productsLoadFailed=true;
  }

  if(!same){
    state.products=state.products.map(normalizeProduct);
    state.products.forEach((p,i)=>{if(typeof p.sortOrder!=="number")p.sortOrder=i});
    state.favorites=loadFavoritesLocal();
    renderCategories();
    renderProducts(false);
    renderPicks();
    renderCategoryTiles();
    renderHeroPhoto(); // 沒設定自訂大圖的話，要等商品資料到齊才找得到可用照片，這裡再跑一次
    renderFavorites();
  }
  landOnce(); // 沒有快取、site.json 先畫的話，在這裡才第一次畫好
  // 商品頁已經用快取／site.json 的資料打開了：換成最新的資料再畫一次（照片、選的款式不動）；
  // 最新資料裡已經沒有這件商品（剛下架）就關掉
  if(isLightboxOpen()&&lbProduct){
    const fresh=state.products.find(p=>p.id===lbProduct.id);
    if(fresh){if(fresh!==lbProduct){lbProduct=fresh;renderLbInfo();renderLbCompare()}}
    else if(products&&products.length){
      closeLightbox({history:false});
      replaceView("/");
      toast(textOf(state.pageText,"productGone"));
    }
  }
  // 分享出去的商品連結／收藏清單連結（例如 LINE 詢問訊息裡帶的網址）直接開啟對應畫面
  const wishlistMatch=location.hash.match(/^#wishlist=(.+)$/);
  if(routeProductId){
    openRoutedProduct(true);
  }else if(wishlistCodeMatch){
    renderSharedWishlist(await wishlistPromise);
  }else if(wishlistMatch){
    // 舊格式的完整網址（短碼功能上線前分享出去的連結），繼續支援
    const items=wishlistMatch[1].split(",").map(id=>wishlistItem({id})).filter(Boolean);
    if(items.length)renderSharedWishlist(items);
  }
})();

/* ── siteFx：視覺 2.1 的互動（樣式在 site.css 最後「視覺 2.1」那段）───────────
   跟上面的主程式透過事件溝通（不讀主程式的變數）：hs:favcount（detail＝{n 收藏幾件, text 底部那一條上的字}）、hs:listbar（底部那一條的篩選鈕出現／收起）、hs:favpanel（detail＝收藏清單是否打開）、
   hs:landed（開頁回到原本位置做完了，見主程式 landOnce）；siteFx 送 hs:gridall（先把商品列表畫完）。
   「3.」整頁翻頁會看首頁幾個區塊的位置和顯示狀態（#hero、#homeB2、#categories、#buyInfo、#contact 和選單的字），
   改這些 id 或選單時要一起看。 */
(function siteFx(){
  const reduce=matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el=(tag,cls,html)=>{const n=document.createElement(tag);n.className=cls;if(html)n.innerHTML=html;return n};
  // 1. 捲動進度條、回到頂端、手機底部的「已收藏 N 件」長條（有收藏才出現，點了打開收藏清單去一次詢問）
  const bar=document.body.appendChild(el("div","fx-progress"));
  const listBar=document.getElementById("listBar"); // 手機底部那一條：篩選（主程式放的）｜已收藏 N 件｜回到頂端
  const line=listBar.appendChild(el("button","fx-line",'<span class="fx-line-t"></span>')),lineText=line.firstElementChild;
  line.type="button";
  const top=listBar.appendChild(el("button","fx-top",'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>'));
  top.type="button";top.setAttribute("aria-label","回到頂端");
  top.addEventListener("click",()=>scrollTo({top:0,behavior:reduce?"auto":"smooth"}));
  line.addEventListener("click",()=>document.querySelector(".favorites-fab")?.click());
  let favCount=0,favText="",favPanelOpen=false;
  const hero=document.getElementById("hero"),contact=document.getElementById("contact"),list=document.getElementById("categories");
  const onScroll=()=>{
    const max=document.documentElement.scrollHeight-innerHeight,box=list?.getBoundingClientRect();
    bar.style.setProperty("--p",max>0?Math.min(1,scrollY/max):0);
    // 商品列表還在畫面下半以下（大圖、本月選品＋分類磚那兩個整頁）：底部的按鈕先不出現，不然矮手機上會蓋住分類磚
    const early=box?box.top>innerHeight*.5:false;
    top.classList.toggle("show",scrollY>innerHeight*.8&&!early);
    if(lineText.textContent!==favText)lineText.textContent=favText;
    const atContact=contact?contact.getBoundingClientRect().top<innerHeight-80:false;
    line.classList.toggle("show",favCount>0&&!atContact&&!favPanelOpen&&!early);
    document.body.classList.toggle("in-list",!!box&&box.top<innerHeight*.5&&box.bottom>innerHeight*.5); // 手機在列表裡收起右邊小圓點、進度條（site.css）
    syncListBar();
  };
  // 手機底部那一條：哪幾格要出現。都沒有就整條滑下去，滑的時候格子先不動，才不會邊收邊變形
  const syncListBar=()=>{
    const [filter,fav,up]=["filter-fab","fx-line","fx-top"].map(c=>!!listBar.querySelector(`.${c}.show`)),any=filter||fav||up;
    listBar.classList.toggle("show",any);
    if(!any)return;
    for(const [cls,on] of [["has-filter",filter],["has-line",fav],["has-top",up],["only-top",up&&!filter&&!fav]])listBar.classList.toggle(cls,on);
  };
  document.addEventListener("hs:listbar",syncListBar);
  document.addEventListener("hs:favcount",e=>{favCount=e.detail.n;favText=e.detail.text;onScroll()});
  document.addEventListener("hs:favpanel",e=>{favPanelOpen=e.detail;onScroll()});
  onScrollFrame(onScroll,{resize:true});onScroll();

  // 2. 首頁大圖跟著滑鼠微動
  const photo=document.getElementById("heroPhoto");
  if(hero&&photo&&!reduce&&matchMedia("(hover:hover)").matches){
    hero.addEventListener("pointermove",e=>{
      const r=hero.getBoundingClientRect();
      photo.style.setProperty("--mx",((e.clientX-r.left)/r.width-.5).toFixed(3));
      photo.style.setProperty("--my",((e.clientY-r.top)/r.height-.5).toFixed(3));
    });
    hero.addEventListener("pointerleave",()=>{photo.style.setProperty("--mx",0);photo.style.setProperty("--my",0)});
  }

  // 3. 首頁四大區塊・整頁翻頁（2026-11 老闆選的 B；對齊、大小在 index.html「首頁四大區塊」那段）：
  //    右邊小圓點顯示現在在第幾塊、點了跳過去；電腦用滑鼠滾輪時，前兩塊轉一格就換一塊
  //    （只靠瀏覽器的整頁對齊，滾輪轉一點點會彈回原位，像卡住）。商品列表之後照常捲。
  const root=document.documentElement;
  const byId=id=>document.getElementById(id);
  const shown=b=>!!(b&&b.offsetParent&&b.offsetHeight);
  const blocks=()=>{
    const buy=byId("buyInfo");
    return [byId("hero"),byId("homeB2"),byId("categories"),buy&&!buy.hidden?buy:byId("contact")].filter(shown);
  };
  const snapTop=b=>b.getBoundingClientRect().top+scrollY-(parseFloat(getComputedStyle(b.id==="categories"?byId("homeRest")||b:b).scrollMarginTop)||0);
  // 每一塊停得住的範圍：開頭（扣掉選單）到「這塊的底剛好在畫面底」；跟畫面一樣高的塊只有一個點
  const range=b=>{const s=snapTop(b);return [s,Math.max(s,b.getBoundingClientRect().bottom+scrollY-innerHeight)]};
  const goBlock=b=>{
    if(b.id==="buyInfo"||b.id==="contact")document.dispatchEvent(new Event("hs:gridall")); // 先把商品列表畫完，目標才不會被推走
    scrollTo({top:Math.max(0,snapTop(b)),behavior:reduce?"auto":"smooth"});
  };
  /* 整頁對齊（html.snap）只在前兩塊開著，捲進商品列表就關掉：
     比畫面高的塊（商品列表＋購買須知＋聯繫我們）照理瀏覽器會讓裡面自由捲，但 iPhone 的 Safari 在對齊開著時，
     手指一滑的慣性會被它自己的對齊動畫接手，捲不遠、像被卡住（2026-12 老闆反映）。所以列表裡完全不對齊，
     跟一般網頁一樣捲。
     開關只在「停下來」的時候切（手指離開、慣性也停了）：捲到一半切換，瀏覽器會馬上重新對齊，畫面會跳。
     - 停在商品列表開頭以下：關掉。
     - 從列表往上捲回前兩塊（對齊關著），停在某一塊的範圍裡：直接打開；停在兩塊中間：順著剛剛捲的方向平順捲到那一塊，
       停好再打開（tries 防止捲不到時一直重來）。
     - 一般打開網頁馬上判斷；重新整理、按上一頁回來、網址帶區塊位置的，等主程式先回到原本位置（hs:landed）再開始，
       不然瀏覽器會把「回到原位」當成從大圖往下捲，停在第二塊。 */
  let snapReady=false,touching=0,lastY=scrollY,dirY=0,idleTimer=0,tries=0;
  const clampY=y=>Math.min(Math.max(0,y),root.scrollHeight-innerHeight);
  const syncSnap=()=>{
    if(!snapReady||document.body.classList.contains("lightbox-open")||root.classList.contains("sheet-lock"))return;
    if(!shown(byId("hero"))&&!shown(byId("homeB2"))){root.classList.remove("snap");return} // 分類頁沒有整頁的塊，不用對齊
    const list=byId("categories"),y=scrollY;
    const rest=shown(list)?clampY(snapTop(list)):Infinity;
    if(y>=rest-4){root.classList.remove("snap");tries=0;return}
    if(root.classList.contains("snap")){tries=0;return}
    const stops=blocks().filter(b=>b.id==="hero"||b.id==="homeB2").map(b=>range(b).map(clampY));
    if(isFinite(rest))stops.push([rest,rest]);
    if(tries>=2||stops.some(([s,e])=>y>=s-4&&y<=e+4)){root.classList.add("snap");tries=0;return}
    const target=dirY>0?Math.min(...stops.map(([s])=>s).filter(s=>s>y)):Math.max(...stops.map(([,e])=>e).filter(e=>e<y));
    if(!isFinite(target)){root.classList.add("snap");tries=0;return}
    tries++;
    scrollTo({top:target,behavior:reduce?"auto":"smooth"});
  };
  const whenIdle=()=>{clearTimeout(idleTimer);idleTimer=setTimeout(()=>{if(!touching)syncSnap()},160)};
  // 往哪個方向捲：每個畫面記一次；捲動停下（scrollend）可能比下一個畫面早到，那裡先補記一次再判斷，才不會用到上一次的方向
  const trackDir=()=>{const y=scrollY;if(y!==lastY){dirY=y>lastY?1:-1;lastY=y}};
  onScrollFrame(()=>{trackDir();whenIdle()});
  if("onscrollend" in window)addEventListener("scrollend",()=>{trackDir();if(!touching){clearTimeout(idleTimer);syncSnap()}});
  addEventListener("touchstart",e=>{touching=e.touches.length},{passive:true});
  for(const t of ["touchend","touchcancel"])addEventListener(t,e=>{touching=e.touches.length;whenIdle()},{passive:true});
  // 商品頁、篩選面板關掉之後再判斷一次（開著的時候不判斷）
  const lockOf=()=>document.body.classList.contains("lightbox-open")+","+root.classList.contains("sheet-lock");
  let lockWas=lockOf();
  const onLock=()=>{const now=lockOf();if(now!==lockWas){lockWas=now;whenIdle()}};
  new MutationObserver(onLock).observe(document.body,{attributes:true,attributeFilter:["class"]});
  new MutationObserver(onLock).observe(root,{attributes:true,attributeFilter:["class"]});
  const snapStart=()=>{if(!snapReady){snapReady=true;syncSnap()}};
  const navType=(performance.getEntriesByType?.("navigation")?.[0]||{}).type;
  if(navType==="reload"||navType==="back_forward"||document.wasDiscarded||/^#(categories|buyInfo|contact)$/.test(location.hash)){
    document.addEventListener("hs:landed",()=>requestAnimationFrame(snapStart),{once:true});
    setTimeout(snapStart,6000); // 商品資料一直沒來也不要永遠不對齊
  }else snapStart();
  // 小圓點的說明用選單的字（後台「網站文字」改得到，不另外寫死）；第二塊用「本月選品」標題，選品關掉時列出分類名稱
  const navText=key=>(document.querySelector(`nav [data-page-field="${key}"]`)?.textContent||"").trim();
  const titleOf=b=>{
    if(b.id==="hero")return navText("navHome");
    if(b.id==="homeB2"){
      const picks=byId("picks");
      if(shown(picks))return (picks.querySelector("h2")?.textContent||"").trim();
      return [...b.querySelectorAll(".cat-tile[data-cat] .cat-tile__name")].map(n=>n.textContent.trim()).join("・");
    }
    if(b.id==="categories")return navText("navProducts");
    return navText(b.id==="buyInfo"?"navBuy":"navContact");
  };
  const dots=document.body.appendChild(el("div","fx-dots"));
  let dotKey="";
  const updateDots=()=>{
    const list=blocks(),key=list.map(b=>b.id+":"+titleOf(b)).join("|");
    if(key!==dotKey){
      dotKey=key;dots.textContent="";
      list.forEach(b=>{
        const d=dots.appendChild(document.createElement("button"));
        d.type="button";d.setAttribute("aria-label",titleOf(b));d.title=titleOf(b);
        d.addEventListener("click",()=>goBlock(b));
      });
    }
    const line=scrollY+innerHeight*.45;let at=0;
    list.forEach((b,i)=>{if(snapTop(b)<=line)at=i});
    [...dots.children].forEach((d,i)=>d.setAttribute("aria-current",String(i===at)));
  };
  let dotsTicking=false;
  const onDots=()=>{if(!dotsTicking){dotsTicking=true;requestAnimationFrame(()=>{dotsTicking=false;updateDots()})}};
  onScrollFrame(updateDots,{resize:true});
  // 從分類頁換回「全部」、後台關掉本月選品或分類磚、購買須知有沒有內容、選單的字換成後台寫的：哪幾塊看得到、說明會變
  new MutationObserver(onDots).observe(document.body,{attributes:true,attributeFilter:["class"]});
  ["homeB2","picks","catTiles","buyInfo"].forEach(id=>{const n=byId(id);if(n)new MutationObserver(onDots).observe(n,{attributes:true,attributeFilter:["style","hidden","class"]})});
  document.addEventListener("hs:landed",onDots);
  updateDots();
  // 滾輪發生在自己捲得動的框裡（例如分類比較多時左邊的分類欄），而且往這個方向還捲得動：交給那個框
  const innerScrolls=(t,dir)=>{
    for(let n=t instanceof Element?t:null;n&&n!==document.body&&n!==root;n=n.parentElement){
      if(n.scrollHeight<=n.clientHeight+1)continue;
      const oy=getComputedStyle(n).overflowY;
      if((oy==="auto"||oy==="scroll")&&(dir>0?n.scrollTop+n.clientHeight<n.scrollHeight-1:n.scrollTop>1))return true;
    }
    return false;
  };
  let wheelLock=0;
  addEventListener("wheel",e=>{
    // 縮放（Ctrl＋滾輪）、左右滑（觸控板滑「最近看過」那一排、Mac 的左右滑換頁）不管
    if(e.ctrlKey||!e.deltaY||Math.abs(e.deltaX)>=Math.abs(e.deltaY))return;
    // 商品頁、篩選面板、收藏清單、顧客傳來的收藏清單視窗開著的時候不管
    if(document.body.classList.contains("lightbox-open")||root.classList.contains("sheet-lock")||document.querySelector(".modal-overlay.open"))return;
    if(e.target.closest?.("#favoritesPanel,#lightbox,.sheet,.modal-overlay"))return;
    const now=performance.now();
    // 換塊的動畫期間（觸控板一次滑動會送出一長串滾輪事件）全部吃掉，一次滑動只換一塊
    if(now<wheelLock){e.preventDefault();wheelLock=Math.max(wheelLock,now+220);return}
    const dir=e.deltaY>0?1:-1;
    if(innerScrolls(e.target,dir))return;
    const list=blocks(),last=list.findIndex(b=>b.id==="categories");
    if(last<1)return;
    const y=scrollY;
    let at=-1;
    for(let i=0;i<=last;i++){const [s,end]=range(list[i]);if(y>=s-6&&y<=end+6)at=i}
    if(at<0)return;
    const [s,end]=range(list[at]);
    // 比畫面高的塊（網頁放大、手機橫拿）：這塊往捲動方向還有沒看到的，照常捲，捲到底才換塊
    if(dir>0&&(at===last||y<end-6))return;
    if(dir<0&&(at===0||y>s+6))return;
    e.preventDefault();wheelLock=now+750;
    if(dir>0)goBlock(list[at+1]);
    else{
      // 往上：回到上一塊的底（上一塊跟畫面一樣高時就是它的開頭）
      const [ps,pend]=range(list[at-1]);
      if(pend-ps<6)goBlock(list[at-1]);else scrollTo({top:pend,behavior:reduce?"auto":"smooth"});
    }
  },{passive:false});
})();
