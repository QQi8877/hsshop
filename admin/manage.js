/* 商品管理後台（manage.html）的主程式。
   後台拆成幾個檔案，都放在 admin/ 資料夾：
   - manage.css：後台的樣式
   - manage.js：這個檔案，登入、商品列表、商品編輯、網站設定、批次工具、報表、備份
   - image-tools.js：照片處理（Cloudinary 上傳、縮圖、白底置中、網址轉換）
   - rich-text.js：商品說明的文字編輯器
   - csv.js：CSV 匯出／匯入的格式
   - util.js：共用小工具
   改了哪個檔案，就把引用它的地方的 ?v= 數字加一（manage.html 引用 manage.css、manage.js；
   manage.js 引用其他幾個），不然瀏覽器可能還在用舊的快取。 */
import{initializeApp}from"https://www.gstatic.com/firebasejs/11.8.1/firebase-app.js";
import{getFirestore,doc,getDoc,setDoc,deleteDoc,collection,getDocs,writeBatch}from"https://www.gstatic.com/firebasejs/11.8.1/firebase-firestore.js";
import{getAuth,signInWithEmailAndPassword,signOut,onAuthStateChanged}from"https://www.gstatic.com/firebasejs/11.8.1/firebase-auth.js";
// 尺寸示意圖跟前台共用同一份（改了那個檔案要把 ?v= 加一，見檔案開頭說明）
import{DIM_FIGURES,dimFigureSvg,figureDimsOf,autoDimFigureKey,hasSeatHeight}from"../dim-figures.js?v=6";
// 商品說明的過濾、「前台順序」的排法、搜尋跟前台用同一份規則（改了 shop-render.js 要把 ?v= 加一）。
// photoUrlAt(網址, 寬)＝指定寬度的照片網址，畫面上只顯示小小一張的地方用，不要每張都抓原圖
import{catalogOrderCompare,productPageTitle,productSearchDesc,TEXT_FIELDS,textOf,categoryIntro,isListedProduct,tagDefsOf,searchProducts,openStatus,
  priceDigits,groupThousands,formatPrice,smallestVariantIndex,getSizeSummary,normalizePhotoUrl as photoUrlAt}from"../shop-render.js?v=28";
import{escapeHTML}from"./util.js?v=1";
import{uniformSubject,uploadToCloudinary,loadImage,PHOTO_BG,PHOTO_TARGET_W,PHOTO_TARGET_H,SUBJECT_TARGET_FRACTION,detectSubjectBBox,resizeImageToUniform,thumbFor,capOriginalDataUrl,resizeSquareImage,convertGdriveUrl,normalizePhotoUrl}from"./image-tools.js?v=4";
import{rteInit,richTextIsEmpty,sanitizeRichText}from"./rich-text.js?v=22";
import{CSV_COLUMNS,csvEscapeCell,decodeCSV,parseCSV,csvColumnIndex}from"./csv.js?v=2";

const firebaseConfig={
  apiKey:"AIzaSyBssTXYLERqDDcuW62MkGxdydPR_hfMBrw",
  authDomain:"hsshop-10bd9.firebaseapp.com",
  projectId:"hsshop-10bd9",
  storageBucket:"hsshop-10bd9.firebasestorage.app",
  messagingSenderId:"693625648338",
  appId:"1:693625648338:web:7460e5aa1c5e9e55b1a90b"
};
const fbApp=initializeApp(firebaseConfig);
const db=getFirestore(fbApp);
const SITE_DOC="hsshop-10bd9";

/* ── 管理員登入（Firebase Authentication）───────────────────────
   用 try/catch 包起來：萬一 Authentication 服務端還沒設定好，
   只會讓登入功能顯示錯誤訊息，不會讓整份後台程式當掉。 */
let fbAuth=null;
try{
  fbAuth=getAuth(fbApp);
}catch(e){
  console.error("Firebase Auth 初始化失敗",e);
}
window.unlockGate=async function(){
  const errEl=document.getElementById("gateError");
  errEl.style.display="none";
  if(!fbAuth){
    errEl.textContent="登入功能目前無法使用，請確認 Firebase Authentication 是否已啟用。";
    errEl.style.display="block";
    return;
  }
  const email=document.getElementById("gateEmail").value.trim();
  const pw=document.getElementById("gatePw").value;
  if(!email||!pw){
    errEl.textContent="請輸入 Email 與密碼";
    errEl.style.display="block";
    return;
  }
  try{
    await signInWithEmailAndPassword(fbAuth,email,pw);
    // 登入成功後的畫面切換交給 onAuthStateChanged 統一處理
  }catch(e){
    console.warn("登入失敗",e);
    const code=String(e?.code||"");
    errEl.textContent=/network/.test(code)?"網路不穩，請確認網路後再試一次":/too-many/.test(code)?"試太多次了，請等幾分鐘再登入":"登入失敗，請確認帳號密碼是否正確";
    errEl.style.display="block";
    document.getElementById("gatePw").select();
  }
};
window.logoutGate=function(){
  if(fbAuth)signOut(fbAuth).catch(()=>{});
};
if(fbAuth){
  onAuthStateChanged(fbAuth,user=>{
    if(user){
      document.getElementById("gate").style.display="none";
      document.getElementById("app").style.display="block";
      boot();
    }else{
      document.getElementById("gate").style.display="flex";
      document.getElementById("app").style.display="none";
    }
  });
}else{
  // Auth 服務初始化失敗時，至少讓登入畫面顯示錯誤訊息，而不是整頁空白
  document.addEventListener("DOMContentLoaded",()=>{
    const errEl=document.getElementById("gateError");
    if(errEl){
      errEl.textContent="登入功能目前無法使用，請確認 Firebase Authentication 是否已啟用。";
      errEl.style.display="block";
    }
  });
}

let catalog=[];
let products=[];
// 商品狀態：active＝上架中、archived＝封存（前台看不到）、trashed＝在垃圾桶（30 天後自動永久刪除）
const TRASH_DAYS=30;
const isLive=p=>p.status==="active";
function trashDaysLeft(p){return Math.max(0,Math.ceil(((p.trashedAt||0)+TRASH_DAYS*864e5-Date.now())/864e5))}
function updateTotalCount(){document.getElementById("totalCount").textContent=`共 ${products.filter(isLive).length} 個上架商品`}
let contact={};
let pageText={};
let layout={};
let metaRaw={};
let tagDefs=[];
let currentFilter="all";
let sortKey="name";
let sortDir=1;
let pageSize="all"; // "10"|"20"|"50"|"100"|"all"
let currentPage=1;
let lastFilterSignature="";
window.setPageSize=function(value){
  pageSize=value;
  currentPage=1;
  renderTable();
};
window.goToPage=function(page){
  currentPage=page;
  renderTable();
};
let catFilterMain=null;
let catFilterSub=null;
let dragModeEnabled=false;
let quickCatMode=false;
let quickCatSelected=new Set();
let openMainCats=new Set();
let strokeCollator;
try{strokeCollator=new Intl.Collator("zh-Hant-u-co-stroke",{numeric:true})}catch(e){strokeCollator=new Intl.Collator("zh-Hant")}
function toast(msg,dur=2600){
  const el=document.getElementById("toast");
  el.textContent=msg;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer=setTimeout(()=>el.classList.remove("show"),dur);
}

function getMainCat(id){return catalog.find(c=>c.id===id)}
function getMainName(id){return getMainCat(id)?.name||"待分類"}
function getSubName(mainId,subId){return (getMainCat(mainId)?.subs||[]).find(s=>s.id===subId)?.name||""}
function categoryLabel(p){
  const sub=getSubName(p.mainCat,p.subCat);
  const main=getMainName(p.mainCat);
  return sub?`${main} / ${sub}`:main;
}
// 「尺寸洽詢」「洽詢」這種字不算尺寸（跟前台、尺寸示意圖的認定一樣）
const isSizeValue=v=>{const t=String(v??"").trim();return !!t&&!/洽詢/.test(t)};
function hasSize(p){
  const d=p.dimensions||{};
  if([d.width,d.depth,d.height].some(isSizeValue))return true;
  // 規格列有填（例如「層板 寬 24 × 深 35」）也算；舊格式的規格列是 {label,value}
  if((p.specs||[]).some(s=>s&&typeof s==="object"&&("part" in s?[s.w,s.d,s.h].some(isSizeValue):isSizeValue(s.value))))return true;
  // 很早以前只有一段尺寸文字、沒有寬深高的舊商品
  return ![d.width,d.depth,d.height].some(v=>String(v??"").trim())&&isSizeValue(p.size);
}
const sorters={
  // 「自訂順序」跟前台的排法一樣：照「分類管理」排好的分類順序（主分類、再子分類）分組，
  // 同一個子分類內才用 sortOrder 排——不同分類的商品不會在「全部」畫面裡穿插。
  order:(a,b)=>catalogOrderCompare(catalog)(a,b),
  name:(a,b)=>strokeCollator.compare(a.name||"",b.name||""),
  cat:(a,b)=>strokeCollator.compare(categoryLabel(a),categoryLabel(b)),
  size:(a,b)=>Number(hasSize(b))-Number(hasSize(a)),
  photos:(a,b)=>(b.photoCount??(b.photos||[]).filter(Boolean).length)-(a.photoCount??(a.photos||[]).filter(Boolean).length),
  status:(a,b)=>(a.status||"").localeCompare(b.status||"")
};
function sortCompare(a,b){return sorters[sortKey]?sorters[sortKey](a,b):0}
async function syncOrderToFrontend(){
  if(sortKey==="order"){toast("先點表格上面的欄位標題（例如「商品名稱」）排好順序，再用這個按鈕");return}
  const active=products.filter(isLive).sort((a,b)=>sortDir*sortCompare(a,b));
  if(!confirm(`將依「${sortLabel()}」重新排列前台商品的顯示順序（每個分類裡面照這個順序排），共 ${active.length} 個商品。確定要套用嗎？`))return;
  const order=new Map([...active,...products.filter(p=>p.status==="archived")].map((p,i)=>[p.id,i])); // 垃圾桶裡的商品不參與排序
  const btn=document.getElementById("syncBtn");
  btn.disabled=true;btn.dataset.busy="1";
  btn.textContent="同步中…";
  const ok=await saveProductFields(products.filter(p=>order.has(p.id)),p=>{p.sortOrder=order.get(p.id)},"順序沒有存成功");
  btn.disabled=false;delete btn.dataset.busy;
  updateSyncBtn();
  if(ok)toast("已套用到前台，前台重新整理後就會是這個順序 ☁️");
}
// 目前表格照哪一欄排（給「依○○重排前台順序」按鈕用）
function sortLabel(){
  const th=document.querySelector(`thead th[data-sort="${sortKey}"]`);
  return (th?.textContent||"商品名稱").replace(/[▲▼↑↓]/g,"").trim();
}
// 拖曳調整順序是拖完就存好；這顆按鈕是「照目前排序欄位一次重排」
function updateSyncBtn(){
  const btn=document.getElementById("syncBtn");
  if(!btn||btn.dataset.busy)return;
  // 放在「商品工具」選單裡：表格照「自訂順序」排的時候沒東西可套用，先點表格的欄位標題（例如商品名稱）排好再用
  btn.disabled=sortKey==="order";
  btn.textContent=sortKey==="order"?"↕ 重排前台順序（先點表格欄位標題排序）":`↕ 依「${sortLabel()}」重排前台順序`;
}
window.syncOrderToFrontend=syncOrderToFrontend;

/* ── 儲存網站設定（分類、標籤、聯繫資訊、網站文字、購買須知、首頁版面都在 sitedata/{SITE_DOC} 同一份文件）─────
   changes 是這次要改的，例如 {contact:{…}}。確定寫進資料庫了才換掉畫面上的：沒存成功的內容不會留在畫面上，
   之後存別的設定時就不會偷偷跟著寫進去。 */
async function saveMeta(changes={}){
  const next={...metaRaw,catalog,contact,pageText,layout,tagDefs,...changes};
  const ref=doc(db,"sitedata",SITE_DOC);
  try{
    // 網站設定也一樣：別的裝置剛存過（分類、聯繫資訊、首頁版面…），先問再蓋
    let remote=null;
    try{remote=await getDoc(ref)}catch(e){console.warn("沒辦法先檢查網站設定有沒有被別的裝置改過",e)}
    if(remote?.exists()&&stampOf(remote.data())!==stampOf(metaRaw)){
      const when=remote.data().updatedAt?`（${clockText(remote.data().updatedAt)}）`:"";
      if(!confirm(`網站設定（分類、標籤、聯繫資訊、網站文字、購買須知、首頁版面）剛剛在別的裝置或別的分頁被修改過${when}，這個畫面上的還是舊的內容。\n\n按「確定」：用你現在的版本蓋掉。\n按「取消」：先不要存，重新整理頁面看最新的內容。`))throw new SaveCancelled();
    }
    const stamp=Date.now();
    await setDoc(ref,{...next,updatedAt:stamp});
    metaRaw={...next,updatedAt:stamp};
    ({catalog,contact,pageText,layout,tagDefs}=metaRaw);
    return true;
  }catch(e){
    toast(saveErrorText(e,"儲存失敗"),e.cancelled?7000:4000);
    return false;
  }
}

/* ── 設定視窗共用：存到一半的樣子、沒儲存就關掉要先問 ───────────────── */
// 儲存中：視窗先不能動（免得連按兩次、存到一半又改），按鈕寫「儲存中…」；太久沒回應就說一聲。回傳 fn 的結果
async function savingIn(modalId,fn,text="儲存中…"){
  const modal=document.querySelector(`#${modalId} .modal`),btn=modal.querySelector(".btn-primary");
  if(modal.inert)return;
  const label=btn.textContent,focused=document.activeElement;
  modal.inert=true;btn.textContent=text;
  const slow=setTimeout(()=>toast("網路有點慢，還在儲存，請先不要關掉這個頁面",8000),8000);
  try{return await fn()}finally{
    clearTimeout(slow);
    modal.inert=false;btn.textContent=label;
    focused?.focus?.({preventScroll:true});
  }
}
// 開著的設定視窗：id → {state:現在填的內容（函式）, baseline:打開時的內容, restore:放棄修改時怎麼還原}
const settingForms={};
function openSettingForm(id,state,restore){settingForms[id]={state,restore,baseline:state()};openModal(id)}
function closeSettingForm(id){delete settingForms[id];closeModal(id)}
const settingFormDirty=id=>!!settingForms[id]&&settingForms[id].state()!==settingForms[id].baseline;
window.requestCloseForm=function(id){
  if(settingFormDirty(id)&&!confirm("這個視窗還有修改沒有儲存，確定要關閉嗎？（沒儲存的修改會不見）"))return;
  closeSettingForm(id);
};
// 分類管理、標籤管理按「完成」（這兩個視窗的 × 也是完成）：名稱空白的先不給存；沒有改東西就直接關掉、不用寫資料庫。
// 沒存成功視窗留著，改的內容還在，可以再按一次；第二次還是不行就問要不要放棄，才不會關不掉。回傳視窗有沒有關掉
async function finishManager(id,nameInputs,blankText,doneText){
  if(document.querySelector(`#${id} .modal`).inert)return false; // 還在存
  const blank=[...document.querySelectorAll(nameInputs)].find(i=>!i.value.trim());
  if(blank){toast(blankText,4500);blank.focus();return false}
  const form=settingForms[id],changed=settingFormDirty(id);
  if(changed&&!await savingIn(id,()=>saveMeta())){
    if(!form.failed){form.failed=true;return false}
    if(!confirm("還是沒有存成功。要放棄這次的修改、先把視窗關掉嗎？"))return false;
    form.restore(JSON.parse(form.baseline));
    closeSettingForm(id);
    return true;
  }
  closeSettingForm(id);
  if(changed)toast(doneText);
  return true;
}

/* ── 拖曳排序（分類、子分類、標籤、商品照片、商品列共用）───────────────────
   按住 ⠿ 拖到另一個位置放開，拖的時候別的會讓出位置。不用瀏覽器內建的拖放：那個在手機上不能用，而且整列都能拖的話，在名稱框裡反白文字會變成拖動整列。
   row：可以拖的東西（分類管理裡有主分類、子分類兩種）；same(拖的, 目標)：這兩個可不可以排在一起，不行又放開時顯示 missText；
   mouseAnywhere：用滑鼠時整塊都可以拖（照片、商品列），手指一律按 ⠿，才不會想捲動畫面卻拖到東西；
   swap：一格一格的照片，放開是兩張對調（沒有就是上下排的清單，插到那個位置）。 */
function makeSortable(container,{row,grip=".drag-handle",mouseAnywhere=false,swap=false,same=()=>true,missText="",onDrop}){
  container.addEventListener("dragstart",e=>e.preventDefault()); // 圖片、連結自己的拖曳會打斷這裡的
  container.addEventListener("pointerdown",e=>{
    if(e.button!==0||!e.isPrimary)return;
    const src=e.target.closest(row);
    if(!src||!e.target.closest(grip)&&!(mouseAnywhere&&e.pointerType==="mouse"&&!e.target.closest('button,a,select,textarea,input:not([type="file"])')))return;
    const scroller=container.closest(".modal-scroll")||document.scrollingElement;
    const start={x:e.clientX,y:e.clientY,scroll:scroller.scrollTop,max:scroller.scrollHeight-scroller.clientHeight};
    // spots：可以放的位置，照開始拖的時候量的算（之後別的會讓開、畫面會捲動）；home：自己原本是第幾個；over：現在要放到第幾個，-1＝不能放
    let spots=[],others=[],home=0,over=0,step=0,shrink=1,last=e,dragging=false,frame=0;
    const begin=()=>{
      const all=[...container.querySelectorAll(row)].map(el=>{const r=el.getBoundingClientRect();return{el,left:r.left,right:r.right,top:r.top,bottom:r.bottom}});
      spots=all.filter(s=>s.el===src||same(src,s.el));
      others=all.filter(s=>!spots.includes(s)&&!s.el.contains(src)&&!src.contains(s.el));
      home=over=spots.findIndex(s=>s.el===src);
      const me=spots[home];
      step=me.bottom-me.top+(spots.length>1?spots[1].top-spots[0].bottom:0);
      if(swap){ // 照片縮成小小一張跟著走，才看得到要放到哪一格
        shrink=Math.min(1,110/(me.right-me.left));
        src.style.transformOrigin=`${start.x-me.left}px ${start.y-me.top}px`;
      }else spots.forEach(s=>s.el.classList.toggle("sort-slide",s!==me));
      src.classList.add("dragging");document.body.classList.add("is-sorting");
      getSelection()?.removeAllRanges();
      try{container.setPointerCapture(e.pointerId)}catch(err){}
      frame=requestAnimationFrame(edgeScroll);
      dragging=true;
    };
    // 別的讓出位置（照片格不動，用框框標出要跟哪一格對調）
    const mark=()=>spots.forEach((s,i)=>{
      if(i===home)return;
      if(swap)s.el.classList.toggle("drag-over",i===over);
      else s.el.style.transform=over>=0&&i>home&&i<=over?`translateY(${-step}px)`:over>=0&&i<home&&i>=over?`translateY(${step}px)`:"";
    });
    const update=()=>{
      const scrolled=scroller.scrollTop-start.scroll,x=last.clientX,y=last.clientY+scrolled;
      src.style.transform=`translate(${swap?x-start.x:0}px,${y-start.y}px)${swap?` scale(${shrink})`:""}`;
      const away=s=>Math.max(s.top-y,y-s.bottom,0)+(swap?Math.max(s.left-x,x-s.right,0):0);
      let to=spots.reduce((best,s,i)=>away(s)<away(spots[best])?i:best,home);
      if(away(spots[to])>24)to=others.some(s=>!away(s))?-1:home;
      if(to!==over){over=to;mark()}
    };
    // 拖到上下邊緣時自動捲動，長的清單才拖得到看不見的地方
    const edgeScroll=()=>{
      const box=scroller===document.scrollingElement?{top:0,bottom:innerHeight}:scroller.getBoundingClientRect();
      const by=last.clientY<box.top+50?-9:last.clientY>box.bottom-50?9:0;
      if(by){scroller.scrollTop=Math.min(start.max,scroller.scrollTop+by);update()}
      frame=requestAnimationFrame(edgeScroll);
    };
    const move=ev=>{
      if(ev.pointerId!==e.pointerId)return;
      last=ev;
      if(!dragging){
        if(Math.hypot(ev.clientX-start.x,ev.clientY-start.y)<5)return; // 只是點一下，不是要拖
        begin();
      }
      update();
    };
    const end=ev=>{
      if(ev.pointerId!==e.pointerId)return;
      window.removeEventListener("pointermove",move);
      window.removeEventListener("pointerup",end);
      window.removeEventListener("pointercancel",end);
      if(!dragging)return;
      cancelAnimationFrame(frame);
      const to=ev.type==="pointerup"?over:home;
      src.classList.remove("dragging");src.style.transformOrigin="";
      spots.forEach(s=>{s.el.classList.remove("sort-slide","drag-over");s.el.style.transform=""});
      document.body.classList.remove("is-sorting");
      // 放開滑鼠後瀏覽器還會送一次「點擊」（會打開選檔案、編輯視窗），這一次不算
      const eat=c=>{c.stopPropagation();c.preventDefault()};
      window.addEventListener("click",eat,true);
      setTimeout(()=>window.removeEventListener("click",eat,true),0);
      if(to<0){if(missText)toast(missText,3500)}
      else if(to!==home)onDrop(src,spots[to].el);
    };
    window.addEventListener("pointermove",move);
    window.addEventListener("pointerup",end);
    window.addEventListener("pointercancel",end);
  });
}
// 把清單裡第 from 項移到第 to 項現在的位置
function moveItem(list,from,to){
  if(from<0||to<0||from===to)return false;
  list.splice(to,0,...list.splice(from,1));
  return true;
}

/* ── 分類管理（新增／改名／排序／隱藏／刪除，主分類與子分類）───── */
window.openCategoryManage=function(){
  renderCatMgrList();
  openSettingForm("catMgrModal",()=>JSON.stringify(catalog),saved=>{catalog=saved});
};
window.closeCategoryManage=async function(){
  if(await finishManager("catMgrModal","#catmgrList input","分類名稱不能空白，填好再按「完成」","分類已儲存 ☁️"))refreshCategoryViews();
};
// 分類改過之後：左邊分類、表格、批次操作的選單一起更新；左邊正選著的分類如果刪掉了，就回到上一層
function refreshCategoryViews(){
  const main=getMainCat(catFilterMain),sub=(main?.subs||[]).find(s=>s.id===catFilterSub);
  renderBulkChoices();
  setCatFilter(main?.id??null,sub?.id??null);
}
function addMainCategoryInline(){
  const name=(prompt("請輸入新主分類名稱：")||"").trim();
  if(!name)return;
  catalog.push({id:"cat-"+uid(),name,subs:[],hidden:false});
  renderCatMgrList();
  toast("主分類已新增");
}
window.addMainCategoryInline=addMainCategoryInline;
function renameMainCategory(mainId,value){
  const cat=getMainCat(mainId);
  if(cat)cat.name=value.trim();
}
function renameSubCategory(mainId,subId,value){
  const main=getMainCat(mainId);
  const sub=main?.subs?.find(s=>s.id===subId);
  if(sub)sub.name=value.trim();
}
/* 分類介紹：前台分類標題下面那段話。每個主分類、子分類都可以寫自己的；留空＝自動產生
   （「信通家俱行的椅子共 34 款，像是…」，輸入框裡灰色的字就是自動產生的內容）。存在 catalog 每個分類的 intro。 */
