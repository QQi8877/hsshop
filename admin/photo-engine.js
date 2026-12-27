/* 照片編輯器的算圖：構圖、調色、去背、影子、標註，畫到畫布上。
   畫面上的預覽和套用後存起來的照片，都是同一個 renderPhoto 畫的（只差畫布大小），所以看到的就是存起來的樣子。
   視窗、按鈕、手指操作在 photo-editor.js，這裡只管圖。

   一張照片怎麼調，全部記在一份「調整紀錄」（edit），跟原圖分開存，下次打開可以接著調：
     frame＝[寬,高] 方框比例（長的那邊是 1）、x／y＝照片中心在畫面的哪裡（0～1）、z＝照片長邊是畫面的幾倍、
     turn＝轉了幾個 90 度、tilt＝再歪幾度、fx／fy＝左右／上下翻轉、
     adj＝調色（−100～100）、bg＝底色、shadow＝影子濃淡、marks＝標註（座標都是 0～1）。
   去背的結果是一張「遮罩」（photo.mask，跟原圖一樣的比例，不透明＝留下來），不在 edit 裡面。 */
import{loadImage,PHOTO_BG,SUBJECT_TARGET_FRACTION,detectSubjectBBox,cornerBackground,isCutoutBackground}from"./image-tools.js?v=5";

export const OUT=1200;      // 套用後的照片邊長
const WORK=1400;            // 預覽、去背用的大小（長邊）；原圖可能四千多像素，手機會算太久
export const ADJ_KEYS=["bright","contrast","light","dark","vivid","warm","sharp"];
export const newEdit=()=>({v:1,frame:[1,1],x:.5,y:.5,z:1,turn:0,tilt:0,fx:0,fy:0,adj:Object.fromEntries(ADJ_KEYS.map(k=>[k,0])),bg:PHOTO_BG,shadow:0,marks:[]});

const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
// 存起來的調整紀錄（文字）讀回來；看不懂的回傳 null，欄位不對的用預設值
export function readEdit(text){
  let raw;
  try{raw=JSON.parse(text)}catch(e){return null}
  if(!raw||typeof raw!=="object"||raw.v!==1)return null;
  const e=newEdit(),num=(v,lo,hi,or)=>Number.isFinite(v)?clamp(v,lo,hi):or,hex=c=>/^#[0-9a-f]{6}$/i.test(c||"");
  if(Array.isArray(raw.frame))e.frame=[0,1].map(i=>num(raw.frame[i],.05,1,1));
  e.x=num(raw.x,-8,9,.5);e.y=num(raw.y,-8,9,.5);e.z=num(raw.z,Z_MIN,Z_MAX,1);
  e.turn=((raw.turn|0)%4+4)%4;e.tilt=num(raw.tilt,-45,45,0);e.fx=raw.fx?1:0;e.fy=raw.fy?1:0;
  ADJ_KEYS.forEach(k=>{e.adj[k]=num(raw.adj?.[k],-100,100,0)});
  if(hex(raw.bg))e.bg=raw.bg;
  e.shadow=num(raw.shadow,0,100,0);
  e.marks=(Array.isArray(raw.marks)?raw.marks:[]).filter(m=>MARK_TYPES.includes(m?.t)&&(m.t==="blur"||hex(m.color))
    &&(m.t==="text"?["x","y"]:["x1","y1","x2","y2"]).every(k=>Number.isFinite(m[k]))).slice(0,30);
  e.mask=/^https:\/\//.test(raw.mask||"")?raw.mask:"";
  return e;
}
const MARK_TYPES=["text","dim","arrow","ring","blur"];
function makeCanvas(w,h){
  const canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.round(w));canvas.height=Math.max(1,Math.round(h));
  return canvas;
}
const pixelCtx=canvas=>canvas.getContext("2d",{willReadFrequently:true});
const rgbOf=hex=>{const n=parseInt(String(hex).slice(1),16);return{r:n>>16&255,g:n>>8&255,b:n&255}};

/* ── 讀照片 ─────────────────────────────────────────────────────
   plain：背景是同一個淺色（白底、米白底、淺灰底）時的底色；clear：本來就是透明背景的去背照 */
export async function readPhoto(url){
  const img=await loadImage(url),iw=img.naturalWidth,ih=img.naturalHeight,s=Math.min(1,WORK/Math.max(iw,ih));
  const work=makeCanvas(iw*s,ih*s),ctx=pixelCtx(work);
  ctx.imageSmoothingQuality="high";
  ctx.drawImage(img,0,0,work.width,work.height);
  const info=cornerBackground(img);
  if(!info)throw new Error("照片讀得到、但瀏覽器不給修改（跨網域圖片）");
  return{img,iw,ih,work,mask:null,clear:info.transparent,plain:!info.transparent&&isCutoutBackground(info)?info.bg:null};
}

/* ── 構圖：照片上的點 ↔ 畫面上的點（0～1）──────────────────────────
   照片上的點用「離照片中心幾個像素」表示 */
