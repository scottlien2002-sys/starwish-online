/**
 * Stage 8.8：單機創角畫面（新存檔才出現）：角色名稱、性別、髮型、髮色。
 * - 髮型：目前只有 hair01 有模型（hair02～06 是預留欄位，不顯示）
 * - 髮色：C1.0-B5b（女性）可以染色；男性新版初心者 n75 是單一網格，沒有獨立頭髮材質 → 畫面說明，存檔仍保留選擇
 * - 職業：目前只有初心者（轉職系統尚未實作）
 * 多人模式的創角在伺服器（mpLogin／D 的帳號系統），不走這裡。
 */
import { parseCharName } from "../core/gameSave.ts";

export interface CreatedCharacter {
  name: string;
  gender: "male" | "female";
  hair: "hair01";
  hairColor: string | null;
}

/** 髮色選項（造型選擇，不是遊戲數值） */
export const HAIR_COLOR_CHOICES: readonly { label: string; value: string | null }[] = [
  { label: "原色", value: null },
  { label: "栗棕", value: "#6b4226" },
  { label: "金色", value: "#d9b25a" },
  { label: "黑色", value: "#2a2a33" },
  { label: "粉紅", value: "#e08bb5" },
  { label: "天藍", value: "#6fa8e0" },
  { label: "銀白", value: "#d8d8e4" },
];

export function showCharacterCreate(root: HTMLElement): Promise<CreatedCharacter> {
  return new Promise((resolve) => {
    const box = document.createElement("div");
    box.className = "char-create";
    box.style.cssText =
      "position:fixed;inset:0;z-index:300;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle,rgba(70,110,230,.55),rgba(20,24,70,.92));font-family:'PingFang TC',system-ui,sans-serif;color:#fbf6ea";
    const btn = "padding:10px 14px;border-radius:12px;border:2px solid rgba(255,255,255,.35);background:rgba(255,255,255,.12);color:#fbf6ea;font-size:15px";
    box.innerHTML = `
      <div style="width:min(360px,92vw);padding:20px;border-radius:18px;background:rgba(20,26,60,.82);box-shadow:0 8px 30px rgba(0,0,0,.35)">
        <div style="font-size:20px;font-weight:700;margin-bottom:12px">✦ 建立角色</div>
        <label style="font-size:13px;opacity:.85">角色名稱（1～12 字）</label>
        <input id="cc-name" maxlength="12" autocomplete="off" style="width:100%;box-sizing:border-box;margin:6px 0 12px;padding:10px;border-radius:10px;border:none;font-size:16px" placeholder="冒險者">
        <div style="font-size:13px;opacity:.85;margin-bottom:6px">性別</div>
        <div style="display:flex;gap:8px;margin-bottom:12px">
          <button type="button" data-g="male" style="${btn};flex:1">男</button>
          <button type="button" data-g="female" style="${btn};flex:1">女</button>
        </div>
        <div style="font-size:13px;opacity:.85;margin-bottom:6px">髮型：短髮（目前只有一種）</div>
        <div style="font-size:13px;opacity:.85;margin-bottom:6px">髮色</div>
        <div id="cc-colors" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px"></div>
        <div id="cc-note" style="font-size:12px;opacity:.75;min-height:16px;margin-bottom:10px"></div>
        <div style="font-size:12px;opacity:.75;margin-bottom:12px">職業：初心者（轉職尚未開放）</div>
        <div id="cc-err" style="font-size:13px;color:#ffb3a8;min-height:16px;margin-bottom:6px"></div>
        <button type="button" id="cc-go" style="${btn};width:100%;background:#4f7cf0;border-color:#4f7cf0;font-weight:700">開始冒險</button>
      </div>`;
    root.appendChild(box);
    let gender: "male" | "female" = "male";
    let hairColor: string | null = null;
    const $ = <T extends HTMLElement>(sel: string): T => box.querySelector(sel) as T;
    const paintGender = (): void => {
      for (const b of box.querySelectorAll<HTMLButtonElement>("button[data-g]")) b.style.background = b.dataset.g === gender ? "#4f7cf0" : "rgba(255,255,255,.12)";
      $("#cc-note").textContent = gender === "male" ? "男性角色目前的模型不支援染髮（會保留你選的髮色，之後的模型可以套用）" : "";
    };
    const colors = $("#cc-colors");
    for (const c of HAIR_COLOR_CHOICES) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = c.label;
      b.dataset.c = c.value ?? "";
      b.style.cssText = `${btn};padding:6px 10px;font-size:13px;${c.value ? `border-color:${c.value}` : ""}`;
      b.onclick = () => {
        hairColor = c.value;
        for (const x of colors.querySelectorAll<HTMLButtonElement>("button")) x.style.background = x.dataset.c === (hairColor ?? "") ? "#4f7cf0" : "rgba(255,255,255,.12)";
      };
      colors.appendChild(b);
    }
    (colors.firstElementChild as HTMLButtonElement | null)?.click();
    for (const b of box.querySelectorAll<HTMLButtonElement>("button[data-g]"))
      b.onclick = () => {
        gender = b.dataset.g === "female" ? "female" : "male";
        paintGender();
      };
    paintGender();
    $("#cc-go").onclick = () => {
      const raw = $<HTMLInputElement>("#cc-name").value;
      const name = parseCharName(raw.trim() === "" ? "冒險者" : raw);
      if (!name) {
        $("#cc-err").textContent = "名稱需要 1～12 個字，不能有 < > 等符號";
        return;
      }
      box.remove();
      resolve({ name, gender, hair: "hair01", hairColor });
    };
  });
}