const catIntroOpen=new Set();
function autoCategoryIntro(mainId,subId){
  const main=getMainCat(mainId),sub=subId?main?.subs?.find(s=>s.id===subId):null;
  // 跟前台同樣的排序，舉例的商品才會跟客人看到的一樣
  const listed=products.filter(p=>isListedProduct(p,catalog)&&p.mainCat===mainId&&(!subId||p.subCat===subId)).sort(catalogOrderCompare(catalog));
  if(!main||!listed.length)return "這個分類目前沒有上架的商品，前台不會顯示介紹。";
  const bare=[{id:main.id,name:main.name,subs:[]}]; // 不帶已寫的介紹，才算得出自動產生的那段
  return categoryIntro({main:mainId,sub:subId||null,name:(sub||main).name,mainName:main.name,products:listed},contact,bare);
}
function catIntroEditor(mainId,subId,target){
  const key=subId||mainId;
  const box=document.createElement("div");
  box.className="catmgr-intro";
  box.hidden=!catIntroOpen.has(key);
  box.innerHTML=`<textarea rows="3" placeholder="${escapeHTML(autoCategoryIntro(mainId,subId))}">${escapeHTML(target.intro||"")}</textarea>
    <div class="pt-hint">分類介紹：客人在這個分類的標題下面看到的話，Google 搜尋結果也會用。留空＝用灰色那段自動產生的。</div>`;
  box.querySelector("textarea").addEventListener("input",e=>{
    const v=e.target.value;
    if(v.trim())target.intro=v.trim();else delete target.intro;
    btn.classList.toggle("on",!!target.intro);
  });
  const btn=document.createElement("button");
  btn.type="button";
  btn.className="catmgr-icon-btn"+(target.intro?" on":"");
  btn.title="分類介紹（標題下面那段話）";
  btn.textContent="📝";
  btn.onclick=()=>{box.hidden=!box.hidden;box.hidden?catIntroOpen.delete(key):catIntroOpen.add(key);if(!box.hidden)box.querySelector("textarea").focus()};
  return {btn,box};
}
function toggleMainHidden(mainId){
  const cat=getMainCat(mainId);
  if(cat)cat.hidden=!cat.hidden;
  renderCatMgrList();
}
function toggleSubHidden(mainId,subId){
  const main=getMainCat(mainId);
  const sub=main?.subs?.find(s=>s.id===subId);
  if(sub)sub.hidden=!sub.hidden;
  renderCatMgrList();
}
function addSubCategoryInline(mainId){
  const main=getMainCat(mainId);
  if(!main)return;
  const name=(prompt("請輸入新子分類名稱：")||"").trim();
  if(!name)return;
  main.subs=main.subs||[];
  main.subs.push({id:"sub-"+uid(),name,hidden:false});
  renderCatMgrList();
  toast("子分類已新增");
}
const STATUS_LABEL={active:"上架中",archived:"已封存",trashed:"垃圾桶"};
let pendingCatDelete=null;
function removeCategory(mainId,subId){
  if(subId){const main=getMainCat(mainId);main.subs=main.subs.filter(s=>s.id!==subId)}
  else catalog=catalog.filter(c=>c.id!==mainId);
  renderCatMgrList();
}
// 刪除主分類（沒有 subId）或子分類。裡面還有商品（封存、垃圾桶裡的也算）就先問這些商品要放哪裡
function deleteCategoryRequest(mainId,subId=null){
  const main=getMainCat(mainId),target=subId?(main?.subs||[]).find(s=>s.id===subId):main;
  if(!target)return;
  const kind=subId?"子分類":"主分類";
  const affected=products.filter(p=>p.mainCat===mainId&&(!subId||p.subCat===subId));
  if(!affected.length){
    if(!confirm(`確定要刪除${kind}「${target.name}」嗎？`))return;
    removeCategory(mainId,subId);
    toast(`${kind}已刪除`);
    return;
  }
  pendingCatDelete={mainId,subId,affected};
  const counts=Object.entries(STATUS_LABEL).map(([st,label])=>[label,affected.filter(p=>p.status===st).length]).filter(([,n])=>n).map(([label,n])=>`${label} ${n} 件`);
  document.getElementById("catDeleteTitle").textContent=`刪除${kind}「${target.name}」`;
  document.getElementById("catDeleteDesc").textContent=`裡面還有 ${affected.length} 件商品（${counts.join("、")}），這些商品要怎麼處理？`;
  const others=subId?main.subs.filter(s=>s.id!==subId):catalog.filter(c=>c.id!==mainId);
  const targetSel=document.getElementById("catDelTarget"),move=document.getElementById("catDelMove");
  targetSel.innerHTML=(subId?'<option value="">（不指定子分類）</option>':"")+others.map(c=>`<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`).join("");
  // 刪的是最後一個主分類：沒有別的分類可以搬，只能封存
  const canMove=!!subId||others.length>0;
  move.disabled=targetSel.disabled=!canMove;
  document.getElementById(canMove?"catDelMove":"catDelArchive").checked=true;
  openModal("catDeleteModal");
}
window.confirmCatDelete=async function(){
  if(!pendingCatDelete)return;
  const {mainId,subId,affected}=pendingCatDelete;
  const move=document.getElementById("catDelMove").checked,targetId=document.getElementById("catDelTarget").value||null;
  // 商品先處理好，才把分類拿掉：沒存成功的話分類還在，可以再按一次
  const ok=await savingIn("catDeleteModal",()=>saveProductFields(affected,p=>{
    if(!move){
      if(p.status==="trashed")p.trashedFrom="archived"; // 垃圾桶裡的繼續留在垃圾桶，之後救回來會是封存的
      else p.status="archived";
    }
    if(!subId)p.mainCat=move?targetId:"";
    p.subCat=subId&&move?targetId:null;
  },"分類沒有刪除"),"處理中…");
  if(!ok)return;
  pendingCatDelete=null;
  closeModal("catDeleteModal");
  removeCategory(mainId,subId);
  toast(`${affected.length} 件商品${move?"移過去了":"已封存"}，按「完成」就會刪掉這個分類`,4000);
};
function renderCatMgrList(){
  const wrap=document.getElementById("catmgrList");
  if(!wrap)return;
  wrap.innerHTML="";
  catalog.forEach((cat)=>{
    const row=document.createElement("div");
    row.className="catmgr-main-row";
    row.dataset.catId=cat.id;
    const top=document.createElement("div");
    top.className="catmgr-row-top";
    top.innerHTML=`
      <span class="drag-handle" title="拖曳調整順序">⠿</span>
      <input type="text" value="${escapeHTML(cat.name)}">
      <button class="catmgr-icon-btn${cat.hidden?" on":""}" title="${cat.hidden?"目前對顧客隱藏，點擊改為顯示":"目前顧客可見，點擊隱藏"}">${cat.hidden?"🙈":"👁"}</button>
      <button class="catmgr-icon-btn danger" title="刪除主分類">🗑</button>
    `;
    const [,nameInput,hideBtn,delBtn]=top.children; // 第一個是拖曳把手，不用綁事件
    nameInput.addEventListener("input",()=>renameMainCategory(cat.id,nameInput.value));
    hideBtn.onclick=()=>toggleMainHidden(cat.id);
    delBtn.onclick=()=>deleteCategoryRequest(cat.id);
    const intro=catIntroEditor(cat.id,null,cat);
    top.insertBefore(intro.btn,hideBtn);
    row.appendChild(top);
    row.appendChild(intro.box);
    const subsWrap=document.createElement("div");
    subsWrap.className="catmgr-subs";
    subsWrap.dataset.mainId=cat.id;
    (cat.subs||[]).forEach((sub)=>{
      const subRow=document.createElement("div");
      subRow.className="catmgr-sub-row";
      subRow.dataset.mainId=cat.id;
      subRow.dataset.subId=sub.id;
      subRow.innerHTML=`
        <span class="drag-handle" title="拖曳調整順序">⠿</span>
        <input type="text" value="${escapeHTML(sub.name)}">
        <button class="catmgr-icon-btn${sub.hidden?" on":""}" title="${sub.hidden?"目前對顧客隱藏，點擊改為顯示":"目前顧客可見，點擊隱藏"}">${sub.hidden?"🙈":"👁"}</button>
        <button class="catmgr-icon-btn danger" title="刪除子分類">🗑</button>
      `;
      const [,sName,sHide,sDel]=subRow.children;
      sName.addEventListener("input",()=>renameSubCategory(cat.id,sub.id,sName.value));
      sHide.onclick=()=>toggleSubHidden(cat.id,sub.id);
      sDel.onclick=()=>deleteCategoryRequest(cat.id,sub.id);
      const sIntro=catIntroEditor(cat.id,sub.id,sub);
      subRow.insertBefore(sIntro.btn,sHide);
      subsWrap.appendChild(subRow);
      subsWrap.appendChild(sIntro.box);
    });
    const addSubBtn=document.createElement("button");
    addSubBtn.className="catmgr-add-sub";
    addSubBtn.textContent="＋ 新增子分類";
    addSubBtn.onclick=()=>addSubCategoryInline(cat.id);
    subsWrap.appendChild(addSubBtn);
    row.appendChild(subsWrap);
    wrap.appendChild(row);
  });
}
// 主分類跟主分類排，子分類只在同一個主分類裡排
makeSortable(document.getElementById("catmgrList"),{
  row:".catmgr-main-row,.catmgr-sub-row",
  same:(a,b)=>a.dataset.subId?!!b.dataset.subId&&b.dataset.mainId===a.dataset.mainId:!b.dataset.subId,
  missText:"子分類只能在同一個主分類裡換順序",
  onDrop:(a,b)=>{
    const list=a.dataset.subId?getMainCat(a.dataset.mainId).subs:catalog;
    const at=el=>list.findIndex(x=>x.id===(el.dataset.subId||el.dataset.catId));
    if(moveItem(list,at(a),at(b)))renderCatMgrList();
  }
});

/* ── 聯繫資訊 ─────────────────────────────────────────────────── */
const CONTACT_INPUTS={addr:"cAddr",phone:"cPhone",line:"cLine",hours:"cHours",email:"cEmail",fbUrl:"cFb",lineUrl:"cLineUrl",mapUrl:"cMapUrl"};
const contactInput=key=>document.getElementById(CONTACT_INPUTS[key]);
const contactFormValue=()=>Object.fromEntries(Object.keys(CONTACT_INPUTS).map(k=>[k,contactInput(k).value.trim()]));
// 「營業中・今天開到 21:00」是照營業時間那一格自動算的，看不懂的寫法前台就不顯示：打字時馬上告訴老闆看不看得懂
function renderHoursHint(){
  const hours=contactInput("hours").value.trim(),status=openStatus(hours,new Date(),pageText);
  document.getElementById("cHoursHint").textContent=!hours?"":status
    ?`看得懂 ✓ 前台現在會顯示「${status.text}」，時間到了會自己換。`
    :"這樣寫，前台算不出現在有沒有開，就不會顯示「營業中」（營業時間這行字照樣會顯示）。每天時間都一樣的話，寫成「全年無休，每天 10:00-21:00」就可以。";
}
contactInput("hours").addEventListener("input",renderHoursHint);
window.openContactManage=function(){
  Object.keys(CONTACT_INPUTS).forEach(k=>{contactInput(k).value=contact[k]||""});
  renderHoursHint();
  openSettingForm("contactModal",()=>JSON.stringify(contactFormValue()));
};
// 網址：少了 https:// 幫忙補上；不是網址的回傳 null（前台的按鈕會點了沒反應）
function cleanLink(text){
  if(!text)return "";
  const url=/^https?:\/\//i.test(text)?text:`https://${text}`;
  try{return !/\s/.test(text)&&new URL(url).hostname.includes(".")?url:null}catch(e){return null}
}
window.saveContactManage=async function(){
  const next=contactFormValue();
  for(const [key,label] of [["fbUrl","Facebook 連結"],["lineUrl","LINE 加好友連結"],["mapUrl","Google 地圖連結"]]){
    next[key]=cleanLink(next[key]);
    if(next[key]===null){
      toast(`「${label}」看起來不是網址，請把 https:// 開頭的整段網址貼進來`,5000);
      contactInput(key).focus();
      return;
    }
  }
  if(!await savingIn("contactModal",()=>saveMeta({contact:next})))return;
  closeSettingForm("contactModal");
  toast("聯繫資訊已更新 ☁️");
};

/* ── 網站文字：前台所有固定的字（標題、按鈕、提示…）──────────────────────
   要改哪些字、預設是什麼，清單在 shop-render.js 的 TEXT_FIELDS（前台、自動產生的頁面也用同一份），
   這裡照清單自動排出表單：每一格留空＝用預設文字（灰色的字）。存在網站設定的 pageText。 */
function openPageTextManage(){
  const wrap=document.getElementById("pageTextFields");
  // 照 TEXT_FIELDS 的分組排成一組一組可以收合的區塊（70 幾格一次全攤開太長），上面有搜尋框、「只看改過的」
  const groups=[];
  TEXT_FIELDS.forEach(f=>{let g=groups.find(x=>x.name===f.group);if(!g)groups.push(g={name:f.group,fields:[]});g.fields.push(f)});
  const fieldHtml=f=>{
    const val=escapeHTML(typeof pageText[f.key]==="string"?pageText[f.key]:"");
    const ph=escapeHTML(f.def);
    const input=f.long
      ?`<textarea data-pt="${f.key}" rows="2" placeholder="${ph}">${val}</textarea>`
      :`<input type="text" data-pt="${f.key}" placeholder="${ph}" value="${val}">`;
    const search=escapeHTML(`${f.group} ${f.label} ${f.def} ${f.hint||""}`.toLowerCase());
    return `<div class="pt-field" data-search="${search}"><label>${escapeHTML(f.label)}<span class="pt-changed" hidden>已改</span></label>${input}${f.hint?`<div class="pt-hint">${escapeHTML(f.hint)}</div>`:""}</div>`;
  };
  wrap.innerHTML=groups.map(g=>`<details class="pt-section"><summary><span class="pt-sec-name">${escapeHTML(g.name)}</span><span class="pt-sec-meta"></span></summary><div class="pt-sec-body">${g.fields.map(fieldHtml).join("")}</div></details>`).join("");
  document.getElementById("ptSearch").value="";
  document.getElementById("ptChangedOnly").checked=false;
  wrap.oninput=e=>{if(e.target.dataset&&e.target.dataset.pt)refreshPageTextMarks()};
  refreshPageTextMarks();
  openSettingForm("pageTextModal",()=>JSON.stringify([...wrap.querySelectorAll("[data-pt]")].map(el=>el.value.trim())));
}
// 每一格有沒有改過（有填字＝改過，留空＝預設文字），每一組標出共幾格、改了幾格
function refreshPageTextMarks(){
  document.querySelectorAll("#pageTextFields .pt-section").forEach(sec=>{
    let n=0,changed=0;
    sec.querySelectorAll(".pt-field").forEach(field=>{
      const on=!!field.querySelector("[data-pt]").value.trim();
      field.querySelector(".pt-changed").hidden=!on;
      field.classList.toggle("is-changed",on);
      n++;if(on)changed++;
    });
    sec.querySelector(".pt-sec-meta").textContent=changed?`${n} 格・已改 ${changed}`:`${n} 格`;
  });
}
window.filterPageText=function(){
  const q=document.getElementById("ptSearch").value.trim().toLowerCase();
  const changedOnly=document.getElementById("ptChangedOnly").checked;
  document.querySelectorAll("#pageTextFields .pt-section").forEach(sec=>{
    let shown=0;
    sec.querySelectorAll(".pt-field").forEach(field=>{
      const value=field.querySelector("[data-pt]").value.trim().toLowerCase();
      const hit=(!q||field.dataset.search.includes(q)||value.includes(q))&&(!changedOnly||!!value);
      field.hidden=!hit;
      if(hit)shown++;
    });
    sec.hidden=!shown;
    sec.open=!!(q||changedOnly)&&shown>0; // 有在找東西就把找到的組打開；清掉搜尋就全部收起來
  });
};
window.openPageTextManage=openPageTextManage;
async function savePageTextManage(){
  // 只留清單上的字：以前存過、網站已經不用的舊欄位（例如舊版的「Facebook」「LINE」「精選商品」標題）存一次就清掉
  const next={};
  document.querySelectorAll("#pageTextFields [data-pt]").forEach(el=>{
    const value=el.value.trim();
    if(value)next[el.dataset.pt]=value;
  });
  if(!await savingIn("pageTextModal",()=>saveMeta({pageText:next})))return;
  closeSettingForm("pageTextModal");
  toast("網站文字已更新 ☁️");
}
window.savePageTextManage=savePageTextManage;

/* ── 購買須知（存在主文件的 buyInfo：[{q:標題,a:內容}]）─────────────
   前台首頁「聯繫我們」上面一整區，選單也有連結；商品頁不放 */
let buyInfoWorking=[];
// 運費每件、每個地點都不一樣，預設請客人直接來問；付款方式要店家自己填
const BUY_INFO_TEMPLATE=[
  {q:"運送方式與運費",a:"運費依送貨地點和商品大小計算，歡迎直接問老闆，我們會盡快回覆報價。"},
  {q:"付款方式",a:""},
  {q:"送貨範圍與時間",a:""},
  {q:"安裝、組裝",a:""},
  {q:"可以到門市看實品嗎？",a:""}
];
function renderBuyInfoRows(){
  const wrap=document.getElementById("buyInfoRows");
  if(!buyInfoWorking.length){wrap.innerHTML='<div class="catmgr-hint">還沒有任何一項，按下面的按鈕新增。</div>';return}
  wrap.innerHTML=buyInfoWorking.map((it,i)=>`
    <div class="buyinfo-row">
      <input type="text" data-k="q" data-i="${i}" placeholder="標題，例如：運送方式與運費" value="${escapeHTML(it.q||"")}">
      <textarea data-k="a" data-i="${i}" placeholder="內容，例如：台北市區免運，其他地區依距離報價…">${escapeHTML(it.a||"")}</textarea>
      <div class="buyinfo-row-tools">
        <button type="button" onclick="moveBuyInfoRow(${i},-1)" ${i===0?"disabled":""}>↑ 上移</button>
        <button type="button" onclick="moveBuyInfoRow(${i},1)" ${i===buyInfoWorking.length-1?"disabled":""}>↓ 下移</button>
        <button type="button" onclick="removeBuyInfoRow(${i})">刪除</button>
      </div>
    </div>`).join("");
  wrap.querySelectorAll("[data-k]").forEach(el=>el.addEventListener("input",()=>{buyInfoWorking[Number(el.dataset.i)][el.dataset.k]=el.value}));
}
function openBuyInfoManage(){
  buyInfoWorking=(Array.isArray(metaRaw.buyInfo)?metaRaw.buyInfo:[]).map(it=>({q:String(it?.q||""),a:String(it?.a||"")}));
  renderBuyInfoRows();
  openSettingForm("buyInfoModal",()=>JSON.stringify(buyInfoWorking.filter(it=>it.q.trim()||it.a.trim())));
}
window.openBuyInfoManage=openBuyInfoManage;
window.addBuyInfoRow=function(){buyInfoWorking.push({q:"",a:""});renderBuyInfoRows();document.querySelector("#buyInfoRows .buyinfo-row:last-child input")?.focus()};
window.removeBuyInfoRow=function(i){
  const it=buyInfoWorking[i];
  if((it.q.trim()||it.a.trim())&&!confirm(`刪除「${it.q.trim()||"（沒有標題）"}」這一項？`))return;
  buyInfoWorking.splice(i,1);renderBuyInfoRows();
};
window.moveBuyInfoRow=function(i,dir){
  const j=i+dir;
  if(j<0||j>=buyInfoWorking.length)return;
  [buyInfoWorking[i],buyInfoWorking[j]]=[buyInfoWorking[j],buyInfoWorking[i]];
  renderBuyInfoRows();
};
// 只有運費附上「請直接詢問」的建議文字，其他內容每家店不一樣，一定要店家自己填，不能幫忙猜
window.fillBuyInfoTemplate=function(){
  const have=new Set(buyInfoWorking.map(it=>it.q.trim()));
  BUY_INFO_TEMPLATE.filter(it=>!have.has(it.q)).forEach(it=>buyInfoWorking.push({...it}));
  renderBuyInfoRows();
};
async function saveBuyInfoManage(){
  const next=buyInfoWorking.map(it=>({q:it.q.trim(),a:it.a.trim()})).filter(it=>it.q||it.a);
  const half=next.filter(it=>!it.q||!it.a).length;
  if(half&&!confirm(`有 ${half} 項只填了標題或內容，那幾項前台不會顯示。要先存起來嗎？`))return;
  if(!await savingIn("buyInfoModal",()=>saveMeta({buyInfo:next})))return;
  closeSettingForm("buyInfoModal");
  toast("購買須知已更新 ☁️");
}
window.saveBuyInfoManage=saveBuyInfoManage;

/* ── 首頁版面設定：顯示/隱藏區塊、首頁大圖、分類磚縮圖、手動挑選本月選品 ───── */
let layoutHeroImage="";
let layoutCatImages={};
let layoutPicksIds=[];
let layoutUploads=new Map(); // 正在上傳的照片格（"hero" 或分類 id）→ 代號；同一格又選了別張、視窗重開，晚到的舊結果就不算
window.openLayoutSettings=function(){
  const show=id=>document.getElementById(id);
  show("layoutShowPicks").checked=layout.showPicks!==false;
  show("layoutShowCatTiles").checked=layout.showCatTiles!==false;
  layoutUploads=new Map();
  layoutHeroImage=layout.heroImage||"";
  layoutCatImages=Object.fromEntries(catalog.map(c=>[c.id,c.image||""]));
  layoutPicksIds=(layout.picksProductIds||[]).filter(id=>products.some(p=>p.id===id));
  show("picksSearchInput").value="";
  renderLayoutPhotos();
  renderPicksSelected();
  renderPicksCandidates();
  openSettingForm("layoutModal",()=>JSON.stringify([show("layoutShowPicks").checked,show("layoutShowCatTiles").checked,layoutHeroImage,layoutCatImages,layoutPicksIds,layoutUploads.size]));
};
// 首頁大圖和每個分類磚的照片格，樣子跟商品照片一樣
function renderLayoutPhotos(){
  const slot=(key,img,width)=>`<div class="photo-slot${img?" has-img":""}${layoutUploads.has(key)?" is-uploading":""}">
      ${img?`<img class="slot-img" src="${escapeHTML(photoUrlAt(img,width))}" alt="">`:""}
      <div class="slot-overlay">${img?"更換":"上傳照片"}</div>
      <input type="file" class="slot-file-input" accept="image/*" aria-label="選照片" onchange="handleLayoutPhoto('${key}',event)">
      ${img?`<button type="button" class="slot-del" title="拿掉這張照片" aria-label="拿掉這張照片" onclick="setLayoutPhoto('${key}','')">×</button>`:""}
      ${layoutUploads.has(key)?'<div class="slot-uploading-badge">上傳中…</div>':""}
    </div>`;
  document.getElementById("heroImageSlotWrap").innerHTML=slot("hero",layoutHeroImage,400);
  document.getElementById("catTileImagesWrap").innerHTML=catalog.filter(c=>!c.hidden).map(c=>
    `<div>${slot(c.id,layoutCatImages[c.id],240)}<div class="layout-cat-name">${escapeHTML(c.name)}</div></div>`).join("")||'<div class="catmgr-hint">目前沒有分類</div>';
}
window.setLayoutPhoto=function(key,photo){
  if(key==="hero")layoutHeroImage=photo;else layoutCatImages[key]=photo;
  renderLayoutPhotos();
};
// 跟商品照片一樣傳到圖床、只存網址：照片直接塞進網站設定的話，每個客人打開網站都要先下載它，首頁會變慢
window.handleLayoutPhoto=async function(key,event){
  const file=event.target.files[0];
  if(!file)return;
  event.target.value=""; // 清空，方便下次選同一個檔案也會觸發 change
  const token={},mine=()=>layoutUploads.get(key)===token;
  layoutUploads.set(key,token);
  renderLayoutPhotos();
  let photo="";
  try{
    photo=await uploadToCloudinary(file);
  }catch(e){
    console.warn("版面照片上傳圖床失敗，改用縮小過的本機版本",e);
    try{photo=await resizeSquareImage(await fileToDataUrl(file),key==="hero"?900:320,.85)}catch(e2){}
    if(mine())toast(photo?"圖床上傳失敗，先用縮小過的版本，建議稍後重新上傳這張照片":"這張照片讀不到，請換一張試試",4000);
  }
  if(!mine())return;
  layoutUploads.delete(key);
  if(photo)setLayoutPhoto(key,photo);else renderLayoutPhotos();
};
function renderPicksSelected(){
  const wrap=document.getElementById("picksSelectedList");
  if(!layoutPicksIds.length){
    wrap.innerHTML='<p class="catmgr-hint">尚未手動挑選，目前會自動抓排序最前面的 4 件商品。</p>';
    return;
  }
  const liveCount=layoutPicksIds.filter(id=>products.some(p=>p.id===id&&isLive(p))).length;
  const fillHint=liveCount<4?`<p class="catmgr-hint">首頁會顯示的有 ${liveCount} 件，其餘 ${4-liveCount} 格自動用排序最前面的商品補上。</p>`:"";
  wrap.innerHTML=layoutPicksIds.map((id,i)=>{
    const p=products.find(x=>x.id===id);
    if(!p)return "";
    return `
      <div style="display:flex;align-items:center;gap:8px;border:1px solid var(--line);border-radius:8px;padding:6px 8px">
        <span style="flex:1;font-size:13px">${escapeHTML(p.name)}${isLive(p)?"":` <span style="color:var(--danger)">（${p.status==="trashed"?"在垃圾桶":"已封存"}，前台不會顯示）</span>`}</span>
        <button onclick="movePick(${i},-1)" ${i===0?"disabled":""} title="往前移" style="border:0;background:transparent;cursor:pointer;opacity:${i===0?".35":"1"}">▲</button>
        <button onclick="movePick(${i},1)" ${i===layoutPicksIds.length-1?"disabled":""} title="往後移" style="border:0;background:transparent;cursor:pointer;opacity:${i===layoutPicksIds.length-1?".35":"1"}">▼</button>
        <button onclick="removePick('${id}')" title="移除" style="border:0;background:transparent;color:var(--danger);cursor:pointer">×</button>
      </div>
    `;
  }).join("")+fillHint;
}
function movePick(index,dir){
  const target=index+dir;
  if(target<0||target>=layoutPicksIds.length)return;
  [layoutPicksIds[index],layoutPicksIds[target]]=[layoutPicksIds[target],layoutPicksIds[index]];
  renderPicksSelected();
}
window.movePick=movePick;
function removePick(id){
  layoutPicksIds=layoutPicksIds.filter(x=>x!==id);
  renderPicksSelected();
  renderPicksCandidates();
}
window.removePick=removePick;
function addPick(id){
  if(layoutPicksIds.length>=4){toast("最多只能選 4 件商品");return}
  if(layoutPicksIds.includes(id))return;
  layoutPicksIds.push(id);
  renderPicksSelected();
  renderPicksCandidates();
}
window.addPick=addPick;
function renderPicksCandidates(){
  const wrap=document.getElementById("picksCandidatesList");
  const q=document.getElementById("picksSearchInput").value.trim();
  const live=products.filter(p=>isLive(p)&&!layoutPicksIds.includes(p.id));
  const list=(q?searchList(live,q):live).slice(0,30);
  if(!list.length){wrap.innerHTML='<div class="catmgr-hint" style="padding:6px">沒有符合的商品</div>';return}
  wrap.innerHTML=list.map(p=>`
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 6px;cursor:pointer;border-radius:6px" onclick="addPick('${p.id}')" onmouseover="this.style.background='var(--cream)'" onmouseout="this.style.background='transparent'">
      <span style="font-size:13px">${escapeHTML(p.name)}</span>
      <span style="font-size:12px;color:var(--tan-dark)">＋ 加入</span>
    </div>
  `).join("");
}
window.renderPicksCandidates=renderPicksCandidates;
window.saveLayoutSettings=async function(){
  if(layoutUploads.size){toast("照片還在上傳中，請稍候幾秒再儲存");return}
  const next={
    showPicks:document.getElementById("layoutShowPicks").checked,
    showCatTiles:document.getElementById("layoutShowCatTiles").checked,
    heroImage:layoutHeroImage,
    picksProductIds:layoutPicksIds.slice()
  };
  const nextCatalog=catalog.map(({image,...c})=>layoutCatImages[c.id]?{...c,image:layoutCatImages[c.id]}:c);
  if(!await savingIn("layoutModal",()=>saveMeta({layout:next,catalog:nextCatalog})))return;
  closeSettingForm("layoutModal");
  updateMigrateMenu();
  toast("首頁版面已更新 ☁️");
};