export function placeOf(photo,e){
  const k=e.z/Math.max(photo.iw,photo.ih),t=(e.turn*90+e.tilt)*Math.PI/180;
  const c=Math.cos(t)*k,s=Math.sin(t)*k,fx=e.fx?-1:1,fy=e.fy?-1:1;
  return{a:c*fx,b:s*fx,c:-s*fy,d:c*fy,e:e.x,f:e.y};
}
export const toScreen=(m,px,py)=>[m.a*px+m.c*py+m.e,m.b*px+m.d*py+m.f];
export function toPhoto(m,u,v){
  const det=m.a*m.d-m.b*m.c,x=u-m.e,y=v-m.f;
  return[(m.d*x-m.c*y)/det,(m.a*y-m.b*x)/det];
}
// 背景跟旁邊補的底色一樣（去背照、單純白底）的照片可以隨便放；一般的照片要避免旁邊不小心露出一條底色
const loose=photo=>!!(photo.mask||photo.plain||photo.clear);
// 轉了角度的方框，在照片自己的方向上占多寬、多高
function frameSpan(e){
  const t=(e.turn*90+e.tilt)*Math.PI/180,c=Math.abs(Math.cos(t)),s=Math.abs(Math.sin(t)),[w,h]=e.frame;
  return[w*c+h*s,w*s+h*c];
}
export const Z_MIN=.2,Z_MAX=8;
// 剛好填滿方框要放多大
export function coverZoom(photo,e){
  const [w,h]=frameSpan(e);
  return clamp(Math.max(w/photo.iw,h/photo.ih)*Math.max(photo.iw,photo.ih),Z_MIN,Z_MAX);
}
// 照片移到哪裡都行，但不能整張跑出去；一般的照片放得比方框大時要蓋滿方框，比方框小時要整張留在方框裡
export function settle(photo,e){
  const next={...e,z:clamp(e.z,Z_MIN,Z_MAX)},m=placeOf(photo,next),[cx,cy]=toPhoto(m,.5,.5),k=next.z/Math.max(photo.iw,photo.ih);
  let farX=photo.iw/2,farY=photo.ih/2;
  if(!loose(photo)){const [w,h]=frameSpan(next);farX=Math.abs(farX-w/2/k);farY=Math.abs(farY-h/2/k)}
  const [u,v]=toScreen(m,clamp(cx,-farX,farX),clamp(cy,-farY,farY));
  return{...next,x:next.x+.5-u,y:next.y+.5-v};
}
// 放大、轉角度之後挪一下位置：原本在畫面 at 的那一點，放到 to（沒給就是留在原地）
export function pin(photo,from,next,at=[.5,.5],to=at){
  const [px,py]=toPhoto(placeOf(photo,from),...at),[dx,dy]=toScreen(placeOf(photo,{...next,x:0,y:0}),px,py);
  return settle(photo,{...next,x:to[0]-dx,y:to[1]-dy});
}
export function zoomTo(photo,e,z,at,to){
  const cover=coverZoom(photo,e);
  if(!loose(photo)&&Math.abs(z/cover-1)<.03)z=cover; // 差一點點就填滿的直接填滿，不要留一條細縫
  return pin(photo,e,{...e,z:clamp(z,Z_MIN,Z_MAX)},at,to);
}
// 換了角度、換了方框的形狀：一般的照片原本填滿的要繼續填滿，角落才不會露出底色
function stayFilled(photo,from,next){
  if(!loose(photo)&&from.z>=coverZoom(photo,from)-.001)next.z=Math.max(from.z,coverZoom(photo,next));
  return pin(photo,from,next);
}
export const tiltTo=(photo,e,tilt)=>stayFilled(photo,e,{...e,tilt});
export const reframe=(photo,e,frame)=>stayFilled(photo,e,{...e,frame});
export const turnBy=(photo,e,quarter)=>stayFilled(photo,e,{...e,turn:(e.turn+quarter+4)%4,frame:[e.frame[1],e.frame[0]]});
// 翻轉是照畫面上看到的方向翻（已經轉過的也一樣）
export const flip=(photo,e,side)=>pin(photo,e,{...e,turn:(4-e.turn)%4,tilt:-e.tilt,[side]:e[side]?0:1});
// 填滿方框（不露出底色）
export const fitCover=(photo,e)=>({...e,x:.5,y:.5,z:coverZoom(photo,e)});
// 整張放進方框（旁邊補底色）
export function fitWhole(photo,e){
  const m=placeOf(photo,{...e,z:1}),w=Math.abs(m.a)*photo.iw+Math.abs(m.c)*photo.ih,h=Math.abs(m.b)*photo.iw+Math.abs(m.d)*photo.ih;
  return{...e,x:.5,y:.5,z:clamp(Math.min(e.frame[0]/w,e.frame[1]/h),Z_MIN,Z_MAX)};
}
// 裁切框拉成 [左,上,右,下] 之後：框起來的那一塊放到正中間、放大到最長邊頂滿
export function cropTo(photo,e,[l,t,r,b]){
  const k=Math.min(1/Math.max(r-l,b-t),Z_MAX/e.z);
  return settle(photo,{...e,frame:[(r-l)*k,(b-t)*k],x:(e.x-(l+r)/2)*k+.5,y:(e.y-(t+b)/2)*k+.5,z:e.z*k});
}
// 商品在照片裡的範圍（像素）：有去背、透明背景的看透明度，單純底色的跟底色比；雜亂的背景看不出來，回傳 null
export function subjectOf(photo){
  if(!photo.mask&&!photo.clear)return photo.plain?detectSubjectBBox(photo.img,600,photo.plain):null;
  const w=300,h=Math.max(1,Math.round(300*photo.ih/photo.iw)),ctx=pixelCtx(makeCanvas(w,h));
  ctx.drawImage(photo.clear?photo.work:photo.mask,0,0,w,h);
  if(photo.clear&&photo.mask){ctx.globalCompositeOperation="destination-in";ctx.drawImage(photo.mask,0,0,w,h)}
  const d=ctx.getImageData(0,0,w,h).data;
  let x0=w,y0=h,x1=-1,y1=-1;
  for(let y=0,i=3;y<h;y++)for(let x=0;x<w;x++,i+=4)if(d[i]>60){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y}
  const k=photo.iw/w;
  return x1<0?null:{x:x0*k,y:y0*k,w:(x1-x0+1)*k,h:(y1-y0+1)*k};
}
// 自動置中：商品放正中間，長邊占方框 72%（跟「統一照片大小」同一個比例，每件商品看起來才會一樣大）
export function fitSubject(photo,e){
  const box=subjectOf(photo);
  if(!box)return null;
  const sideways=e.turn%2===1,w=sideways?box.h:box.w,h=sideways?box.w:box.h;
  const z=clamp(SUBJECT_TARGET_FRACTION*Math.min(e.frame[0]/w,e.frame[1]/h)*Math.max(photo.iw,photo.ih),Z_MIN,Z_MAX);
  const next={...e,z,x:.5,y:.5},m=placeOf(photo,next);
  const [u,v]=toScreen(m,box.x+box.w/2-photo.iw/2,box.y+box.h/2-photo.ih/2);
  return{...next,x:1-u,y:1-v};
}
// 第一次打開：去背照放成跟現在前台一樣（置中、一樣大），店裡拍的照片填滿方框
export function firstEdit(photo){
  const e=newEdit();
  return(photo.plain||photo.clear)&&fitSubject(photo,e)||fitCover(photo,e);
}
// 照片移動、放大、轉了之後，標註跟著照片走（指著椅腳的箭頭還是指著椅腳）
export function followMarks(photo,from,to){
  if(!from.marks.length)return to;
  const a=placeOf(photo,from),b=placeOf(photo,to),move=(u,v)=>toScreen(b,...toPhoto(a,u,v));
  const marks=from.marks.map(m=>{
    if(m.t==="text"){const [x,y]=move(m.x,m.y);return{...m,x:clamp(x,.03,.97),y:clamp(y,.03,.97)}}
    const [x1,y1]=move(m.x1,m.y1),[x2,y2]=move(m.x2,m.y2);
    return{...m,x1,y1,x2,y2};
  });
  return{...to,marks};
}

