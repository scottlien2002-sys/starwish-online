import{l as e}from"./gameSave-SldcmPk6.js";var t=[{label:`原色`,value:null},{label:`栗棕`,value:`#6b4226`},{label:`金色`,value:`#d9b25a`},{label:`黑色`,value:`#2a2a33`},{label:`粉紅`,value:`#e08bb5`},{label:`天藍`,value:`#6fa8e0`},{label:`銀白`,value:`#d8d8e4`}];function n(n){return new Promise(r=>{let i=document.createElement(`div`);i.className=`char-create`,i.style.cssText=`position:fixed;inset:0;z-index:300;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle,rgba(70,110,230,.55),rgba(20,24,70,.92));font-family:'PingFang TC',system-ui,sans-serif;color:#fbf6ea`;let a=`padding:10px 14px;border-radius:12px;border:2px solid rgba(255,255,255,.35);background:rgba(255,255,255,.12);color:#fbf6ea;font-size:15px`;i.innerHTML=`
      <div style="width:min(360px,92vw);padding:20px;border-radius:18px;background:rgba(20,26,60,.82);box-shadow:0 8px 30px rgba(0,0,0,.35)">
        <div style="font-size:20px;font-weight:700;margin-bottom:12px">✦ 建立角色</div>
        <label style="font-size:13px;opacity:.85">角色名稱（1～12 字）</label>
        <input id="cc-name" maxlength="12" autocomplete="off" style="width:100%;box-sizing:border-box;margin:6px 0 12px;padding:10px;border-radius:10px;border:none;font-size:16px" placeholder="冒險者">
        <div style="font-size:13px;opacity:.85;margin-bottom:6px">性別</div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button type="button" data-g="male" style="${a};flex:1">男</button>
          <button type="button" data-g="female" style="${a};flex:1">女</button>
        </div>
        <div style="font-size:13px;opacity:.85;margin-bottom:6px">髮型：短髮（目前只有一種）</div>
        <div style="font-size:13px;opacity:.85;margin-bottom:6px">髮色</div>
        <div id="cc-colors" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px"></div>
        <div id="cc-note" style="font-size:12px;opacity:.75;min-height:16px;margin-bottom:10px"></div>
        <div style="font-size:12px;opacity:.75;margin-bottom:12px">職業：初心者（轉職尚未開放）</div>
        <div id="cc-err" style="font-size:13px;color:#ffb3a8;min-height:16px;margin-bottom:6px"></div>
        <button type="button" id="cc-go" style="${a};width:100%;background:#4f7cf0;border-color:#4f7cf0;font-weight:700">開始冒險</button>
      </div>`,n.appendChild(i);let o=`male`,s=null,c=e=>i.querySelector(e),l=()=>{for(let e of i.querySelectorAll(`button[data-g]`))e.style.background=e.dataset.g===o?`#4f7cf0`:`rgba(255,255,255,.12)`;c(`#cc-note`).textContent=o===`male`?`男性角色目前的模型不支援染髮（會保留你選的髮色，之後的模型可以套用）`:``},u=c(`#cc-colors`);for(let e of t){let t=document.createElement(`button`);t.type=`button`,t.textContent=e.label,t.dataset.c=e.value??``,t.style.cssText=`${a};padding:6px 10px;font-size:13px;${e.value?`border-color:${e.value}`:``}`,t.onclick=()=>{s=e.value;for(let e of u.querySelectorAll(`button`))e.style.background=e.dataset.c===(s??``)?`#4f7cf0`:`rgba(255,255,255,.12)`},u.appendChild(t)}u.firstElementChild?.click();for(let e of i.querySelectorAll(`button[data-g]`))e.onclick=()=>{o=e.dataset.g===`female`?`female`:`male`,l()};l(),c(`#cc-go`).onclick=()=>{let t=c(`#cc-name`).value,n=e(t.trim()===``?`冒險者`:t);n?(i.remove(),r({name:n,gender:o,hair:`hair01`,hairColor:s})):c(`#cc-err`).textContent=`名稱需要 1～12 個字，不能有 < > 等符號`}})}export{t as HAIR_COLOR_CHOICES,n as showCharacterCreate};