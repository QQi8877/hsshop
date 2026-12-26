// 跑全部測試，最後列出結果。用法：
//   node _tools/tests/run.mjs                 測專案資料夾現在的樣子
//   ROOT=$(node _tools/tests/stage.mjs | tail -1) node _tools/tests/run.mjs   先重新產生頁面再測（改了版型、build-pages 時用這個）
//   node _tools/tests/run.mjs front-smoke mobile-rail   只跑指定的
// 每個測試檔都開自己的瀏覽器、自己的假資料庫，互不相干，所以一次跑三個（全部大約兩三分鐘）。
// 沒過的最後會單獨再跑一次：動畫、位置這類檢查在電腦太忙時量不準，單獨跑也沒過才是真的壞了。
import {spawn} from "node:child_process";
import {readdirSync} from "node:fs";
import path from "node:path";
const DIR=path.dirname(new URL(import.meta.url).pathname),AT_ONCE=3;
const SKIP=new Set(["lib.mjs","run.mjs","stage.mjs","fake-firestore.mjs","ui-snapshot.mjs","ui-diff.mjs"]);
const SLOW=["home-blocks-edge","home-blocks","data-fresh","b-touches","fonts","list-ux","ask-flow"]; // 比較久的先跑，才不會最後剩它一個
const want=process.argv.slice(2),rank=f=>{const i=SLOW.indexOf(f.replace(".mjs",""));return i<0?99:i};
const files=readdirSync(DIR).filter(f=>f.endsWith(".mjs")&&!SKIP.has(f)&&(!want.length||want.includes(f.replace(".mjs","")))).sort((a,b)=>rank(a)-rank(b));
const run=f=>new Promise(done=>{
  const p=spawn("node",[path.join(DIR,f)],{timeout:240000});let out="";
  p.stdout.on("data",d=>out+=d);p.stderr.on("data",d=>out+=d);
  p.on("close",code=>{
    const line=(out.match(/\d+ passed, \d+ failed/g)||["沒有跑完"]).pop();
    done({f,line,ok:code===0&&/ 0 failed/.test(line),why:out.split("\n").filter(l=>/FAIL|Error|錯誤/.test(l)).slice(0,6)});
  });
});
const show=(r,note="")=>console.log([`${r.ok?"✓":"✗"} ${r.f.padEnd(22)} ${r.line}${note}`,...(r.ok?[]:r.why.map(l=>"    "+l))].join("\n"));
const queue=[...files],again=[];let bad=0;
await Promise.all(Array.from({length:AT_ONCE},async()=>{while(queue.length){const r=await run(queue.shift());show(r,r.ok?"":"（等一下單獨再跑一次）");if(!r.ok)again.push(r.f)}}));
for(const f of again){const r=await run(f);show(r,r.ok?"（剛才跟別的一起跑時沒過，單獨跑通過）":"");if(!r.ok)bad++}
console.log(bad?`${bad} 個測試檔沒過`:"全部通過");
process.exitCode=bad?1:0;