/* ── 調色 ───────────────────────────────────────────────────────
   亮度、對比、亮部、暗部先合成一條曲線，再調鮮豔、色溫、銳利。
   白底照的底色不跟著調（越接近底色的像素影響越小），不然調亮之後底色會跟其他照片不一樣；
   底色順便換成選的那個顏色，淡淡的影子深淺照原本的比例留著。 */
function toneCurve({bright,contrast,light,dark}){
  const curve=new Float32Array(256),power=2**(-bright/110);
  for(let i=0;i<256;i++){
    let v=(i/255)**power;
    v+=dark/100*1.4*v*(1-v)**3+light/100*1.4*(1-v)*v**3;
    v=contrast>0?v+(v*v*(3-2*v)-v)*contrast/85:.5+(v-.5)*(1+contrast/170);
    curve[i]=clamp(v,0,1)*255;
  }
  return curve;
}
const needsTone=adj=>ADJ_KEYS.some(k=>adj[k]);
const near=(a,b)=>Math.hypot(a.r-b.r,a.g-b.g,a.b-b.b);
// d＝像素、alpha＝去背的遮罩（沒去背是 null）、plain＝單純底色的照片原本的底色、bg＝要換成的底色
function tunePixels(d,w,h,{adj,alpha,plain,bg,scale=1}){
  const tone=needsTone(adj),curve=tone?toneCurve(adj):null,vivid=1+adj.vivid/100*(adj.vivid>0?.9:1);
  const warmR=1+adj.warm*.0016,warmB=1-adj.warm*.0018;
  const to=rgbOf(bg),gain=plain&&near(plain,to)>1?[to.r/plain.r-1,to.g/plain.g-1,to.b/plain.b-1]:null;
  if(alpha)cleanEdge(d,alpha,w,h);
  if(tone||gain)for(let i=0;i<d.length;i+=4){
    if(!d[i+3])continue;
    let r=d[i],g=d[i+1],b=d[i+2],power=1;
    if(plain){
      const dist=Math.hypot(r-plain.r,g-plain.g,b-plain.b);
      if(gain&&dist<70){const k=dist<=30?1:(70-dist)/40;r*=1+gain[0]*k;g*=1+gain[1]*k;b*=1+gain[2]*k}
      power=dist<=12?0:dist>=60?1:(dist-12)/48;
    }
    if(tone&&power){
      let R=curve[Math.min(255,r)|0]*warmR,G=curve[Math.min(255,g)|0],B=curve[Math.min(255,b)|0]*warmB;
      const gray=R*.299+G*.587+B*.114;
      R=gray+(R-gray)*vivid;G=gray+(G-gray)*vivid;B=gray+(B-gray)*vivid;
      r+=(R-r)*power;g+=(G-g)*power;b+=(B-b)*power;
    }
    d[i]=r;d[i+1]=g;d[i+2]=b; // 超過 0～255 的，存進去時會自己收住
  }
  if(adj.sharp)sharpen(d,w,h,adj.sharp/100*1.7*scale,alpha);
}
// 銳利：跟旁邊一圈的平均差多少，就再拉開一點；去背的邊緣不做，不會多一圈白邊
function sharpen(d,w,h,amount,alpha){
  const luma=new Float32Array(w*h);
  for(let i=0,p=0;p<luma.length;i+=4,p++)luma[p]=d[i]*.299+d[i+1]*.587+d[i+2]*.114;
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const p=y*w+x,i=p*4;
    if(d[i+3]<250||d[i-1]<250||d[i+7]<250||alpha&&alpha[p]<250)continue;
    const around=(luma[p-w-1]+luma[p-w]+luma[p-w+1]+luma[p-1]+luma[p+1]+luma[p+w-1]+luma[p+w]+luma[p+w+1])/8;
    const add=clamp((luma[p]-around)*amount,-38,38);
    d[i]+=add;d[i+1]+=add;d[i+2]+=add;
  }
}
// 去背邊緣半透明的那一圈還帶著原本背景的顏色：換成旁邊商品自己的顏色，貼到新底色上才不會有一圈白邊或黑邊
function cleanEdge(d,alpha,w,h){
  const fix=[];
  for(let y=2;y<h-2;y++)for(let x=2;x<w-2;x++){
    const p=y*w+x;
    if(alpha[p]<6||alpha[p]>248)continue;
    let r=0,g=0,b=0,n=0;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      const q=p+dy*w+dx;
      if(alpha[q]>248){r+=d[q*4];g+=d[q*4+1];b+=d[q*4+2];n++}
    }
    if(n)fix.push(p*4,r/n,g/n,b/n);
  }
  for(let k=0;k<fix.length;k+=4){const i=fix[k];d[i]=fix[k+1];d[i+1]=fix[k+2];d[i+2]=fix[k+3]}
}
// 自動調整：看商品本身（不算底色）偏暗、偏灰多少，算出建議的亮度、對比，滑桿會跟著動、可以再自己改。
// 整張照片最亮的地方也不亮，才是拍得太暗（under），可以大膽調亮；有亮的地方、只是商品深色，就只調一點點，黑色的櫃子才不會變灰
export function autoAdjust(photo){
  const w=200,h=Math.max(1,Math.round(200*photo.ih/photo.iw)),ctx=pixelCtx(makeCanvas(w,h)),bg=photo.plain;
  const lumaOf=skip=>{
    const d=ctx.getImageData(0,0,w,h).data,list=[];
    for(let i=0;i<d.length;i+=4){
      if(d[i+3]<200||skip&&bg&&Math.hypot(d[i]-bg.r,d[i+1]-bg.g,d[i+2]-bg.b)<40)continue;
      list.push((d[i]*.299+d[i+1]*.587+d[i+2]*.114)/255);
    }
    return list.sort((a,b)=>a-b);
  };
  ctx.drawImage(photo.work,0,0,w,h);
  const all=lumaOf(false),under=clamp((.8-(all[Math.floor(all.length*.9)]??1))/.4,0,1);
  if(photo.mask){ctx.globalCompositeOperation="destination-in";ctx.drawImage(photo.mask,0,0,w,h)}
  const luma=lumaOf(true);
  if(luma.length<50)return null;
  const at=q=>luma[Math.floor(q*(luma.length-1))],middle=clamp(at(.5),.08,.92),spread=Math.max(.15,at(.98)-at(.02));
  return{
    bright:Math.round(clamp(-110*Math.log2(Math.log(.54)/Math.log(middle)),-10,30+52*under)*(.7+.15*under)), // 太亮的只收一點點，家具照寧可亮
    contrast:Math.round(clamp((.8/spread-1)*45,-8,32)),
    light:at(.95)>.96?-15:Math.round(45*under),
    dark:at(.12)<.12?18:0,
    vivid:Math.round(6+12*under),warm:0,sharp:18
  };
}

