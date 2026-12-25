/* ── 尺寸示意圖模組（前台商品詳情頁、後台商品編輯共用）──────────────
   兩邊都 import 這個檔案，畫出來的圖一模一樣。每張圖都用同一套斜投影畫成立體
   線稿，自動標出「寬／深／高」；椅子、扶手椅、板凳這類有座面的圖，商品有填座高
   時再多標一段「座高」。

   家具照商品自己的寬深高比例畫（例如寬 60、深 90 的桌子就畫成比較深），沒填的邊用
   這種家具常見的比例補上；畫好之後自動縮放到剛好塞進同樣大小的正方形（寬的碰到
   左右、高的碰到上下），放在一樣大的圖框正中間，所以不管哪一張，大小跟位置都一致。

   新增一種示意圖：在下面 FIGURES 加一筆 {key,label,seat,size,draw}。size 是這種家具
   常見的寬深高（公分，有座面再加座高 SH），商品沒填尺寸時照這個比例畫；draw(s,p)
   用 s.box()／s.line() 把家具畫出來（x＝寬、y＝高、z＝深，單位是公分，先畫後面、
   後畫前面），p 是這件商品的 {W,D,H,SH}，最後回傳 {W,D,H}（有座面再加 seatY）。
   標尺寸的線跟文字會自動加上，後台的選單也會自動多出這個選項。
   ⚠ 改了這個檔案，記得把 index.html、manage.html 裡 import 網址的 ?v= 數字加一，
   不然瀏覽器可能還在用快取裡的舊版。 */

const KX=.48,KY=.28;      // 深度方向往右上 30 度斜、畫成實際長度的 0.55 倍：畫太長的話，正方形的椅面、桌面看起來會像長方形
const FONT=13;
const G=8,T=3;            // 尺寸線離家具的距離、兩端短線的一半長度（圖上的長度，不跟著家具縮放）
const BOX=82;             // 家具縮放到剛好塞進 82×82 的正方形
const SIDE=29,EDGE=24;    // 左右各留 29 給「高」「座高」、上下各留 24 給「寬」；兩邊一樣寬，家具才會在正中間
const VIEW_W=BOX+SIDE*2,VIEW_H=BOX+EDGE*2; // 每張圖的圖框都是 140×130
/* 畫法（2026-12 改版，老闆嫌原本太死板）：線改細、改成深咖啡色；每個面的角都修圓；桌腳、椅腳畫成上粗下細的實心腳；
   椅背、床頭板的上緣是弧形，藤椅的扶手是一條彎的藤管；家具底下多一片淡淡的影子，看起來是放在地上，不是飄著的線框 */
const C={ink:"#3a2f27",front:"#fcf6ec",side:"#eadcc6",top:"#f4e8d6",wood:"#e7d4b8",dim:"#a7714a",label:"#8c491a",far:"#b3a594",shadow:"rgba(120,86,52,.12)"};
const LINE=`stroke="${C.ink}" stroke-width="1" stroke-linejoin="round" stroke-linecap="round"`;
const S={
  front:`fill="${C.front}" ${LINE}`,
  side:`fill="${C.side}" ${LINE}`,
  top:`fill="${C.top}" ${LINE}`,
  wood:`fill="${C.wood}" ${LINE}`,
  farWood:`fill="#efe4d3" stroke="${C.far}" stroke-width="1" stroke-linejoin="round"`,
  leg:`stroke="${C.ink}" stroke-width="1.6" stroke-linecap="round" fill="none"`,
  farLeg:`stroke="${C.far}" stroke-width="1.4" stroke-linecap="round" fill="none"`, // 後面那組腳畫淡一點，前後才分得清楚
  thin:`stroke="${C.ink}" stroke-width=".8" stroke-linecap="round" fill="none"`,
  farThin:`stroke="${C.far}" stroke-width=".8" stroke-linecap="round" fill="none"`,
  knob:`fill="${C.ink}"`,
  dim:`stroke="${C.dim}" stroke-width=".9" stroke-linecap="round"`,
  seatDim:`stroke="${C.label}" stroke-width="1.3" stroke-linecap="round"`,
  label:`fill="${C.label}" font-size="${FONT}" font-weight="600"`
};
const R=1.6; // 面的圓角（圖上的長度）
const r1=n=>Math.round(n*10)/10;
// 水平圓上從角度 a 到 b 的一串點。照斜投影硬算圓會變成歪一邊的橢圓，看起來像盤子斜放，
// 所以直接畫成正的扁橢圓（圓心照投影的位置放，回傳的點已經是畫面上的位置，z 固定 0）
function ring(cx,y,cz,r,a,b,n=28){
  const u=cx+KX*cz,v=y+KY*cz,pts=[];
  for(let i=0;i<=n;i++){const t=a+(b-a)*i/n;pts.push([u+r*1.06*Math.cos(t),v+r*.32*Math.sin(t),0])}
  return pts;
}
// 畫面上的折線 → 每個角修圓的路徑（rad 是圓角大小，邊太短就跟著縮小）
function roundedPath(pts,rad,closed=true){
  const n=pts.length;
  if(n<3||rad<=0)return `M${pts.map(p=>p.map(r1).join(",")).join("L")}${closed?"Z":""}`;
  const at=(a,b,d)=>{const dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy)||1;return [a[0]+dx/L*d,a[1]+dy/L*d]};
  let d="";
  for(let i=0;i<n;i++){
    const p=pts[i];
    if(!closed&&(i===0||i===n-1)){d+=(i?"L":"M")+p.map(r1).join(",");continue}
    const prev=pts[(i-1+n)%n],next=pts[(i+1)%n];
    const rr=Math.min(rad,Math.hypot(p[0]-prev[0],p[1]-prev[1])/2,Math.hypot(next[0]-p[0],next[1]-p[1])/2);
    const a=at(p,prev,rr),b=at(p,next,rr);
    d+=(d?"L":"M")+a.map(r1).join(",")+"Q"+p.map(r1).join(",")+" "+b.map(r1).join(",");
  }
  return d+(closed?"Z":"");
}
// 穿過每一點的平滑曲線（Catmull-Rom 換成貝茲曲線）；smoothSegs 只回傳從第一點接下去的那幾段
function smoothSegs(pts,closed=false){
  const P=i=>pts[closed?(i+pts.length)%pts.length:Math.max(0,Math.min(pts.length-1,i))];
  let d="";
  const last=closed?pts.length:pts.length-1;
  for(let i=0;i<last;i++){
    const p0=P(i-1),p1=P(i),p2=P(i+1),p3=P(i+2);
    const c1=[p1[0]+(p2[0]-p0[0])/6,p1[1]+(p2[1]-p0[1])/6],c2=[p2[0]-(p3[0]-p1[0])/6,p2[1]-(p3[1]-p1[1])/6];
    d+=`C${c1.map(r1).join(",")} ${c2.map(r1).join(",")} ${p2.map(r1).join(",")}`;
  }
  return d;
}
function smoothPath(pts,closed=false){
  if(pts.length<3)return `M${pts.map(p=>p.map(r1).join(",")).join("L")}`;
  return `M${pts[0].map(r1).join(",")}${smoothSegs(pts,closed)}${closed?"Z":""}`;
}

