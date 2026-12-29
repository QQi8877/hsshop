// 貼進商品說明的內容整理成網站用的格式。輸出的 HTML 之後還會再過濾一次（shop-render.js 的 sanitizeRichHtml）。
//   cleanHtml：從 Word、Google 文件、Excel、網頁、AI 聊天複製的（剪貼簿裡有格式）→ 留標題、清單、表格、粗體、連結，
//              字型、顏色、字級不留（貼進來才會跟網站其他文字一致）
//   markdownHtml：AI 聊天、記事本複製的純文字 → 看得懂 Markdown 的 #、-、**、表格，也看得懂「•」「✓」開頭的清單
import{escapeHTML}from"./util.js?v=1";
import{richHref,youtubeOf}from"../shop-render.js?v=31";

const DROP="style,script,meta,link,title,svg,button,input,select,textarea,noscript,template,object,embed,audio,video,canvas,[hidden]";
const BLOCKS=/^(?:P|DIV|H[1-6]|UL|OL|LI|TABLE|BLOCKQUOTE|HR|FIGURE|SECTION|ARTICLE|HEADER|FOOTER|MAIN|NAV|ASIDE|DL|DT|DD|PRE|DETAILS|SUMMARY|ADDRESS|CENTER|FORM|FIELDSET)$/;
const CLOUD=/^https:\/\/res\.cloudinary\.com\//i;

