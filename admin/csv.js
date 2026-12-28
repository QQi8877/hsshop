// CSV 匯出／匯入的格式：表頭、跳脫、解析。
// 匯出的檔案拿去 Excel、Google 試算表改過再存，編碼、分隔符號、欄位順序都可能不一樣，匯入時都要讀得懂。

// 匯出的欄位。匯入時照表頭的名稱認欄位（括號裡的說明、cm 不算），所以欄位可以調換順序，也可以只留要改的那幾欄
export const CSV_COLUMNS=[
  {key:"id",title:"商品ID(請勿修改)"},
  {key:"name",title:"商品名稱(僅供參考,匯入不會套用)"},
  {key:"mainCat",title:"主分類"},
  {key:"subCat",title:"子分類"},
  {key:"width",title:"寬cm"},
  {key:"depth",title:"深cm"},
  {key:"height",title:"高cm"},
  {key:"price",title:"價格"},
  {key:"status",title:"狀態(上架或封存)"}
];
const bareTitle=text=>String(text||"").replace(/[(（].*$/s,"").replace(/\s|cm/gi,"").toLowerCase();
// 表頭那一列 → {欄位 key: 第幾欄}，沒有的欄位是 -1
export function csvColumnIndex(header){
  const titles=(header||[]).map(bareTitle);
  return Object.fromEntries(CSV_COLUMNS.map(c=>[c.key,titles.indexOf(bareTitle(c.title))]));
}
export function csvEscapeCell(val){
  const s=String(val??"");
  return /[",\r\n]/.test(s)?`"${s.replace(/"/g,'""')}"`:s;
}
// 檔案內容 → 文字。中文版 Excel 直接按「儲存」的 CSV 是 Big5，存成「Unicode 文字」是 UTF-16；用錯編碼讀會整份變亂碼
export function decodeCSV(buffer){
  const bytes=new Uint8Array(buffer),read=(encoding,options)=>new TextDecoder(encoding,options).decode(bytes);
  if(bytes[0]===0xFF&&bytes[1]===0xFE)return read("utf-16le");
  if(bytes[0]===0xFE&&bytes[1]===0xFF)return read("utf-16be");
  try{return read("utf-8",{fatal:true})}catch(e){return read("big5")}
}
// 文字 → 一列一列的格子（含表頭，整列空白的不算）。引號裡可以有逗號、換行；第一個分隔符號是定位字元的話就照定位字元分
export function parseCSV(text){
  const separator=/^[^\n,]*\t/.test(text)?"\t":",";
  const rows=[];
  let row=[],cell="",quoted=false;
  const endRow=()=>{
    row.push(cell);cell="";
    if(row.some(c=>c.trim()))rows.push(row);
    row=[];
  };
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(quoted){
      if(ch!=='"')cell+=ch;
      else if(text[i+1]==='"'){cell+='"';i++}
      else quoted=false;
    }else if(ch==='"'&&!cell)quoted=true;
    else if(ch===separator){row.push(cell);cell=""}
    else if(ch==="\n"||ch==="\r"){if(ch==="\r"&&text[i+1]==="\n")i++;endRow()}
    else cell+=ch;
  }
  endRow();
  return rows;
}