/* ── 批次上傳照片（依檔名比對商品，沿用前台邏輯）───────────────── */
let bulkReplaceMode=false;
window.setBulkMode=function(mode,btn){
  bulkReplaceMode=mode==="replace";
  btn.parentElement.querySelectorAll(".upload-method-btn").forEach(b=>b.classList.remove("active"));
  btn.classList.add("active");
};
function parseBulkFilename(filename){
  const base=filename.replace(/\.[^.]+$/,"");
  const match=base.match(/^(.*?)[\s_\-\(（]+0*(\d{1,3})[\)）]?$/);
  if(match&&match[1].trim())return {name:match[1].trim(),index:parseInt(match[2],10)};
  return {name:base.trim(),index:1};
}
function groupBulkFiles(fileList){
  const groups=new Map();
  Array.from(fileList).filter(f=>f.type.startsWith("image/")).forEach(file=>{
    const {name,index}=parseBulkFilename(file.name);
    if(!name)return;
    if(!groups.has(name))groups.set(name,[]);
    groups.get(name).push({file,index});
  });
  groups.forEach(items=>items.sort((a,b)=>a.index-b.index));
  return groups;
}
function fileToDataUrl(file){
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=e=>resolve(e.target.result);
    reader.onerror=reject;
    reader.readAsDataURL(file);
  });
}
let bulkBusy=false; // 一批還在處理時又選了檔案：等這批做完，兩批才不會互相蓋掉
window.openBulkUploadModal=function(){
  document.getElementById("bulkFileInput").value="";
  document.getElementById("bulkFolderInput").value="";
  if(!bulkBusy)document.getElementById("bulkLog").innerHTML=""; // 還在處理的話，進度留著
  openModal("bulkUploadModal");
};
// 一張照片：跟商品編輯一樣先傳到圖床；圖床失敗才退回存在資料庫（畫質、容量都比較差，會提醒）
async function uploadBulkPhoto(file){
  try{
    const url=await uploadToCloudinary(file);
    return{photo:await autoUniformUrl(url),original:url,local:false};
  }catch(e){
    console.warn("批次上傳：圖床上傳失敗，改用本機暫存",file.name,e);
    const dataUrl=await fileToDataUrl(file);
    return{photo:await resizeImageToUniform(dataUrl),original:dataUrl,local:true};
  }
}
async function handleBulkFiles(event){
  const input=event.target;
  const files=[...(input.files||[])];
  input.value=""; // 清空，方便下次選同一批檔案也會觸發
  if(!files.length)return;
  if(bulkBusy){toast("上一批照片還在處理中，請等它做完再選");return}
  const log=document.getElementById("bulkLog");
  const groups=groupBulkFiles(files);
  if(!groups.size){log.textContent="沒有找到可用的圖片檔案。";return}
  bulkBusy=true;
  const lines=[];
  const counts={matched:0,created:0,full:0,failed:0};
  let done=0;
  const show=(extra="")=>{log.innerHTML=lines.join("<br>")+extra};
  try{
    for(const [name,items] of groups){
      const safeName=escapeHTML(name);
      show(`${lines.length?"<br>":""}處理中…（${done+1}/${groups.size}）「${safeName}」`);
      // 同名商品：上架中的優先，再來是封存的（批次建立的新商品是封存，之後再補照片也要比對得到）
      const same=products.filter(p=>p.status!=="trashed"&&(p.name||"").trim()===name);
      const existing=same.find(isLive)||same[0];
      try{
        const current=existing&&!bulkReplaceMode?await currentGallery(existing):{photos:[],originals:[]};
        const room=MAX_PHOTOS-current.photos.length;
        if(room<=0){
          counts.full++;
          lines.push(`－ 「${safeName}」已經有 ${MAX_PHOTOS} 張照片，這次的沒有加進去（要換掉請選「取代該商品所有照片」）`);
          continue;
        }
        const picked=items.slice(0,room);
        const uploaded=[];
        for(const {file} of picked)uploaded.push(await uploadBulkPhoto(file));
        const photos=[...current.photos,...uploaded.map(u=>u.photo)];
        const originals=[...current.originals,...uploaded.map(u=>u.original)];
        const notes=[];
        if(items.length>picked.length)notes.push(`有 ${items.length-picked.length} 張超過 ${MAX_PHOTOS} 張上限，沒有放進去`);
        if(uploaded.some(u=>u.local))notes.push("有照片沒傳上圖床，先存在資料庫裡，建議之後再上傳一次");
        const noteText=notes.length?`（${notes.join("；")}）`:"";
        const cover=[await thumbFor(photos[0])];
        if(existing){
          await patchProducts([existing],p=>{
            p.photos=cover;p.photoCount=photos.length;
            // 取代後照片可能變少：顏色／款式指到已經沒有的照片，就改成「不換照片」
            if(Array.isArray(p.options))p.options=p.options.map(o=>Number.isInteger(o.photo)&&o.photo>=photos.length?{...o,photo:null}:o);
          },{gallery:{photos,originals}});
          counts.matched++;
          lines.push(`✓ 比對到「${safeName}」${existing.status==="archived"?"（封存中）":""}，已${bulkReplaceMode?"取代成":"補上"} ${uploaded.length} 張照片${noteText}`);
        }else{
          // 比對不到就建立新商品，先封存：還沒有分類、尺寸、價格，不要馬上出現在前台
          const product={
            id:uid(),status:"archived",sortOrder:nextSortOrder(),mainCat:"",subCat:null,name,size:"",
            dimensions:{width:"",depth:"",height:""},specs:[],desc:"",photos:cover,photoCount:photos.length
          };
          await writeProducts([product],{check:false,gallery:{photos,originals}});
          products.push(product);
          counts.created++;
          lines.push(`＋ 找不到「${safeName}」，已建立新商品，先放在「已封存」${noteText}`);
        }
      }catch(e){
        counts.failed++;
        console.warn("批次上傳失敗",name,e);
        lines.push(`✗ 「${safeName}」沒有存成功：${escapeHTML(plainError(e))}`);
      }finally{
        done++;
      }
    }
  }finally{
    bulkBusy=false;
  }
  const summary=[`比對到 ${counts.matched} 件`,counts.created&&`新增 ${counts.created} 件（在「已封存」，分類、尺寸補好後再上架）`,counts.full&&`${counts.full} 件照片已滿`,counts.failed&&`${counts.failed} 件失敗`].filter(Boolean).join("、");
  show(`<br><br>完成：${summary}。`);
  updateTotalCount();
  renderSidebar();
  renderTable();
}
document.getElementById("bulkFileInput").addEventListener("change",handleBulkFiles);
document.getElementById("bulkFolderInput").addEventListener("change",handleBulkFiles);

/* ── 統一照片大小 ──────────────────────────────────────────────
   每張照片裡商品佔畫面的比例不一樣，排在一起就忽大忽小。這裡把去背照的商品主體統一縮放成
   佔畫面固定比例、放正中間（規則在 image-tools.js 的 uniformSubject）。
   - 上傳照片時自動做（autoUniformUrl）；
   - 「商品工具 → 統一照片大小」一次處理全部商品：可以先預覽（不存檔），確定再套用；
     套用前的照片網址記在這台裝置（localStorage），可以按「復原」換回去（圖床上的舊照片不會刪）。 */
// 剛傳上圖床的照片：是去背照就再傳一張置中好的版本、回傳新網址；不是去背照或處理不了就用原本那張
async function autoUniformUrl(url){
  try{
    const result=await uniformSubject(normalizePhotoUrl(url));
    if(result.status!=="ok")return url;
    return await uploadToCloudinary(await(await fetch(result.dataUrl)).blob());
  }catch(e){
    console.warn("自動置中失敗，用原本的照片",e);
    return url;
  }
}
const UNIFORM_BACKUP_KEY="hs_uniform_backup_v1";
const UNIFORM_STATUS_TEXT={same:"本來就一致",nobg:"不是去背照（背景不是米白、白色、淺灰或透明），沒有動",nosubject:"找不到商品主體，沒有動",error:"照片讀不到，沒有動"};
let uniformBusy=false;
function uniformTargets(){return products.filter(p=>p.status!=="trashed"&&(p.photos||[]).some(Boolean))}
function readUniformBackup(){
  try{const b=JSON.parse(localStorage.getItem(UNIFORM_BACKUP_KEY)||"null");return b&&Array.isArray(b.items)&&b.items.length?b:null}catch(e){return null}
}
function updateUniformUndo(){
  const backup=readUniformBackup(),box=document.getElementById("uniformUndoBox");
  box.hidden=!backup;
  if(backup)document.getElementById("uniformUndoText").textContent=`上次統一（${clockText(backup.time)}）改了 ${backup.items.length} 件商品的照片，不滿意可以整批換回去。`;
}
function setUniformBusy(busy){
  uniformBusy=busy;
  document.querySelectorAll("#uniformModal .uniform-action").forEach(btn=>btn.disabled=busy);
}
window.openUniformModal=function(){
  if(!uniformBusy){document.getElementById("uniformLog").innerHTML="";document.getElementById("uniformPreview").innerHTML=""}
  updateUniformUndo();
  openModal("uniformModal");
};
// 預覽：只算每件商品的封面照，把「現在 → 統一後」並排給老闆看，不上傳、不存檔
window.previewUniform=async function(){
  if(uniformBusy)return;
  const targets=uniformTargets(),log=document.getElementById("uniformLog"),grid=document.getElementById("uniformPreview");
  if(!targets.length){log.textContent="沒有有照片的商品。";return}
  setUniformBusy(true);
  grid.innerHTML="";
  const counts={ok:0,same:0,skip:0};
  try{
    for(let i=0;i<targets.length;i++){
      const p=targets[i],src=normalizePhotoUrl(p.photos.find(Boolean));
      log.textContent=`預覽中…（${i+1}/${targets.length}）「${p.name||""}」`;
      const result=await uniformSubject(src);
      if(result.status==="same"){counts.same++;continue}
      const cell=document.createElement("div");
      cell.className="uniform-cell";
      if(result.status==="ok"){
        counts.ok++;
        cell.innerHTML=`<div class="uniform-pair"><img alt="現在"><span>→</span><img alt="統一後"></div><div class="uniform-name"></div>`;
        const [before,after]=cell.querySelectorAll("img");
        before.src=photoUrlAt(p.photos.find(Boolean),400);after.src=result.dataUrl;
      }else{
        counts.skip++;
        cell.innerHTML=`<div class="uniform-pair"><img alt="現在"></div><div class="uniform-name"></div><div class="uniform-skip"></div>`;
        cell.querySelector("img").src=src;
        cell.querySelector(".uniform-skip").textContent=UNIFORM_STATUS_TEXT[result.status];
      }
      cell.querySelector(".uniform-name").textContent=p.name||"";
      grid.appendChild(cell);
    }
    log.textContent=`預覽完成（只看封面照，還沒存檔）：${counts.ok} 件會調整、${counts.same} 件本來就一致${counts.skip?`、${counts.skip} 件不會動（原因寫在下面）`:""}。左邊是現在、右邊是統一後。`;
  }finally{setUniformBusy(false)}
};
// 套用：每件商品的每張照片都處理，有變的傳上圖床、存回商品；一件一件存，中途斷掉已經做好的不會白費
window.runUniform=async function(){
  if(uniformBusy)return;
  const targets=uniformTargets(),log=document.getElementById("uniformLog");
  if(!targets.length){log.textContent="沒有有照片的商品。";return}
  if(!confirm(`要把 ${targets.length} 件商品的照片統一大小嗎？\n\n會改到正式網站上的照片；做完可以按「復原」換回原本的。處理時請不要關掉這個頁面。`))return;
  setUniformBusy(true);
  const backup={time:Date.now(),items:[]};
  const counts={changed:0,photos:0,same:0,skipped:0,failed:0};
  const notes=[];
  try{
    for(let i=0;i<targets.length;i++){
      const p=targets[i];
      log.textContent=`處理中…（${i+1}/${targets.length}）「${p.name||""}」`;
      try{
        const gallery=await currentGallery(p);
        const next=gallery.photos.slice();
        const skipped=[];
        for(let k=0;k<next.length;k++){
          const result=await uniformSubject(normalizePhotoUrl(next[k]));
          if(result.status==="ok")next[k]=await uploadToCloudinary(await(await fetch(result.dataUrl)).blob());
          else if(result.status!=="same")skipped.push(`第 ${k+1} 張${UNIFORM_STATUS_TEXT[result.status]}`);
        }
        if(skipped.length){counts.skipped++;notes.push(`－ 「${escapeHTML(p.name||"")}」${escapeHTML(skipped.join("；"))}`)}
        const changedCount=next.filter((url,k)=>url!==gallery.photos[k]).length;
        if(!changedCount){if(!skipped.length)counts.same++;continue}
        const cover=[await thumbFor(next[0])];
        await patchProducts([p],x=>{x.photos=cover;x.photoCount=next.length},{gallery:{photos:next,originals:gallery.originals}});
        backup.items.push({id:p.id,photos:gallery.photos,after:next});
        try{localStorage.setItem(UNIFORM_BACKUP_KEY,JSON.stringify(backup))}catch(e){}
        counts.changed++;counts.photos+=changedCount;
      }catch(e){
        counts.failed++;
        console.warn("統一照片失敗",p.name,e);
        notes.push(`✗ 「${escapeHTML(p.name||"")}」沒有處理成功：${escapeHTML(plainError(e))}`);
      }
    }
  }finally{setUniformBusy(false)}
  const summary=[`調整了 ${counts.changed} 件商品、共 ${counts.photos} 張照片`,`${counts.same} 件本來就一致`,counts.skipped&&`${counts.skipped} 件有照片沒動`,counts.failed&&`${counts.failed} 件失敗`].filter(Boolean).join("，");
  log.innerHTML=`完成：${summary}。前台重新整理就看得到。${notes.length?"<br><br>"+notes.join("<br>"):""}`;
  document.getElementById("uniformPreview").innerHTML="";
  updateUniformUndo();
  renderTable();
};
window.undoUniform=async function(){
  if(uniformBusy)return;
  const backup=readUniformBackup(),log=document.getElementById("uniformLog");
  if(!backup)return;
  if(!confirm(`要把 ${backup.items.length} 件商品的照片換回統一之前的樣子嗎？`))return;
  setUniformBusy(true);
  const left=[],changedSince=[];
  let restored=0;
  try{
    for(let i=0;i<backup.items.length;i++){
      const item=backup.items[i],p=products.find(x=>x.id===item.id);
      if(!p)continue; // 商品已經刪掉了
      log.textContent=`復原中…（${i+1}/${backup.items.length}）「${p.name||""}」`;
      try{
        const gallery=await currentGallery(p);
        // 統一之後又換過、加過照片的不動，不然會把後來的照片蓋掉
        if(item.after&&JSON.stringify(gallery.photos)!==JSON.stringify(item.after)){changedSince.push(p.name||"");continue}
        const cover=[await thumbFor(item.photos[0])];
        await patchProducts([p],x=>{x.photos=cover;x.photoCount=item.photos.length},{gallery:{photos:item.photos,originals:item.photos.map((_,k)=>gallery.originals[k]||"")}});
        restored++;
      }catch(e){
        console.warn("復原照片失敗",p.name,e);
        left.push(item);
      }
    }
  }finally{setUniformBusy(false)}
  try{
    if(left.length)localStorage.setItem(UNIFORM_BACKUP_KEY,JSON.stringify({...backup,items:left}));
    else localStorage.removeItem(UNIFORM_BACKUP_KEY);
  }catch(e){}
  log.textContent=`已換回 ${restored} 件商品原本的照片${left.length?`，還有 ${left.length} 件沒成功，可以再按一次復原`:""}${changedSince.length?`；${changedSince.map(n=>`「${n}」`).join("、")}之後又換過照片，沒有動`:""}。`;
  updateUniformUndo();
  renderTable();
};

/* ── 頂部工具列的「網站設定」「商品工具」下拉選單 ───────────────── */
window.toggleHeaderDropdown=function(id){
  const el=document.getElementById(id);
  const willOpen=!el.classList.contains("open");
  closeHeaderDropdowns();
  if(willOpen)el.classList.add("open");
};
window.closeHeaderDropdowns=function(){
  document.querySelectorAll(".dropdown.open").forEach(el=>el.classList.remove("open"));
};
document.addEventListener("click",e=>{
  if(!e.target.closest(".dropdown"))closeHeaderDropdowns();
});

/* ── 批次操作（勾選多個商品，一次改分類／上架／封存／標籤／示意圖／丟垃圾桶）──── */
window.toggleQuickCatMode=function(force){
  quickCatMode=typeof force==="boolean"?force:!quickCatMode;
  quickCatSelected.clear();
  document.body.classList.toggle("quickcat-mode",quickCatMode);
  document.getElementById("quickCatToggleBtn").classList.toggle("active",quickCatMode);
  renderBulkChoices();
  updateQuickCatCount();
  renderTable();
};
// 批次操作列的分類、標籤選單
function renderBulkChoices(){
  document.getElementById("quickCatMain").innerHTML=catalog.map(c=>`<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`).join("");
  updateQuickCatSubSelect();
  updateBulkControls();
}
window.updateQuickCatSubSelect=function(){
  const mainId=document.getElementById("quickCatMain").value;
  const sub=document.getElementById("quickCatSub");
  const main=getMainCat(mainId);
  if(main?.subs?.length){
    sub.innerHTML=`<option value="">（不指定子分類）</option>`+main.subs.map(s=>`<option value="${escapeHTML(s.id)}">${escapeHTML(s.name)}</option>`).join("");
    sub.style.display="";
  }else{
    sub.innerHTML="";
    sub.style.display="none";
  }
};
window.toggleQuickCatSelect=function(id){
  if(quickCatSelected.has(id))quickCatSelected.delete(id);
  else quickCatSelected.add(id);
  updateQuickCatCount();
};
window.toggleQuickCatSelectAll=function(checkbox){
  const visibleIds=[...document.querySelectorAll("#tbody tr[data-id]")].map(tr=>tr.dataset.id);
  if(checkbox.checked)visibleIds.forEach(id=>quickCatSelected.add(id));
  else visibleIds.forEach(id=>quickCatSelected.delete(id));
  updateQuickCatCount();
  renderTable();
};
function updateQuickCatCount(){
  document.getElementById("quickCatCount").textContent=`已選 ${quickCatSelected.size} 個`;
}
let bulkFigureChoice="";
// 選不同動作時，只顯示那個動作需要的選項
window.updateBulkControls=function(){
  const action=document.getElementById("bulkAction").value;
  document.querySelectorAll("#quickCatBar [data-for]").forEach(el=>{el.hidden=!el.dataset.for.split(" ").includes(action)});
  if(action==="addTag"||action==="removeTag"){
    const sel=document.getElementById("bulkTag");
    const keep=sel.value;
    sel.innerHTML=tagDefs.length
      ?tagDefs.map(d=>`<option value="${escapeHTML(d.key)}">${escapeHTML(d.label)}</option>`).join("")
      :'<option value="">還沒有標籤，先到「標籤管理」新增</option>';
    if(tagDefs.some(d=>d.key===keep))sel.value=keep;
  }
  if(action==="figure")renderBulkFigures();
};
function renderBulkFigures(){
  const wrap=document.getElementById("bulkFigure");
  const tile=(value,content,label)=>`<button type="button" class="figure-tile${bulkFigureChoice===value?" selected":""}" data-value="${value}" aria-pressed="${bulkFigureChoice===value}" aria-label="${label}">${content}</button>`;
  wrap.innerHTML=tile("",'<span class="figure-text">自動</span>',"自動")
    +DIM_FIGURES.map(f=>tile(f.key,dimFigureSvg(f.key),f.label)).join("")
    +tile("none",'<span class="figure-none">不顯示</span>',"不顯示");
  wrap.querySelectorAll(".figure-tile").forEach(btn=>btn.addEventListener("click",()=>{
    bulkFigureChoice=btn.dataset.value;
    renderBulkFigures();
  }));
}
const copyOf=p=>JSON.parse(JSON.stringify(p));
const replaceData=(p,data)=>{Object.keys(p).forEach(k=>delete p[k]);Object.assign(p,data)};
// 沒存成功：把畫面還原成改之前的樣子，資料庫跟畫面才不會對不上（很多件分批寫時，前面已經寫進去的留著）
function undoChange(list,before,e,prefix){
  list.forEach((p,i)=>{if(stampOf(p)===stampOf(before[i]))replaceData(p,before[i])});
  toast(saveErrorText(e,prefix),e.cancelled?6000:4000);
}
function refreshList(){updateTotalCount();renderSidebar();renderTable()}
// 上架、封存、垃圾桶：整筆寫入，所以先檢查有沒有被別的裝置改過，有就先問
async function saveProductsChange(list,change){
  const before=list.map(copyOf);
  try{
    await ensureNoConflict(list);
    list.forEach(p=>change(p));
    await writeProducts(list,{check:false});
    return true;
  }catch(e){
    undoChange(list,before,e,"儲存失敗");
    return false;
  }finally{refreshList()}
}
/* 只改幾個欄位（順序、分類、標籤、價格、匯入 CSV…）：只寫有變的，其他欄位維持資料庫裡的樣子，不會蓋到別的裝置剛改的，所以不用問。
   畫面先變，沒存成功再還原。change 可能跑兩次（別的裝置剛改過的，要拿最新的內容再改一次），所以只能寫成「設成什麼」，也不能刪欄位 */
async function saveProductFields(list,change,prefix="儲存失敗"){
  const before=list.map(copyOf);
  list.forEach(p=>change(p));
  renderTable();
  try{
    await patchProducts(list,change,{before});
    return true;
  }catch(e){
    undoChange(list,before,e,prefix);
    return false;
  }finally{refreshList()}
}
const moveToTrash=p=>{p.trashedFrom=p.status;p.status="trashed";p.trashedAt=Date.now()};
// 救回：回到丟掉之前的狀態（上架中或封存）；回到上架的排到最後面
function takeOutOfTrash(p){
  p.status=p.trashedFrom==="archived"?"archived":"active";
  if(p.status==="active")p.sortOrder=nextSortOrder();
  delete p.trashedFrom;
  delete p.trashedAt;
}
async function applyQuickCat(){
  const mainId=document.getElementById("quickCatMain").value;
  const subId=document.getElementById("quickCatSub").value||null;
  if(!mainId){toast("還沒有分類，先到「分類管理」新增");return}
  const targets=products.filter(p=>quickCatSelected.has(p.id));
  if(await saveProductFields(targets,p=>{p.mainCat=mainId;p.subCat=subId})){
    toast(`已將 ${targets.length} 個商品分類為「${getMainName(mainId)}」☁️`);
    finishBulk();
  }
}
function finishBulk(){
  quickCatSelected.clear();
  document.getElementById("qcSelectAll").checked=false;
  updateQuickCatCount();
  renderTable();
}
window.applyBulkAction=async function(){
  if(!quickCatSelected.size){toast("請先勾選商品");return}
  const action=document.getElementById("bulkAction").value;
  if(action==="category")return applyQuickCat();
  const selected=products.filter(p=>quickCatSelected.has(p.id));
  let targets,change,done,save=saveProductFields;
  if(action==="publish"){
    targets=selected.filter(p=>p.status!=="active");
    if(!targets.length){toast("勾選的商品都已經在上架中");return}
    if(!confirm(`把 ${targets.length} 個商品上架嗎？上架後前台就看得到。`))return;
    save=saveProductsChange;
    change=p=>{delete p.trashedFrom;delete p.trashedAt;p.status="active";p.sortOrder=nextSortOrder()};
    done=`已上架 ${targets.length} 個商品${noCatNote(targets)}`;
  }else if(action==="archive"){
    targets=selected.filter(isLive);
    if(!targets.length){toast("勾選的商品裡沒有上架中的");return}
    if(!confirm(`把 ${targets.length} 個商品封存嗎？封存後前台看不到，隨時可以還原上架。`))return;
    save=saveProductsChange;
    change=p=>{p.status="archived"};
    done=`已封存 ${targets.length} 個商品`;
  }else if(action==="addTag"||action==="removeTag"){
    const key=document.getElementById("bulkTag").value;
    const def=tagDefs.find(d=>d.key===key);
    if(!def){toast("還沒有標籤，先到「標籤管理」新增");return}
    const adding=action==="addTag";
    targets=selected.filter(p=>(p.badges||[]).includes(key)!==adding);
    if(!targets.length){toast(adding?`勾選的商品都已經有「${def.label}」`:`勾選的商品都沒有「${def.label}」`);return}
    change=p=>{const others=(p.badges||[]).filter(b=>b!==key);p.badges=adding?[...others,key]:others};
    done=`已${adding?"加上":"拿掉"} ${targets.length} 個商品的「${def.label}」標籤`;
  }else if(action==="figure"){
    const choice=validDimFigure(bulkFigureChoice);
    targets=selected.filter(p=>(p.dimFigure||"")!==choice);
    if(!targets.length){toast("勾選的商品已經都是這張示意圖");return}
    change=p=>{p.dimFigure=choice};
    done=`已更換 ${targets.length} 個商品的尺寸示意圖`;
  }else if(action==="trash"){
    targets=selected.filter(p=>p.status!=="trashed");
    if(!targets.length){toast("勾選的商品都已經在垃圾桶裡");return}
    if(!confirm(`把 ${targets.length} 個商品丟進垃圾桶嗎？${TRASH_DAYS} 天內都可以在「垃圾桶」救回來。`))return;
    save=saveProductsChange;
    change=moveToTrash;
    done=`已把 ${targets.length} 個商品丟進垃圾桶，${TRASH_DAYS} 天內可以救回`;
  }else if(action==="untrash"){
    targets=selected.filter(p=>p.status==="trashed");
    if(!targets.length){toast("勾選的商品裡沒有在垃圾桶的");return}
    save=saveProductsChange;
    change=takeOutOfTrash;
    done=`已救回 ${targets.length} 個商品`;
  }else return;
  const bar=document.getElementById("quickCatBar");
  bar.inert=true; // 存好之前不要連按兩次
  const ok=await save(targets,change);
  bar.inert=false;
  if(!ok)return;
  toast(done+" ☁️",3200);
  finishBulk();
};
// 上架的商品沒有分類：客人點分類找不到，提醒一聲
function noCatNote(list){
  const n=list.filter(p=>!getMainCat(p.mainCat)).length;
  return !n?"":list.length===1?"，但還沒有分類，客人點分類會找不到它":`，其中 ${n} 個還沒有分類，客人點分類會找不到`;
}