// k：家具的縮放比例（見 buildFigure）；只縮放座標，線的粗細、字的大小不變
function createScene(k=1){
  const parts=[];
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  const grow=(x,y)=>{minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y)};
  const P=([x,y,z])=>{const p=[k*(x+KX*z),-k*(y+KY*z)];grow(...p);return p};
  const s={
    k,
    poly(points,style,rad=R){parts.push(`<path d="${roundedPath(points.map(P),rad)}" ${style}/>`)},
    line(a,b,style){const [x1,y1]=P(a),[x2,y2]=P(b);parts.push(`<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" ${style}/>`)},
    // 平滑曲線（扶手、椅背上緣、橫撐）；closed＋style 有 fill 就是平滑的面
    curve(points,style,closed=false){parts.push(`<path d="${smoothPath(points.map(P),closed)}" ${style}/>`)},
    // 下面是直邊、上面是弧線的板子（椅背、床頭板）：bottom 兩點（左、右），top 是從右到左的上緣點
    arch(bottom,top,style){
      const B=bottom.map(P),Tp=top.map(P),f=p=>p.map(r1).join(",");
      parts.push(`<path d="M${f(B[0])}L${f(B[1])}L${f(Tp[0])}${smoothSegs(Tp)}Z" ${style}/>`);
    },
    // 藤管、圓管：同一條曲線先畫粗的深色、再畫細的木色，看起來像有外框的一根管子
    tube(points,w=3.4){const d=smoothPath(points.map(P));parts.push(`<path d="${d}" fill="none" stroke="${C.ink}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${C.wood}" stroke-width="${w-1.8}" stroke-linecap="round" stroke-linejoin="round"/>`)},
    // 上粗下細的實心腳（桌腳、椅腳）：a 是上端、b 是落地點，w0／w1 是上下的粗細（圖上的長度）
    taper(a,b,w0=3,w1=1.9,far=false){
      const [x1,y1]=P(a),[x2,y2]=P(b),dx=x2-x1,dy=y2-y1,L=Math.hypot(dx,dy)||1,nx=-dy/L,ny=dx/L;
      const pts=[[x1+nx*w0/2,y1+ny*w0/2],[x2+nx*w1/2,y2+ny*w1/2],[x2-nx*w1/2,y2-ny*w1/2],[x1-nx*w0/2,y1-ny*w0/2]];
      parts.push(`<path d="${roundedPath(pts,.7)}" ${far?S.farWood:S.wood}/>`);
    },
    dot(at,r=1.1,style=S.knob){const [x,y]=P(at);parts.push(`<circle cx="${r1(x)}" cy="${r1(y)}" r="${r}" ${style}/>`)},
    // 地上的淡影子：腳底那一圈（cx,cz 是中心、rw,rd 是寬深方向的半徑）；不算進家具的範圍
    shadow(cx,cz,rw,rd){
      const pts=[];for(let i=0;i<24;i++){const t=i/24*Math.PI*2;pts.push([k*(cx+rw*Math.cos(t)+KX*(cz+rd*Math.sin(t))),-k*(KY*(cz+rd*Math.sin(t)))])}
      parts.unshift(`<path d="${smoothPath(pts,true)}" fill="${C.shadow}"/>`);
    },
    // 實心方塊：只畫看得到的正面、右側、頂面；rad 是圓角
    box(x,y,z,w,h,d,rad=R){
      s.poly([[x,y,z],[x+w,y,z],[x+w,y+h,z],[x,y+h,z]],S.front,rad);
      s.poly([[x+w,y,z],[x+w,y,z+d],[x+w,y+h,z+d],[x+w,y+h,z]],S.side,rad);
      s.poly([[x,y+h,z],[x+w,y+h,z],[x+w,y+h,z+d],[x,y+h,z+d]],S.top,rad);
    },
    // 圓盤（圓椅面、圓底座的頂面）：水平的圓，圓心 (cx,y,cz)、半徑 r
    disc(cx,y,cz,r,style=S.top){parts.push(`<path d="${smoothPath(ring(cx,y,cz,r,0,Math.PI*2,24).slice(0,24).map(P),true)}" ${style}/>`)},
    // 圓柱：側面只畫看得到的前半圈，再蓋上頂面
    cyl(cx,y,cz,r,h){
      s.poly([...ring(cx,y,cz,r,Math.PI,Math.PI*2),...ring(cx,y+h,cz,r,0,-Math.PI)],S.front,.6);
      s.disc(cx,y+h,cz,r);
    },
    inner(){return parts.join("")},
    label(at,dx,dy,text,anchor){
      const [px,py]=P(at),x=px+dx,y=py+dy,w=FONT*text.length;
      const left=anchor==="end"?x-w:anchor==="middle"?x-w/2:x;
      grow(left,y-FONT*.9);grow(left+w,y+FONT*.2);
      parts.push(`<text x="${r1(x)}" y="${r1(y)}" text-anchor="${anchor}" ${S.label}>${text}</text>`);
    },
    // 直書（一字一行）：座高寫在直的尺寸線旁邊，比橫寫省下左右的寬度，左右留白才能跟另一邊一樣
    stackLabel(at,dx,text){
      const [px,py]=P(at),x=px+dx,chars=[...text],step=FONT*1.1;
      const top=py-(step*(chars.length-1)+FONT)/2;
      grow(x-FONT/2,top);grow(x+FONT/2,top+step*(chars.length-1)+FONT);
      parts.push(`<text text-anchor="middle" ${S.label}>${chars.map((c,i)=>`<tspan x="${r1(x)}" y="${r1(top+FONT*.88+step*i)}">${c}</tspan>`).join("")}</text>`);
    },
    bbox(){return {minX,maxX,minY,maxY}},
    // geo：家具本身（不含尺寸線）的範圍，家具的中心就是圖框的正中間；
    // 萬一哪天標示超出圖框，上下（或左右）一起放大，家具還是在正中間
    svg(key,geo){
      const cx=(geo.minX+geo.maxX)/2,cy=(geo.minY+geo.maxY)/2;
      const w=Math.max(VIEW_W,2*Math.max(cx-minX,maxX-cx)+4),h=Math.max(VIEW_H,2*Math.max(cy-minY,maxY-cy)+4);
      return `<svg data-figure="${key}" viewBox="${r1(cx-w/2)} ${r1(cy-h/2)} ${r1(w)} ${r1(h)}" width="${r1(w)}" height="${r1(h)}" aria-hidden="true" focusable="false">${parts.join("")}</svg>`;
    }
  };
  return s;
}

