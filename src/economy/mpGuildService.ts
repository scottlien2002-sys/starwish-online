/**
 * Stage 9.3 多人模式的商會服務：藥水由伺服器販售（金幣、數量都在伺服器），其餘功能維持原本的本機服務。
 * - 伺服器沒有商店功能（舊版本）→ 商品清單不列藥水（不會顯示買不到的東西）
 * - ⚠ 已知限制：多人模式的寵物道具、掛賣仍是本機測試資料（用本機金幣）；藥水用伺服器金幣。商品說明會標示用哪一種金幣。
 *   寵物與背包伺服器化（9.8）之後統一成伺服器金幣。
 */
import type { GuildMarketService, MarketFail, ShopOffer } from "../maps/village/guildMarket.ts";
import { BUY_FAIL_TEXT, consumableByOffer, isManaPotion, potionEffectText, shopOfferId, type BuyFail, type ConsumableCfg } from "./consumables.ts";

export interface MpShopPort {
  readonly shopSupported: boolean;
  /** Stage 9.5：伺服器有沒有魔力藥水（沒有這一項＝舊伺服器 → 不列魔力藥水、不能買） */
  readonly manaPotionSupported?: boolean;
  /** 伺服器金幣（還沒收到資料 → null） */
  serverGold(): number | null;
  itemCounts(): Record<string, number>;
  buyFromShop(offerId: string, qty: number, requestId: string): Promise<{ ok: true; gold: number; have: number; qty: number } | { ok: false; err: string }>;
}

const SERVER_FAIL_TEXT: Readonly<Record<string, string>> = Object.freeze({
  shop_village_only: "只能在星芽村的星願商會購買。",
  too_far: "離商會掌櫃太遠了，走近一點再買。",
  down: "倒地中不能購買。",
  timeout: "伺服器沒有回應，請再試一次。",
  rate: "操作太快，請稍候再試。",
});

export function createMpGuildService(base: GuildMarketService, cfg: ConsumableCfg, mp: MpShopPort): GuildMarketService {
  return {
    ...base,
    async shopCatalog() {
      const r = await base.shopCatalog();
      if (!r.ok) return r;
      // 本機服務的清單裡也有藥水（單機用）→ 多人模式一律換成伺服器的藥水，或（伺服器不支援時）拿掉
      const rest = r.data.filter((o) => !consumableByOffer(cfg, o.offerId)).map((o): ShopOffer => ({ ...o, description: [o.description, "本機測試資料（用本機金幣）"].filter(Boolean).join("・") }));
      if (!mp.shopSupported) return { ok: true, data: rest };
      const have = mp.itemCounts();
      const gold = mp.serverGold();
      const potions = cfg.items.filter((c) => mp.manaPotionSupported || !isManaPotion(c)).map((c): ShopOffer => ({ offerId: shopOfferId(c.id), name: c.name, icon: c.icon, price: c.price, description: c.price === null ? "價格未定案（不能購買）" : `${potionEffectText(c)}${c.minLevel > 1 ? `・Lv.${c.minLevel} 以上` : ""}・持有 ${have[c.id] ?? 0}・用伺服器金幣${gold === null ? "" : `（${gold}）`}` }));
      return { ok: true, data: [...potions, ...rest] };
    },
    async buyFromShop(offerId, qty, requestId) {
      const c = consumableByOffer(cfg, offerId);
      if (!c) return base.buyFromShop(offerId, qty, requestId);
      if (!mp.shopSupported || (isManaPotion(c) && !mp.manaPotionSupported)) return { ok: false, reason: "unavailable", message: "伺服器尚未更新，還不能購買藥水。" };
      const r = await mp.buyFromShop(offerId, qty, requestId);
      if (!r.ok) {
        const reason: MarketFail = r.err === "not_enough_gold" ? "notEnoughGold" : r.err === "price_unset" ? "priceUnset" : r.err === "unknown_item" ? "notFound" : r.err === "timeout" ? "busy" : "error";
        return { ok: false, reason, message: BUY_FAIL_TEXT[r.err as BuyFail] ?? SERVER_FAIL_TEXT[r.err] ?? `購買失敗（${r.err}）。` };
      }
      // 畫面上方顯示的是本機金幣（其他商品用的那一種）→ 回傳本機金幣，不把兩種金幣混在同一個數字裡；伺服器金幣寫在商品說明
      const local = await base.gold();
      return { ok: true, data: { gold: local.ok ? local.data : 0, received: { uid: `consumable:${c.id}`, category: "item" as const, name: c.name, icon: c.icon, qty: r.qty, locked: false } } };
    },
  };
}