/* ── 表格列拖曳排序（按表頭的 ⠿ 打開；要先在左邊選一個分類，沒有篩選、搜尋時才能拖）─────────────── */
const productOfRow=tr=>products.find(p=>p.id===tr.dataset.id);
const sameGroup=(a,b)=>a.mainCat===b.mainCat&&(a.subCat||null)===(b.subCat||null);
makeSortable(document.getElementById("tbody"),{
  row:"tr.reorderable",
  mouseAnywhere:true,
  same:(a,b)=>sameGroup(productOfRow(a),productOfRow(b)),
  missText:"前台是照子分類分組的，只能跟同一個子分類的商品換順序",
  onDrop:(a,b)=>reorderProductRow(a.dataset.id,b.dataset.id)
});
async function reorderProductRow(srcId,targetId){
  const src=products.find(p=>p.id===srcId);
  // 同一組（同主分類、同子分類）裡才照 sortOrder 排：只重排這一組，把這一組原本用的號碼重新分配，不會動到別組
  const list=products.filter(p=>isLive(p)&&sameGroup(p,src)).sort(catalogOrderCompare(catalog));
  const slots=list.map(p=>p.sortOrder??0);
  slots.forEach((n,i)=>{if(i&&n<=slots[i-1])slots[i]=slots[i-1]+1}); // 號碼重複的順便錯開，不然換了位置看起來沒變
  if(!moveItem(list,list.findIndex(p=>p.id===srcId),list.findIndex(p=>p.id===targetId)))return;
  const order=new Map(list.map((p,i)=>[p.id,slots[i]]));
  if(await saveProductFields(list,p=>{p.sortOrder=order.get(p.id)},"順序沒有存成功"))toast("前台順序已更新 ☁️");
}

/* ── 商品新增／編輯（照片處理沿用前台邏輯）───────────────────── */
const MAX_PHOTOS=5;
let editingProductId=null; // 正在編輯哪一件；新增、複製時是 null
let newProductId="";       // 新商品的編號，打開視窗時先決定：存到一半斷線、再按一次儲存，才不會變成兩件一樣的
let workingPhotos=[];
// 跟 workingPhotos 一一對應的「裁切前原圖」，只有在真的上傳新照片時才會被換掉；
// 套用裁切／縮放時只改 workingPhotos，這個陣列維持原樣，之後才有辦法回去重新調整。
let workingPhotosOriginal=[];
let workingSpecs=[];
let workingVariants=[];  // 規格：[{name,width,depth,height,price}]（前台先選規格，尺寸、價格跟著換；見 shop-render.js「規格」）
let workingOptions=[];   // 顏色／款式：[{name,color,photo}]，編輯時 photo 是第幾格照片（從 0 開始，跟格子上的號碼一致），存檔時換成第幾張；null＝不換照片
let productFormBaseline=null; // 開窗時表單的內容，用來判斷有沒有還沒儲存的修改
// 照片清單讀到哪了（完整照片存在子文件，打開編輯才去讀）：loading 讀取中／ready 讀好了／failed 讀不到，見 loadProductPhotos
let photoLoad={state:"ready",count:0};
let photoBaseline=null;  // 讀好時的照片，用來判斷有沒有動過照片
let photoJobs=[];        // 正在背景上傳的照片，見 startPhotoJob

function productsCol(){return collection(db,"sitedata",SITE_DOC,"products")}
// 讀整個資料夾。斷線時資料庫不會說失敗，而是給「手邊有的」（多半是空的）：當成讀取失敗，不然會以為商品都不見了
async function readAll(col){
  const snap=await getDocs(col);
  if(snap.metadata?.fromCache)throw Object.assign(new Error("offline"),{code:"unavailable"});
  return snap.docs;
}
function galleryDocRef(id){return doc(db,"sitedata",SITE_DOC,"products",id,"gallery","full")}
function uid(){return Math.random().toString(36).slice(2,10)}
function nextSortOrder(){return products.length?Math.max(...products.map(p=>p.sortOrder??0))+1:0}
// Firestore 的批次寫入不接受 undefined 欄位值；早期建立的商品文件可能缺少 status，
// 在真正送出批次寫入前再保險檢查一次（不只靠開機時的正規化），任何一次性批次寫入
// 商品都先過這一關，徹底避免「Unsupported field value: undefined」這個錯誤再出現。
function sanitizeProductForWrite(p){
  if(typeof p.status!=="string")p.status="active";
  if(typeof p.sortOrder!=="number")p.sortOrder=nextSortOrder();
  return p;
}

/* ── 兩台裝置（或兩個分頁）同時編輯的保護 ─────────────────────────
   每次寫入商品都記下 updatedAt（存檔當下的時間）。整筆商品存檔前，先去資料庫看一眼：
   資料庫裡的 updatedAt 跟這個畫面當初讀到的不一樣，就代表別的裝置在這段時間改過，
   先問要不要蓋掉，不會悄悄把別人剛改好的內容蓋回舊的。
   只改其中幾個欄位的操作（排序、標籤、分類…）用 patchProducts，只寫那幾個欄位，
   本來就不會蓋到別的內容，不用問。 */
class SaveCancelled extends Error{
  constructor(){super("已取消，沒有儲存。請重新整理頁面（F5）載入最新內容後再改一次");this.cancelled=true}
}
const stampOf=data=>data?.updatedAt??null;
// 資料庫、網路的錯誤訊息是英文的，常見的換成看得懂的話
function plainError(e){
  const text=`${e?.code||""} ${e?.message||e||""}`;
  if(/permission|unauthenticated|insufficient/i.test(text))return "登入可能過期了，請重新整理頁面、再登入一次";
  if(/resource-exhausted|quota/i.test(text))return "資料庫今天的免費用量用完了，請明天再試";
  if(/unavailable|network|failed to fetch|offline|deadline|timeout/i.test(text))return "網路不穩，請確認網路後再試一次";
  return e?.message||String(e);
}
const saveErrorText=(e,prefix)=>e?.cancelled?e.message:`${prefix}：${plainError(e)}`;
const clockText=t=>{const d=new Date(t);return `${d.getMonth()+1}/${d.getDate()} ${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`};
// 這幾件商品在資料庫裡現在的樣子：id → 內容（沒有的就是被永久刪除了）
async function readRemote(list){
  const snaps=list.length<=3?await Promise.all(list.map(p=>getDoc(doc(productsCol(),p.id)))):await readAll(productsCol());
  return new Map(snaps.filter(s=>s.exists()).map(s=>[s.id,s.data()]));
}
async function ensureNoConflict(list){
  const existing=list.filter(p=>p&&p.id);
  if(!existing.length)return;
  let remote;
  try{
    remote=await readRemote(existing);
  }catch(e){
    console.warn("沒辦法先檢查別的裝置有沒有改過，直接儲存",e);
    return;
  }
  const changed=existing.filter(p=>remote.has(p.id)&&stampOf(remote.get(p.id))!==stampOf(p));
  if(!changed.length)return;
  const names=changed.slice(0,3).map(p=>`「${p.name||"未命名商品"}」`).join("、")+(changed.length>3?` 等 ${changed.length} 個商品`:"");
  const latest=Math.max(...changed.map(p=>remote.get(p.id).updatedAt||0));
  const when=latest?`（${clockText(latest)}）`:"";
  if(!confirm(`${names} 剛剛在別的裝置或別的分頁被修改過${when}，這個畫面上的還是舊的內容。\n\n按「確定」：用你現在的版本蓋掉。\n按「取消」：先不要存，重新整理頁面看最新的內容。`))throw new SaveCancelled();
}
// 整筆寫入（存檔前先檢查有沒有被別的裝置改過）。
// gallery＝{photos,originals}：那一件商品的照片清單一起寫，同一批要嘛都存好、要嘛都沒動，封面和完整照片不會對不起來
async function writeProducts(list,{check=true,gallery=null}={}){
  if(check)await ensureNoConflict(list);
  const galleryData=gallery&&await galleryForWrite(gallery);
  for(let i=0;i<list.length;i+=400){ // 一次批次寫入最多 500 筆
    const chunk=list.slice(i,i+400);
    const stamp=Date.now();
    const batch=writeBatch(db);
    chunk.forEach(p=>batch.set(doc(productsCol(),p.id),{...sanitizeProductForWrite(p),updatedAt:stamp}));
    if(galleryData)batch.set(galleryDocRef(chunk[0].id),galleryData);
    await batch.commit();
    chunk.forEach(p=>p.updatedAt=stamp);
  }
}
/* 只寫有變的欄位，其他欄位維持資料庫裡的樣子。change：怎麼改這件商品（只能設值、不能刪欄位）；gallery：同 writeProducts。
   畫面上的資料已經先改了的話，before 給改之前的樣子（跟 list 一一對應），才知道哪些欄位有變。
   寫之前先看一眼資料庫：
   - 別的裝置剛改過的，拿最新的內容來改，寫好後畫面上的也換成最新的。不換的話，這個畫面會以為自己手上的就是最新的，
     接著編輯同一件商品，就會不問一聲把別人改好的內容蓋回舊的。
   - 別的裝置已經永久刪除的不寫，不然會多出一件只有幾個欄位的空商品。 */
async function patchProducts(list,change,{before=null,gallery=null}={}){
  if(!list.length)return;
  const galleryData=gallery&&await galleryForWrite(gallery);
  let remote=null;
  try{remote=await readRemote(list)}catch(e){console.warn("沒辦法先檢查別的裝置有沒有改過",e)}
  const jobs=[];
  list.forEach((p,i)=>{
    if(remote&&!remote.has(p.id)){products=products.filter(x=>x!==p);return}
    const latest=remote?.get(p.id),newer=!!latest&&stampOf(latest)!==stampOf(p);
    const base=newer?latest:before?before[i]:p,next=copyOf(base),patch={};
    change(next);
    Object.keys(next).forEach(k=>{if(JSON.stringify(next[k])!==JSON.stringify(base[k]))patch[k]=next[k]});
    if(Object.keys(patch).length||galleryData)jobs.push({p,next,patch,newer});
    else if(newer)replaceData(p,latest);
  });
  for(let i=0;i<jobs.length;i+=400){
    const chunk=jobs.slice(i,i+400),stamp=Date.now(),batch=writeBatch(db);
    chunk.forEach(({p,patch})=>batch.set(doc(productsCol(),p.id),{...patch,updatedAt:stamp},{merge:true}));
    if(galleryData)batch.set(galleryDocRef(chunk[0].p.id),galleryData);
    await batch.commit();
    chunk.forEach(({p,next,patch,newer})=>{
      if(newer)replaceData(p,next);
      else if(!before)Object.assign(p,patch);
      if(remote)p.updatedAt=stamp; // 沒看到資料庫現在的樣子就先不動，之後編輯這件時才會再檢查一次
    });
  }
}
/* ── 照片清單 ───────────────────────────────────────────────────
   商品文件只存封面照＋photoCount，完整多張照片存在 products/{id}/gallery/full 子文件，
   編輯商品時才讀取，前台清單／表格讀取才不會把所有照片都抓下來。
   photoOriginals 是跟 photos 一一對應的「裁切前原圖」，讓管理員之後還能回去重新調整裁切／縮放。 */
// 這件商品現在的完整照片＋對應的原圖（原圖補到跟照片一樣長，位置才對得上）。
// 讀不到就丟出錯誤，用的地方要停下來、不能當成「沒有照片」——不然會拿不完整的照片去蓋掉原本的
async function currentGallery(p){
  let photos=(p.photos||[]).filter(Boolean),originals=[];
  const snap=await getDoc(galleryDocRef(p.id));
  if(snap.exists()){
    const data=snap.data();
    const full=(data.photos||[]).filter(Boolean);
    if(full.length){photos=full;originals=data.photoOriginals||[]}
  }
  photos=photos.slice(0,MAX_PHOTOS);
  return{photos,originals:photos.map((_,i)=>originals[i]||"")};
}
// 要寫進子文件的內容。Firestore 單一文件硬性上限 1,048,576 bytes，抓保守一點的安全值，
// 避免加上欄位名稱等其他 JSON 開銷後還是壓線超過。
const GALLERY_SIZE_BUDGET=950000;
async function galleryForWrite({photos,originals}){
  // batchBackup 是以前「復原上次搬遷」用的備份，那個功能拿掉了，存檔時順便清掉、空出文件空間
  const data={photos:photos.filter(Boolean),photoOriginals:originals,batchBackup:null};
  // 原圖畫質/尺寸階梯式往下調，直到整包資料在安全範圍內為止：多數情況第一階
  // 就會過關、畫質幾乎沒差；只有照片內容特別難壓縮（木紋、布紋等細節很多）
  // 或單一商品塞滿 5 張照片時，才會再往下調更保守的尺寸/畫質，確保一定存得進去，
  // 不會因為某張照片特別難壓縮就一直存檔失敗。
  const steps=[{maxDim:1600,quality:0.86},{maxDim:1300,quality:0.8},{maxDim:1000,quality:0.72},{maxDim:750,quality:0.6}];
  for(const step of steps){
    data.photoOriginals=await Promise.all(originals.map(o=>capOriginalDataUrl(o,step.maxDim,step.quality)));
    if(JSON.stringify(data).length<GALLERY_SIZE_BUDGET)break;
  }
  return data;
}

window.openModal=function(id){document.getElementById(id).classList.add("open")};
document.addEventListener("keydown",e=>{
  if(e.key!=="Escape"||e.isComposing)return; // 打中文選字時按 Esc 是取消選字，不是關視窗
  const open=document.querySelectorAll(".modal-overlay.open");
  if(open.length){
    e.preventDefault();
    const top=open[open.length-1];
    if(!top.querySelector(".modal").inert)top.querySelector(".modal-close")?.click(); // 正在儲存的先不關
  }else closeHeaderDropdowns();
});
window.closeModal=function(id){document.getElementById(id).classList.remove("open")};

/* ── 用免費的 AI 聊天寫商品說明：把這件商品的資料整理成提示詞，你貼到 Gemini／ChatGPT／Claude，
   附上照片請它寫，再把寫好的文字貼回「商品說明」（不用申請金鑰、不用付費）─────────────── */