// 寬標在正面下緣、深標在右側下緣、高標在右後方（跟深接在同一個角），座高標在左前方（直書）
function addDims(s,{W,D,H,seatY},k){
  const g=G/k,t=T/k; // 換回家具的座標單位，縮放之後畫面上的距離才一樣
  s.line([0,0,-g],[W,0,-g],S.dim);s.line([0,0,-g-t],[0,0,-g+t],S.dim);s.line([W,0,-g-t],[W,0,-g+t],S.dim);
  s.label([W/2,0,-g],0,FONT+1,"寬","middle");
  s.line([W+g,0,0],[W+g,0,D],S.dim);s.line([W+g-t,0,0],[W+g+t,0,0],S.dim);s.line([W+g-t,0,D],[W+g+t,0,D],S.dim);
  s.label([W+g,0,D/2],6,FONT/2+3,"深","start");
  s.line([W+g,0,D],[W+g,H,D],S.dim);s.line([W+g-t,H,D],[W+g+t,H,D],S.dim);
  s.label([W+g,H/2,D],6,FONT/2-1,"高","start");
  if(seatY!=null){
    s.line([-g,0,0],[-g,seatY,0],S.seatDim);s.line([-g-t,0,0],[-g+t,0,0],S.seatDim);s.line([-g-t,seatY,0],[-g+t,seatY,0],S.seatDim);
    s.stackLabel([-g,seatY/2,0],-6-FONT/2,"座高");
  }
}

// 地上的影子：照家具的寬深畫一片淡淡的橢圓
const groundShadow=(s,W,D)=>s.shadow(W/2,D/2,W*.58,D*.62);
// 弧形上緣的板子（椅背、床頭板）：正面一片，上緣中間比兩邊高 arc
function archPanel(s,x,y,z,w,h,arc,style=S.front){
  const top=[];
  for(let i=10;i>=0;i--){const u=i/10;top.push([x+w*u,y+h-arc+arc*Math.sin(Math.PI*u),z])}
  s.arch([[x,y,z],[x+w,y,z]],top,style);
}

