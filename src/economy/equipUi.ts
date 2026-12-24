/**
 * Stage 9.4c：鐵匠鋪視窗與背包選單用的裝備介面。單機＝LocalEquipment（資料在存檔，立刻有結果）；
 * 多人＝MpEquipment（資料在伺服器，結果要等伺服器回覆 → Promise）。畫面只認這個介面，不知道資料在哪裡。
 */
import type { EquipSlot } from "../core/gameSave.ts";
import type { EquipBonus, EquipCfg } from "./equipment.ts";
import type { EquipOfferView, EquipView } from "./localEquipment.ts";

export type MaybePromise<T> = T | Promise<T>;
export interface EquipActFail {
  ok: false;
  fail: string;
  message: string;
}
export type EquipBuyOutcome = { ok: true; cost: number } | EquipActFail;
/** text＝鑑定後的說明文字（多人：伺服器回覆的詞條；單機不帶，畫面自己從背包找） */
export type EquipAppraiseOutcome = { ok: true; cost: number; text?: string } | EquipActFail;
export type EquipSellOutcome = { ok: true; paid: number } | EquipActFail;
export type EquipWearOutcome = { ok: true } | EquipActFail;

export interface EquipUi {
  readonly cfg: EquipCfg;
  /** 多人模式（資料在伺服器）；畫面用來決定說明文字 */
  readonly remote: boolean;
  bag(): EquipView[];
  worn(): { slot: EquipSlot; label: string; item: EquipView | null }[];
  readonly bagCount: number;
  readonly bagFull: boolean;
  offers(): EquipOfferView[];
  bonus(): EquipBonus;
  /** 會改變按鈕或版面的資料摘要（背包選單用來判斷要不要重畫） */
  signature(): unknown;
  buy(defId: string, requestId: string): MaybePromise<EquipBuyOutcome>;
  appraise(uid: string, requestId: string): MaybePromise<EquipAppraiseOutcome>;
  sell(uid: string, requestId: string): MaybePromise<EquipSellOutcome>;
  wear(uid: string): MaybePromise<EquipWearOutcome>;
  takeOff(slot: EquipSlot): MaybePromise<EquipWearOutcome>;
}

/** 結果可能是立刻有的（單機）或要等的（多人）：立刻有的就同步處理，畫面行為和原本完全一樣 */
export function settle<T, R>(v: MaybePromise<T>, fn: (v: T) => R): MaybePromise<R> {
  return v instanceof Promise ? v.then(fn) : fn(v);
}
