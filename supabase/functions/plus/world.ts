export const TOKEN = "123456789:AAtest-bot-token_0123456789abcdefg";
export const OWNER = 900;
export const APP_KEY = "sb_publishable_test";
export const DB_KEY = "sb_secret_test";
export const ASD = "11111111-1111-4111-8111-111111111111";
export const MIRA = "33333333-3333-4333-8333-333333333333";
export const DOOR = "0123456789abcdef0123456789abcdef";
const SESSION = "session-of-asd";

type Json = Record<string, unknown>;
type Call = { method: string; body: Json };

const json = (body: unknown, status = 200) => Response.json(body, { status });

export const world = (options: { bot?: boolean | string; owner?: boolean; token?: string } = {}) => {
  const it = {
    calls: [] as Call[],
    paid: [] as Json[],
    gifted: [] as Json[],
    told: [] as Json[],
    radioDown: false,
    friends: new Map([[MIRA, "mira"]]),
    refunded: [] as string[],
    codes: [] as Json[],
    honors: [] as Json[],
    people: new Set([ASD, MIRA]),
    payments: new Map<string, string>(),
    until: "2027-01-21T12:00:00+00:00" as string | null,
    owner: options.owner === false ? null : String(OWNER) as string | null,
    door: DOOR as string | null,
    ownerAsked: 0,
    ownerDown: false,
    databaseDown: false,
    telegramDown: false,
    log: [] as string[],
    said: (chat: number) => it.calls.filter(c => c.method === "sendMessage" && c.body.chat_id === chat).map(c => String(c.body.text)),
    used: (method: string) => it.calls.filter(c => c.method === method).map(c => c.body)
  };

  const telegram = (method: string, body: Json) => {
    it.calls.push({ method, body });
    if (it.telegramDown) return json({ ok: false, description: `Unauthorized ${TOKEN}` }, 401);
    if (method === "getMe") return json({ ok: true, result: { id: 1, username: "CrystalfyPlusBot" } });
    if (method === "createInvoiceLink") return json({ ok: true, result: `https://t.me/$${it.calls.length}` });
    return json({ ok: true, result: true });
  };

  const database = async (req: Request, url: URL) => {
    if (it.databaseDown) return json({ message: "down" }, 503);
    if (req.headers.get("apikey") !== DB_KEY) return json({ message: "denied" }, 401);
    if (url.pathname === "/rest/v1/profiles") {
      const id = url.searchParams.get("id")?.slice(3) ?? "";
      return json(it.people.has(id) ? [{ id }] : []);
    }
    if (url.pathname === "/rest/v1/plus_payments") {
      const payer = it.payments.get(url.searchParams.get("charge")?.slice(3) ?? "");
      return json(payer ? [{ payer }] : []);
    }
    if (url.pathname === "/rest/v1/plus_owner") {
      it.ownerAsked++;
      return it.ownerDown ? json({ message: "down" }, 503) : json(it.owner ? [{ person: it.owner }] : []);
    }
    const body = await req.json();
    if (url.pathname.endsWith("/plus_enter")) {
      if (!it.door || body.given !== it.door) return json(false);
      it.owner = body.who;
      it.door = null;
      return json(true);
    }
    if (url.pathname.endsWith("/plus_paid")) { it.paid.push(body); return json(it.people.has(body.who) ? it.until : null); }
    if (url.pathname.endsWith("/plus_gift_to")) return json(body.giver === ASD ? it.friends.get(body.who) ?? null : null);
    if (url.pathname.endsWith("/plus_gifted")) { it.gifted.push(body); return json(it.people.has(body.who) ? { until: it.until, name: "mira" } : null); }
    if (url.pathname.endsWith("/plus_refunded")) { it.refunded.push(body.receipt); return new Response(null, { status: 204 }); }
    if (url.pathname.endsWith("/plus_make_codes")) { it.codes.push(body); return json(Array.from({ length: body.amount }, (_, n) => `AAAABBBBCCC${n + 2}`)); }
    if (url.pathname.endsWith("/honor_give")) { it.honors.push(body); return json(body.nick.toLowerCase() === "ночной кай" ? "Ночной Кай" : null); }
    if (url.pathname.endsWith("/plus_report")) return json({ active: 7, trials: 4, paying: 3, gifts: 2, stars_month: 950, stars_all: 1800 });
    throw new Error("unexpected " + url.pathname);
  };

  globalThis.fetch = async (input, init) => {
    const req = new Request(input as string, init);
    const url = new URL(req.url);
    if (url.host === "api.telegram.org") {
      const [, bot, method] = url.pathname.split("/");
      if (bot !== "bot" + (options.token ?? TOKEN)) return json({ ok: false }, 404);
      return telegram(method, await req.json());
    }
    if (url.host === "db.test" && url.pathname === "/auth/v1/user") return req.headers.get("Authorization") === "Bearer " + SESSION ? json({ id: ASD }) : json({ message: "bad jwt" }, 401);
    if (url.host === "db.test" && url.pathname === "/realtime/v1/api/broadcast") {
      if (it.radioDown) return json({ message: "down" }, 503);
      if (!req.headers.get("apikey")) return json({ message: "Invalid API key" }, 401);
      it.told.push(...(await req.json()).messages);
      return new Response(null, { status: 202 });
    }
    if (url.host === "db.test" && url.pathname.startsWith("/rest/v1/")) return await database(req, url);
    throw new Error(`unexpected request to ${url.origin}${url.pathname}`);
  };

  for (const kind of ["log", "warn", "error"] as const) console[kind] = (...words: unknown[]) => { it.log.push(words.join(" ")); };

  Deno.env.set("SUPABASE_URL", "https://db.test");
  Deno.env.set("SUPABASE_PUBLISHABLE_KEYS", JSON.stringify({ default: APP_KEY }));
  Deno.env.set("SUPABASE_SECRET_KEYS", JSON.stringify({ default: DB_KEY }));
  options.bot === false ? Deno.env.delete("TELEGRAM_BOT_TOKEN") : Deno.env.set("TELEGRAM_BOT_TOKEN", typeof options.bot === "string" ? options.bot : TOKEN);
  return it;
};