/* ── 去背 ───────────────────────────────────────────────────────
   都在 WORK 大小的圖上算。做法：從某些點開始往外長，旁邊的顏色差不多就算同一塊背景；
   邊緣那幾個像素照顏色比例算成半透明，剪出來才不會鋸齒。 */
function workPixels(photo){
  if(!photo.pixels){
    const {width:w,height:h}=photo.work,raw=pixelCtx(photo.work).getImageData(0,0,w,h).data,soft=new Uint8ClampedArray(raw.length);
    // 3×3 平均一次：手機照片的雜點、壓縮的顆粒才不會把背景切得碎碎的
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)for(let c=0;c<3;c++){
      let sum=0,n=0;
      for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++){sum+=raw[(yy*w+xx)*4+c];n++}
      soft[(y*w+x)*4+c]=sum/n;
    }
    photo.pixels={w,h,raw,soft};
  }
  return photo.pixels;
}
const gap2=(d,i,r,g,b)=>(d[i]-r)**2+(d[i+1]-g)**2+(d[i+2]-b)**2;
// 跟背景的顏色差多少。照在背景上的影子＝同一個顏色、只是暗一點，所以「只有變暗」的差距打折算，影子才會跟著背景一起去掉
function backGap(d,i,ref){
  const back=ref.r*ref.r+ref.g*ref.g+ref.b*ref.b||1,share=(d[i]*ref.r+d[i+1]*ref.g+d[i+2]*ref.b)/back;
  if(share>=1||share<.45)return gap2(d,i,ref.r,ref.g,ref.b);
  return gap2(d,i,ref.r*share,ref.g*share,ref.b*share)*2.2+(1-share)**2*back*.16;
}
// range（0～100）：越大去掉越多。near＝跟隔壁像素可以差多少、far＝跟起點的顏色總共可以差多少
const reach=range=>({near:(4+range*.13)**2,far:(18+range*1.05)**2});
// 從 seeds 往外長，回傳長到的每一點；seen 記哪些點已經看過（會一起更新）；shade＝影子也算背景
function spreadFrom({w,h,soft},seeds,ref,range,seen,shade=false){
  const {near,far}=reach(range),found=[],gap=shade?backGap:(d,i,c)=>gap2(d,i,c.r,c.g,c.b);
  for(const p of seeds)if(!seen[p]){seen[p]=1;found.push(p)}
  for(let n=0;n<found.length;n++){
    const p=found[n],x=p%w,i=p*4,r=soft[i],g=soft[i+1],b=soft[i+2];
    for(let side=0;side<4;side++){
      const q=side===0?(x?p-1:-1):side===1?(x<w-1?p+1:-1):side===2?p-w:p+w;
      if(q<0||q>=seen.length||seen[q])continue;
      const j=q*4;
      if(gap2(soft,j,r,g,b)<near&&gap(soft,j,ref)<far){seen[q]=1;found.push(q)}
    }
  }
  return found;
}
function growRegion(px,seeds,ref,range,shade){
  const region=new Uint8Array(px.w*px.h);
  spreadFrom(px,seeds,ref,range,region,shade);
  return region;
}
// 去掉的那一塊（gone）→ 遮罩的透明度；alpha 是原本的遮罩（已經去掉的、擦掉的不會變回來）
function softenEdge({w,h,raw},gone,alpha){
  for(let p=0;p<gone.length;p++)if(gone[p])alpha[p]=0;
  let ring=[];
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const p=y*w+x;
    if(!gone[p]&&alpha[p]&&(gone[p-1]||gone[p+1]||gone[p-w]||gone[p+w]))ring.push(p);
  }
  const seen=new Uint8Array(w*h);
  for(let step=0;step<3&&ring.length;step++){
    const next=[];
    for(const p of ring){
      if(seen[p])continue;
      seen[p]=1;
      const x=p%w,y=p/w|0;
      let r=0,g=0,b=0,n=0,deep=-1,deepGap=0;
      const each=fn=>{for(let yy=Math.max(0,y-4);yy<=Math.min(h-1,y+4);yy++)for(let xx=Math.max(0,x-4);xx<=Math.min(w-1,x+4);xx++)fn(yy*w+xx)};
      each(q=>{if(gone[q]){const j=q*4;r+=raw[j];g+=raw[j+1];b+=raw[j+2];n++}});
      if(!n)continue;
      r/=n;g/=n;b/=n;
      each(q=>{if(!gone[q]){const v=gap2(raw,q*4,r,g,b);if(v>deepGap){deepGap=v;deep=q*4}}});
      if(deepGap<300)continue; // 商品跟背景幾乎同色：分不出來，照原樣留著
      const i=p*4,share=((raw[i]-r)*(raw[deep]-r)+(raw[i+1]-g)*(raw[deep+1]-g)+(raw[i+2]-b)*(raw[deep+2]-b))/deepGap;
      if(share>=.94)continue;
      alpha[p]=Math.min(alpha[p],clamp((share-.06)/.86,0,1)*255);
      for(const q of [p-1,p+1,p-w,p+w])if(q>=0&&q<alpha.length&&!gone[q]&&!seen[q])next.push(q);
    }
    ring=next;
  }
  return alpha;
}
export function maskAlpha(photo){
  const {w,h}=workPixels(photo),alpha=new Uint8ClampedArray(w*h).fill(255);
  if(!photo.mask)return alpha;
  const d=pixelCtx(photo.mask).getImageData(0,0,w,h).data;
  for(let p=0;p<alpha.length;p++)alpha[p]=d[p*4+3];
  return alpha;
}
export function setMask(photo,alpha){
  if(!alpha){photo.mask=null;photo.rev=(photo.rev||0)+1;return}
  const {width:w,height:h}=photo.work,image=new ImageData(w,h);
  for(let p=0;p<alpha.length;p++)image.data[p*4+3]=alpha[p];
  photo.mask=photo.mask||makeCanvas(w,h);
  pixelCtx(photo.mask).putImageData(image,0,0);
  photo.rev=(photo.rev||0)+1;
}
// 一鍵去背：背景是單純一個顏色的照片（白牆、白底、灰布）。從照片四周往裡面去掉；holes＝椅腳中間、藤編的洞也去掉。
// 四周的顏色太雜（店裡、路邊拍的）回傳 false，請用別的方法
export function cutPlain(photo,{range=50,holes=true}={}){
  const px=workPixels(photo),{w,h,soft}=px,edge=[];
  for(let x=0;x<w;x++)edge.push(x,(h-1)*w+x);
  for(let y=1;y<h-1;y++)edge.push(y*w,y*w+w-1);
  const middle=c=>{const v=edge.map(p=>soft[p*4+c]).sort((a,b)=>a-b);return v[v.length>>1]};
  const ref={r:middle(0),g:middle(1),b:middle(2)},{far}=reach(range);
  const seeds=edge.filter(p=>gap2(soft,p*4,ref.r,ref.g,ref.b)<Math.min(far,3600));
  if(seeds.length<edge.length*.55)return false;
  const gone=growRegion(px,seeds,ref,range,true);
  if(holes){
    // 被商品圍起來的空洞：顏色跟背景很接近、範圍夠大才算（太小的可能是反光、白色的把手）
    const least=w*h*.00012,checked=new Uint8Array(gone);
    for(let p=0;p<checked.length;p++){
      if(checked[p]||gap2(soft,p*4,ref.r,ref.g,ref.b)>260)continue;
      const hole=spreadFrom(px,[p],ref,Math.min(range,45),checked,true);
      if(hole.length>=least)for(const q of hole)gone[q]=1;
    }
  }
  const alpha=softenEdge(px,gone,new Uint8ClampedArray(w*h).fill(255)),{largest,all}=dropCrumbs(alpha,w,h);
  if(all<w*h*.002)return false; // 幾乎整張都被當成背景
  setMask(photo,alpha);
  return{broken:largest<all*.5}; // 碎成好幾塊：可能連商品的淺色部分一起去掉了
}
// 剩下的零星小碎塊（灰塵、雜點）：比最大那一塊小很多、又很小的，一起去掉
function dropCrumbs(alpha,w,h){
  const label=new Int32Array(w*h),todo=new Int32Array(w*h),sizes=[0];
  for(let s=0;s<alpha.length;s++){
    if(label[s]||alpha[s]<40)continue;
    const id=sizes.length;let n=0,size=0;
    label[s]=id;todo[n++]=s;
    while(n){
      const p=todo[--n],x=p%w;size++;
      for(const q of [x?p-1:-1,x<w-1?p+1:-1,p-w,p+w])if(q>=0&&q<alpha.length&&!label[q]&&alpha[q]>=40){label[q]=id;todo[n++]=q}
    }
    sizes.push(size);
  }
  const largest=sizes.reduce((a,b)=>Math.max(a,b),0),least=Math.min(w*h*.0006,largest*.02);
  let all=0;
  for(let p=0;p<alpha.length;p++){if(sizes[label[p]]<least)alpha[p]=0;else if(label[p])all++}
  return{largest,all};
}
// 點一下，把那一塊顏色差不多的去掉（px、py＝離照片中心幾個像素）
export function cutSpot(photo,px,py,range=30){
  const data=workPixels(photo),{w,h,soft}=data,k=w/photo.iw;
  const x=Math.round(px*k+w/2),y=Math.round(py*k+h/2);
  if(x<0||y<0||x>=w||y>=h)return false;
  const p=y*w+x,ref={r:soft[p*4],g:soft[p*4+1],b:soft[p*4+2]};
  setMask(photo,softenEdge(data,growRegion(data,[p],ref,range),maskAlpha(photo)));
  return true;
}
// 在遮罩上畫：擦掉（erase）或補回來。points＝離照片中心幾個像素、radius＝筆刷半徑（像素）
export function paintMask(photo,points,radius,erase){
  if(!photo.mask)setMask(photo,maskAlpha(photo));
  const ctx=pixelCtx(photo.mask),k=photo.mask.width/photo.iw;
  ctx.save();
  ctx.setTransform(k,0,0,k,photo.mask.width/2,photo.mask.height/2);
  ctx.globalCompositeOperation=erase?"destination-out":"source-over";
  ctx.lineCap=ctx.lineJoin="round";
  ctx.lineWidth=radius*2;
  ctx.beginPath();
  points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
  if(points.length===1)ctx.lineTo(points[0][0]+.01,points[0][1]);
  ctx.stroke();
  ctx.restore();
  photo.rev++;
}
// 描外框：只留圈起來的範圍裡面（櫃子、桌子這種直線的家具，點幾個角就好）
export function keepInside(photo,points){
  if(!photo.mask)setMask(photo,maskAlpha(photo));
  const ctx=pixelCtx(photo.mask),k=photo.mask.width/photo.iw;
  ctx.save();
  ctx.setTransform(k,0,0,k,photo.mask.width/2,photo.mask.height/2);
  ctx.globalCompositeOperation="destination-in";
  ctx.beginPath();
  points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));
  ctx.closePath();ctx.fill();
  ctx.restore();
  photo.rev++;
}
// 別的地方去好背的照片（AI 去背、上次存的遮罩）：拿它的透明度當遮罩。整張都不透明＝沒有去成功
export function maskFromImage(photo,img){
  const {width:w,height:h}=photo.work,ctx=pixelCtx(makeCanvas(w,h));
  ctx.imageSmoothingQuality="high";
  ctx.drawImage(img,0,0,w,h);
  const d=ctx.getImageData(0,0,w,h).data,alpha=new Uint8ClampedArray(w*h);
  let gone=0,kept=0;
  for(let p=0;p<alpha.length;p++){alpha[p]=d[p*4+3];if(alpha[p]<30)gone++;else if(alpha[p]>220)kept++}
  if(gone<w*h*.005||kept<w*h*.005)return false;
  setMask(photo,alpha);
  return true;
}