const AI_PROMPT_SKIP_TAGS=["sale","new","bestseller","preorder","limited"]; // 特價、新品這類會變動的標籤不寫進說明
function buildAiDescPrompt(){
  const val=id=>document.getElementById(id).value.trim();
  const mainId=val("pMainCat"),subId=val("pSubCat");
  const cat=mainId?[getMainName(mainId),getSubName(mainId,subId)].filter(Boolean).join(" / "):"";
  const dims=[["寬",val("pWidth")],["深",val("pDepth")],["高",val("pHeight")]].filter(([,v])=>isSizeValue(v)).map(([k,v])=>`${k} ${v}`).join(" × ");
  const specs=workingSpecs.map(sp=>{
    const bits=[["寬",sp.w],["深",sp.d],["高",sp.h]].filter(([,v])=>isSizeValue(v)).map(([k,v])=>`${k} ${String(v).trim()}`);
    return bits.length?`${String(sp.part||"").trim()||"規格"}：${bits.join("、")}`:"";
  }).filter(Boolean);
  const options=workingOptions.map(o=>o.name.trim()).filter(Boolean);
  const variants=variantNamed().map(v=>{
    const bits=[["寬",v.width],["深",v.depth],["高",v.height]].filter(([,x])=>isSizeValue(x)).map(([k,x])=>`${k} ${String(x).trim()}`);
    return `${v.name.trim()}${bits.length?`（${bits.join("、")} cm）`:""}`;
  });
  const tags=getCheckedBadges().filter(k=>!AI_PROMPT_SKIP_TAGS.includes(k)).map(k=>tagDefs.find(d=>d.key===k)?.label).filter(Boolean);
  const current=richTextIsEmpty(document.getElementById("pDesc").innerHTML)?"":document.getElementById("pDesc").innerText.trim();
  const facts=[
    `商品名稱：${val("pName")}`,
    cat&&`分類：${cat}`,
    dims&&`尺寸：${dims} cm`,
    specs.length&&`其他尺寸：${specs.join("；")}`,
    variants.length&&`規格：${variants.join("；")}`,
    options.length&&`顏色：${options.join("、")}`,
    tags.length&&`特色：${tags.join("、")}`,
  ].filter(Boolean);
  return [
    "請幫我寫一段家具的商品說明，要放在我們家具行網站的商品頁。我會附上商品照片，請看照片和下面的資料來寫。",
    "",
    "【商品資料】",
    ...facts,
    ...(current?["","【目前的說明】（請參考裡面的資訊，改寫得更通順、更吸引人）",current]:[]),
    "",
    "【寫作要求】",
    "1. 用台灣慣用的繁體中文，語氣親切、實在，像家具行老闆在跟客人介紹。",
    "2. 先寫一段一到兩句的介紹，空一行，再寫 3～4 點特色，每點一行，用「• 重點：說明」的格式。",
    "3. 全部大約 100～180 個字。",
    "4. 只寫照片看得出來、或上面資料有寫的內容。看不出來的材質不要猜（例如實木或木紋貼皮、鋁或鐵），也不要自己加承重、防水、保固、產地這類說法。",
    "5. 不用寫價格和尺寸數字，網站上另外有寫。",
    "6. 不要用 Markdown 符號（例如 # 或 **），不要加標題或表情符號。",
    "7. 直接給我說明文字就好，不用其他解釋。",
    "",
    "【格式範例】（只參考格式，內容請依這件商品重新寫）",
    "（一到兩句介紹這件商品的特色和適合的使用情境）",
    "",
    "• 重點：說明",
    "• 重點：說明",
    "• 重點：說明",
  ].join("\n");
}
async function copyText(text){
  try{await navigator.clipboard.writeText(text);return true}catch(e){}
  // 舊瀏覽器或不允許時，退回用看不見的文字框複製
  const ta=document.createElement("textarea");
  ta.value=text;
  ta.setAttribute("readonly","");
  ta.style.cssText="position:fixed;top:0;left:0;width:1px;height:1px;opacity:0";
  document.body.appendChild(ta);
  ta.select();
  let ok=false;
  try{ok=document.execCommand("copy")}catch(e){}
  ta.remove();
  return ok;
}
// fromTextarea：在「看／修改提示詞內容」裡改過，複製改過的版本
window.copyAiPrompt=async function(fromTextarea=false){
  const box=document.getElementById("aiHelper"),area=document.getElementById("aiPromptText");
  if(!fromTextarea){
    if(!document.getElementById("pName").value.trim()){toast("請先填寫商品名稱");return}
    area.value=buildAiDescPrompt();
  }
  const hasPhoto=!!firstPhoto();
  document.getElementById("aiPhotoBtn").hidden=!hasPhoto;
  document.getElementById("aiPhotoNote").hidden=!hasPhoto;
  document.getElementById("aiNoPhoto").hidden=hasPhoto;
  box.hidden=false;
  const ok=await copyText(area.value);
  document.getElementById("aiHelperStatus").textContent=ok?"✓ 提示詞已複製":"沒辦法自動複製：請打開下面的「看／修改提示詞內容」，全選後複製";
  if(!ok)box.querySelector("details").open=true;
  else toast(fromTextarea?"已複製修改後的提示詞":"已複製提示詞，貼到 AI 聊天，再附上商品照片",3200);
};
function closeAiHelper(){
  const box=document.getElementById("aiHelper");
  box.hidden=true;
  box.querySelector("details").open=false;
}
window.closeAiHelper=closeAiHelper;
// 第 1 張照片（完整的照片清單還沒讀到時，先用封面）
const firstPhoto=()=>workingPhotos.find(Boolean)||(photoLoad.state==="ready"?"":photoLoad.product?.photos?.find(Boolean));
// 下載第 1 張照片給 AI 看：圖床的照片轉成 1600px 以內的 jpg，檔案小、AI 也看得清楚
window.downloadAiPhoto=async function(){
  const src=firstPhoto();
  if(!src)return;
  const fileName=`${(document.getElementById("pName").value.trim()||"商品照片").replace(/[\\/:*?"<>|]/g,"_")}.jpg`;
  const url=/res\.cloudinary\.com/i.test(src)?src.replace(/\/image\/upload\//,"/image/upload/c_limit,w_1600,f_jpg,q_auto/"):normalizePhotoUrl(src);
  try{
    const res=await fetch(url);
    if(!res.ok)throw new Error(`HTTP ${res.status}`);
    downloadBlob(await res.blob(),fileName);
  }catch(e){
    // 抓不到（例如 Google 雲端的照片不讓網頁直接下載）就在新分頁打開，讓你自己另存
    window.open(url,"_blank","noopener");
    toast("照片已在新分頁打開，按右鍵（手機長按）另存就可以",4000);
  }
};
// 還沒搬到圖床的照片（圖床上傳失敗時暫存在資料庫裡的 base64）：有才在「商品工具」選單顯示搬遷按鈕
const isLocalPhoto=src=>/^data:/i.test(src||"");
function updateMigrateMenu(){
  const n=products.filter(p=>isLive(p)&&(p.photos||[]).some(isLocalPhoto)).length
    +(isLocalPhoto(layout.heroImage)?1:0)+catalog.filter(c=>isLocalPhoto(c.image)).length;
  const wrap=document.getElementById("migrateMenu");
  if(!wrap)return;
  wrap.hidden=!n;
  document.getElementById("migrateMenuBtn").textContent=`☁️ 有 ${n} 處照片還沒搬到圖床`;
}
// 把還是 base64 的商品照片（通常是這個 Cloudinary 機制上線前留下的舊資料）
// 上傳到 Cloudinary、換成網址存起來。已經是網址的（http 開頭，不管是本來就
// 貼連結、還是之前已經搬過的）直接跳過，這個工具可以放心重複執行。
window.migratePhotosToCloudinary=async function(){
  const targets=products.filter(p=>isLive(p)&&(p.photos||[]).length);
  if(!targets.length&&!isLocalPhoto(layout.heroImage)&&!catalog.some(c=>isLocalPhoto(c.image))){toast("目前沒有可以搬遷的照片");return}
  if(!confirm(`將把還沒搬過去的照片（之前圖床上傳失敗、暫存在資料庫裡的商品照片、首頁大圖、分類磚圖）上傳到 Cloudinary、換成網址儲存，最多會檢查 ${targets.length} 個商品（已經是網址的會自動跳過）。確定要執行嗎？`))return;
  toast(`開始搬遷照片到圖床，共檢查 ${targets.length} 個商品…`,4000);
  let done=0,skipped=0,failed=0;
  // 只有 Cloudinary（已經搬過）跟 Google Drive（本來就選擇留在 Drive、不搬）
  // 才算「不用再處理」；其他 http(s) 網址通常是之前 Cloudinary 上傳失敗、
  // 退回直接存原始連結的情況，這次還是要再嘗試搬到 Cloudinary。
  const isMigrated=src=>/res\.cloudinary\.com/i.test(src||"")||/drive\.google\.com/i.test(src||"");
  const migrateOne=async src=>{
    if(isMigrated(src))return src;
    const blob=await(await fetch(src)).blob();
    return await uploadToCloudinary(blob);
  };
  for(const p of targets){
    try{
      const {photos:sourcePhotos,originals}=await currentGallery(p); // 讀不到就跳到下面的 catch，算這件失敗、不動它
      const sourceOriginals=originals.map((o,i)=>o||sourcePhotos[i]);
      if(sourcePhotos.every(isMigrated)&&sourceOriginals.every(isMigrated)){skipped++;continue}
      const newFullPhotos=[];
      const newOriginals=[];
      for(let i=0;i<sourcePhotos.length;i++){
        // 沒有另外存原圖時，原圖等於照片本身（同一個字串）——這種情況只上傳一次、
        // 兩邊共用同一個結果，避免對同一張圖重複打兩次 Cloudinary 上傳。
        const uploaded=await migrateOne(sourcePhotos[i]);
        newFullPhotos.push(uploaded);
        const origSrc=sourceOriginals[i];
        newOriginals.push(origSrc===sourcePhotos[i]?uploaded:await migrateOne(origSrc));
      }
      if(!newFullPhotos.length)continue;
      const cover=[await thumbFor(newFullPhotos[0])];
      await patchProducts([p],x=>{x.photos=cover},{gallery:{photos:newFullPhotos,originals:newOriginals}});
      done++;
    }catch(e){
      console.warn("搬遷照片失敗："+p.name,e);
      failed++;
    }
  }
  // 首頁大圖／分類磚圖如果也還是舊的 base64（這個機制上線前設定的），一併搬到
  // Cloudinary——這兩個是使用者打開首頁最先看到的內容，base64 直接塞在網站設定
  // 文件裡，會拖慢抓取設定的速度，也是首頁 LCP（最大內容繪製時間）變慢的常見原因。
  const moved={};
  const migrateMeta=async (src,label)=>{
    if(!isLocalPhoto(src))return src;
    try{return await migrateOne(src)}catch(e){console.warn(`${label}搬遷失敗`,e);return src}
  };
  const hero=await migrateMeta(layout.heroImage,"首頁大圖");
  if(hero!==layout.heroImage)moved.layout={...layout,heroImage:hero};
  const nextCatalog=[];
  for(const c of catalog){
    const image=await migrateMeta(c.image,`分類磚圖「${c.name}」`);
    nextCatalog.push(image===c.image?c:{...c,image});
  }
  if(nextCatalog.some((c,i)=>c!==catalog[i]))moved.catalog=nextCatalog;
  if(Object.keys(moved).length)await saveMeta(moved);
  updateMigrateMenu();
  toast(failed?`完成 ${done} 個，跳過 ${skipped} 個，${failed} 個失敗`:`已搬遷 ${done} 個商品的照片，跳過 ${skipped} 個（本來就是網址）☁️`,4500);
  renderTable();
};

/* ── 照片裁切／縮放編輯器 ─────────────────────────────────────────
   拖曳移動、滑桿縮放，套用時直接把目前看到的框選範圍畫成
   PHOTO_TARGET_W x PHOTO_TARGET_H 的最終圖片，取代原本自動置中的做法，
   讓每張商品照片可以自己決定要露出哪個部分、佔框架多大比例。 */
let cropState=null;
let cropOpening=0; // 照片還在載入時就關掉、又開了另一張：晚到的那張不算
window.openCropEditor=async function(slotIdx){
  // 一律從「裁切前的原圖」重新裁，不是拿上次裁完的結果再裁一次，
  // 這樣才能保留原始畫質、也才能隨時改變主意調回去。
  const src=workingPhotosOriginal[slotIdx]||workingPhotos[slotIdx];
  if(!src)return;
  const opening=++cropOpening;
  const cropImg=document.getElementById("cropImg");
  const viewport=document.getElementById("cropViewport");
  openModal("cropModal");
  cropImg.style.transform="none";
  try{
    const img=await loadImage(normalizePhotoUrl(src));
    if(opening!==cropOpening)return;
    // 用實際版面量出來的視窗大小來算，不用寫死的數字，避免手機/桌面版尺寸不同時算錯
    const vw=viewport.clientWidth,vh=viewport.clientHeight;
    const iw=img.naturalWidth,ih=img.naturalHeight;
    const minScale=Math.max(vw/iw,vh/ih);
    // 用「圖片中心點目前落在視窗座標的哪裡」來描述位置，比左上角座標更直覺，
    // 旋轉時的邊界計算也比較單純。
    cropState={slotIdx,iw,ih,vw,vh,minScale,scale:minScale,rotation:0,centerX:vw/2,centerY:vh/2};
    // 這裡設定的 #cropImg 是畫面上實際顯示、之後套用裁切時真正拿去畫進 Canvas 的那個元素，
    // 一定要在指定 src 之前就先設好 crossOrigin，不然即使上面 loadImage() 那次讀取有做跨網域
    // 授權，這個元素本身沒有設定，畫進 Canvas 時還是會被瀏覽器視為「受污染」而擋下來。
    cropImg.crossOrigin="anonymous";
    cropImg.src=img.src;
    document.getElementById("cropZoomSlider").value=0;
    document.getElementById("cropRotateSlider").value=0;
    updateCropTransform();
  }catch(e){
    if(opening!==cropOpening)return;
    toast("圖片載入失敗，無法調整");
    closeCropModal();
  }
};
window.closeCropModal=function(){
  closeModal("cropModal");
  cropState=null;
  cropOpening++;
};
function updateCropTransform(){
  if(!cropState)return;
  const img=document.getElementById("cropImg");
  img.style.width=cropState.iw+"px";
  img.style.height=cropState.ih+"px";
  img.style.transformOrigin="50% 50%";
  img.style.transform=`translate(${cropState.centerX-cropState.iw/2}px,${cropState.centerY-cropState.ih/2}px) rotate(${cropState.rotation}deg) scale(${cropState.scale})`;
}
// 圖片旋轉後，四個角落會凸出方框之外，要放大到「旋轉後的外接框」剛好蓋住整個
// 視窗才不會露出底色——這裡算的就是「目前這個旋轉角度下，最少要放大多少倍」。
function minScaleForRotation(rotationDeg){
  const rad=rotationDeg*Math.PI/180;
  const cos=Math.abs(Math.cos(rad)),sin=Math.abs(Math.sin(rad));
  const bboxW=cropState.vw*cos+cropState.vh*sin;
  const bboxH=cropState.vw*sin+cropState.vh*cos;
  return Math.max(bboxW/cropState.iw,bboxH/cropState.ih);
}
function clampCropCenter(){
  const rad=cropState.rotation*Math.PI/180;
  const cos=Math.abs(Math.cos(rad)),sin=Math.abs(Math.sin(rad));
  // 旋轉＋縮放後，圖片在畫面上實際占用的外接矩形大小
  const bboxW=cropState.iw*cropState.scale*cos+cropState.ih*cropState.scale*sin;
  const bboxH=cropState.iw*cropState.scale*sin+cropState.ih*cropState.scale*cos;
  const minCx=cropState.vw-bboxW/2,maxCx=bboxW/2;
  const minCy=cropState.vh-bboxH/2,maxCy=bboxH/2;
  cropState.centerX=Math.min(maxCx,Math.max(minCx,cropState.centerX));
  cropState.centerY=Math.min(maxCy,Math.max(minCy,cropState.centerY));
}
(function initCropDrag(){
  const viewport=document.getElementById("cropViewport");
  let dragStart=null;
  viewport.addEventListener("pointerdown",e=>{
    if(!cropState)return;
    dragStart={x:e.clientX,y:e.clientY,centerX:cropState.centerX,centerY:cropState.centerY};
    viewport.setPointerCapture(e.pointerId);
    viewport.classList.add("dragging");
  });
  viewport.addEventListener("pointermove",e=>{
    if(!dragStart||!cropState)return;
    cropState.centerX=dragStart.centerX+(e.clientX-dragStart.x);
    cropState.centerY=dragStart.centerY+(e.clientY-dragStart.y);
    clampCropCenter();
    updateCropTransform();
  });
  const endDrag=()=>{dragStart=null;viewport.classList.remove("dragging")};
  viewport.addEventListener("pointerup",endDrag);
  viewport.addEventListener("pointercancel",endDrag);
  document.getElementById("cropZoomSlider").addEventListener("input",e=>{
    if(!cropState)return;
    const t=Number(e.target.value)/100;
    const baseMin=minScaleForRotation(cropState.rotation);
    const maxScale=baseMin*3;
    cropState.scale=baseMin+t*(maxScale-baseMin);
    clampCropCenter();
    updateCropTransform();
  });
  document.getElementById("cropRotateSlider").addEventListener("input",e=>{
    if(!cropState)return;
    cropState.rotation=Number(e.target.value);
    // 換了角度之後，「最小要放大多少倍才蓋得住畫面」也會跟著變，
    // 目前的縮放倍數如果已經不夠蓋住畫面了，要自動補上去，不然角落會露出底色。
    const newMinScale=minScaleForRotation(cropState.rotation);
    if(cropState.scale<newMinScale)cropState.scale=newMinScale;
    clampCropCenter();
    updateCropTransform();
  });
})();
window.autoCenterCrop=function(){
  if(!cropState)return;
  const img=document.getElementById("cropImg");
  const bbox=detectSubjectBBox(img);
  if(!bbox){
    toast("偵測不到明顯的商品主體，這張照片請用滑桿手動調整");
    return;
  }
  const minScale=minScaleForRotation(cropState.rotation);
  const scale=Math.max(minScale,(cropState.vw*SUBJECT_TARGET_FRACTION)/Math.max(bbox.w,bbox.h));
  const dx=(bbox.x+bbox.w/2)-cropState.iw/2,dy=(bbox.y+bbox.h/2)-cropState.ih/2;
  cropState.scale=scale;
  cropState.centerX=cropState.vw/2-dx*scale;
  cropState.centerY=cropState.vh/2-dy*scale;
  clampCropCenter();
  updateCropTransform();
  const maxScale=minScale*3;
  document.getElementById("cropZoomSlider").value=Math.round(100*Math.min(1,Math.max(0,(cropState.scale-minScale)/(maxScale-minScale||1))));
};
window.applyCrop=async function(){
  if(!cropState)return;
  const slot=cropState.slotIdx;
  const img=document.getElementById("cropImg");
  const canvas=document.createElement("canvas");
  canvas.width=PHOTO_TARGET_W;
  canvas.height=PHOTO_TARGET_H;
  const ctx=canvas.getContext("2d");
  const outScale=PHOTO_TARGET_W/cropState.vw; // 視窗像素 → 輸出像素 的比例（視窗跟輸出圖是同一個 1:1 正方形長寬比，可以直接套用同一個比例）
  let dataUrl;
  try{
    // 先塗網站的照片底色：透明背景的 PNG（去背照）存成 JPG 時，透明的地方才會是米白、不會變黑（2026-12 老闆反映）
    ctx.fillStyle=PHOTO_BG;
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.translate(cropState.centerX*outScale,cropState.centerY*outScale);
    ctx.rotate(cropState.rotation*Math.PI/180);
    ctx.scale(cropState.scale*outScale,cropState.scale*outScale);
    ctx.drawImage(img,-cropState.iw/2,-cropState.ih/2,cropState.iw,cropState.ih);
    dataUrl=canvas.toDataURL("image/jpeg",0.86);
  }catch(e){
    toast("套用失敗，這張圖片可能不支援線上裁切（跨網域圖片限制），請重新上傳這張照片",4000);
    closeCropModal();
    return;
  }
  // 還沒有原圖紀錄的（這個功能上線前就存在的舊商品），把裁切前的這張當作原圖存起來，之後才調得回去
  if(!workingPhotosOriginal[slot])workingPhotosOriginal[slot]=workingPhotos[slot];
  // 先用剛裁好的結果讓畫面立刻有反應，背景再把這張圖傳到 Cloudinary，
  // 傳完會把 workingPhotos 換成 Cloudinary 網址（比較不佔資料庫空間），
  // 如果上傳失敗，這張剛裁好的結果還是留著能用，不會整個操作都白費。
  workingPhotos[slot]=dataUrl;
  closeCropModal();
  const job=startPhotoJob(slot);
  try{
    const url=await uploadToCloudinary(await(await fetch(dataUrl)).blob());
    if(!job.live())return;
    workingPhotos[job.slot]=url;
    toast("照片已調整");
  }catch(e){
    console.warn("裁切結果上傳 Cloudinary 失敗，先留在本機",e);
    if(job.live())toast("照片已調整，但圖床上傳失敗，暫時先存在本機（建議稍後重新裁切一次）",4000);
  }finally{endPhotoJob(job)}
};

// 商品視窗的主分類、子分類選單（重畫時保留已經選好的）
function renderCatSelect(){
  const main=document.getElementById("pMainCat"),sub=document.getElementById("pSubCat"),keep=[main.value,sub.value];
  main.innerHTML='<option value="">（請選擇主分類）</option>'+catalog.map(c=>`<option value="${escapeHTML(c.id)}">${escapeHTML(c.name)}</option>`).join("");
  setCatSelect(...keep);
}
function setCatSelect(mainId,subId){
  document.getElementById("pMainCat").value=getMainCat(mainId)?mainId:"";
  updateSubSelect();
  document.getElementById("pSubCat").value=getSubName(mainId,subId)?subId:"";
}
window.updateSubSelect=function(){
  const subs=getMainCat(document.getElementById("pMainCat").value)?.subs||[];
  document.getElementById("pSubCat").innerHTML=subs.length?'<option value="">（不指定子分類）</option>'+subs.map(s=>`<option value="${escapeHTML(s.id)}">${escapeHTML(s.name)}</option>`).join(""):"";
  document.getElementById("pSubCatWrap").style.display=subs.length?"":"none";
};

window.addSpecRow=function(part="",w="",d="",h=""){
  workingSpecs.push({part,w,d,h});
  renderSpecEditor();
};
function renderSpecEditor(){
  const editor=document.getElementById("specEditor");
  if(!editor)return;
  editor.innerHTML="";
  if(!workingSpecs.length){
    workingSpecs=[{part:"",w:"",d:"",h:""},{part:"",w:"",d:"",h:""},{part:"",w:"",d:"",h:""}];
  }
  const table=document.createElement("table");
  table.className="spec-table";
  table.innerHTML=`<thead><tr><th>部位</th><th>寬（W）</th><th>深（D）</th><th>高（H）</th><th></th></tr></thead>`;
  const tbody=document.createElement("tbody");
  workingSpecs.forEach((spec,index)=>{
    const tr=document.createElement("tr");
    tr.innerHTML=`
      <td><input type="text" value="${escapeHTML(spec.part)}" placeholder="例：椅面"></td>
      <td><input type="text" value="${escapeHTML(spec.w)}" placeholder="—"></td>
      <td><input type="text" value="${escapeHTML(spec.d)}" placeholder="—"></td>
      <td><input type="text" value="${escapeHTML(spec.h)}" placeholder="—"></td>
      <td><button class="spec-del-btn" type="button">×</button></td>
    `;
    const [partInput,wInput,dInput,hInput]=tr.querySelectorAll("input");
    partInput.style.textAlign="left";
    partInput.addEventListener("input",()=>{workingSpecs[index].part=partInput.value;scheduleFigureRefresh()});
    wInput.addEventListener("input",()=>workingSpecs[index].w=wInput.value);
    dInput.addEventListener("input",()=>workingSpecs[index].d=dInput.value);
    hInput.addEventListener("input",()=>{workingSpecs[index].h=hInput.value;scheduleFigureRefresh()});
    tr.querySelector(".spec-del-btn").addEventListener("click",()=>{workingSpecs.splice(index,1);renderSpecEditor()});
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  editor.appendChild(table);
  renderFigurePicker();
}

/* ── 尺寸示意圖選擇 ─────────────────────────────────────────────
   商品的 dimFigure 欄位：空白＝依分類自動、"none"＝不顯示、其他＝指定哪一張（清單見
   dim-figures.js，那邊加新的示意圖這裡會自動多一個選項）。縮圖跟下面的預覽都是用前台
   同一份程式畫的，看到的就是客人看到的樣子；規格列有填「椅面」高度時會多標座高。 */
let workingDimFigure="";
// 17 張線稿平常收起來（絕大多數商品用「自動」），只顯示目前這張；按「換一張示意圖」才攤開
let figurePickerOpen=false;
window.toggleFigurePicker=function(){figurePickerOpen=!figurePickerOpen;renderFigurePicker()};
function validDimFigure(value){return value==="none"||DIM_FIGURES.some(f=>f.key===value)?value:""}
window.renderFigurePicker=function(){
  const picker=document.getElementById("pFigurePicker");
  const preview=document.getElementById("pFigurePreview");
  if(!picker||!preview)return;
  const mainId=document.getElementById("pMainCat").value;
  // 自動選圖除了分類，也看品名跟寬深高（圓凳、折疊椅、吧檯椅…），跟前台同一套規則
  const dims=figureDimsOf({width:document.getElementById("pWidth").value,depth:document.getElementById("pDepth").value,height:document.getElementById("pHeight").value},workingSpecs,document.getElementById("pName").value);
  const autoKey=autoDimFigureKey(getSubName(mainId,document.getElementById("pSubCat").value),getMainName(mainId),dims);
  const seat=hasSeatHeight(workingSpecs);
  const selected=validDimFigure(workingDimFigure); // 不認得的值（例如之後拿掉的示意圖）當成自動
  const figureOf=key=>DIM_FIGURES.find(f=>f.key===key);
  // 示意圖格子只放圖、不寫品類名稱（名稱留在 aria-label 給螢幕閱讀器用，畫面上看不到）；
  // 「自動」「不顯示」兩格只放文字，自動會用哪張圖看下面的預覽
  const tile=(value,content,label="")=>`<button type="button" class="figure-tile${selected===value?" selected":""}" data-value="${value}" aria-pressed="${selected===value}"${label?` aria-label="${label}"`:""}>${content}</button>`;
  picker.innerHTML=tile("",`<span class="figure-text">自動</span>`)
    +DIM_FIGURES.map(f=>tile(f.key,dimFigureSvg(f.key,{seat}),f.label)).join("")
    +tile("none",`<span class="figure-none">不顯示</span>`);
  picker.querySelectorAll(".figure-tile").forEach(btn=>btn.addEventListener("click",()=>{
    workingDimFigure=btn.dataset.value;
    renderFigurePicker();
  }));
  picker.hidden=!figurePickerOpen;
  const toggle=`<button type="button" class="figure-toggle" onclick="toggleFigurePicker()" aria-expanded="${figurePickerOpen}" aria-controls="pFigurePicker">${figurePickerOpen?"收起":"換一張示意圖"}</button>`;
  const shownKey=selected==="none"?"":(selected||autoKey);
  if(!shownKey){
    preview.innerHTML=`<div class="figure-preview-text"><strong>前台不顯示示意圖</strong><span>尺寸數字照常顯示。</span></div>${toggle}`;
    return;
  }
  const notes=[];
  if(!selected)notes.push("目前是「自動」，依分類、品名和尺寸選的；想換別張就按「換一張示意圖」。");
  if(seat)notes.push(figureOf(shownKey).seat?"有填「椅面」的高度，圖上會多標座高。":"這張圖沒有座面，座高只會出現在旁邊的數字。");
  // 預覽照這件商品填的寬深高比例畫，跟前台一樣；上面的格子用一般比例，方便認出是哪一種
  preview.innerHTML=`${dimFigureSvg(shownKey,{seat,dims})}<div class="figure-preview-text"><strong>前台會顯示這張圖</strong>${notes.map(n=>`<span>${n}</span>`).join("")}</div>${toggle}`;
};
// 打字時很多次 input 事件併成一次重畫
let figureRefreshQueued=false;
// 改寬深高時預覽跟著變
for(const id of ["pName","pWidth","pDepth","pHeight"])document.getElementById(id).addEventListener("input",()=>scheduleFigureRefresh());
function scheduleFigureRefresh(){
  if(figureRefreshQueued)return;
  figureRefreshQueued=true;
  requestAnimationFrame(()=>{figureRefreshQueued=false;renderFigurePicker()});
}

/* ── 規格編輯（同一件商品好幾種尺寸）───────────────────────────────
   每個規格：名稱、寬、深、高、價格（選填，沒填用商品的價格）。有規格時，上面的寬深高自動填最小的規格、不能改
   （商品列表排序、篩選、後台表格都看那三格），前台商品頁則照客人選的規格顯示。 */
const variantNamed=()=>workingVariants.filter(v=>String(v.name||"").trim());
function syncDimsFromVariants(){
  const named=variantNamed(),lock=named.length>0;
  const small=lock?named[smallestVariantIndex({variants:named})]:null; // 哪個最小跟前台卡片同一套算法（shop-render.js）
  [["pWidth","width"],["pDepth","depth"],["pHeight","height"]].forEach(([id,k])=>{
    const el=document.getElementById(id);
    if(lock)el.value=String(small[k]??"").trim();
    el.readOnly=lock;
    el.title=lock?"有填規格時，這裡自動用最小的規格；要改請改下面的規格":"";
  });
  // 寬深高是程式填的，不會觸發打字的事件：示意圖、Google 搜尋預覽要自己更新
  scheduleFigureRefresh();
  renderSeoPreview();
}
function renderVariantEditor(){
  const editor=document.getElementById("variantEditor");
  if(!editor)return;
  editor.innerHTML=workingVariants.map((v,i)=>`<div class="variant-row" data-i="${i}">
    <input type="text" data-k="name" value="${escapeHTML(v.name||"")}" placeholder="規格名稱，例：寬 60 cm" aria-label="規格名稱">
    <input type="text" data-k="width" value="${escapeHTML(v.width||"")}" placeholder="寬" aria-label="寬（cm）" inputmode="decimal">
    <input type="text" data-k="depth" value="${escapeHTML(v.depth||"")}" placeholder="深" aria-label="深（cm）" inputmode="decimal">
    <input type="text" data-k="height" value="${escapeHTML(v.height||"")}" placeholder="高" aria-label="高（cm）" inputmode="decimal">
    <input type="text" data-k="price" value="${escapeHTML(v.price||"")}" placeholder="價格（選填）" aria-label="這個規格的價格（選填）">
    <button type="button" class="spec-del-btn" aria-label="刪除這個規格">×</button>
  </div>`).join("");
  editor.querySelectorAll(".variant-row").forEach(row=>{
    const v=workingVariants[Number(row.dataset.i)];
    row.querySelectorAll("input").forEach(inp=>inp.addEventListener("input",()=>{v[inp.dataset.k]=inp.value;syncDimsFromVariants()}));
    row.querySelector("button").addEventListener("click",()=>{workingVariants.splice(Number(row.dataset.i),1);renderVariantEditor()});
  });
  syncDimsFromVariants();
}
window.addVariantRow=function(){
  const first=!workingVariants.length;
  // 第一次新增規格：把目前填的寬深高帶進第一個規格，不用重打
  if(first){
    const val=id=>document.getElementById(id).value.trim();
    if(val("pWidth")||val("pDepth")||val("pHeight"))workingVariants.push({name:"",width:val("pWidth"),depth:val("pDepth"),height:val("pHeight"),price:""});
  }
  workingVariants.push({name:"",width:"",depth:"",height:"",price:""});
  renderVariantEditor();
  document.querySelector(`#variantEditor .variant-row:${first?"first":"last"}-child input`)?.focus(); // 第一次先填帶進來的那個規格，之後跳到新的那一列
};

/* ── 顏色／款式編輯 ─────────────────────────────────────────── */
const OPTION_COLOR="#d8cbb8"; // 新增一個顏色時先用的色塊
function renderOptionEditor(){
  const editor=document.getElementById("optionEditor");
  if(!editor)return;
  // 照片清單還沒讀好（或讀不到）時，照商品記的張數列，已經選好的「換成照片 N」才不會看起來不見
  const filledSlots=photoLoad.state==="ready"?[...workingPhotos.keys()].filter(k=>workingPhotos[k]):[...Array(photoLoad.count).keys()];
  editor.innerHTML=workingOptions.map((o,i)=>`<div class="option-row" data-i="${i}">
    <input type="color" value="${/^#[0-9a-f]{6}$/i.test(o.color||"")?o.color:OPTION_COLOR}" title="顏色" aria-label="顏色">
    <input type="text" value="${escapeHTML(o.name||"")}" placeholder="名稱，例：白橡、梧桐木紋" aria-label="顏色名稱">
    <select aria-label="點了換成哪張照片"><option value="">不換照片</option>${filledSlots.map(k=>`<option value="${k}"${o.photo===k?" selected":""}>換成照片 ${k+1}</option>`).join("")}</select>
    <button type="button" class="spec-del-btn" aria-label="刪除這個顏色">×</button>
  </div>`).join("");
  editor.querySelectorAll(".option-row").forEach(row=>{
    const i=Number(row.dataset.i),o=workingOptions[i];
    const [color,name]=row.querySelectorAll("input");
    color.addEventListener("input",()=>{o.color=color.value});
    name.addEventListener("input",()=>{o.name=name.value});
    row.querySelector("select").addEventListener("change",e=>{o.photo=e.target.value===""?null:Number(e.target.value)});
    row.querySelector("button").addEventListener("click",()=>{workingOptions.splice(i,1);renderOptionEditor()});
  });
}
window.addOptionRow=function(){
  workingOptions.push({name:"",color:OPTION_COLOR,photo:null});
  renderOptionEditor();
  document.querySelector("#optionEditor .option-row:last-child input[type=text]")?.focus();
};
window.setLeadTime=function(text){document.getElementById("pLeadTime").value=text};

/* ── 價格：自動加「$」和千分位 ───────────────────────────────── */
// 金額怎麼認、怎麼寫跟前台同一份（shop-render.js 的 priceDigits／groupThousands／formatPrice）：
// 純金額（可以已經打了 $／NT$、千分位逗號、空格、全形數字或「元」）存成只有數字，「洽詢」這類文字照原樣存、照原樣顯示。
// 表格、匯入預覽顯示用：「100000」→「$ 100,000」（跟前台一樣），文字原樣
const priceLabel=formatPrice;
// 存檔用：金額只存數字（「100,000」→「100000」），文字原樣
function priceForSave(text){
  const t=String(text??"").trim(),digits=priceDigits(t);
  return digits!=null?digits:t;
}
function setPriceKind(input){
  const t=input.value.trim();
  input.parentElement.dataset.kind=!t?"empty":priceDigits(t)!=null?"num":"text";
}
function setPriceField(id,value){
  const input=document.getElementById(id);
  const t=String(value??"").trim(),digits=priceDigits(t);
  input.value=digits!=null?groupThousands(digits):t;
  setPriceKind(input);
}
// 邊打邊加千分位；游標放回原本那個數字後面，不然每打一個字游標就跳到最後
function formatPriceInput(input){
  const raw=input.value,digits=priceDigits(raw);
  if(digits!=null&&groupThousands(digits)!==raw){
    const formatted=groupThousands(digits);
    const half=raw.replace(/[０-９]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xFEE0));
    const caret=input.selectionStart??raw.length;
    const dropped=half.replace(/\D/g,"").length-digits.length; // 拿掉的開頭 0
    const keep=Math.max(0,half.slice(0,caret).replace(/\D/g,"").length-dropped);
    let pos=0;
    for(let seen=0;pos<formatted.length&&seen<keep;pos++)if(formatted[pos]!==",")seen++;
    input.value=formatted;
    if(document.activeElement===input)input.setSelectionRange(pos,pos);
  }
  setPriceKind(input);
}
["pPrice","pSalePrice"].forEach(id=>{
  const input=document.getElementById(id);
  // 注音輸入選字中先不要動欄位內容，選完字（compositionend）再整理
  input.addEventListener("input",e=>{if(e.isComposing)setPriceKind(input);else formatPriceInput(input)});
  input.addEventListener("compositionend",()=>formatPriceInput(input));
});

/* ── 還沒儲存就關閉的提醒 ───────────────────────────────────── */
function productFormState(){
  const val=id=>document.getElementById(id).value;
  return JSON.stringify([val("pMainCat"),val("pSubCat"),val("pName"),val("pPrice"),val("pSalePrice"),val("pSaleEnd"),val("pLeadTime"),
    getCheckedBadges(),val("pWidth"),val("pDepth"),val("pHeight"),workingSpecs.filter(sp=>sp.part||sp.w||sp.d||sp.h),
    workingDimFigure,document.getElementById("pDesc").innerHTML,workingOptions,val("pSeoDesc"),workingVariants.filter(v=>v.name||v.width||v.depth||v.height||v.price)]);
}
const photosChanged=()=>photoLoad.state==="ready"&&JSON.stringify(workingPhotos)!==photoBaseline;
const productFormDirty=()=>productFormBaseline!==null&&(photoJobs.length>0||photosChanged()||productFormState()!==productFormBaseline);
// 關掉商品視窗：還在讀的照片清單、還在上傳的照片都不算了，不會跑進下一件商品
function closeProductWindow(){
  photoLoad={state:"ready",count:0};
  photoJobs=[];
  productFormBaseline=null;
  closeModal("productModal");
}
window.requestCloseProductModal=function(){
  if(productFormDirty()&&!confirm(photoJobs.length
    ?"還有照片正在上傳，現在關掉，照片和其他修改都不會存。確定要關閉嗎？"
    :"這個商品還有修改沒有儲存，確定要關閉嗎？（沒儲存的修改會不見）"))return;
  closeProductWindow();
};
// 關掉分頁、重新整理前也先問：商品、設定視窗有還沒儲存的修改，正在儲存，或正在批次處理照片
window.addEventListener("beforeunload",e=>{
  const productOpen=document.getElementById("productModal").classList.contains("open");
  if(productOpen&&productFormDirty()||Object.keys(settingForms).some(settingFormDirty)||document.querySelector(".modal[inert]")||uniformBusy||bulkBusy){e.preventDefault();e.returnValue=""}
});
window.duplicateProductRow=function(id){openProductModal(id,{copy:true})};

/* ── 商品照片（5 格）─────────────────────────────────────────── */
/* 讀這件商品的完整照片清單。讀好之前照片格先不能動；這時按儲存會等它讀完。
   讀不到的話照片那一塊會說明、可以再讀一次，存檔時照片完全不動——當成「沒有照片」去存，會把原本的照片清掉。 */
function loadProductPhotos(product){
  const count=product?Math.min(MAX_PHOTOS,product.photoCount??(product.photos||[]).filter(Boolean).length):0;
  const load=photoLoad={product,count,state:count?"loading":"ready"};
  setWorkingPhotos([],[]);
  if(count)load.done=currentGallery(product).then(({photos,originals})=>{
    if(load!==photoLoad)return; // 已經關掉、換別件商品了
    load.state="ready";
    setWorkingPhotos(photos,originals);
  }).catch(e=>{
    console.warn("照片清單讀取失敗",e);
    load.state="failed";
    if(load===photoLoad)renderPhotoSlots();
  });
}
window.reloadProductPhotos=()=>loadProductPhotos(photoLoad.product);
const fiveSlots=list=>Array.from({length:MAX_PHOTOS},(_,i)=>list[i]||"");
function setWorkingPhotos(photos,originals){
  workingPhotos=fiveSlots(photos);
  workingPhotosOriginal=fiveSlots(originals);
  photoBaseline=JSON.stringify(workingPhotos);
  renderPhotoSlots();
}
/* 正在背景上傳的照片：slot 是它現在在第幾格，前面的照片刪掉、拖曳對調時會跟著搬，傳完才放得進對的那一格。
   視窗關掉、換別件商品、同一格又選了別張，就從 photoJobs 拿掉（live() 變成 false），晚到的結果不會放進來。 */
function startPhotoJob(slot){
  photoJobs=photoJobs.filter(j=>j.slot!==slot);
  const job={slot,live:()=>photoJobs.includes(job)};
  photoJobs.push(job);
  renderPhotoSlots();
  return job;
}
function endPhotoJob(job){
  if(!job.live())return;
  photoJobs=photoJobs.filter(j=>j!==job);
  renderPhotoSlots();
}
// 照片換格子：map(原本第幾格) → 新的第幾格，沒有就是不要了。正在上傳的照片、顏色指定的照片一起跟著換
function moveSlots(map){
  const photos=[],originals=[];
  workingPhotos.forEach((photo,k)=>{const to=map(k);if(to!=null){photos[to]=photo;originals[to]=workingPhotosOriginal[k]}});
  workingPhotos=fiveSlots(photos);
  workingPhotosOriginal=fiveSlots(originals);
  photoJobs=photoJobs.filter(j=>{j.slot=map(j.slot);return j.slot!=null});
  workingOptions.forEach(o=>{if(o.photo!=null)o.photo=map(o.photo)??null});
  renderPhotoSlots();
}
function removePhoto(slot){
  // 後面的照片往前補；還在上傳的格子就算是空的也留著位置
  const keep=[...workingPhotos.keys()].filter(k=>k!==slot&&(workingPhotos[k]||photoJobs.some(j=>j.slot===k)));
  moveSlots(k=>keep.includes(k)?keep.indexOf(k):null);
}
makeSortable(document.getElementById("photoSlots"),{
  row:".photo-slot.has-img",
  grip:".slot-drag-handle",
  mouseAnywhere:true,
  swap:true,
  onDrop:(a,b)=>{
    const from=Number(a.dataset.idx),to=Number(b.dataset.idx);
    moveSlots(k=>k===from?to:k===to?from:k); // 兩張對調
    toast("照片順序已更新，按「儲存商品」才會存起來");
  }
});
function renderPhotoSlots(){
  const container=document.getElementById("photoSlots");
  if(photoLoad.state==="ready"){
    container.innerHTML=workingPhotos.map((src,i)=>{
      const uploading=photoJobs.some(j=>j.slot===i),n=i+1;
      return `<div class="photo-slot${src?" has-img":""}${uploading?" is-uploading":""}" data-idx="${i}">
        ${src?`<img class="slot-img" src="${escapeHTML(photoUrlAt(src,700))}" alt="">`:""}
        <span class="slot-num">${n}</span>
        <input type="file" class="slot-file-input" accept="image/*" aria-label="${src?`換掉第 ${n} 張照片`:"新增照片"}">
        <div class="slot-overlay">${src?"更換":"新增"}</div>
        ${src?`<button type="button" class="slot-del" title="拿掉這張照片" aria-label="拿掉第 ${n} 張照片">×</button>
        <button type="button" class="slot-crop" title="調整照片位置與縮放" aria-label="調整第 ${n} 張照片的位置與縮放">✂</button>
        <div class="slot-drag-handle" title="拖曳換順序">⠿ 拖曳排序</div>`:""}
        ${uploading?'<div class="slot-uploading-badge">上傳中…</div>':""}
      </div>`;
    }).join("");
    container.querySelectorAll(".photo-slot").forEach((el,i)=>{
      el.querySelector(".slot-file-input").addEventListener("change",event=>handleSlotFile(i,event));
      el.querySelector(".slot-del")?.addEventListener("click",()=>removePhoto(i));
      el.querySelector(".slot-crop")?.addEventListener("click",()=>openCropEditor(i));
    });
  }else if(photoLoad.state==="loading"){
    const cover=photoLoad.product.photos?.find(Boolean);
    container.innerHTML=Array.from({length:photoLoad.count},(_,i)=>`<div class="photo-slot is-loading">${cover&&!i
      ?`<img class="slot-img" src="${escapeHTML(photoUrlAt(cover,700))}" alt="">`:""}<div class="slot-overlay">讀取中…</div></div>`).join("");
  }else{
    container.innerHTML=`<div class="photo-load-note">這件商品的 ${photoLoad.count} 張照片沒有讀到，可能是網路不穩。${editingProductId?"其他欄位照樣可以改、可以存，照片不會動到。":"讀到照片之後才能儲存。"}
      <button type="button" class="btn-secondary" onclick="reloadProductPhotos()">再讀一次照片</button></div>`;
  }
  renderOptionEditor(); // 照片張數變了，顏色／款式的「換成照片 N」選單跟著更新
}
async function handleSlotFile(slot,event){
  const file=event.target.files[0];
  if(!file)return;
  event.target.value=""; // 清空，方便下次選同一個檔案也會觸發 change
  const job=startPhotoJob(slot);
  try{
    const url=await uploadToCloudinary(file);
    if(!job.live())return;
    // 原圖跟顯示用的圖先設成同一個網址（都是剛上傳的原始畫質），
    // 之後如果用裁切編輯器調整過，只有顯示用那份會換成裁切後的新網址，
    // 原圖這份維持不動，才能隨時回去重新調整。
    workingPhotos[job.slot]=workingPhotosOriginal[job.slot]=url;
    // 去背照自動置中、統一大小（原圖那份不動，之後還能回去重新裁切）
    const uniform=await autoUniformUrl(url);
    if(job.live())workingPhotos[job.slot]=uniform;
  }catch(e){
    console.warn("Cloudinary 上傳失敗，改用本機暫存",e);
    if(!job.live())return;
    try{
      const dataUrl=await fileToDataUrl(file),photo=await resizeImageToUniform(dataUrl);
      if(!job.live())return;
      workingPhotosOriginal[job.slot]=dataUrl;
      workingPhotos[job.slot]=photo;
      toast("圖床上傳失敗，已改用本機暫存，建議稍後重新上傳這張照片",4000);
    }catch(e2){
      if(job.live())toast("這張照片讀不到，請換一張試試");
    }
  }finally{endPhotoJob(job)}
}

/* ── 商品標籤（可在後台新增／改名／刪除，順序＝優先順序，存進 Firestore 的 tagDefs）── */
function renderBadgeCheckboxes(selected){
  const wrap=document.getElementById("pBadges");
  if(!tagDefs.length){
    wrap.innerHTML=`<span style="font-size:13px;color:var(--soft)">還沒有標籤，到最上面的「網站設定 → 標籤管理」新增</span>`;
    return;
  }
  wrap.innerHTML=tagDefs.map(def=>`
    <label class="tag-checkbox-item">
      <input type="checkbox" value="${escapeHTML(def.key)}" ${selected.includes(def.key)?"checked":""}>
      <span class="swatch" style="background:${escapeHTML(def.color)}"></span>
      ${escapeHTML(def.label)}
    </label>
  `).join("");
}
function getCheckedBadges(){
  return [...document.querySelectorAll('#pBadges input[type="checkbox"]:checked')].map(el=>el.value);
}

/* ── 標籤管理（新增／改名／刪除／排序，跟分類管理是同一套邏輯）───── */
const TAG_SWATCH_PALETTE=["#b84236","#8c491a","#905229","#5b6746","#4d5d6b","#201e1d","#696255","#645c50","#6b4c7a","#3d6b70"];
function nextTagColor(){
  const used=new Set(tagDefs.map(d=>d.color));
  return TAG_SWATCH_PALETTE.find(c=>!used.has(c))||TAG_SWATCH_PALETTE[tagDefs.length%TAG_SWATCH_PALETTE.length];
}
window.openTagManage=function(){
  renderTagMgrList();
  openSettingForm("tagMgrModal",()=>JSON.stringify(tagDefs),saved=>{tagDefs=saved});
};
window.closeTagManage=async function(){
  if(await finishManager("tagMgrModal",'#tagMgrList input[type="text"]',"標籤名稱不能空白，填好再按「完成」","標籤已儲存 ☁️"))updateBulkControls();
};
function renderTagMgrList(){
  const wrap=document.getElementById("tagMgrList");
  if(!tagDefs.length){
    wrap.innerHTML=`<div style="padding:16px 0;color:var(--soft);font-size:13px">目前沒有任何標籤，點下方新增。</div>`;
    return;
  }
  wrap.innerHTML="";
  tagDefs.forEach((def)=>{
    const row=document.createElement("div");
    row.className="tagmgr-row";
    row.dataset.key=def.key;
    row.innerHTML=`
      <span class="drag-handle" title="拖曳調整順序">⠿</span>
      <input type="color" value="${escapeHTML(def.color)}" title="標籤顏色">
      <input type="text" value="${escapeHTML(def.label)}" placeholder="標籤名稱">
      <button class="catmgr-icon-btn danger" title="刪除標籤">🗑</button>
    `;
    const [,colorInput,nameInput,delBtn]=row.children;
    colorInput.addEventListener("input",()=>{def.color=colorInput.value});
    nameInput.addEventListener("input",()=>{def.label=nameInput.value.trim()});
    delBtn.onclick=()=>deleteTagRequest(def.key);
    wrap.appendChild(row);
  });
}
makeSortable(document.getElementById("tagMgrList"),{row:".tagmgr-row",onDrop:(a,b)=>{
  const at=el=>tagDefs.findIndex(d=>d.key===el.dataset.key);
  if(moveItem(tagDefs,at(a),at(b)))renderTagMgrList();
}});
window.addTagInline=function(){
  const name=(prompt("請輸入新標籤名稱：")||"").trim();
  if(!name)return;
  const key="tag-"+uid();
  tagDefs.push({key,label:name,color:nextTagColor()});
  renderTagMgrList();
  toast("標籤已新增");
};
async function deleteTagRequest(key){
  const def=tagDefs.find(d=>d.key===key);
  if(!def)return;
  const affected=products.filter(p=>(p.badges||[]).includes(key));
  const msg=affected.length
    ?`確定要刪除標籤「${def.label}」嗎？目前有 ${affected.length} 件商品掛著這個標籤，刪除後會一併從這些商品身上移除。`
    :`確定要刪除標籤「${def.label}」嗎？`;
  if(!confirm(msg))return;
  // 先從商品身上拿掉，成功了才刪標籤：沒存成功的話標籤還在，可以再刪一次
  if(affected.length&&!await savingIn("tagMgrModal",()=>saveProductFields(affected,p=>{p.badges=(p.badges||[]).filter(b=>b!==key)},"標籤沒有刪除"),"處理中…"))return;
  tagDefs=tagDefs.filter(d=>d.key!==key);
  renderTagMgrList();
  toast("標籤已刪除");
}

// copy：複製這件商品——帶入它的全部內容（含照片）開成「新增商品」，按儲存才會建立新商品。
// keepScroll：「儲存並編輯下一件」時停在原本捲到的地方（例如一件一件補說明）
window.openProductModal=function(id,{copy=false,keepScroll=false}={}){
  const product=id?products.find(p=>p.id===id):null;
  if(id&&!product)return;
  // 批次處理中的照片隨時會換掉：這時打開編輯，存檔會把舊照片蓋回去
  if(uniformBusy||bulkBusy){toast("正在批次處理照片，請等它做完再編輯商品",3500);return}
  const p=product||{},dims=p.dimensions||{};
  const el=key=>document.getElementById(key),set=(key,value)=>{el(key).value=value??""};
  editingProductId=product&&!copy?id:null;
  newProductId=uid();
  el("productModalTitle").textContent=copy?`新增商品（複製自「${p.name||""}」）`:product?"編輯商品":"新增商品";
  el("productViewLink").hidden=!(editingProductId&&isLive(p));
  el("productViewLink").href=`index.html#product-${encodeURIComponent(id||"")}`;
  el("pSeoId").textContent=editingProductId||"商品編號";
  updateSaveNextBtn();
  closeAiHelper(); // 上一件商品的提示詞不要留著
  renderCatSelect();
  setCatSelect(...(product?[p.mainCat,p.subCat]:[catFilterMain,catFilterSub])); // 新商品先帶左邊正選著的分類
  set("pName",copy?`${p.name||""}（複製）`:p.name);
  setPriceField("pPrice",p.price);
  setPriceField("pSalePrice",p.salePrice);
  set("pSaleEnd",p.saleEnd);
  set("pLeadTime",p.leadTime);
  set("pSeoDesc",copy?"":p.seoDesc); // 複製出來的新商品不帶搜尋說明：兩頁一模一樣的說明，Google 容易當成重複內容
  set("pWidth",dims.width);set("pDepth",dims.depth);set("pHeight",dims.height);
  renderBadgeCheckboxes(p.badges||[]);
  workingVariants=(Array.isArray(p.variants)?p.variants:[]).map(v=>({name:v.name||"",width:String(v.width??""),depth:String(v.depth??""),height:String(v.height??""),price:String(v.price??"")}));
  workingOptions=(p.options||[]).map(o=>({name:o.name||"",color:o.color||OPTION_COLOR,photo:Number.isInteger(o.photo)?o.photo:null}));
  // 「進階設定」平常收起來；這件商品有填交期、款式或搜尋說明就打開，免得看不到已經填的內容
  el("advFields").open=!!(p.leadTime||workingOptions.length||(!copy&&p.seoDesc));
  workingSpecs=(p.specs||[]).map(spec=>"part" in spec?{...spec}:{part:spec.label||"",w:spec.value||"",d:"",h:""});
  // 尺寸文字現在一律照寬深高產生；很早以前只有一段尺寸文字的商品，把那段字放進規格列，看得到也改得到，存檔時才不會不見
  if(!workingSpecs.length&&![dims.width,dims.depth,dims.height].some(v=>String(v??"").trim())&&isSizeValue(p.size)){
    workingSpecs=[{part:"尺寸備註",w:String(p.size).trim(),d:"",h:""}];
  }
  workingDimFigure=p.dimFigure||"";
  figurePickerOpen=false;
  rteInit("pDesc");
  // 商品說明是直接從資料庫讀出來的 HTML，理論上只有存檔時經過這個編輯器
  // 自己的過濾，但資料庫本身不會強制套用這層過濾——用同一個 sanitizeRichText
  // 保險起見再過濾一次，才不會有已經寫進資料庫的內容一打開編輯就直接執行。
  el("pDesc").innerHTML=sanitizeRichText(p.desc||"");
  renderSpecEditor();
  renderVariantEditor();
  renderFigurePicker();
  renderSeoPreview();
  loadProductPhotos(product); // 文字欄位馬上可以改，照片清單慢慢讀
  openModal("productModal");
  if(!keepScroll)document.querySelector("#productModal .modal-scroll").scrollTop=0;
  productFormBaseline=productFormState();
};

/* ── Google 搜尋預覽：標題、說明跟自動產生商品頁時用的是同一份規則（shop-render.js）── */
const SEO_SUGGEST_MAX=80; // 電腦版 Google 搜尋結果大約顯示 80 個中文字，後面會被截掉
function renderSeoPreview(){
  const val=id=>document.getElementById(id).value;
  const product={
    name:val("pName").trim(),mainCat:val("pMainCat"),subCat:val("pSubCat")||null,
    dimensions:{width:val("pWidth").trim(),depth:val("pDepth").trim(),height:val("pHeight").trim()},
    desc:document.getElementById("pDesc").innerHTML,seoDesc:val("pSeoDesc")
  };
  const desc=productSearchDesc(product,catalog);
  const chars=[...desc];
  document.getElementById("pSeoTitle").textContent=productPageTitle(product,catalog);
  document.getElementById("pSeoPreview").textContent=chars.length>SEO_SUGGEST_MAX?chars.slice(0,SEO_SUGGEST_MAX).join("")+" …":desc;
  const count=document.getElementById("pSeoCount");
  const custom=[...val("pSeoDesc").trim()].length;
  count.textContent=custom?`${custom} 字（建議 50–${SEO_SUGGEST_MAX} 字）`:"目前是自動產生的";
  count.className=custom>SEO_SUGGEST_MAX?"over":"";
}
["pName","pMainCat","pSubCat","pWidth","pDepth","pHeight","pSeoDesc"].forEach(id=>{
  const el=document.getElementById(id);
  el.addEventListener("input",renderSeoPreview);
  el.addEventListener("change",renderSeoPreview);
});
document.getElementById("pDesc").addEventListener("input",renderSeoPreview);

// 存檔、匯入比對用的尺寸文字：寫法跟前台同一份（shop-render.js 的 getSizeSummary）；
// 寬深高都沒填時用原本的文字（可以是空的，前台才會顯示「尺寸洽詢」）
function sizeTextOf(dimensions,size=""){
  const d=dimensions||{};
  return [d.width,d.depth,d.height].some(v=>String(v??"").trim())?getSizeSummary({dimensions:d}):String(size||"");
}

// 「儲存並編輯下一件」：照目前表格的篩選、排序，存好這件就打開下一件（補說明、補照片時不用每次關掉再找）
function nextEditableId(){
  if(!editingProductId)return null;
  const list=getCurrentFilteredList(),i=list.findIndex(p=>p.id===editingProductId);
  return i>=0&&i+1<list.length?list[i+1].id:null;
}
function updateSaveNextBtn(){document.getElementById("productSaveNextBtn").hidden=!nextEditableId()}
window.saveProduct=async function({next=false}={}){
  const field=id=>document.getElementById(id),prev=products.find(p=>p.id===editingProductId);
  // 還不能存：說哪裡要補，游標放到那一格
  const stop=(message,input)=>{toast(message,4500);input?.focus()};
  if(photoJobs.length)return stop("還有照片正在上傳中，請稍候幾秒再儲存");
  if(!field("pName").value.trim())return stop("請填寫商品名稱",field("pName"));
  if(!field("pMainCat").value&&(!prev||isLive(prev)))return stop("請選擇主分類，客人點分類才找得到這件商品",field("pMainCat"));
  // 有填內容卻沒有名稱的規格、顏色：以前會直接不見，現在先停下來說
  const typed=v=>!!String(v||"").trim();
  const v=workingVariants.findIndex(v=>!typed(v.name)&&[v.width,v.depth,v.height,v.price].some(typed));
  if(v>=0)return stop(`第 ${v+1} 個規格還沒有名稱（例如「寬 60 cm」）；不需要的話按右邊的 × 刪掉`,document.querySelectorAll('#variantEditor [data-k="name"]')[v]);
  const o=workingOptions.findIndex(o=>!typed(o.name)&&(o.photo!=null||o.color!==OPTION_COLOR));
  if(o>=0){
    field("advFields").open=true;
    return stop(`第 ${o+1} 個顏色還沒有名稱；不需要的話按右邊的 × 刪掉`,document.querySelectorAll('#optionEditor input[type="text"]')[o]);
  }
  const nextId=next?nextEditableId():null; // 要在存之前找：補好資料之後，這件可能就不在篩選結果裡了
  const saved=await savingIn("productModal",()=>saveProductForm(prev));
  if(!saved)return;
  closeProductWindow();
  const nextProduct=products.find(p=>p.id===nextId);
  if(nextProduct)openProductModal(nextId,{keepScroll:true});
  toast((nextProduct?`已存好，接著編輯「${nextProduct.name||""}」☁️`:prev?"商品已更新 ☁️":"商品已新增 ☁️")+(saved.photosKept?"（照片沒讀到，維持原本的）":""),saved.photosKept?5000:2600);
};
// 把表單的內容存成商品（prev＝原本的，新增時沒有）。沒存成功回傳 null：編輯視窗留著，改好的內容還在，可以再按一次
async function saveProductForm(prev){
  const val=id=>document.getElementById(id).value.trim(),clean=v=>String(v||"").trim();
  try{
    if(photoLoad.state==="loading")await photoLoad.done; // 照片清單還在讀：等讀到，才知道完整的照片有哪幾張
    const photosReady=photoLoad.state==="ready";
    if(!photosReady&&!prev){toast("要複製的照片還沒讀到，請按「再讀一次照片」，讀到之後再儲存",5000);return null}
    syncDimsFromVariants(); // 有規格時，寬深高＝最小的規格
    const dimensions={width:val("pWidth"),depth:val("pDepth"),height:val("pHeight")};
    const desc=document.getElementById("pDesc").innerHTML.trim();
    const product={
      ...(prev||{id:newProductId,status:"active",sortOrder:nextSortOrder()}),
      mainCat:val("pMainCat"),
      subCat:val("pSubCat")||null,
      name:val("pName"),
      price:priceForSave(val("pPrice")),
      salePrice:priceForSave(val("pSalePrice")),
      saleEnd:val("pSaleEnd"),
      leadTime:val("pLeadTime"),
      badges:getCheckedBadges(),
      dimensions,
      size:sizeTextOf(dimensions), // 尺寸文字跟著寬深高走（前台卡片、收藏清單、LINE 訊息用）；寬深高清空就跟著清空，不會留下舊尺寸
      specs:workingSpecs.map(s=>({part:clean(s.part),w:clean(s.w),d:clean(s.d),h:clean(s.h)})).filter(s=>s.part||s.w||s.d||s.h),
      dimFigure:validDimFigure(workingDimFigure),
      variants:variantNamed().map(v=>({name:clean(v.name),width:clean(v.width),depth:clean(v.depth),height:clean(v.height),price:priceForSave(v.price)})),
      options:workingOptions.filter(o=>o.name.trim()).map(o=>({
        name:o.name.trim(),
        color:/^#[0-9a-f]{6}$/i.test(o.color)?o.color:OPTION_COLOR,
        photo:!photosReady?o.photo
          :Number.isInteger(o.photo)&&workingPhotos[o.photo]?workingPhotos.slice(0,o.photo).filter(Boolean).length:null // 照片格位置 → 存起來的第幾張（照片中間有空格時兩者不一樣）
      })),
      desc:richTextIsEmpty(desc)?"":sanitizeRichText(desc),
      seoDesc:val("pSeoDesc").replace(/\s+/g," ")
    };
    let gallery=null; // 照片清單讀不到：照片相關的都不動，只存其他欄位
    if(photosReady){
      await retryLocalPhotos();
      // 這裡故意不用 normalizePhotoUrl：那個函式會幫 Cloudinary 網址加上 f_auto,q_auto 之類的
      // 顯示用轉換參數，只適合在「畫面上要顯示」的當下呼叫，不能存進資料庫——不然之後想依照顯示位置
      // 動態加不同尺寸（例如列表縮圖用 w_500）就會疊出一長串重複的轉換參數。
      // Google Drive 連結例外：分享連結本身不是圖片網址，一定要轉成真正的縮圖網址才能當 <img src> 使用。
      const slots=[...workingPhotos.keys()].filter(i=>workingPhotos[i]); // 有照片的格子；原圖要用同一套規則挑，位置才對得上
      const photos=slots.map(i=>/drive\.google\.com/i.test(workingPhotos[i])?convertGdriveUrl(workingPhotos[i]):workingPhotos[i]);
      gallery={photos,originals:slots.map(i=>workingPhotosOriginal[i]||"")};
      // 商品文件只存封面照的縮圖版本＋photoCount，原始畫質照片寫進 gallery 子文件
      product.photos=photos.length?[await thumbFor(photos[0])]:[];
      product.photoCount=photos.length;
    }
    await writeProducts([product],{check:!!prev,gallery});
    if(prev)replaceData(prev,product);else products.push(product);
    refreshList();
    return{photosKept:!photosReady};
  }catch(e){
    console.warn("商品沒有存成功",e);
    if(e?.cancelled)toast(e.message+"（編輯視窗還開著，改好的內容還在）",7000);
    else if(/exceeds the maximum allowed size/i.test(e?.message||""))toast("儲存失敗：這個商品的照片加起來太大了，請減少照片張數，或用「調整照片位置與縮放」裁切掉不必要的部分後再試一次",6000);
    else toast(`儲存失敗：${plainError(e)}（編輯視窗還開著，可以再按一次「儲存商品」）`,6000);
    return null;
  }
}
// 之前圖床上傳失敗、暫存成 base64 的照片，存檔時再試一次搬到圖床；還是失敗就照舊先存在資料庫
async function retryLocalPhotos(){
  const upload=async src=>uploadToCloudinary(await(await fetch(src)).blob());
  for(let i=0;i<workingPhotos.length;i++){
    const photo=workingPhotos[i],original=workingPhotosOriginal[i];
    if(!isLocalPhoto(photo)&&!isLocalPhoto(original))continue;
    try{
      const url=isLocalPhoto(photo)?await upload(photo):photo;
      workingPhotos[i]=url;
      if(isLocalPhoto(original))workingPhotosOriginal[i]=original===photo?url:await upload(original);
    }catch(e){
      console.warn("暫存照片補傳圖床失敗，先照舊存在資料庫",e);
    }
  }
}

window.archiveProductRow=async function(id){
  const p=products.find(p=>p.id===id);
  if(p&&await saveProductsChange([p],p=>{p.status="archived"}))toast("已封存");
};
window.restoreProductRow=async function(id){
  const p=products.find(p=>p.id===id);
  // 還原上架時排到最後面，避免沿用封存前的舊排序數值跟現在其他商品「撞號」，
  // 導致還原後的商品出現在畫面上很奇怪的位置。
  if(p&&await saveProductsChange([p],p=>{p.status="active";p.sortOrder=nextSortOrder()}))toast("已還原上架"+noCatNote([p]),3200);
};
window.trashProductRow=async function(id){
  const p=products.find(p=>p.id===id);
  if(!p)return;
  if(!confirm(`把「${p.name}」丟進垃圾桶嗎？${TRASH_DAYS} 天內都可以在「垃圾桶」救回來。`))return;
  if(await saveProductsChange([p],moveToTrash))toast(`已丟進垃圾桶，${TRASH_DAYS} 天內可以救回`);
};
window.untrashProductRow=async function(id){
  const p=products.find(p=>p.id===id);
  if(p&&await saveProductsChange([p],takeOutOfTrash))toast(p.status==="active"?"已救回並上架"+noCatNote([p]):"已救回（封存中）",3200);
};
// 只有垃圾桶裡的商品可以永久刪除
window.deleteProductRow=async function(id){
  const p=products.find(p=>p.id===id);
  if(!p)return;
  if(!confirm(`永久刪除後就救不回來了，確定要刪除「${p.name}」嗎？`))return;
  try{
    await deleteDoc(doc(productsCol(),id));
  }catch(e){
    toast("刪除失敗："+plainError(e),4000);
    return;
  }
  try{await deleteDoc(galleryDocRef(id))}catch(e){}
  products=products.filter(p=>p.id!==id);
  toast("已永久刪除");
  refreshList();
};

// 說明太短或重複：看得到的字不到 40 個，或開頭跟別件上架商品一模一樣（多半是以前用公式產生的），要用 AI 提示詞補寫
const DESC_SHORT=40;
let descDupKeys=new Set();
const descPlain=p=>String(p.desc||"").replace(/<[^>]*>/g,"").replace(/&nbsp;/g," ").replace(/\s+/g,"");
function refreshDescDup(){
  const seen=new Map();
  products.filter(isLive).forEach(p=>{const k=descPlain(p).slice(0,25);if(k.length>=10)seen.set(k,(seen.get(k)||0)+1)});
  descDupKeys=new Set([...seen].filter(([,n])=>n>1).map(([k])=>k));
}
function descIssue(p){
  const t=descPlain(p);
  if(!t)return "";            // 空白的算「缺說明」
  if(descDupKeys.has(t.slice(0,25)))return "dup";
  return t.length<DESC_SHORT?"short":"";
}
function missingFlags(p){
  const photoN=p.photoCount??(p.photos||[]).filter(Boolean).length;
  return {
    noCat: !getMainCat(p.mainCat), // 分類已經被刪掉的也算
    noSize: !hasSize(p),
    noDesc: richTextIsEmpty(p.desc),
    noPhoto: !(p.photos||[]).filter(Boolean).length,
    // 下面兩個不算「缺」（名稱下面不提示），只給上面的篩選籤用：建議每件補到 3 張照片、標參考價（寫「洽詢」也算有標）
    onePhoto: photoN===1,
    noPrice: !String(p.price||"").trim()&&!String(p.salePrice||"").trim(),
    descFix: !!descIssue(p)
  };
}

/* ── 詢價熱度：統計客人存下的收藏清單（前台收藏清單的送出按鈕、「複製清單連結」都會存一份，
   存在 sitedata/{SITE_DOC}/wishlists，每份是 {ids, createdAt}）──────────────── */
let heatLists=null;
let heatRange="30";
let heatShowAll=false;
const HEAT_TOP=15;
window.openHeatReport=async function(){
  heatLists=null;
  heatShowAll=false;
  renderHeatRange();
  document.getElementById("heatNote").textContent=`統計的是客人在收藏清單按「${textOf(pageText,"favSend")}」或「${textOf(pageText,"favCopy")}」時存下來的清單；同一位客人按兩次會算兩次。直接打電話、傳訊息來問的不會記錄，所以實際問過的人只會比這裡多。`;
  document.getElementById("heatBody").innerHTML='<p class="heat-empty">讀取中…</p>';
  openModal("heatModal");
  try{
    heatLists=(await readAll(collection(db,"sitedata",SITE_DOC,"wishlists"))).map(d=>d.data()).filter(d=>Array.isArray(d.ids));
  }catch(e){
    const denied=/permission/i.test(`${e.code||""} ${e.message||""}`);
    document.getElementById("heatBody").innerHTML=`<p class="heat-empty">${denied
      ?`讀不到收藏清單：資料庫的權限設定沒有開放後台讀取「wishlists」。<br>（${escapeHTML(e.message||String(e))}）`
      :`讀取收藏清單失敗：${escapeHTML(plainError(e))}`}</p>`;
    return;
  }
  renderHeatReport();
};
function renderHeatRange(){
  document.querySelectorAll("#heatModal .heat-range button").forEach(b=>{
    const on=b.dataset.range===heatRange;
    b.classList.toggle("active",on);
    b.setAttribute("aria-pressed",String(on));
  });
}
document.querySelectorAll("#heatModal .heat-range button").forEach(b=>b.addEventListener("click",()=>{
  heatRange=b.dataset.range;
  heatShowAll=false;
  renderHeatRange();
  if(heatLists)renderHeatReport();
}));
// 統計：每件商品出現在幾份清單、最近一次是什麼時候，以及哪兩件常常一起出現
function heatStats(lists){
  const byId=new Map(products.map(p=>[p.id,p]));
  const items=new Map(),pairs=new Map();
  let missing=0;
  for(const list of lists){
    const ids=[...new Set(list.ids.filter(id=>typeof id==="string"))];
    const known=ids.filter(id=>byId.has(id)).sort();
    missing+=ids.length-known.length;
    for(const id of known){
      const it=items.get(id)||{product:byId.get(id),count:0,last:0};
      it.count++;
      it.last=Math.max(it.last,list.createdAt||0);
      items.set(id,it);
    }
    for(let i=0;i<known.length;i++)for(let j=i+1;j<known.length;j++){
      const key=known[i]+"|"+known[j];
      pairs.set(key,(pairs.get(key)||0)+1);
    }
  }
  const ranked=[...items.values()].sort((a,b)=>b.count-a.count||b.last-a.last||(a.product.name||"").localeCompare(b.product.name||"","zh-Hant"));
  const topPairs=[...pairs.entries()].filter(([,n])=>n>=2).sort((a,b)=>b[1]-a[1]).slice(0,8)
    .map(([key,n])=>({a:byId.get(key.split("|")[0]),b:byId.get(key.split("|")[1]),count:n}));
  return{ranked,topPairs,missing};
}
const heatStatusNote=p=>isLive(p)?"":`<small>${p.status==="trashed"?"在垃圾桶":"已封存"}</small>`;
const shortDate=ms=>{const d=new Date(ms);return `${d.getMonth()+1}/${d.getDate()}`};
function renderHeatReport(){
  const body=document.getElementById("heatBody");
  const since=Date.now()-Number(heatRange)*864e5;
  const lists=heatRange==="all"?heatLists:heatLists.filter(l=>typeof l.createdAt==="number"&&l.createdAt>=since);
  const rangeText=heatRange==="all"?"到目前為止":`近 ${heatRange} 天`;
  if(!lists.length){
    body.innerHTML=`<p class="heat-empty">${rangeText}還沒有客人存收藏清單。客人把商品加進收藏、按「${escapeHTML(textOf(pageText,"favSend"))}」之後，這裡就會開始有資料。</p>`;
    return;
  }
  const {ranked,topPairs,missing}=heatStats(lists);
  const itemTotal=lists.reduce((sum,l)=>sum+new Set(l.ids).size,0);
  const max=ranked[0]?.count||1;
  const shown=heatShowAll?ranked:ranked.slice(0,HEAT_TOP);
  body.innerHTML=`
    <div class="heat-kpis">
      <div class="heat-kpi"><div class="heat-kpi-v">${lists.length}</div><div class="heat-kpi-l">份收藏清單</div></div>
      <div class="heat-kpi"><div class="heat-kpi-v">${ranked.length}</div><div class="heat-kpi-l">件商品被問過</div></div>
      <div class="heat-kpi"><div class="heat-kpi-v">${(itemTotal/lists.length).toFixed(1)}</div><div class="heat-kpi-l">平均每份幾件</div></div>
    </div>
    <div class="heat-h">最常被詢問的商品</div>
    ${ranked.length?`<ol class="heat-bars">${shown.map((it,i)=>`
      <li><button type="button" class="heat-row" data-id="${escapeHTML(it.product.id)}" data-i="${i}">
        <span class="heat-rank">${i+1}</span>
        <span class="heat-name">${escapeHTML(it.product.name||"（未命名）")}${heatStatusNote(it.product)}</span>
        <span class="heat-track"><span class="heat-bar" style="width:calc((100% - 34px) * ${(it.count/max).toFixed(4)})"></span><span class="heat-val">${it.count}</span></span>
      </button></li>`).join("")}</ol>
      ${ranked.length>HEAT_TOP?`<button type="button" class="heat-more" id="heatMoreBtn">${heatShowAll?"只看前 "+HEAT_TOP+" 名":`顯示全部 ${ranked.length} 件`}</button>`:'<div class="heat-gap"></div>'}`
      :'<p class="heat-empty">清單裡的商品都已經永久刪除了。</p>'}
    <div class="heat-h">常一起被詢問的組合</div>
    ${topPairs.length?`<ul class="heat-pairs">${topPairs.map(pr=>`
      <li><span>${escapeHTML(pr.a.name||"（未命名）")}<span class="heat-plus">＋</span>${escapeHTML(pr.b.name||"（未命名）")}</span><span class="heat-pair-n">${pr.count} 次</span></li>`).join("")}</ul>`
      :'<p class="heat-empty">還沒有兩件商品一起出現在 2 份以上的清單。</p>'}
    ${missing?`<p class="heat-foot">另有 ${missing} 次詢問的商品已經永久刪除，沒有列在上面。</p>`:""}`;
  document.getElementById("heatMoreBtn")?.addEventListener("click",()=>{heatShowAll=!heatShowAll;renderHeatReport()});
  const tip=document.getElementById("heatTip");
  const modal=tip.parentElement;
  const showTip=(row,x,y)=>{
    const it=shown[Number(row.dataset.i)];
    const pct=Math.round(it.count/lists.length*100);
    tip.replaceChildren();
    const strong=document.createElement("strong");
    strong.textContent=`${it.count} 份清單有這件`;
    const name=document.createElement("span");
    name.textContent=it.product.name||"（未命名）";
    const more=document.createElement("span");
    more.textContent=`佔${rangeText}清單的 ${pct}%${it.last?`・最近一次 ${shortDate(it.last)}`:""}・點一下打開商品`;
    tip.append(strong,name,more);
    tip.hidden=false;
    const box=modal.getBoundingClientRect();
    const left=Math.min(x-box.left+14,box.width-tip.offsetWidth-8);
    let top=y-box.top+16;
    if(top+tip.offsetHeight>box.height-8)top=y-box.top-tip.offsetHeight-12;
    tip.style.left=Math.max(8,left)+"px";
    tip.style.top=Math.max(8,top)+"px";
  };
  const hideTip=()=>{tip.hidden=true};
  body.querySelectorAll(".heat-row").forEach(row=>{
    row.addEventListener("pointermove",e=>showTip(row,e.clientX,e.clientY));
    row.addEventListener("pointerleave",hideTip);
    row.addEventListener("focus",()=>{const r=row.getBoundingClientRect();showTip(row,r.left+r.width*.55,r.bottom-6)});
    row.addEventListener("blur",hideTip);
    row.addEventListener("click",()=>{hideTip();closeModal("heatModal");openProductModal(row.dataset.id)});
  });
}

/* ── 完整備份與還原：網站設定＋所有商品（含封存、垃圾桶）＋每件商品的完整照片清單 ── */
const BACKUP_FORMAT="hsshop-backup";
let pendingRestore=null;
const backupFileName=(note="")=>`信通家俱行-完整備份${note?"-"+note:""}-${localDateStr()}.json`;
// 直接從資料庫讀最新的一份（不是用畫面上的資料），照片清單一次讀 8 件
async function buildFullBackup(onProgress){
  const siteSnap=await getDoc(doc(db,"sitedata",SITE_DOC));
  const list=(await readAll(productsCol())).map(d=>d.data());
  const galleries={};
  for(let i=0;i<list.length;i+=8){
    await Promise.all(list.slice(i,i+8).map(async p=>{
      const snap=await getDoc(galleryDocRef(p.id));
      if(!snap.exists())return;
      const g=snap.data();
      galleries[p.id]={photos:g.photos||[],photoOriginals:g.photoOriginals||[]};
    }));
    onProgress?.(Math.min(i+8,list.length),list.length);
  }
  return{format:BACKUP_FORMAT,version:1,createdAt:new Date().toISOString(),site:siteSnap.exists()?siteSnap.data():{},products:list,galleries};
}
const downloadBackup=(data,note)=>downloadBlob(new Blob([JSON.stringify(data)],{type:"application/json"}),backupFileName(note));
window.downloadFullBackup=async function(){
  toast("正在準備備份…",3000);
  try{
    const data=await buildFullBackup((done,total)=>toast(`正在備份… ${done}/${total}`,3000));
    downloadBackup(data);
    toast(`已下載完整備份（${data.products.length} 件商品）`,3500);
  }catch(e){
    toast("備份失敗："+plainError(e),5000);
  }
};
// 檢查是不是這個後台下載的備份檔，格式不對就整份不用
function parseBackup(text){
  let data;
  try{data=JSON.parse(text)}catch(e){throw new Error("讀不懂這個檔案，請選後台「下載完整備份」存下來的 .json 檔")}
  if(!data||data.format!==BACKUP_FORMAT)throw new Error("這不是後台「下載完整備份」存下來的檔案");
  if(data.version!==1)throw new Error("這個備份檔的版本這個後台看不懂");
  if(!data.site||typeof data.site!=="object"||Array.isArray(data.site))throw new Error("備份檔裡少了網站設定");
  if(!Array.isArray(data.products))throw new Error("備份檔裡少了商品資料");
  const ids=new Set();
  for(const p of data.products){
    if(!p||typeof p!=="object"||typeof p.id!=="string"||!p.id||p.id.includes("/"))throw new Error("備份檔裡有商品資料格式不對");
    if(ids.has(p.id))throw new Error(`備份檔裡有重複的商品（${p.id}）`);
    ids.add(p.id);
  }
  const galleries={};
  for(const [id,g] of Object.entries(data.galleries&&typeof data.galleries==="object"?data.galleries:{})){
    if(!ids.has(id))continue;
    if(!g||!Array.isArray(g.photos))throw new Error("備份檔裡有照片資料格式不對");
    galleries[id]={photos:g.photos,photoOriginals:Array.isArray(g.photoOriginals)?g.photoOriginals:[]};
  }
  data.galleries=galleries;
  return data;
}
window.handleBackupFile=async function(event){
  const file=event.target.files[0];
  event.target.value="";
  if(!file)return;
  try{
    pendingRestore=parseBackup(await file.text());
  }catch(e){
    toast(e.message,5000);
    return;
  }
  renderRestoreSummary(pendingRestore);
  openModal("restoreModal");
};
function renderRestoreSummary(data){
  const list=data.products;
  const count=st=>list.filter(p=>(p.status||"active")===st).length;
  const statusText=[["active","上架中"],["archived","封存"],["trashed","垃圾桶"]].map(([st,label])=>count(st)?`${label} ${count(st)}`:"").filter(Boolean).join("、");
  const backupIds=new Set(list.map(p=>p.id));
  const extra=products.filter(p=>!backupIds.has(p.id));
  const when=new Date(data.createdAt);
  const site=data.site;
  const siteParts=[
    Array.isArray(site.catalog)&&`分類 ${site.catalog.length} 個`,
    Array.isArray(site.tagDefs)&&`標籤 ${site.tagDefs.length} 個`,
    site.contact&&"聯繫資訊",site.pageText&&"網站文字",Array.isArray(site.buyInfo)&&"購買須知",site.layout&&"首頁版面"
  ].filter(Boolean);
  document.getElementById("restoreSummary").innerHTML=`
    <dl class="restore-facts">
      <dt>備份時間</dt><dd>${isNaN(when)?"（不明）":escapeHTML(when.toLocaleString("zh-TW",{dateStyle:"medium",timeStyle:"short"}))}</dd>
      <dt>商品</dt><dd>${list.length} 件${statusText?`（${statusText}）`:""}</dd>
      <dt>網站設定</dt><dd>${escapeHTML(siteParts.join("、")||"（空的）")}</dd>
    </dl>
    <div class="restore-h">按下「確認還原」會：</div>
    <ol class="restore-steps">
      <li>先自動下載一份<strong>現在</strong>的完整備份，還原錯了可以用它再還原回來</li>
      <li>網站設定（分類、標籤、聯繫資訊、網站文字、購買須知、首頁版面）整份換成備份裡的</li>
      <li>備份裡的 ${list.length} 件商品（含照片）改回備份當時的內容</li>
      <li>${extra.length
        ?`現在有、但備份裡沒有的 ${extra.length} 件商品<strong>不會被刪除</strong>，會照原樣留著：<div class="restore-extra">${extra.slice(0,12).map(p=>escapeHTML(p.name||"（未命名）")).join("、")}${extra.length>12?` …等 ${extra.length} 件`:""}</div>`
        :"現在的商品都在備份裡，不會多出或少掉商品"}</li>
    </ol>`;
}
window.confirmRestore=async function(){
  if(!pendingRestore)return;
  if(!await savingIn("restoreModal",()=>restoreBackup(pendingRestore),"還原中…"))return;
  pendingRestore=null;
  closeModal("restoreModal");
  await boot();
};
// 回傳 false＝還沒開始改就停下來了（視窗留著，可以再按一次）
async function restoreBackup(data){
  try{
    toast("先下載一份現在的備份…",4000);
    downloadBackup(await buildFullBackup(),"還原前");
  }catch(e){
    toast("沒辦法先備份現在的資料，所以還沒有還原："+plainError(e),5000);
    return false;
  }
  let step="網站設定";
  try{
    await setDoc(doc(db,"sitedata",SITE_DOC),data.site);
    step="商品";
    for(let i=0;i<data.products.length;i+=400){
      const batch=writeBatch(db);
      const stamp=Date.now();
      data.products.slice(i,i+400).forEach(p=>batch.set(doc(productsCol(),p.id),{...p,updatedAt:stamp}));
      await batch.commit();
    }
    step="照片";
    for(const [i,p] of data.products.entries()){
      const g=data.galleries[p.id];
      // 備份當時沒有照片清單的商品，現在的也拿掉，照片數才會跟商品資料對得上
      if(g)await setDoc(galleryDocRef(p.id),{photos:g.photos,photoOriginals:g.photoOriginals,batchBackup:null});
      else await deleteDoc(galleryDocRef(p.id));
      if(i%10===9)toast(`還原照片中… ${i+1}/${data.products.length}`,3000);
    }
    toast(`已還原網站設定和 ${data.products.length} 件商品 ☁️`,4000);
  }catch(e){
    toast(`還原到「${step}」時失敗：${plainError(e)}。可以用剛剛自動下載的「還原前」備份再還原一次，回到原本的樣子。`,8000);
  }
  return true;
}

async function boot(){
  document.getElementById("tbody").innerHTML='<tr><td colspan="10" class="loading">載入中…</td></tr>';
  // 資料讀好之前，上面的設定、工具、新增商品先不能按：這時存設定，會拿空的內容蓋掉網站原本的分類、文字
  const tools=document.querySelectorAll("header .needs-data");
  tools.forEach(el=>{el.inert=true});
  try{
    const metaSnap=await getDoc(doc(db,"sitedata",SITE_DOC));
    metaRaw=metaSnap.exists()?metaSnap.data():{};
    catalog=metaRaw.catalog||[];
    contact=metaRaw.contact||{};
    pageText=metaRaw.pageText||{};
    layout=metaRaw.layout||{};
    // 第一次沒有 tagDefs 時，用內建的 8 個當預設值（跟前台同一份），確保舊商品身上已經標記的標籤鍵值不會失效
    tagDefs=tagDefsOf(metaRaw.tagDefs).map(d=>({...d}));
    products=(await readAll(productsCol())).map(d=>d.data());
    const needsStatusBackfill=[];
    products.forEach((p,i)=>{
      if(typeof p.sortOrder!=="number")p.sortOrder=i;
      // 早期建立的商品文件可能沒有 status 欄位（undefined），Firestore 的批次寫入
      // 不接受 undefined 欄位值——排序/同步功能一次寫回多筆商品時會直接報錯，
      // 在這裡統一補成 "active"，從源頭避免這個問題再冒出來。
      if(typeof p.status!=="string"){
        p.status="active";
        needsStatusBackfill.push(p);
      }
    });
    // 光是補在記憶體裡不夠：前台 index.html 是用 status=="active" 的伺服器端查詢
    // 篩選商品，Firestore 的查詢對「完全沒有這個欄位」的文件一律不會比對到（不像
    // 這裡的 typeof 檢查，undefined 會被當成「不是 archived」）。如果只補在這裡、
    // 沒寫回 Firestore，這個商品在前台會一直維持「查不到、消失」的狀態，直到剛好
    // 又被其他操作（重新排序、改分類等）連帶存檔才會修好——保險起見，一發現缺欄位
    // 就直接補寫回去，不用等下一次剛好觸發別的存檔動作。
    if(needsStatusBackfill.length){
      try{
        const backfillBatch=writeBatch(db);
        // updatedAt 也要記：前台只拿「比網站上那份 site.json 新」的商品（見 site.js 的 loadFreshProducts）
        const stamp=Date.now();
        needsStatusBackfill.forEach(p=>backfillBatch.set(doc(productsCol(),p.id),{status:"active",updatedAt:stamp},{merge:true}));
        await backfillBatch.commit();
        needsStatusBackfill.forEach(p=>p.updatedAt=stamp);
      }catch(e){
        console.warn("補寫 status 欄位失敗，暫時只在畫面上生效",e);
      }
    }
  }catch(e){
    console.warn("讀取失敗",e);
    catalog=[];products=[];
    renderSidebar();
    document.getElementById("tbody").innerHTML=`<tr><td colspan="10" class="empty-state">讀取失敗：${escapeHTML(plainError(e))}<br><button type="button" class="btn-secondary" onclick="boot()">再試一次</button></td></tr>`;
    return;
  }
  await purgeExpiredTrash();
  tools.forEach(el=>{el.inert=false});
  if(window.innerWidth>760)catalog.forEach(c=>openMainCats.add(c.id));
  refreshList();
}
window.boot=boot;
async function purgeExpiredTrash(){
  const expired=products.filter(p=>p.status==="trashed"&&typeof p.trashedAt==="number"&&Date.now()-p.trashedAt>TRASH_DAYS*864e5);
  const purged=[];
  for(const p of expired){
    try{
      await deleteDoc(doc(productsCol(),p.id));
      try{await deleteDoc(galleryDocRef(p.id))}catch(e){}
      purged.push(p.id);
    }catch(e){
      console.warn("清除過期的垃圾桶商品失敗",p.id,e);
    }
  }
  if(!purged.length)return;
  products=products.filter(p=>!purged.includes(p.id));
  toast(`已自動清除 ${purged.length} 個在垃圾桶超過 ${TRASH_DAYS} 天的商品`,3500);
}

function renderSidebar(){
  const activeProducts=products.filter(isLive);
  const allRow=`
    <div class="cat-row ${catFilterMain===null?"active":""}" onclick="setCatFilter(null,null)">
      <span class="cat-toggle"></span>
      <span class="cat-label">全部分類</span>
      <span class="cat-count">${activeProducts.length}</span>
    </div>`;
  const nodes=catalog.map(c=>{
    const mainCount=activeProducts.filter(p=>p.mainCat===c.id).length;
    const isOpen=openMainCats.has(c.id);
    const subs=(c.subs||[]).map(s=>{
      const subCount=activeProducts.filter(p=>p.mainCat===c.id&&p.subCat===s.id).length;
      const active=catFilterMain===c.id&&catFilterSub===s.id;
      return `<div class="cat-sub-row ${active?"active":""}" onclick="setCatFilter('${c.id}','${s.id}')">
        <span>${escapeHTML(s.name)}</span>${subCount?`<span class="cat-count">${subCount}</span>`:""}
      </div>`;
    }).join("");
    return `
      <div class="cat-node">
        <div class="cat-row ${catFilterMain===c.id&&!catFilterSub?"active":""}">
          <button class="cat-toggle ${isOpen?"open":""}" onclick="event.stopPropagation();toggleCatNode('${c.id}')">▸</button>
          <span class="cat-label" onclick="setCatFilter('${c.id}',null)">${escapeHTML(c.name)}</span>
          <span class="cat-count">${mainCount}</span>
        </div>
        <div class="cat-subs ${isOpen?"open":""}">${subs}</div>
      </div>`;
  }).join("");
  document.getElementById("catTree").innerHTML=allRow+nodes;
}
window.toggleCatNode=function(id){
  if(openMainCats.has(id))openMainCats.delete(id);else openMainCats.add(id);
  renderSidebar();
};
window.setCatFilter=function(mainId,subId){
  catFilterMain=mainId;
  catFilterSub=subId;
  if(!mainId)setDragMode(false); // 拖曳排序只在選了分類的畫面下有意義，回到「全部分類」就順便關掉
  renderSidebar();
  renderTable();
};

window.setFilter=function(f){
  currentFilter=f;
  document.querySelectorAll(".filter-chip").forEach(b=>b.classList.toggle("active",b.dataset.filter===f));
  renderTable();
};

/* ── CSV 匯出／匯入（價格、尺寸、分類皆可批次編輯）────────────── */
// 左邊選的分類範圍內的商品（上面篩選籤的數字也是在這個範圍內統計）
function catFilteredProducts(){
  let list=products.slice();
  if(catFilterMain){
    list=list.filter(p=>p.mainCat===catFilterMain);
    if(catFilterSub)list=list.filter(p=>p.subCat===catFilterSub);
  }
  return list;
}
// 再套上篩選籤、搜尋、排序：表格跟匯出 CSV 用同一份
function filterAndSort(list){
  const q=document.getElementById("searchBox").value.trim();
  if(currentFilter==="archived"||currentFilter==="trashed"){
    list=list.filter(p=>p.status===currentFilter);
  }else{
    list=list.filter(isLive);
    if(currentFilter!=="all")list=list.filter(p=>missingFlags(p)[currentFilter]);
  }
  if(q)list=searchList(list,q);
  return list.sort((a,b)=>sortDir*sortCompare(a,b));
}
// 後台的搜尋（表格、本月選品）跟前台同一套：折疊／摺疊、籐／藤當成一樣，打「60cm」會找尺寸。貼上商品的網址或編號，就找那一件
function searchList(list,text){
  const id=text.match(/(?:\/p\/|#product-)([^\s/?#.&]+)/)?.[1]||text;
  const exact=list.filter(p=>p.id===id);
  if(exact.length)return exact;
  // 給它複製的：它會記住每件商品算過的內容，剛改過的商品才不會還照舊的找
  const {list:found,near}=searchProducts(text,list.map(p=>({...p})),catalog);
  return near?[]:found.map(hit=>list.find(p=>p.id===hit.id));
}
function getCurrentFilteredList(){return filterAndSort(catFilteredProducts())}
function findMainCatByName(name){
  const target=(name||"").trim();
  if(!target)return null;
  return catalog.find(c=>(c.name||"").trim()===target)||null;
}
function findSubByName(mainCat,name){
  const target=(name||"").trim();
  if(!target||!mainCat)return null;
  return (mainCat.subs||[]).find(s=>(s.name||"").trim()===target)||null;
}
window.exportProductsCSV=function(){
  const list=getCurrentFilteredList();
  if(!list.length){toast("目前沒有可匯出的商品");return}
  const lines=[CSV_COLUMNS.map(c=>csvEscapeCell(c.title)).join(",")];
  list.forEach(p=>{
    const d=p.dimensions||{};
    const cells={
      id:p.id,name:p.name,mainCat:getMainCat(p.mainCat)?.name,subCat:getSubName(p.mainCat,p.subCat),
      width:d.width,depth:d.depth,height:d.height,price:p.price,
      status:p.status==="trashed"?"垃圾桶":CSV_STATUS[p.status]
    };
    lines.push(CSV_COLUMNS.map(c=>csvEscapeCell(cells[c.key]||"")).join(","));
  });
  const csvContent="\uFEFF"+lines.join("\n"); // 加 BOM，Excel 開啟中文才不會亂碼
  downloadBlob(new Blob([csvContent],{type:"text/csv;charset=utf-8"}),`hsshop-商品清單-${localDateStr()}.csv`);
  toast(`已匯出 ${list.length} 筆商品`);
};
// 今天的日期（電腦上的當地時間，不是 UTC），檔名用
function localDateStr(){
  const d=new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function downloadBlob(blob,filename){
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url;
  a.download=filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}

const CSV_STATUS={active:"上架",archived:"封存"};
let pendingCSVChanges=[]; // [{product, name, set:要改的欄位, fields:[{label,oldVal,newVal}]}]
window.handleCSVImport=async function(event){
  const file=event.target.files[0];
  event.target.value=""; // 清空，方便下次選同一個檔案也會觸發 change
  if(!file)return;
  let rows;
  try{
    rows=parseCSV(decodeCSV(await file.arrayBuffer()));
  }catch(e){
    console.warn("CSV 讀取失敗",e);
    toast("這個檔案讀不到，請重新選一次",4000);
    return;
  }
  const at=csvColumnIndex(rows.shift());
  if(at.id<0){toast("這個檔案裡沒有「商品ID」這一欄，沒辦法知道是哪一件商品。請用「匯出 CSV」存下來的檔案來改，第一列的標題也要留著",7000);return}
  if(!rows.length){toast("這個 CSV 檔案沒有資料列",4000);return}
  if(!rows.some(cells=>products.some(p=>p.id===(cells[at.id]||"").trim()))){toast("這個檔案裡沒有任何一列對得到現在的商品，請確認是不是選錯檔案",6000);return}
  const {changes,skipped}=csvChanges(rows,at);
  pendingCSVChanges=changes;
  renderCSVImportPreview(changes,skipped,rows.length);
  openModal("csvImportModal");
};
// 跟現在的商品比對，算出每件要改什麼。檔案裡沒有的欄位（例如整欄刪掉了）一律不改；有那一欄但格子空白，才是清空
function csvChanges(rows,at){
  const changes=[],skipped=[],seen=new Set();
  let sortOrder=nextSortOrder();
  for(const cells of rows){
    const cell=key=>at[key]<0?null:String(cells[at[key]]??"").trim(); // null＝檔案裡沒有這一欄
    const id=cell("id"),product=products.find(p=>p.id===id);
    const skip=reason=>skipped.push({name:product?.name||cell("name")||id||"（空白）",reason});
    if(!product){skip(id?`找不到編號「${id}」的商品`:"沒有商品 ID");continue}
    if(seen.has(id)){skip("這件商品前面已經有一列了，只看第一列");continue}
    seen.add(id);
    if(product.status==="trashed"){skip("在垃圾桶裡，先救回來再匯入");continue}
    const set={},fields=[];
    const change=(label,oldVal,newVal,patch)=>{Object.assign(set,patch);fields.push({label,oldVal:oldVal||"（空白）",newVal:newVal||"（空白）"})};

    // 分類：主分類空白＝主分類不變；寫的名稱找不到＝不改分類，說明原因
    const mainName=cell("mainCat"),subName=cell("subCat");
    const main=mainName?findMainCatByName(mainName):getMainCat(product.mainCat);
    if(!main){
      if(mainName||subName)skip(mainName?`找不到主分類「${mainName}」，分類沒有改`:"還沒有主分類，子分類沒有改");
    }else{
      const moved=main.id!==product.mainCat,oldSub=product.subCat||null;
      const sub=subName?findSubByName(main,subName):null;
      if(subName&&!sub)skip(`分類「${main.name}」裡沒有子分類「${subName}」，子分類沒有改`);
      // 子分類那格空白：主分類有寫才算「不指定子分類」
      const subCat=sub?sub.id:moved||(subName===""&&mainName)?null:oldSub;
      if(moved||subCat!==oldSub)change("分類",categoryLabel(product),categoryLabel({mainCat:main.id,subCat}),{mainCat:main.id,subCat});
    }

    // 尺寸
    const old=product.dimensions||{},dims={...old};
    for(const key of ["width","depth","height"])if(cell(key)!==null&&cell(key)!==String(old[key]??"").trim())dims[key]=cell(key);
    if(["width","depth","height"].some(key=>dims[key]!==old[key])){
      // 有規格的商品，寬深高是照最小的規格自動填的，只改這三格會跟規格對不上
      if((product.variants||[]).length)skip("這件有填「規格」，尺寸要到編輯商品裡改，尺寸沒有改");
      else change("尺寸",sizeTextOf(old,product.size),sizeTextOf(dims),{dimensions:dims,size:sizeTextOf(dims)});
    }

    // 價格：跟編輯商品一樣只存數字，「3,200」「NT$ 3,200」都算 3200，比對時才不會把沒改的當成有改
    if(cell("price")!==null){
      const price=priceForSave(cell("price"));
      if(price!==priceForSave(product.price))change("價格",priceLabel(product.price),priceLabel(price),{price});
    }

    // 狀態：重新上架的排到最後面，跟「還原上架」一樣
    const text=cell("status"),status=Object.keys(CSV_STATUS).find(k=>CSV_STATUS[k]===text);
    if(text&&!status)skip(`狀態「${text}」看不懂，只能寫「上架」或「封存」，狀態沒有改`);
    else if(status&&status!==product.status)change("狀態",CSV_STATUS[product.status],text,status==="active"?{status,sortOrder:sortOrder++}:{status});

    if(fields.length)changes.push({product,name:product.name||"（未命名）",set,fields});
  }
  return{changes,skipped};
}
function renderCSVImportPreview(changes,skipped,totalRows){
  const summary=document.getElementById("csvImportSummary");
  const preview=document.getElementById("csvImportPreview");
  document.getElementById("csvImportConfirmBtn").disabled=!changes.length;
  summary.textContent=`讀到 ${totalRows} 件商品，${changes.length?`${changes.length} 件有改`:"跟現在的內容都一樣，沒有要改的"}${skipped.length?`；${skipped.length} 項略過，原因寫在${changes.length?"最":""}下面`:""}。${changes.length?"看過沒問題再按「確認套用變更」。":""}`;
  preview.hidden=!changes.length&&!skipped.length;
  preview.innerHTML=changes.map(c=>`<div class="csv-diff-row"><b>${escapeHTML(c.name)}</b><div>${c.fields.map(f=>
    `<div>${escapeHTML(f.label)}：<span class="csv-diff-old">${escapeHTML(f.oldVal)}</span> → <span class="csv-diff-new">${escapeHTML(f.newVal)}</span></div>`).join("")}</div></div>`).join("")
    +skipped.map(s=>`<div class="csv-diff-row is-skipped"><span class="csv-diff-skip-tag">略過</span> ${escapeHTML(s.name)}：${escapeHTML(s.reason)}</div>`).join("");
}
window.confirmCSVImport=async function(){
  if(!pendingCSVChanges.length){closeModal("csvImportModal");return}
  const sets=new Map(pendingCSVChanges.map(c=>[c.product.id,c.set]));
  const list=products.filter(p=>sets.has(p.id));
  if(!await savingIn("csvImportModal",()=>saveProductFields(list,p=>Object.assign(p,sets.get(p.id)),"沒有套用成功"),"套用中…"))return; // 預覽留著，可以再按一次
  pendingCSVChanges=[];
  closeModal("csvImportModal");
  toast(`已套用 ${list.length} 件商品的變更 ☁️`);
};

// 拖曳排序的開關（表頭的 ⠿）
function setDragMode(on){
  dragModeEnabled=on;
  document.querySelector('thead th[data-sort="order"]').classList.toggle("drag-active",on);
}
document.querySelectorAll("thead th[data-sort]").forEach(th=>{
  th.addEventListener("click",()=>{
    const key=th.dataset.sort;
    if(key==="order"){
      // 拖曳排序只在「已選一個主分類」的畫面下開放：因為自訂順序只在同一個
      // 主／子分類內才有意義（跨分類的話，畫面重新整理時會依分類分組跳回原位，
      // 拖曳看起來像沒生效），選了分類才能保證拖曳的結果會真的被記住。
      if(!dragModeEnabled&&!catFilterMain){
        toast("請先在左側選一個分類，才能拖曳調整該分類內的順序");
        return;
      }
      setDragMode(!dragModeEnabled);
      sortKey="order";sortDir=1; // 拖曳時看到的一定是真正的前台順序
    }else{
      setDragMode(false); // 照別的欄位排的時候不能拖：存下來的順序會跟看到的不一樣
      if(sortKey===key)sortDir*=-1;else{sortKey=key;sortDir=1}
    }
    document.querySelectorAll("thead th").forEach(t=>t.classList.toggle("sorted",t===th));
    renderTable();
  });
});

// 尺寸欄：有寬深高就直接顯示（沒填的那邊顯示 –），只有文字尺寸或規格表的顯示「已填」
function sizeCellHtml(p,m){
  if(m.noSize)return '<span class="pill pill-missing">缺尺寸</span>';
  const d=p.dimensions||{};
  const parts=[d.width,d.depth,d.height].map(v=>String(v??"").trim());
  if(!parts.some(Boolean))return '<span class="pill pill-ok">已填</span>';
  return `<span class="cell-dims" title="寬 × 深 × 高（cm）">${parts.map(v=>escapeHTML(v||"–")).join("×")}</span>`;
}
// 售價欄：售價是選填，沒填就顯示「—」；有特價時多一行特價（過了結束日顯示已結束）
function priceCellHtml(p){
  const base=String(p.price??"").trim(),sale=String(p.salePrice??"").trim();
  let html=base?escapeHTML(priceLabel(base)):'<span class="cell-muted">—</span>';
  if(!sale)return html;
  const ended=p.saleEnd&&!(new Date(`${p.saleEnd}T23:59:59`)>=new Date());
  if(ended)return html+'<div class="cell-sale ended">特價已結束</div>';
  const [,mm,dd]=String(p.saleEnd||"").split("-");
  return html+`<div class="cell-sale">特價 ${escapeHTML(priceLabel(sale))}${p.saleEnd?`<span>到 ${Number(mm)}/${Number(dd)}</span>`:""}</div>`;
}
/* ── 列表上直接改參考售價：點價格格子 → 輸入 → 按 Enter（或點別的地方）存好，Esc 取消 ── */
document.getElementById("tbody").addEventListener("click",e=>{
  const cell=e.target.closest(".cell-price");
  if(!cell||cell.querySelector("input")||quickCatMode)return;
  const p=products.find(x=>x.id===cell.dataset.priceId);
  if(!p)return;
  const now=String(p.price||"").trim();
  cell.innerHTML=`<input class="price-inline" type="text" value="${escapeHTML(priceDigits(now)!=null?groupThousands(priceDigits(now)):now)}" placeholder="例：3,200 或 洽詢" aria-label="參考售價">`;
  const input=cell.querySelector("input");
  input.focus();input.select();
  let done=false;
  const finish=async save=>{
    if(done)return;
    done=true;
    const value=priceForSave(input.value);
    if(!save||value===now){renderTable();return}
    if(await saveProductFields([p],x=>{x.price=value}))toast(value?`「${p.name}」參考售價：${priceLabel(value)} ☁️`:`「${p.name}」的參考售價已清空 ☁️`);
  };
  input.addEventListener("keydown",ev=>{
    if(ev.key==="Enter"){ev.preventDefault();finish(true)}
    else if(ev.key==="Escape"){ev.preventDefault();ev.stopPropagation();finish(false)}
  });
  input.addEventListener("blur",()=>finish(true));
});
window.renderTable=function(){
  const q=document.getElementById("searchBox").value.trim();
  // 左邊分類是第一層篩選，上面的篩選籤（含數字）只在左邊選到的分類範圍內統計／篩選
  const catFiltered=catFilteredProducts();
  refreshDescDup();
  const counts={all:0,noCat:0,noSize:0,noDesc:0,noPhoto:0,onePhoto:0,noPrice:0,descFix:0,archived:0,trashed:0};
  catFiltered.forEach(p=>{
    if(!isLive(p)){if(p.status in counts)counts[p.status]++;return}
    counts.all++;
    const m=missingFlags(p);
    if(m.noCat)counts.noCat++;
    if(m.noSize)counts.noSize++;
    if(m.noDesc)counts.noDesc++;
    if(m.noPhoto)counts.noPhoto++;
    if(m.onePhoto)counts.onePhoto++;
    if(m.noPrice)counts.noPrice++;
    if(m.descFix)counts.descFix++;
  });
  Object.keys(counts).forEach(k=>{const el=document.getElementById("fc-"+k);if(el)el.textContent=counts[k]});
  updateSyncBtn();
  updateMigrateMenu();
  const list=filterAndSort(catFiltered);

  // 篩選條件（搜尋／狀態篩選／分類／排序欄位）只要有任何一項變動，分頁就跳回第 1 頁，
  // 不然容易切換篩選後停在一個已經沒有那麼多頁的頁碼、畫面變空白。
  const filterSignature=JSON.stringify([q,currentFilter,catFilterMain,catFilterSub,sortKey,sortDir]);
  if(filterSignature!==lastFilterSignature){currentPage=1;lastFilterSignature=filterSignature}

  const totalCount=list.length;
  const pageSizeNum=pageSize==="all"?totalCount:Number(pageSize);
  const totalPages=pageSizeNum>0?Math.max(1,Math.ceil(totalCount/pageSizeNum)):1;
  if(currentPage>totalPages)currentPage=totalPages;
  if(currentPage<1)currentPage=1;
  const startIdx=pageSizeNum>0?(currentPage-1)*pageSizeNum:0;
  const pagedList=pageSizeNum>0?list.slice(startIdx,startIdx+pageSizeNum):list;

  const pageSizeSelect=document.getElementById("pageSizeSelect");
  if(pageSizeSelect&&pageSizeSelect.value!==pageSize)pageSizeSelect.value=pageSize;

  document.getElementById("summaryLine").textContent=totalCount&&pageSizeNum<totalCount
    ? `顯示第 ${startIdx+1}–${Math.min(startIdx+pageSizeNum,totalCount)} 個，共 ${totalCount} 個商品`
    : `顯示 ${totalCount} 個商品`;

  const paginationBar=document.getElementById("paginationBar");
  if(totalPages<=1){
    paginationBar.innerHTML="";
  }else{
    paginationBar.innerHTML=`
      <button class="btn-secondary" ${currentPage<=1?"disabled":""} onclick="goToPage(${currentPage-1})">‹ 上一頁</button>
      <span>第 ${currentPage} / ${totalPages} 頁</span>
      <button class="btn-secondary" ${currentPage>=totalPages?"disabled":""} onclick="goToPage(${currentPage+1})">下一頁 ›</button>
    `;
  }

  const tbody=document.getElementById("tbody");
  if(!list.length){
    tbody.innerHTML='<tr><td colspan="10" class="empty-state">沒有符合條件的商品</td></tr>';
    return;
  }
  // 拖曳排序只在「未篩選」時開放，避免在篩選/搜尋/批次操作模式下拖曳造成順序混亂；
  // 拖曳模式本身用獨立的開關（⠿ 按鈕）控制，不綁定目前的排序欄位
  const canReorder=dragModeEnabled&&!quickCatMode&&!q&&currentFilter==="all"&&!!catFilterMain;
  tbody.innerHTML=pagedList.map(p=>{
    const m=missingFlags(p);
    const photos=(p.photos||[]).filter(Boolean);
    const thumb=photos.length
      ? `<img class="cell-thumb" src="${escapeHTML(photoUrlAt(photos[0],240))}" alt="" loading="lazy">`
      : `<div class="cell-thumb-empty">無圖</div>`;
    // 還缺哪些資料直接寫在商品名稱下面（原本只有幾個沒標字的小圓點）
    const missing=[m.noCat&&"分類",m.noSize&&"尺寸",m.noDesc&&"說明",m.noPhoto&&"照片"].filter(Boolean);
    const issue=currentFilter==="descFix"?descIssue(p):"";
    const missingNote=(missing.length?`<div class="missing-text">缺：${missing.join("、")}</div>`:"")
      +(issue?`<div class="missing-text">說明${issue==="dup"?"跟別件商品一樣":`太短（${descPlain(p).length} 字）`}</div>`:"");
    return `
      <tr class="${isLive(p)?"":"is-archived"}${canReorder?" reorderable":""}" data-id="${p.id}">
        <td class="qc-cell"><input type="checkbox" ${quickCatSelected.has(p.id)?"checked":""} onchange="toggleQuickCatSelect('${p.id}')"></td>
        <td class="drag-handle-cell">${canReorder?'<span class="drag-handle" title="拖曳調整順序">⠿</span>':""}</td>
        <td class="cell-thumb-link" onclick="openProductModal('${p.id}')" title="編輯這件商品">${thumb}</td>
        <td>
          <div class="cell-name cell-name-link" onclick="openProductModal('${p.id}')">${escapeHTML(p.name||"（未命名）")}</div>
          ${missingNote}
        </td>
        <td class="cell-cat">${m.noCat?'<span class="pill pill-missing">待分類</span>':`
          <div>${escapeHTML(getMainName(p.mainCat))}</div>
          ${p.subCat?`<div class="cell-subcat">${escapeHTML(getSubName(p.mainCat,p.subCat))}</div>`:""}
        `}</td>
        <td>${sizeCellHtml(p,m)}</td>
        <td${isLive(p)?` class="cell-price" data-price-id="${p.id}" title="點一下直接改參考售價"`:""}>${priceCellHtml(p)}</td>
        <td>${m.noPhoto?'<span class="pill pill-missing">0 張</span>':(p.photoCount??photos.length)+' 張'}</td>
        <td>${p.status==="trashed"?`<span class="pill pill-archived">垃圾桶・剩 ${trashDaysLeft(p)} 天</span>`
          :p.status==="archived"?'<span class="pill pill-archived">已封存</span>':'<span class="pill pill-active">上架中</span>'}</td>
        <td><div class="row-actions">
          ${p.status==="trashed"
            ? `<button onclick="untrashProductRow('${p.id}')">救回</button><button class="danger" onclick="deleteProductRow('${p.id}')">永久刪除</button>`
            : p.status==="archived"
            ? `<button onclick="restoreProductRow('${p.id}')">還原上架</button><button onclick="duplicateProductRow('${p.id}')">複製</button><button class="danger" onclick="trashProductRow('${p.id}')">刪除</button>`
            : `<a href="index.html#product-${encodeURIComponent(p.id)}" target="_blank" rel="noopener" title="在前台看這件商品">前台 ↗</a><button onclick="duplicateProductRow('${p.id}')">複製</button><button onclick="archiveProductRow('${p.id}')">封存</button>`}
        </div></td>
      </tr>
    `;
  }).join("");
};