let instances = 0;
export const boot = async () => {
  let handle: (req: Request) => Promise<Response> = () => Promise.reject(new Error("Deno.serve was not called"));
  Object.defineProperty(Deno, "serve", { configurable: true, value: (fn: typeof handle) => { handle = fn; } });
  await import(`./index.ts?instance=${++instances}`);
  const post = async (body: unknown, headers: Record<string, string>, method = "POST") => {
    const res = await handle(new Request("https://db.test/functions/v1/plus", { method, headers: { "Content-Type": "application/json", ...headers }, body: method === "POST" ? typeof body === "string" ? body : JSON.stringify(body) : undefined }));
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, body: text ? JSON.parse(text) : null };
  };
  let update = 0;
  return {
    app: (body: unknown, more: { key?: string; session?: string | null; method?: string } = {}) =>
      post(body, { apikey: more.key ?? APP_KEY, ...(more.session === null ? {} : { Authorization: "Bearer " + (more.session ?? SESSION) }) }, more.method),
    telegram: (body: Json, secret: string) => post({ update_id: ++update, ...body }, { "x-telegram-bot-api-secret-token": secret })
  };
};

export const message = (from: number, text: string, more: Json = {}) => ({
  message: { message_id: 5, date: 1, chat: { id: from, type: "private" }, from: { id: from, first_name: "Илья", username: "ilya" }, text, ...more }
});

export const payment = (payload: string, charge: string, more: Json = {}) => ({
  message: { message_id: 6, date: 1, chat: { id: 500, type: "private" }, from: { id: 500, first_name: "Илья" }, successful_payment: { currency: "XTR", total_amount: 100, invoice_payload: payload, telegram_payment_charge_id: charge, provider_payment_charge_id: "p", ...more } }
});