/* ── 影子：去背的商品直接貼在底色上會像浮在半空。找出商品碰到地板的那條線（幾隻腳連起來），
   沿著那條線畫一圈模糊的深色：貼著腳的深、外面的淡 ── */
const SHADOW=200; // 影子本來就是糊的，算小張的再放大就好
function floorLine(layer){
  const s=SHADOW,ctx=pixelCtx(makeCanvas(s,s));
  ctx.drawImage(layer,0,0,s,s);
  const d=ctx.getImageData(0,0,s,s).data,low=new Int16Array(s).fill(-1);
  let bottom=-1,top=s;
  for(let x=0;x<s;x++)for(let y=s-1;y>=0;y--)if(d[(y*s+x)*4+3]>120){low[x]=y;bottom=Math.max(bottom,y);break}
  for(let y=0;y<s&&top===s;y++)for(let x=0;x<s;x++)if(d[(y*s+x)*4+3]>120){top=y;break}
  if(bottom<0)return null;
  // 只看靠近最底下的（桌面、椅背不算），再取外圍的那幾點連成一條線
  const reachUp=Math.max(4,(bottom-top)*.2),hull=[];
  for(let x=0;x<s;x++){
    if(low[x]<bottom-reachUp)continue;
    while(hull.length>1){
      const [ax,ay]=hull[hull.length-2],[bx,by]=hull[hull.length-1];
      if((bx-ax)*(low[x]-ay)-(by-ay)*(x-ax)<=0)break;
      hull.pop();
    }
    hull.push([x,low[x]]);
  }
  return hull.length>1?hull:null;
}
function blurAlpha(a,s,r){
  const out=new Float32Array(a.length);
  for(let pass=0;pass<3;pass++)for(const [step,line] of [[1,s],[s,1]]){
    for(let k=0;k<s;k++){
      const at=i=>a[k*line+clamp(i,0,s-1)*step];
      let sum=0;
      for(let i=-r;i<=r;i++)sum+=at(i);
      for(let i=0;i<s;i++){out[k*line+i*step]=sum/(2*r+1);sum+=at(i+r+1)-at(i-r)}
    }
    a.set(out);
  }
  return a;
}
function drawShadow(ctx,layer,N,strength){
  const line=floorLine(layer),s=SHADOW;
  if(!line)return;
  const x0=line[0][0],x1=line[line.length-1][0],wide=x1-x0;
  // up／down：這圈影子往上、往下多寬；end：左右多出去多少；blur：糊的程度；dark：最深多深
  for(const {up,down,end,blur,dark} of [{up:.075,down:.028,end:.03,blur:6,dark:.42},{up:.018,down:.004,end:0,blur:2,dark:.5}]){
    const c=makeCanvas(s,s),x=pixelCtx(c);
    x.beginPath();
    x.moveTo(x0-wide*end,line[0][1]-wide*up*.5);
    for(const [px,py] of line)x.lineTo(px,py+wide*down);
    x.lineTo(x1+wide*end,line[line.length-1][1]-wide*up*.5);
    for(const [px,py] of [...line].reverse())x.lineTo(px,py-wide*up);
    x.closePath();x.fill();
    const image=x.getImageData(0,0,s,s),d=image.data,a=new Float32Array(s*s);
    for(let p=0;p<a.length;p++)a[p]=d[p*4+3];
    blurAlpha(a,s,Math.max(1,Math.round(blur*Math.max(.5,wide/s*1.4))));
    for(let p=0;p<a.length;p++){d[p*4]=52;d[p*4+1]=38;d[p*4+2]=24;d[p*4+3]=a[p]*dark*strength/100}
    x.putImageData(image,0,0);
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";
    ctx.drawImage(c,0,0,N,N);
  }
}