// 鋁架：四支立柱＋層板，中間夾著有拉門的箱子；boxes 是每個箱子的 [底, 頂]（佔總高的比例）
function boxRack(s,{W,D,H},boxes){
  const t=Math.max(H*.022,1),e=Math.min(W,D)*.03;
  groundShadow(s,W,D);
  for(const x of [e,W-e])s.line([x,0,D-e],[x,H,D-e],S.farLeg);
  if(boxes[0][0]>.2)s.box(0,H*.06,0,W,t,D,.8);
  for(const [a,b] of boxes){
    s.box(0,H*a,0,W,H*(b-a),D,2.2);
    s.line([W/2,H*a+H*.02,0],[W/2,H*b-H*.02,0],S.thin);
    for(const x of [W*.42,W*.58])s.dot([x,H*(a+b)/2,0],1);
  }
  s.box(0,H-t,0,W,t,D,.8);
  for(const x of [e,W-e])s.line([x,0,e],[x,H,e],S.leg);
  return {W,D,H};
}

const FIGURES=[
  {key:"table",label:"桌子",size:{W:120,D:60,H:75},draw(s,{W,D,H}){
    // 桌面有厚度、四邊稍微超出桌腳；桌面下一圈牙板；腳上粗下細
    const t=Math.max(H*.045,1.6),i=Math.min(W,D)*.07,a=Math.max(H*.08,2);
    groundShadow(s,W,D);
    for(const [x,z] of [[i,D-i],[W-i,D-i]])s.taper([x,H-t,z],[x,0,z],2.6,1.6,true);
    s.box(i,H-t-a,i,W-2*i,a,D-2*i,1);
    for(const [x,z] of [[i,i],[W-i,i]])s.taper([x,H-t-a,z],[x,0,z],3,1.9);
    s.box(0,H-t,0,W,t,D,2.2);
    return {W,D,H};
  }},
  {key:"folding",label:"摺疊桌",size:{W:90,D:60,H:75},draw(s,{W,D,H}){
    // 剪刀腳：前後各一組交叉、腳底一根橫桿；後面那組畫淡一點
    const t=Math.max(H*.045,1.6),i=Math.min(W,D)*.07,y=H-t;
    groundShadow(s,W,D);
    s.line([i,0,D-i],[W-i,y,D-i],S.farLeg);s.line([W-i,0,D-i],[i,y,D-i],S.farLeg);
    s.line([i,0,i],[i,0,D-i],S.farThin);s.line([W-i,0,i],[W-i,0,D-i],S.thin);
    s.line([W/2,y/2,D-i],[W/2,y/2,i],S.thin);
    s.line([i,0,i],[W-i,y,i],S.leg);s.line([W-i,0,i],[i,y,i],S.leg);
    s.dot([W/2,y/2,i],1.3);
    s.box(0,y,0,W,t,D,2.2);
    return {W,D,H};
  }},
  {key:"chair",label:"椅子",seat:true,size:{W:44,D:46,H:85,SH:45},draw(s,{W,D,H,SH}){
    // 椅背：後腳往上延伸成立柱，上面一片弧形靠背；腳之間有橫撐；椅面厚一點、角修圓
    const t=Math.max(H*.05,1.8),i=W*.07,bt=Math.max(D*.05,1.2),b0=SH+(H-SH)*.42,y=SH*.28;
    groundShadow(s,W,D);
    for(const x of [i,W-i])s.taper([x,H-(H-SH)*.05,D-i],[x,0,D-i],2.4,1.7,true);
    s.line([i,y,D-i],[W-i,y,D-i],S.farThin);
    archPanel(s,i*.4,b0,D-i,W-i*.8,H-b0,(H-b0)*.18);
    s.line([i,y,i],[i,y,D-i],S.thin);s.line([W-i,y,i],[W-i,y,D-i],S.thin);
    for(const x of [i,W-i])s.taper([x,SH-t,i],[x,0,i],2.8,1.9);
    s.box(0,SH-t,0,W,t,D,2.6);
    return {W,D,H,seatY:SH};
  }},
  {key:"armchair",label:"扶手椅",seat:true,size:{W:60,D:62,H:100,SH:42},draw(s,{W,D,H,SH}){
    // 藤椅：高的弧形靠背、兩側一條從靠背彎下來接到前腳的藤管扶手、椅面厚一點
    const t=Math.max(H*.055,2),i=W*.06,A=SH+(H-SH)*.38,zb=D*.86;
    groundShadow(s,W,D);
    for(const x of [i,W-i])s.taper([x,SH,D-i],[x,0,D-i],2.6,1.8,true);
    archPanel(s,W*.04,SH+(H-SH)*.04,zb,W*.92,(H-SH)*.96,(H-SH)*.16);
    s.tube([[i,A,zb],[i,A+(H-SH)*.02,D*.45],[i,A-(H-SH)*.02,D*.12],[i,SH+(A-SH)*.45,D*.04],[i,SH,D*.06]]);
    for(const x of [i,W-i])s.taper([x,SH-t,i],[x,0,i],3,2);
    s.box(0,SH-t,0,W,t,D,3);
    s.tube([[W-i,A,zb],[W-i,A+(H-SH)*.02,D*.45],[W-i,A-(H-SH)*.02,D*.12],[W-i,SH+(A-SH)*.45,D*.04],[W-i,SH,D*.06]]);
    return {W,D,H,seatY:SH};
  }},
  {key:"foldchair",label:"折疊椅",seat:true,size:{W:42,D:46,H:78,SH:45},draw(s,{W,D,H,SH,noBack,round}){
    // 左右兩側各一組交叉腳（從側面看是 X）：上端接在椅面底下、下端落地；左邊那組被椅子擋在後面，畫淡一點。
    // 沒有椅背的折疊椅（總高跟座高一樣）不畫椅背；品名有「圓」的畫圓椅面
    const t=Math.max(H*.05,1.8),top=noBack?H:SH,y=top-t,bh=(H-SH)*.55;
    groundShadow(s,W,D);
    if(round){
      // 圓椅面：腳往內縮，上端才會落在椅面的圓裡面
      const r=Math.min(W,D)/2,cx=W/2,cz=D/2,q=r*.65,bt=Math.max(D*.06,1.2);
      const e=D*.06; // 腳落地的位置照商品的深度張開（深比椅面大的折疊椅，腳本來就往前後撐開）
      const cross=(x,style)=>{s.line([x,0,e],[x,y,cz+q],style);s.line([x,0,D-e],[x,y,cz-q],style)};
      cross(cx-r*.4,S.farLeg);
      if(!noBack){
        const zb=cz+r*.55; // 椅背立柱接在椅面後緣的圓裡面
        for(const x of [cx-r*.6,cx+r*.6])s.line([x,SH,zb],[x,H-t,zb],S.leg);
        archPanel(s,cx-r*.72,H-bh,zb,r*1.44,bh,bh*.22);
      }
      cross(cx+r*.4,S.leg);
      s.dot([cx+r*.4,y*.5,cz],1.2);
      s.cyl(cx,y,cz,r,t);
      return {W,D,H,seatY:top};
    }
    const i=W*.07;
    const cross=(x,style)=>{s.line([x,0,i],[x,y,D-i],style);s.line([x,0,D-i],[x,y,i],style)};
    cross(i,S.farLeg);
    if(!noBack){
      for(const x of [i,W-i])s.line([x,SH,D-i],[x,H-t,D-i],S.leg);
      archPanel(s,0,H-bh,D-i,W,bh,bh*.22);
    }
    s.box(0,y,0,W,t,D,2.4);
    cross(W-i,S.leg);
    s.dot([W-i,y*.5,D/2],1.2);
    return {W,D,H,seatY:top};
  }},
  {key:"roundstool",label:"圓凳",seat:true,size:{W:30,D:30,H:50},draw(s,{W,D,H}){
    // 圓椅面＋四支往外張開的腳，腳中間一圈橫撐
    const t=Math.max(H*.08,2),r=Math.min(W,D)/2,cx=W/2,cz=D/2,yr=H*.32;
    groundShadow(s,W*.9,D*.9);
    const at=(rad,deg,y)=>ring(cx,y,cz,rad,deg*Math.PI/180,deg*Math.PI/180,1)[0];
    const leg=(deg,far)=>{const top=at(r*.62,deg,H-t),foot=at(r*.98,deg,0);s.taper([top[0],top[1],0],[foot[0],foot[1],0],far?2.2:2.6,far?1.6:1.8,far)};
    leg(60,true);leg(120,true);
    s.curve(ring(cx,yr,cz,r*.8,Math.PI*1.05,Math.PI*1.95,16),S.farThin);
    leg(212);leg(328);
    s.curve(ring(cx,yr,cz,r*.8,Math.PI*.05,Math.PI*.95,16),S.thin);
    s.cyl(cx,H-t,cz,r,t);
    return {W,D,H,seatY:H};
  }},
  {key:"stool",label:"板凳",seat:true,size:{W:36,D:27,H:45},draw(s,{W,D,H}){
    // 板凳：厚的凳面、四支往外張開的腳、腳之間有橫撐
    const t=Math.max(H*.09,2),i=Math.min(W,D)*.14,sp=Math.min(W,D)*.08,y=H*.3;
    groundShadow(s,W*1.05,D);
    for(const [x,z,fx] of [[i,D-i,-sp],[W-i,D-i,sp]])s.taper([x,H-t,z],[x+fx,0,z+sp*.5],2.4,1.7,true);
    s.line([i-sp*.7,y,D-i],[W-i+sp*.7,y,D-i],S.farThin);
    s.line([i-sp*.7,y,i],[i-sp*.7,y,D-i],S.thin);s.line([W-i+sp*.7,y,i],[W-i+sp*.7,y,D-i],S.thin);
    for(const [x,z,fx] of [[i,i,-sp],[W-i,i,sp]])s.taper([x,H-t,z],[x+fx,0,z-sp*.5],2.8,1.9);
    s.line([i-sp*.7,y,i],[W-i+sp*.7,y,i],S.thin);
    s.box(0,H-t,0,W,t,D,2.6);
    return {W,D,H,seatY:H};
  }},
  {key:"rack",label:"層架",size:{W:60,D:35,H:120},draw(s,{W,D,H}){
    const t=Math.max(H*.02,1),e=Math.min(W,D)*.03;
    groundShadow(s,W,D);
    for(const x of [e,W-e])s.line([x,0,D-e],[x,H,D-e],S.farLeg);
    for(const y of [H*.06,H*.37,H*.68,H-t])s.box(0,y,0,W,t,D,.8);
    for(const x of [e,W-e])s.line([x,0,e],[x,H,e],S.leg);
    return {W,D,H};
  }},
  {key:"rackbox",label:"單箱架",size:{W:57,D:38,H:86},draw(s,p){return boxRack(s,p,[[.44,.8]])}},
  {key:"rackbox2",label:"雙箱架",size:{W:39,D:40,H:84},draw(s,p){return boxRack(s,p,[[.1,.42],[.5,.82]])}},
  {key:"cabinet",label:"櫃子",size:{W:80,D:40,H:90},draw(s,{W,D,H}){
    // 櫃子：最上面一層抽屜、下面兩片門，圓把手；頂板稍微超出櫃身、底下四支短腳
    const f=Math.max(H*.05,1.5),ov=Math.min(W,D)*.02,top=Math.max(H*.035,1.2),body=H-f-top,dr=body*.22,m=W/2;
    groundShadow(s,W,D);
    for(const x of [W*.05,W*.95])s.taper([x,f,D*.9],[x,0,D*.9],2.2,1.6,true);
    s.box(0,f,0,W,body,D,1.4);
    s.box(-ov,H-top,-ov,W+ov*2,top,D+ov*2,1.6);
    s.line([W*.03,H-top-dr,0],[W*.97,H-top-dr,0],S.thin);
    s.line([m,f+body*.03,0],[m,H-top-dr-body*.03,0],S.thin);
    s.dot([m,H-top-dr/2,0],1.2);
    for(const x of [m-W*.07,m+W*.07])s.dot([x,f+(body-dr)*.55,0],1.2);
    for(const x of [W*.05,W*.95])s.taper([x,f,D*.1],[x,0,D*.1],2.4,1.7);
    return {W,D,H};
  }},
  {key:"bed",label:"床",size:{W:150,D:190,H:90},draw(s,{W,D,H}){
    // 床：弧形床頭板、床架、厚床墊（角修得比較圓）、兩顆枕頭
    const hb=Math.max(D*.04,3),base=Math.min(H*.3,D*.18),m=Math.min(H*.22,base*.8);
    groundShadow(s,W,D);
    archPanel(s,0,0,D-hb,W,H,H*.12,S.side);
    archPanel(s,0,0,D-hb*.2,W,H,H*.12,S.front);
    s.box(0,0,0,W,base,D-hb,1.4);
    s.box(W*.02,base,D*.01,W*.96,m,D-hb-D*.02,4);
    for(const x of [W*.1,W*.53])s.box(x,base+m,D-hb-D*.17,W*.37,m*.55,D*.13,3.4);
    return {W,D,H};
  }},
  {key:"box",label:"方塊",size:{W:60,D:40,H:60},draw(s,{W,D,H}){
    groundShadow(s,W,D);
    s.box(0,0,0,W,H,D,2.4);
    return {W,D,H};
  }}
];