export function cleanHtml(html){
  const body=new DOMParser().parseFromString(String(html),"text/html").body;
  body.querySelectorAll(DROP).forEach(e=>e.remove());
  wordLists(body);
  const levels=[...body.querySelectorAll("h1,h2,h3,h4,h5,h6")].map(h=>+h.nodeName[1]),top=Math.min(...levels);
  let photos=0; // 沒辦法一起貼過來的照片（別的網站的）
  const kids=(n,ctx)=>[...n.childNodes].map(c=>walk(c,ctx)).join("");
  const hasBlock=n=>[...n.querySelectorAll("*")].some(c=>BLOCKS.test(c.nodeName));
  const walk=(n,ctx={})=>{
    if(n.nodeType===3)return ctx.pre?escapeHTML(n.data).replace(/\r?\n/g,"<br>"):escapeHTML(n.data.replace(/[ \t\r\n\f]+/g," "));
    if(n.nodeType!==1)return "";
    const st=n.style||{},tag=n.nodeName;
    if(st.display==="none"||/mso-hide:\s*all/i.test(n.getAttribute("style")||""))return "";
    switch(tag){
      case"BR":return ctx.cell||!hasBlock(n.parentNode)?"<br>":"<p><br></p>"; // 夾在段落中間的換行＝空白的一段
      case"HR":return "";                                                     // AI 聊天常在每一段中間畫線：不用
      case"IMG":{
        const src=n.getAttribute("src")||"";
        if(CLOUD.test(src))return `<figure><img src="${escapeHTML(src)}"></figure>`;
        if(+n.getAttribute("width")!==1)photos++; // 1 點大的是追蹤用的圖，不算
        return "";
      }
      case"IFRAME":return youtubeOf(n.getAttribute("src"))?`<iframe src="${escapeHTML(n.getAttribute("src"))}"></iframe>`:"";
      case"H1":case"H2":case"H3":case"H4":case"H5":case"H6":{
        const t=kids(n,{...ctx,plain:true}).trim(),h=+tag[1]===top?"h3":"h4";
        return t?`<${h}>${t}</${h}>`:"";
      }
      case"UL":case"OL":return `<${tag.toLowerCase()}${n.dataset.check?' class="rt-check"':""}>${kids(n,ctx)}</${tag.toLowerCase()}>`;
      case"LI":return `<li>${kids(n,ctx).trim()}</li>`;
      case"BLOCKQUOTE":return `<blockquote>${kids(n,ctx).trim()}</blockquote>`;
      case"TABLE":return tableHtml(n,c=>kids(c,{...ctx,cell:true}).trim());
      case"DETAILS":return `<details>${kids(n,ctx)}</details>`;
      case"SUMMARY":return `<summary>${kids(n,{...ctx,plain:true}).trim()}</summary>`;
      case"PRE":return `<p>${kids(n,{...ctx,pre:true}).replace(/(?:<br>)+$/,"")}</p>`;
      case"DT":return `<p><strong>${kids(n,{...ctx,plain:true}).trim()}</strong></p>`;
    }
    if(BLOCKS.test(tag)){
      const inner=kids(n,ctx);
      if(hasBlock(n)||ctx.cell&&tag!=="P")return inner;
      return inner.trim()?`<p>${inner.trim()}</p>`:tag==="P"?"<p><br></p>":"";
    }
    let out=kids(n,ctx);
    if(!out.trim()||hasBlock(n))return out;
    if(tag==="A"){
      const href=richHref(unwrapLink(n.getAttribute("href")||""));
      return href&&!/^#/.test(n.getAttribute("href"))?`<a href="${escapeHTML(href)}">${out}</a>`:out;
    }
    const line=`${st.textDecoration||""} ${st.textDecorationLine||""}`,weight=st.fontWeight;
    if(!ctx.plain&&(weight?weight==="bold"||weight==="bolder"||+weight>=600:/^(?:B|STRONG)$/.test(tag)))out=`<strong>${out}</strong>`;
    if(/^(?:U|INS)$/.test(tag)||/underline/.test(line))out=`<u>${out}</u>`;
    if(/^(?:S|STRIKE|DEL)$/.test(tag)||/line-through/.test(line))out=`<s>${out}</s>`;
    return out;
  };
  // 空白的段落：Word、網頁常用來隔開；我們的段落本來就有間距，一整排只留一個、頭尾不要
  const out=kids(body).replace(/(?:<p>(?:<br>|&nbsp;|\u00a0|\s)*<\/p>\s*)+/g,m=>/(?:<\/p>\s*){2,}$/.test(m)?"<p><br></p>":"");
  return{html:out,photos,rich:!!body.querySelector("h1,h2,h3,h4,h5,h6,ul,ol,table,blockquote,b,strong,u,a[href]")||/font-weight:\s*(?:bold|[6-9]00)/i.test(html)};
}
// Google 搜尋、Google 文件的連結外面會包一層轉址
function unwrapLink(href){
  const m=/^https?:\/\/(?:www\.)?google\.[a-z.]+\/url\?(?:.*&)?q=([^&]+)/i.exec(href);
  try{return m?decodeURIComponent(m[1]):href}catch(e){return href}
}
// 表格：合併的格子拆開（空的補空格子），每一列格數一樣多
function tableHtml(table,cellHtml){
  const grid=[];
  [...table.rows].forEach((row,y)=>{
    let x=0;
    grid[y]=grid[y]||[];
    for(const c of row.cells){
      while(grid[y][x])x++;
      const w=Math.min(20,c.colSpan||1),h=Math.min(50,c.rowSpan||1);
      for(let dy=0;dy<h;dy++)for(let dx=0;dx<w;dx++)(grid[y+dy]=grid[y+dy]||[])[x+dx]={head:c.nodeName==="TH",html:dx||dy?"":cellHtml(c).replace(/^(?:<br>|\s)+|(?:<br>|\s)+$/g,"")};
      x+=w;
    }
  });
  const rows=grid.slice(0,table.rows.length).filter(r=>r.some(c=>c?.html)),width=Math.max(0,...rows.map(r=>r.length));
  if(!width)return "";
  // 只有一格的「表格」是網頁拿來排版用的：當一般文字
  if(width===1&&rows.length===1)return `<p>${rows[0][0].html}</p>`;
  return `<table><tbody>${rows.map(r=>`<tr>${Array.from({length:width},(_,x)=>{const c=r[x],t=c?.head?"th":"td";return `<${t}>${c?.html||"<br>"}</${t}>`}).join("")}</tr>`).join("")}</tbody></table>`;
}
// Word 的清單不是 <ul>，是一段一段的 <p style="mso-list:l0 level1 …">，前面的符號放在一個「Ignore」的標籤裡
function wordLists(body){
  const isItem=p=>p?.nodeName==="P"&&/mso-list:\s*l\d+/i.test(p.getAttribute("style")||"");
  for(const first of [...body.querySelectorAll("p")]){
    if(!isItem(first)||!first.isConnected||isItem(first.previousElementSibling))continue;
    const items=[];
    for(let p=first;isItem(p);p=p.nextElementSibling)items.push(p);
    const stack=[];
    for(const p of items){
      const level=+(/level(\d)/i.exec(p.getAttribute("style"))?.[1]||1),mark=[...p.querySelectorAll("span")].find(s=>/mso-list:\s*ignore/i.test(s.getAttribute("style")||""));
      const tag=/^\s*[(（]?(?:\d+|[a-z]{1,3}|[一二三四五六七八九十]+)[.)、）]/i.test(mark?.textContent||"")?"ol":"ul";
      mark?.remove();
      while(stack.length&&stack[stack.length-1].level>level)stack.pop();
      if(!stack.length||stack[stack.length-1].level<level){
        const list=body.ownerDocument.createElement(tag),up=stack[stack.length-1];
        if(up)(up.list.lastElementChild||up.list.appendChild(body.ownerDocument.createElement("li"))).append(list);else first.before(list);
        stack.push({level,list});
      }
      const li=body.ownerDocument.createElement("li");
      li.append(...p.childNodes);
      stack[stack.length-1].list.append(li);
    }
    items.forEach(p=>p.remove());
  }
}