/* ── 標註：文字、箭頭、尺寸線、圓圈、馬賽克 ─────────────────────────
   座標、大小都是 0～1（占畫面的比例）；每條線外面多描一圈白（或黑），深色、淺色的照片上都看得到 */
const fontOf=(m,px)=>`600 ${px}px ${m.serif?'"Noto Serif TC",serif':'"Noto Sans TC",system-ui,sans-serif'}`;
export const loadMarkFonts=marks=>Promise.all(marks.filter(m=>m.text&&document.fonts?.load).map(m=>document.fonts.load(fontOf(m,40),m.text).catch(()=>{})));
const lightInk=c=>{const {r,g,b}=rgbOf(c);return r*.299+g*.587+b*.114>150};
const measure=pixelCtx(makeCanvas(1,1));
export function textSize(m){
  const lines=String(m.text||"").split("\n"),px=1000;
  measure.font=fontOf(m,px);
  const pad=m.plate?.42:.1;
  return[(Math.max(...lines.map(l=>measure.measureText(l).width))/px+pad*2)*m.size,(lines.length*1.28+(m.plate?.34:0))*m.size];
}
function drawText(ctx,m,U){
  const lines=String(m.text||"").split("\n"),size=m.size*U,[w,h]=textSize(m).map(v=>v*U),x=m.x*U,y=m.y*U;
  ctx.save();
  ctx.globalAlpha=m.alpha??1;
  if(m.plate){
    ctx.fillStyle=lightInk(m.color)?"rgba(38,37,35,.82)":"rgba(255,252,247,.93)";
    roundRect(ctx,x-w/2,y-h/2,w,h,size*.32);ctx.fill();
  }
  ctx.font=fontOf(m,size);
  ctx.textAlign="center";ctx.textBaseline="middle";ctx.lineJoin="round";
  lines.forEach((line,i)=>{
    const ly=y+(i-(lines.length-1)/2)*size*1.28+size*.04;
    if(!m.plate){ctx.lineWidth=size*.16;ctx.strokeStyle=lightInk(m.color)?"rgba(38,37,35,.55)":"rgba(255,255,255,.85)";ctx.strokeText(line,x,ly)}
    ctx.fillStyle=m.color;ctx.fillText(line,x,ly);
  });
  ctx.restore();
}
function roundRect(ctx,x,y,w,h,r){
  r=Math.min(r,w/2,h/2);
  ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();
}
function outlined(ctx,color,width,path){
  ctx.save();
  ctx.lineCap=ctx.lineJoin="round";
  for(const [style,extra] of [[lightInk(color)?"rgba(38,37,35,.5)":"rgba(255,255,255,.85)",width*.9],[color,0]]){
    ctx.strokeStyle=ctx.fillStyle=style;ctx.lineWidth=width+extra;
    ctx.beginPath();path();ctx.stroke();
  }
  ctx.restore();
}
function drawMark(ctx,m,U,canvas,origin){
  if(m.t==="text")return drawText(ctx,m,U);
  const x1=m.x1*U,y1=m.y1*U,x2=m.x2*U,y2=m.y2*U;
  if(m.t==="blur"){
    // 馬賽克：把那一塊縮成很少的格子再放大（遮別人的臉、車牌、別家的標籤）
    const x=Math.min(x1,x2)-origin.x,y=Math.min(y1,y2)-origin.y,w=Math.abs(x2-x1),h=Math.abs(y2-y1),block=Math.max(2,.024*U);
    if(w<2||h<2)return;
    const cols=Math.max(1,Math.round(w/block)),rows=Math.max(1,Math.round(h/block)),tiny=makeCanvas(cols,rows),t=tiny.getContext("2d");
    t.imageSmoothingQuality="high";
    t.drawImage(canvas,x,y,w,h,0,0,cols,rows);
    ctx.save();
    ctx.imageSmoothingEnabled=false;
    ctx.drawImage(tiny,Math.min(x1,x2),Math.min(y1,y2),w,h);
    ctx.restore();
    return;
  }
  const width=(m.size||.05)*U*.11,angle=Math.atan2(y2-y1,x2-x1),long=Math.hypot(x2-x1,y2-y1);
  if(m.t==="ring")return outlined(ctx,m.color,width,()=>ctx.ellipse((x1+x2)/2,(y1+y2)/2,Math.abs(x2-x1)/2,Math.abs(y2-y1)/2,0,0,Math.PI*2));
  if(m.t==="arrow"){
    const head=Math.min(long*.45,(m.size||.05)*U*.72);
    return outlined(ctx,m.color,width,()=>{
      ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);
      for(const turn of [-.5,.5]){ctx.moveTo(x2,y2);ctx.lineTo(x2-Math.cos(angle+turn)*head,y2-Math.sin(angle+turn)*head)}
    });
  }
  // 尺寸線：兩頭有短橫線，中間寫尺寸
  const tick=(m.size||.05)*U*.34,tx=-Math.sin(angle)*tick,ty=Math.cos(angle)*tick;
  outlined(ctx,m.color,width*.8,()=>{
    ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);
    for(const [x,y] of [[x1,y1],[x2,y2]]){ctx.moveTo(x-tx,y-ty);ctx.lineTo(x+tx,y+ty)}
  });
  if(m.text)drawText(ctx,{...m,x:(m.x1+m.x2)/2,y:(m.y1+m.y2)/2,plate:true,alpha:1},U);
}