// 後台選單用的清單（順序就是選單上的順序）
export const DIM_FIGURES=FIGURES.map(({key,label,seat})=>({key,label,seat:!!seat}));

// 這件商品的比例：有填的寬深高照填的，沒填的照這種家具常見的比例補（依已填的邊等比例放大縮小）；
// 太扁、太細的邊畫不出來，每邊至少是最長邊的 1/5；座高沒填就照常見的比例
function figureParams(fig,dims={}){
  const def=fig.size,keys=["W","D","H"],given={W:dims.w,D:dims.d,H:dims.h};
  const known=keys.filter(k=>given[k]>0);
  const scale=known.length?known.reduce((sum,k)=>sum+given[k]/def[k],0)/known.length:1;
  const p={};
  for(const k of keys)p[k]=given[k]>0?given[k]:def[k]*scale;
  const longest=Math.max(p.W,p.D,p.H);
  for(const k of keys)p[k]=Math.max(p[k],longest*.2);
  p.noBack=isBackless(dims);
  p.round=/圓/.test(dims.name||"")&&!/圓背/.test(dims.name||"");
  if(def.SH)p.SH=Math.min(Math.max(dims.seat>0?dims.seat:def.SH/def.H*p.H,p.H*.2),p.H*.9);
  return p;
}

