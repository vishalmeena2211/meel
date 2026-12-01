import type { FactView } from "./fact-view";
import { km } from "./format";
import { FUEL_GAP_KM } from "./road-facts";
import type { ShopFrom } from "./shop";
import type { Route } from "./types";

/*
  The one thing a rider can buy that answers the problem a single fact's page describes, where there truly is one.
  Most of Meel's riders arrive from a search on one of these pages, not on the packing lists. Only three kinds of fact
  get one (plan of 1 December 2026):
  - a helmet rule: the rule is that the pillion needs a helmet too, and a rider reading it may need a second one;
  - a ferry: bikes ride on an open deck, in spray and rain;
  - a pump whose next pump is far: the same distance as the fuel check's (FUEL_GAP_KM).
  A rule that nothing bought can solve (an expressway closed to bikes, a permit) gets nothing: a button there would
  only be an advert.
*/

export interface FactShopNeed {
  /** The key in site/shop.json. */
  item: string;
  from: ShopFrom;
  /** The road's own reason, shown above the button. */
  reason: string;
}

const HELMET_RULE = /(^|[:-])helmets?(-|$)/;
const FERRY_RULE = /(^|[:-])ferry(-|$)/;

export function factShopNeed(f: FactView, route: Route): FactShopNeed | null {
  if (f.section === "rules") {
    if (HELMET_RULE.test(f.id)) {
      return {
        item: "helmet",
        from: "rule",
        reason: "Both rider and pillion need a helmet. Helmets sold in India must carry the ISI mark.",
      };
    }
    if (FERRY_RULE.test(f.id)) {
      return {
        item: "dry-bag",
        from: "ferry",
        reason: "Bikes cross on an open deck, in spray and sometimes rain. A dry bag keeps papers, phone and clothes dry.",
      };
    }
    return null;
  }
  if (f.section === "fuel") {
    // The same "next pump" the page itself states (fact-view.ts).
    const pump = route.fuel.pumps.find((p) => p.id === f.id);
    if (!pump) return null;
    const next = route.fuel.pumps.find((q) => q.km_from_start > pump.km_from_start + 0.5);
    const gap = next ? next.km_from_start - pump.km_from_start : 0;
    if (gap < FUEL_GAP_KM) return null;
    return {
      item: "fuel-can",
      from: "pump",
      reason: `The next pump is ${km(gap)} on. If your tank can't cover that, a fuel can carries the difference.`,
    };
  }
  return null;
}