/* ── 畫出來 ─────────────────────────────────────────────────────
   canvas 是正方形。full＝用原圖畫（存檔用）、view＝只看其中一塊（放大來擦邊緣）、
   outside＝方框外面的照片也畫出來（構圖時要看得到裁掉了什麼）、before＝不調色、不去背、不標註（看原圖用）、
   live＝手指還在畫：先不重算邊緣的顏色，畫得比較順，放開手再算、fast＝正在拉調色的滑桿：用小張的畫比較快、ghost＝去掉的背景淡淡地留著（修邊時才知道要補哪裡）。 */
const layers={};
function layerFor(name,N){
  const c=layers[name]||(layers[name]=makeCanvas(N,N));
  if(c.width!==N){c.width=N;c.height=N}
  return c;
}
function placed(name,N,image,photo,m,U,ox,oy){
  const layer=layerFor(name,N),L=pixelCtx(layer);
  L.globalCompositeOperation="source-over";
  L.setTransform(1,0,0,1,0,0);L.clearRect(0,0,N,N);
  L.setTransform(m.a*U,m.b*U,m.c*U,m.d*U,m.e*U-ox,m.f*U-oy);
  L.imageSmoothingEnabled=true;L.imageSmoothingQuality="high";
  L.drawImage(image,-photo.iw/2,-photo.ih/2,photo.iw,photo.ih);
  return layer;
}
// 預覽用的照片：先把顏色調好存著，移動、縮放、擦邊緣的時候就不用每次重算；調色、去背有變才重做
const SMALL=900;
function tunedPreview(photo,e,close,live){
  const {width,height}=photo.work,k=close?1:Math.min(1,SMALL/Math.max(width,height)),slot=close?"close":"far";
  const plain=photo.mask?null:photo.plain,key=[JSON.stringify(e.adj),plain?e.bg:"",photo.mask?photo.rev:0].join("|");
  if(!needsTone(e.adj)&&!photo.mask&&(!plain||near(plain,rgbOf(e.bg))<=1))return photo.work;
  const kept=(photo.kept||(photo.kept={}))[slot];
  if(kept&&(kept.key===key||live&&kept.cut===!!photo.mask))return kept.canvas;
  const w=Math.round(width*k),h=Math.round(height*k),canvas=kept?.canvas||makeCanvas(w,h),ctx=pixelCtx(canvas);
  ctx.globalCompositeOperation="copy";ctx.imageSmoothingQuality="high";
  ctx.drawImage(photo.work,0,0,w,h);
  const image=ctx.getImageData(0,0,w,h);
  let alpha=null;
  if(photo.mask){
    const c=pixelCtx(makeCanvas(w,h));
    c.drawImage(photo.mask,0,0,w,h);
    const a=c.getImageData(0,0,w,h).data;
    alpha=new Uint8ClampedArray(w*h);
    for(let p=0;p<alpha.length;p++)alpha[p]=a[p*4+3];
  }
  tunePixels(image.data,w,h,{adj:e.adj,alpha,plain,bg:e.bg,scale:close?1:.75});
  ctx.putImageData(image,0,0);
  photo.kept[slot]={key,canvas,cut:!!photo.mask};
  return canvas;
}
export function renderPhoto(canvas,photo,e,{full=false,view=null,outside=false,before=false,live=false,fast=false,ghost=false}={}){
  const N=canvas.width,ctx=canvas.getContext("2d"),k=view?.k||1,U=N*k,ox=(view?.x||0)*U,oy=(view?.y||0)*U;
  const m=placeOf(photo,e),cut=!before&&photo.mask,name=full?"full":"preview";
  let layer;
  if(full){
    layer=placed(name,N,photo.img,photo,m,U,ox,oy);
    const plain=cut?null:photo.plain,L=pixelCtx(layer);
    L.setTransform(1,0,0,1,0,0);
    if(cut||needsTone(e.adj)||plain&&near(plain,rgbOf(e.bg))>1){
      const image=L.getImageData(0,0,N,N),d=image.data;
      let alpha=null;
      if(cut){
        const a=pixelCtx(placed("mask",N,photo.mask,photo,m,U,ox,oy)).getImageData(0,0,N,N).data;
        alpha=new Uint8ClampedArray(N*N);
        for(let p=0;p<alpha.length;p++)alpha[p]=a[p*4+3];
      }
      tunePixels(d,N,N,{adj:e.adj,alpha,plain,bg:e.bg,scale:Math.min(1,N/OUT)});
      if(alpha)for(let p=0;p<alpha.length;p++)d[p*4+3]=Math.min(d[p*4+3],alpha[p]);
      L.putImageData(image,0,0);
    }
  }else{
    const close=!fast&&e.z*k*N>SMALL*1.15;
    layer=placed(name,N,before?photo.work:tunedPreview(photo,e,close,live),photo,m,U,ox,oy);
    if(cut){
      const L=pixelCtx(layer);
      L.globalCompositeOperation="destination-in";
      L.drawImage(photo.mask,-photo.iw/2,-photo.ih/2,photo.iw,photo.ih);
      L.globalCompositeOperation="source-over";
    }
  }
  const [fw,fh]=e.frame;
  if(!outside&&(fw<.999||fh<.999)){
    const L=pixelCtx(layer),x=(1-fw)/2*U-ox,y=(1-fh)/2*U-oy,w=fw*U,h=fh*U;
    L.setTransform(1,0,0,1,0,0);
    L.clearRect(0,0,N,y);L.clearRect(0,y+h,N,N);L.clearRect(0,0,x,N);L.clearRect(x+w,0,N,N);
  }
  ctx.setTransform(1,0,0,1,0,0);
  ctx.globalAlpha=1;ctx.globalCompositeOperation="source-over";
  ctx.fillStyle=before&&photo.plain?`rgb(${photo.plain.r|0},${photo.plain.g|0},${photo.plain.b|0})`:e.bg;
  ctx.fillRect(0,0,N,N); // 先塗底色：透明的地方存成 JPG 才不會變黑
  if(ghost&&cut){
    ctx.save();
    ctx.globalAlpha=.32;ctx.setTransform(m.a*U,m.b*U,m.c*U,m.d*U,m.e*U-ox,m.f*U-oy);
    ctx.drawImage(photo.work,-photo.iw/2,-photo.ih/2,photo.iw,photo.ih);
    ctx.restore();
  }else if(!before&&e.shadow&&(cut||photo.clear)&&k<=1.01)drawShadow(ctx,layer,N,e.shadow);
  ctx.drawImage(layer,0,0);
  if(before)return canvas;
  ctx.setTransform(1,0,0,1,-ox,-oy);
  for(const m of [...e.marks].sort((a,b)=>(b.t==="blur")-(a.t==="blur")))drawMark(ctx,m,U,canvas,{x:ox,y:oy});
  ctx.setTransform(1,0,0,1,0,0);
  return canvas;
}
const blobOf=(canvas,type,quality)=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("照片存不出來")),type,quality));
// 套用：畫成存檔的大小
export async function exportPhoto(photo,e){
  await loadMarkFonts(e.marks);
  return blobOf(renderPhoto(makeCanvas(OUT,OUT),photo,e,{full:true}),"image/jpeg",.9);
}
export const exportMask=photo=>blobOf(photo.mask,"image/png");