function buildFigure(fig,seat,dims){
  const p=figureParams(fig,dims);
  // 先照原本的大小畫一次量出家具的範圍，算出縮放比例，讓家具剛好塞進 BOX×BOX
  const probe=createScene();
  fig.draw(probe,p);
  const b=probe.bbox();
  const k=BOX/Math.max(b.maxX-b.minX,b.maxY-b.minY);
  const s=createScene(k);
  const size=fig.draw(s,p);
  const geo=s.bbox();
  addDims(s,{...size,seatY:seat&&fig.seat?size.seatY:null},k);
  return s.svg(fig.key,geo);
}

// seat：商品有座高時傳 true，有座面的圖（椅子、扶手椅、板凳）會多標一段座高
// dims：這件商品的 {w,d,h,seat}（公分數字，見 figureDimsOf）；不給就用這種家具常見的比例
export function dimFigureSvg(key,{seat=false,dims}={}){
  const fig=FIGURES.find(f=>f.key===key);
  return fig?buildFigure(fig,seat,dims):"";
}

/* ── 尺寸對照圖：家具、160 公分的大人、一般房門（門片 90×210）用同一個比例畫在一起 ──
   單位是公分：x 往右、地板是 y=0、往上是負的。文字的大小也是公分，圖縮小時會跟著縮小，
   所以 viewBox 要照畫面上大概多寬去抓（sizeCompareSvg 是商品頁的照片格，sizeLineupSvg 是收藏清單）。 */