/* ── 純文字 ─────────────────────────────────────────────────────── */
const BULLET=/^(\s*)(?:[-*+]\s+|[•‧·・●○◦▪▫◆◇■□►▶➤]\s*)(?=\S)(.*)$/,CHECK=/^(\s*)(?:[-*+]\s+\[[ xX]\]\s*|[✓✔☑✅]\ufe0f?\s*)(?=\S)(.*)$/,NUMBER=/^(\s*)(\d{1,2})(?:[.．]\s+|[.．](?=[^\d\s])|[)）、]\s*)(?=\S)(.*)$/;
// 有沒有用到 Markdown 或清單符號（剪貼簿裡兩種都有時，用來決定要用哪一種）
export const looksMarkdown=text=>/^\s{0,3}#{1,6}\s+\S|^\s*(?:[-*+]\s+|[•●▪✓✔✅]\s*)\S|\*\*[^*\n]+\*\*|^\s*\|.+\|\s*$/m.test(text);
function inlineHtml(text){
  return escapeHTML(text.trim())
    .replace(/!\[[^\]]*\]\([^)]*\)/g,"")
    .replace(/\[([^\]]+)\]\((https?:[^\s)]+|\/[^\s)]*)\)/g,(m,t,u)=>`<a href="${u}">${t}</a>`)
    .replace(/\*\*(?=\S)(.+?)\*\*|__(?=\S)(.+?)__/g,(m,a,b)=>`<strong>${a||b}</strong>`)
    .replace(/~~(?=\S)(.+?)~~/g,"<s>$1</s>").replace(/`([^`]+)`/g,"$1");
}
const plainLine=text=>inlineHtml(text).replace(/<\/?strong>/g,"");
export function markdownHtml(text){
  const lines=String(text??"").replace(/\r\n?/g,"\n").replace(/\t/g,"    ").split("\n"),out=[];
  const levels=lines.map(l=>/^\s{0,3}(#{1,6})\s+\S/.exec(l)?.[1].length).filter(Boolean),top=Math.min(...levels);
  let para=[];
  const flush=()=>{if(para.length)out.push(`<p>${para.join("<br>")}</p>`);para=[]};
  const cells=l=>l.trim().replace(/^\||\|$/g,"").replace(/\\\|/g,"\u0001").split("|").map(c=>inlineHtml(c.replace(/\u0001/g,"|"))); // \| 是格子裡真的要一條直線
  for(let i=0;i<lines.length;i++){
    const l=lines[i],h=/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(l);
    if(!l.trim()||/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)){flush();continue} // 空行、--- 分隔線：段落在這裡斷開
    if(h){flush();out.push(h[1].length===top?`<h3>${plainLine(h[2])}</h3>`:`<h4>${plainLine(h[2])}</h4>`);continue}
    if(/^\s*\|.+\|\s*$/.test(l)&&/^\s*\|(?:\s*:?-{2,}:?\s*\|)+\s*$/.test(lines[i+1]||"")){
      flush();
      const head=cells(l),rows=[];
      for(i+=2;i<lines.length&&/^\s*\|.+\|\s*$/.test(lines[i]);i++)rows.push(cells(lines[i]));
      i--;
      const tr=(list,t)=>`<tr>${head.map((_,x)=>`<${t}>${list[x]||"<br>"}</${t}>`).join("")}</tr>`;
      out.push(`<table><tbody>${head.some(Boolean)?tr(head,"th"):""}${rows.map(r=>tr(r,"td")).join("")}</tbody></table>`);
      continue;
    }
    if(/^\s*>\s?/.test(l)){
      flush();
      const quote=[];
      for(;i<lines.length&&/^\s*>\s?/.test(lines[i]);i++)quote.push(inlineHtml(lines[i].replace(/^\s*>\s?/,"")));
      i--;
      out.push(`<blockquote>${quote.join("<br>")}</blockquote>`);
      continue;
    }
    const kind=s=>CHECK.test(s)?"check":BULLET.test(s)?"ul":NUMBER.test(s)?"ol":"";
    // 只有一行「1. …」的不算清單（可能是一句話的開頭），要從 1 開始、連續兩行以上
    const starts=i=>{const k=kind(lines[i]);return k!=="ol"?!!k:NUMBER.exec(lines[i])[2]==="1"&&!!lines.slice(i+1).find(s=>s.trim()&&(kind(s)==="ol"||!/^\s{2,}/.test(s)))?.match(NUMBER)};
    if(starts(i)){
      flush();
      const items=[];
      for(;i<lines.length;i++){
        const s=lines[i],k=kind(s);
        if(k==="ol"&&!items.some(x=>x.k==="ol")&&!starts(i))break;
        if(k)items.push({k,in:/^\s*/.exec(s)[0].length,t:inlineHtml((k==="check"?CHECK:k==="ul"?BULLET:NUMBER).exec(s)[k==="ol"?3:2])});
        else if(!s.trim()&&kind(lines[i+1]||""))continue;                       // 項目之間空一行也是同一個清單
        else if(s.trim()&&/^\s{2,}/.test(s)&&items.length)items[items.length-1].t+=`<br>${inlineHtml(s)}`; // 縮排的續行
        else break;
      }
      i--;
      out.push(listHtml(items));
      continue;
    }
    para.push(inlineHtml(l));
  }
  flush();
  return out.join("");
}
function listHtml(items){
  const base=Math.min(...items.map(i=>i.in));
  let html="";
  for(let i=0;i<items.length;){
    const k=items[i].k,open=k==="ol"?"<ol>":k==="check"?'<ul class="rt-check">':"<ul>";
    html+=open;
    for(let first=true;i<items.length&&(first||items[i].k===k&&items[i].in<base+2);first=false){
      const t=items[i++].t,sub=[];
      while(i<items.length&&items[i].in>=base+2)sub.push(items[i++]);
      html+=`<li>${t}${sub.length?listHtml(sub):""}</li>`;
    }
    html+=k==="ol"?"</ol>":"</ul>";
  }
  return html;
}
// 整理好的 HTML → 只剩文字：一段一行，清單前面放「•」或「1.」，表格一列一行
export function textOnlyHtml(html){
  const box=new DOMParser().parseFromString(html,"text/html").body,out=[];
  const text=n=>{const c=n.cloneNode(true);c.querySelectorAll("ul,ol").forEach(l=>l.remove());c.querySelectorAll("br").forEach(b=>b.replaceWith("\n"));return c.textContent.trim()};
  const walk=(n,depth=0)=>{
    if(n.matches("ul,ol"))return [...n.children].forEach((li,i)=>{out.push(`${"　".repeat(depth)}${n.localName==="ol"?`${i+1}.`:"•"} ${text(li)}`);[...li.children].filter(c=>c.matches("ul,ol")).forEach(l=>walk(l,depth+1))});
    if(n.localName==="tr")return out.push([...n.cells].map(text).filter(Boolean).join("："));
    if(n.children.length&&[...n.children].some(c=>c.matches("p,div,ul,ol,table,tbody,tr,h3,h4,details,summary,blockquote")))return [...n.children].forEach(c=>walk(c,depth));
    if(text(n))out.push(text(n));
  };
  [...box.children].forEach(c=>walk(c));
  return out.length?`<p>${out.map(t=>escapeHTML(t).replace(/\n/g,"<br>")).join("<br>")}</p>`:"";
}
