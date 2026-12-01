import { getShop } from "@/lib/content";
import { isRobotName } from "@/lib/robots";
import { SHOP_FROM, SHOP_FROM_OUTSIDE } from "@/lib/shop";
import { trackOnServer } from "@/server/analytics";

/*
  A shop link, on Meel's own address. It sends a rider on to the store with Meel's tag, so a tag or a store can change
  in one place (site/shop.json) without breaking a link already shared or pasted into a video description.

  It only ever sends riders to the store's own host, named in shop.json: never to an address taken from the request.
  Search engines are kept out (robots.ts, and the header below): these links are paid ones.

  Only a press reaches the store. A browser marks a page opened by a person's tap or click (Sec-Fetch-User: ?1); a
  program fetching the address does not. In November 2026 programs posing as phones fetched these links about 15
  times a day, the store counted every one as a click, and not one became an order.
  - A program that names itself (robots.ts) gets a plain refusal.
  - A request with the press mark is sent on to the store.
  - Anything else (a program posing as a browser, or an old phone that sends no marks) gets a small page naming the
    item, with one button. A person taps it and goes on; a program that follows the button lands on the same page
    again, because following a link is not a press.

  A press on one of Meel's pages was already counted by the rider's browser, so it is only sent on. A link from
  outside Meel (a video's description) is counted here, when it is sent on.
*/

const NO_INDEX = { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" };

/** Until when each request is written to the app's log, to compare with the store's own click count (choice 3). */
const LOG_UNTIL = Date.parse("2026-12-16T00:00:00+05:30");

function notHere(): Response {
  return new Response("No shop link here.", { status: 404, headers: NO_INDEX });
}

function notForPrograms(): Response {
  return new Response("This is a shop link on Meel. It opens for people, not programs.", {
    status: 403,
    headers: { ...NO_INDEX, "Content-Type": "text/plain; charset=utf-8" },
  });
}

/** A page opened by a person's tap or click, as the browser itself says. */
function pressed(request: Request): boolean {
  return request.headers.get("sec-fetch-user") === "?1";
}

/** The kind of browser, and nothing more, for the log. */
function browserKind(agent: string): string {
  if (agent === "" || isRobotName(agent)) return "program";
  if (/Edg\//.test(agent)) return "edge";
  if (/Firefox\/|FxiOS\//.test(agent)) return "firefox";
  if (/Chrome\/|CriOS\//.test(agent)) return "chrome";
  if (/Safari\//.test(agent)) return "safari";
  return "unknown";
}

/** Which of the browser's own marks the request carried: a press, a page opened without one, or none at all. */
function marks(request: Request): string {
  if (pressed(request)) return "press";
  const mode = request.headers.get("sec-fetch-mode");
  return mode === null ? "none" : `mode-${mode.replace(/[^a-z-]/g, "").slice(0, 20)}`;
}

/** One line in the app's log per request: no address, no IP, nothing about the person. */
function log(item: string, from: string, outcome: "sent" | "held" | "refused", request: Request, agent: string) {
  if (Date.now() >= LOG_UNTIL) return;
  console.log(`shop-link item=${item} from=${from} outcome=${outcome} browser=${browserKind(agent)} marks=${marks(request)}`);
}

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The page a request without a press gets: the item, one button on to the store, and the way back. */
function continuePage(opts: { name: string; store: string; disclosure: string; again: string; back: string }): Response {
  const name = escape(opts.name);
  const store = escape(opts.store);
  const html = `<!doctype html>
<html lang="en-IN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${name.charAt(0).toUpperCase() + name.slice(1)} on ${store} · Meel</title>
<style>
  body { margin: 0; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: #f7f5f0; color: #1c1917; }
  main { max-width: 28rem; margin: 0 auto; padding: 3rem 1.25rem; display: flex; flex-direction: column; gap: 1rem; }
  h1 { font-size: 1.35rem; line-height: 1.3; margin: 0; }
  p { margin: 0; }
  .go { display: inline-block; align-self: flex-start; padding: 0.7rem 1.1rem; border-radius: 0.6rem; background: #1c1917; color: #fff; text-decoration: none; font-weight: 600; }
  .hint { font-size: 0.85rem; color: #57534e; }
  .back { color: #1c1917; }
</style>
</head>
<body>
<main>
  <h1>See ${name} on ${store}</h1>
  <p>This opens ${store} in this tab.</p>
  <a class="go" href="${escape(opts.again)}" rel="sponsored nofollow noopener">Continue to ${store} ↗</a>
  <p class="hint">Meel may earn a small commission if you buy through this. ${escape(opts.disclosure)}</p>
  <a class="back" href="${escape(opts.back)}">Back to Meel</a>
</main>
</body>
</html>`;
  return new Response(html, { status: 200, headers: { ...NO_INDEX, "Content-Type": "text/html; charset=utf-8" } });
}

export async function GET(request: Request, context: RouteContext<"/go/[item]">) {
  const { item } = await context.params;
  const shop = await getShop();
  const tag = shop?.store.tag.trim();
  const entry = shop && /^[a-z0-9-]{1,60}$/.test(item) ? shop.items[item] : undefined;
  if (!shop || !tag || !entry) return notHere();

  const url = new URL(request.url);
  const asked = url.searchParams;
  const fromAsked = asked.get("from") ?? "";
  const from = (SHOP_FROM as readonly string[]).includes(fromAsked) ? fromAsked : "none";
  const routeAsked = asked.get("route") ?? "";
  const route = /^[a-z0-9-]{1,80}$/.test(routeAsked) ? routeAsked : null;

  const agent = request.headers.get("user-agent") ?? "";
  if (agent === "" || isRobotName(agent)) {
    log(item, from, "refused", request, agent);
    return notForPrograms();
  }

  let target: URL;
  if (entry.url) {
    try {
      target = new URL(entry.url);
    } catch {
      return notHere();
    }
    if (target.protocol !== "https:" || target.hostname !== shop.store.host) return notHere();
  } else if (entry.search) {
    target = new URL(`https://${shop.store.host}/s`);
    target.searchParams.set("k", entry.search);
  } else {
    return notHere();
  }
  target.searchParams.set("tag", tag);

  if (!pressed(request)) {
    log(item, from, "held", request, agent);
    // The button asks for the same address again, with only the parts Meel itself reads.
    const again = new URLSearchParams();
    if (route) again.set("route", route);
    if (from !== "none") again.set("from", from);
    const query = again.toString();
    return continuePage({
      name: entry.name ?? item.replace(/-/g, " "),
      store: shop.store.name,
      disclosure: shop.disclosure,
      again: `/go/${item}${query ? `?${query}` : ""}`,
      back: route ? `/routes/${route}` : "/",
    });
  }

  log(item, from, "sent", request, agent);
  if (from === SHOP_FROM_OUTSIDE) {
    await trackOnServer("Shop link opened", {
      item,
      store: shop.store.name,
      route: route ?? "none",
      from: SHOP_FROM_OUTSIDE,
      counted_by: "server",
    });
  }

  return new Response(null, {
    status: 302,
    headers: {
      Location: target.toString(),
      ...NO_INDEX,
      "Referrer-Policy": "no-referrer-when-downgrade",
    },
  });
}