const SCENE_LINE=`stroke="${C.ink}" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round"`;
// 一件家具照實際公分畫：回傳圖形和它佔的範圍
function figureAtScale({key,dims}){
  const fig=FIGURES.find(f=>f.key===key)||FIGURES.at(-1),s=createScene(1);
  fig.draw(s,figureParams(fig,dims));
  return {inner:s.inner(),box:s.bbox()};
}
// 160 公分的人，x 是身體中線
function personSvg(x){
  const skin="#efd2b4",top="#c9793f";
  const arm=side=>["#3a2f27 9",`${top} 6.8`].map(v=>{const [c,w]=v.split(" "),k=side;return `<path d="M${18.5*k},-122C${24*k},-108 ${25.5*k},-92 ${23.5*k},-75" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`}).join("");
  return `<g transform="translate(${r1(x)} 0)"><ellipse cx="3" cy="-1" rx="25" ry="4.5" fill="${C.shadow}"/>`
    +`<path d="M-12,0c0,-4 2,-6 5,-7h6v7zM2,0v-7h6c3,1 6,3 6,7z" fill="${C.ink}"/>`
    +`<path d="M-15,-82C-15,-55 -13,-30 -10,-6H-1.4L0,-64L1.8,-6H10.4C13,-30 15,-55 15,-82z" fill="#4f5d3a" ${SCENE_LINE}/>${arm(-1)}${arm(1)}`
    +`<circle cx="-23.3" cy="-71" r="4" fill="${skin}" ${SCENE_LINE}/><circle cx="23.3" cy="-71" r="4" fill="${skin}" ${SCENE_LINE}/>`
    +`<path d="M-4.4,-142V-128H4.4V-142z" fill="#e4c09c" ${SCENE_LINE}/>`
    +`<path d="M-6,-131C-13,-130 -19,-128 -21,-122C-20,-108 -17,-94 -16.5,-78C-6,-75 6,-75 16.5,-78C17,-94 20,-108 21,-122C19,-128 13,-130 6,-131C3,-127 -3,-127 -6,-131z" fill="${top}" ${SCENE_LINE}/>`
    +`<path d="M-10,-146C-12,-139 -11,-135 -8.5,-134H8.5C11,-135 12,-139 10,-146z" fill="${C.ink}"/>`
    +`<path d="M-8.6,-149C-8.6,-141 -5,-136 0,-136C5,-136 8.6,-141 8.6,-149C8.6,-155 -8.6,-155 -8.6,-149z" fill="${skin}" ${SCENE_LINE}/>`
    +`<path d="M-10.4,-143C-13,-156 -7,-160 0,-160C7,-160 13,-156 10.4,-143C9.6,-148 8,-151 5,-152.5C0,-150.5 -5,-150.5 -7.6,-152C-9,-150 -10,-147 -10.4,-143z" fill="${C.ink}" ${SCENE_LINE}/></g>`;
}
// 一般房門，x 是門框左邊
function doorSvg(x){
  return `<g transform="translate(${r1(x)} 0)"><path d="M0,0V-216H100V0H95V-211H5V0z" fill="#d9c3a2" ${SCENE_LINE}/><path d="M5,0V-211H95V0z" fill="${C.front}" ${SCENE_LINE}/>`
    +`<path d="M17,-196H83V-118H17zM17,-104H83V-16H17z" fill="none" stroke="${C.far}" stroke-width="1"/><circle cx="87" cy="-100" r="2.6" fill="${C.ink}"/></g>`;
}
const sceneEsc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const sceneText=(x,y,size,text,weight=500)=>`<text x="${r1(x)}" y="${r1(y)}" font-size="${size}" font-weight="${weight}" fill="${C.ink}" text-anchor="middle">${sceneEsc(text)}</text>`;
// 商品頁：房門、大人、這件排在一起，下面寫名稱和高度。item＝{key,dims}
export function sizeCompareSvg(item,{door,person,mine,alt}){
  const {inner,box}=figureAtScale(item),w=box.maxX-box.minX,left=198,width=left+w+16;
  // 圖框大約是正方形：太寬的家具（長桌、雙人床）字跟著放大，縮小之後大小才差不多
  const top=Math.max(216,-box.minY)+14,f=Math.max(12,width/25),height=top+f*2.9;
  const name=(x,label,h)=>sceneText(x,f*1.35,f,label,600)+sceneText(x,f*2.5,f*.86,`${h} cm`);
  return `<svg class="cmp-svg" viewBox="0 ${r1(-top)} ${r1(width)} ${r1(height)}" role="img" aria-label="${sceneEsc(alt)}"><path d="M0,0H${r1(width)}" stroke="${C.ink}" stroke-width="1.2"/>${doorSvg(16)}${personSvg(157)}`
    +`<g transform="translate(${r1(left-box.minX)} 0)">${inner}</g>${name(66,door,210)}${name(157,person,160)}${name(left+w/2,mine,item.dims.h)}</svg>`;
}
// 收藏清單：大人＋清單上的每一件排一排，下面寫是第幾項。items＝[{key,dims,label}]
export function sizeLineupSvg(items,{person,alt}){
  const figs=items.map(it=>({...it,...figureAtScale(it)})),gap=20;
  let x=gap+54+gap,top=166,out="";
  const labels=[[gap+27,person]];
  for(const {inner,box,label} of figs){
    out+=`<g transform="translate(${r1(x-box.minX)} 0)">${inner}</g>`;
    labels.push([x+(box.maxX-box.minX)/2,label]);
    x+=box.maxX-box.minX+gap;top=Math.max(top,6-box.minY);
  }
  const f=Math.max(11,x/27);
  return `<svg class="lineup-svg" viewBox="0 ${r1(-top)} ${r1(x)} ${r1(top+f*1.8)}" role="img" aria-label="${sceneEsc(alt)}"><path d="M0,0H${r1(x)}" stroke="${C.ink}" stroke-width="1.2"/>`
    +`<path d="M${gap*.4},-160H${r1(x-gap*.4)}" stroke="${C.dim}" stroke-width=".9" stroke-dasharray="1 5" stroke-linecap="round"/>${personSvg(gap+27)}${out}${labels.map(([cx,t])=>sceneText(cx,f*1.4,f,t)).join("")}</svg>`;
}

// 商品的寬深高（後台填的文字）＋規格列 → 示意圖要用的比例；範圍（例如 81~93）用最大值，讀不懂的當作沒填
// name：品名，自動選圖時用來分辨圓凳、折疊椅、吧檯椅這些同一個分類裡長得不一樣的家具
export function figureDimsOf(dimensions,specs,name=""){
  const num=v=>{const d=parseDim(v);return d&&d.text===undefined?d.max:0};
  const i=findSeatSpecIndex(specs);
  return {w:num(dimensions?.width),d:num(dimensions?.depth),h:num(dimensions?.height),seat:i>=0?num(specs[i].h):0,name:String(name||"")};
}

// 「自動」：先依子分類（對不上再看主分類）的名稱決定大類，再用品名跟尺寸微調：
// 沒有椅背的椅子畫成凳子（品名有「圓」就用圓凳）、品名有「箱」的鋁架用附箱的圖。圖刻意畫得簡單，只求大致像。
// 大類：摺疊桌用交叉腳的摺疊桌圖；床邊桌要算桌子，所以「桌」排在「床」前面；
// 床架的「架」不能當成層架，所以「床」排在「架」前面；「鞋櫃/架」這種兩個字都有的算層架
function categoryFigureKey(subName,mainName){
  for(const name of [subName,mainName]){
    if(!name)continue;
    if(/藤椅|沙發/.test(name))return "armchair";
    if(/凳/.test(name))return "stool";
    if(/椅/.test(name))return "chair";
    if(/桌/.test(name)&&/摺疊|折疊|折合/.test(name))return "folding";
    if(/桌|几|台/.test(name))return "table";
    if(/床|寢具/.test(name))return "bed";
    if(/架/.test(name))return "rack";
    if(/櫃/.test(name))return "cabinet";
  }
  return "box";
}
// 沒有椅背：總高不到 55 公分、總高跟座高幾乎一樣，或品名是「圓椅／圓凳」又沒提到靠背
function isBackless({h=0,seat=0,name=""}={}){
  return (h>0&&(h<=55||(seat>0&&h-seat<8)))||(/圓(椅|凳)/.test(name)&&!/靠|背|扶手/.test(name));
}
// info：figureDimsOf 的結果 {w,d,h,seat,name}（不給就只看分類）
export function autoDimFigureKey(subName,mainName,info={}){
  const base=categoryFigureKey(subName,mainName);
  const name=String(info.name||"");
  if(base==="chair"||base==="armchair"||base==="stool"){
    if(base!=="armchair"&&/摺疊|折疊|折合/.test(name+(subName||"")))return "foldchair"; // 有沒有椅背畫的時候再看
    const backless=base==="stool"||isBackless(info);
    const round=/圓/.test(name)&&!/圓背/.test(name);
    if(backless)return round?"roundstool":"stool";
    return base;
  }
  if(base==="rack"){
    if(/雙箱/.test(name))return "rackbox2";
    if(/箱/.test(name))return "rackbox";
    if(/櫃/.test(name)&&!/架/.test(name))return "cabinet"; // 「鞋櫃/架」分類裡品名寫明是櫃子的
  }
  return base;
}

// 商品的 dimFigure 欄位：空白＝自動、"none"＝不顯示、其他＝指定的示意圖；回傳要畫的 key（不畫就回傳 ""）
export function resolveDimFigureKey(choice,subName,mainName,info){
  if(choice==="none")return "";
  return FIGURES.some(f=>f.key===choice)?choice:autoDimFigureKey(subName,mainName,info);
}

// 後台的寬深高、規格列都是自由輸入的文字。讀得懂的格式：「60」「33.5」「81~93」「60cm」「60 公分」
// → {min,max}；讀不懂的（例如「依需求訂做」）→ {text}，原字顯示；空白或「洽詢」→ null
export function parseDim(value){
  const text=String(value??"").trim();
  if(!text||/洽詢/.test(text))return null;
  const m=/^(\d+(?:\.\d+)?)\s*(?:[~～\-–—]\s*(\d+(?:\.\d+)?))?\s*(?:cm|公分)?$/i.exec(text);
  if(!m)return {text};
  const nums=[m[1],m[2]].filter(n=>n!==undefined).map(Number).filter(n=>n>0);
  if(!nums.length)return null;
  return {min:Math.min(...nums),max:Math.max(...nums)};
}

// 規格列裡的「椅面／座面／座高」那一列（沒有回傳 -1）；它的高就是座高
export function findSeatSpecIndex(specs){
  return (specs||[]).findIndex(spec=>spec&&typeof spec==="object"&&"part" in spec&&/椅面|座面|座高|坐高/.test(spec.part||""));
}
export function hasSeatHeight(specs){
  const index=findSeatSpecIndex(specs);
  const dim=index>=0?parseDim(specs[index].h):null;
  return !!dim&&dim.text===undefined;
}
