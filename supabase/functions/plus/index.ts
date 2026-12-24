type Plan = "month" | "year";
type Person = { id: number; first_name?: string; username?: string; is_bot?: boolean };
type Payment = { total_amount: number; invoice_payload: string; telegram_payment_charge_id: string; is_recurring?: boolean; is_first_recurring?: boolean };
type Message = {
  chat: { id: number; type: string };
  from?: Person;
  text?: string;
  reply_to_message?: { from?: Person; text?: string };
  successful_payment?: Payment;
  refunded_payment?: Payment;
};
type Update = { message?: Message; pre_checkout_query?: { id: string; invoice_payload: string } };
type Report = { active: number; trials: number; paying: number; gifts: number; stars_month: number; stars_all: number };
type Order = { kind: Plan; who: string; to?: string };

const PLANS: Record<Plan, { stars: number; title: string; description: string; renews: boolean }> = {
  month: { stars: 100, title: "Crystalfy Plus на месяц", description: "Живой профиль с витриной песен, VIP-вход в комнату и своя комната, стили сообщений, звуки, живые темы, умные плейлисты и копии медиатеки. Продлевается каждые 30 дней, отключить можно в Telegram в любой момент.", renews: true },
  year: { stars: 750, title: "Crystalfy Plus на год", description: "Живой профиль с витриной песен, VIP-вход в комнату и своя комната, стили сообщений, звуки, живые темы, умные плейлисты и копии медиатеки. Один платеж на 365 дней, сам не продлевается.", renews: false }
};
const GIFT = "Подарок: Crystalfy Plus";
const BOT_NUMBER = "9154213271";
const PERIOD = 2_592_000;
const STAR = 0.013;
const MINUTE = 60_000;
const PER_MINUTE = 10;
const SUPPORT = "https://t.me/crystaldiscrod";
const TERMS = "https://crystaldiscordceo.github.io/crystaldiscord/plus-terms.html";
const HELP = `Это касса Crystalfy Plus. Подписку оформляют в самом плеере, на странице Plus.

Вопрос по оплате: просто напиши его сюда.
Передумал: напиши в течение 14 дней после первой оплаты, и мы вернем звезды.
Отключить продление: Telegram, Настройки, Мои звезды, подписка Crystalfy Plus.

Условия: /terms
Telegram и его поддержка с этими оплатами не помогают, помогаем мы.`;
const OWNER_HELP = `${HELP}

Команды владельца:
/stats сколько подписок и звезд
/codes 30 5 пять кодов на 30 дней, после цифр можно дописать заметку
/refund номер_платежа вернуть звезды
/badge ник значок дать человеку особый значок в профиль
Чтобы ответить человеку, ответь на его сообщение.`;
const HONORS: Record<string, string> = { "создатель": "owner", "команда": "team", "тестировщик": "tester", "баги": "bugs", "друг": "friend", "музыкант": "artist" };
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400"
};

class Refusal extends Error {
  constructor(readonly status: number, readonly reason: string) {
    super(reason);
  }
}

const env = (name: string) => (Deno.env.get(name) ?? "").trim();
const keysOf = (name: string): string[] => Object.values(JSON.parse(env(name) || "{}"));
const reply = (status: number, body: unknown) => Response.json(body, { status, headers: CORS });
const token = () => {
  const given = env("TELEGRAM_BOT_TOKEN");
  return /\d{5,}:[\w-]{30,}/.exec(given)?.[0] ?? (/^[\w-]{30,}$/.test(given) ? `${BOT_NUMBER}:${given}` : "");
};

const database = async (path: string, body?: unknown) => {
  const r = await fetch(`${env("SUPABASE_URL")}/rest/v1/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { apikey: keysOf("SUPABASE_SECRET_KEYS")[0], "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) {
    console.error("database", path.split("?")[0], r.status);
    throw new Refusal(502, "down");
  }
  return r.status === 204 ? null : await r.json();
};

let boss = { id: 0, until: 0 };
const owner = async () => {
  if (boss.until < Date.now()) {
    const rows = await database("plus_owner?select=person").catch(() => null);
    if (rows) boss = { id: Number(rows[0]?.person) || 0, until: Date.now() + MINUTE };
  }
  return boss.id;
};

const telegram = async (method: string, body: Record<string, unknown> = {}) => {
  const r = await fetch(`https://api.telegram.org/bot${token()}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000)
  }).catch(() => null);
  const got = await r?.json().catch(() => null);
  if (got?.ok) return got.result;
  console.error("telegram", method, r?.status ?? "no answer");
  throw new Refusal(502, "down");
};

const say = (chat: number, text: string) => telegram("sendMessage", { chat_id: chat, text: text.slice(0, 4000), link_preview_options: { is_disabled: true } }).catch(() => null);

const secret = async () => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(token()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mark = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("crystalfy-plus-webhook"));
  return [...new Uint8Array(mark)].map(b => b.toString(16).padStart(2, "0")).join("");
};

const same = (a: string, b: string) => {
  let wrong = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) wrong |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i);
  return !wrong;
};

let bot: Promise<string> | null = null;
const connect = () => bot ??= (async () => {
  const hook = { url: `${env("SUPABASE_URL")}/functions/v1/plus`, secret_token: await secret(), allowed_updates: ["message", "pre_checkout_query"] };
  const [me] = await Promise.all([telegram("getMe"), telegram("setWebhook", hook)]);
  return me.username as string;
})().catch(e => {
  bot = null;
  throw e;
});

const offer = async () => {
  const given = env("TELEGRAM_BOT_TOKEN");
  if (given && !token()) console.error(`TELEGRAM_BOT_TOKEN holds no token: ${given.length} signs, colon: ${given.includes(":") ? "yes" : "no"}, spaces: ${/\s/.test(given) ? "yes" : "no"}`);
  const name = token() ? await connect().catch(() => null) : null;
  return { open: !!name, month: PLANS.month.stars, year: PLANS.year.stars, bot: name };
};

const accountOf = async (req: Request): Promise<string> => {
  const session = req.headers.get("Authorization") ?? "";
  const r = session ? await fetch(`${env("SUPABASE_URL")}/auth/v1/user`, { headers: { apikey: keysOf("SUPABASE_PUBLISHABLE_KEYS")[0], Authorization: session }, signal: AbortSignal.timeout(8000) }) : null;
  const id = r?.ok ? (await r.json()).id : null;
  if (!id) throw new Refusal(401, "signin");
  return id;
};

const visits = new Map<string, { until: number; count: number }>();
const admit = (who: string) => {
  const seen = visits.get(who);
  if (seen && seen.until > Date.now()) {
    if (++seen.count > PER_MINUTE) throw new Refusal(429, "busy");
    return;
  }
  if (visits.size > 5000) visits.clear();
  visits.set(who, { until: Date.now() + MINUTE, count: 1 });
};

const buyer = async (req: Request) => {
  if (!token()) throw new Refusal(503, "closed");
  const who = await accountOf(req);
  admit(who);
  return who;
};

const invoice = async (kind: Plan, words: { title: string; description: string; payload: string; renews: boolean }) => {
  await connect();
  return await telegram("createInvoiceLink", {
    title: words.title,
    description: words.description,
    payload: words.payload,
    provider_token: "",
    currency: "XTR",
    prices: [{ label: "Crystalfy Plus", amount: PLANS[kind].stars }],
    ...(words.renews ? { subscription_period: PERIOD } : {})
  });
};

const buy = async (req: Request, kind: Plan) => {
  const who = await buyer(req);
  return { url: await invoice(kind, { ...PLANS[kind], payload: `${kind}:${who}` }) };
};

const friendOf = (order: Order): Promise<string | null> => database("rpc/plus_gift_to", { giver: order.who, who: order.to });

const give = async (req: Request, kind: Plan, to: string) => {
  const who = await buyer(req);
  if (to === who) throw new Refusal(400, "question");
  const name = await friendOf({ kind, who, to });
  if (!name) throw new Refusal(404, "friend");
  const description = `Crystalfy Plus на ${kind === "year" ? "год" : "30 дней"} для ${name}. Один платеж, сам не продлевается. Подарок включится сразу после оплаты.`;
  return { url: await invoice(kind, { title: GIFT, description, payload: `gift-${kind}:${who}:${to}`, renews: false }), name };
};

const orderOf = (payload: string): Order | null => {
  const [, gift, kind, who, to] = /^(gift-)?(month|year):([0-9a-f-]{36})(?::([0-9a-f-]{36}))?$/.exec(payload) ?? [];
  return who && !!gift === !!to ? { kind: kind as Plan, who, ...(to ? { to } : {}) } : null;
};

const doubt = async (order: Order | null) => {
  if (!order) return "Этот счет устарел. Открой страницу Plus в плеере и нажми оплату еще раз";
  const known = order.to ? await friendOf(order) : (await database(`profiles?id=eq.${order.who}&select=id`)).length;
  if (known) return "";
  return order.to ? "Этого друга больше нет в твоем списке. Открой его профиль в плеере и попробуй еще раз" : "Аккаунт Crystalfy не найден. Войди в него в плеере и нажми оплату еще раз";
};

const checkout = async (query: NonNullable<Update["pre_checkout_query"]>) => {
  const refusal = await doubt(orderOf(query.invoice_payload)).catch(() => "Сервер не отвечает. Попробуй через пару минут, звезды не списаны");
  await telegram("answerPreCheckoutQuery", { pre_checkout_query_id: query.id, ok: !refusal, ...(refusal ? { error_message: refusal } : {}) }).catch(() => null);
};

const dayOf = (time: string) => new Date(time).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Kyiv" });

const giveBack = async (person: number, receipt: string) => {
  await telegram("refundStarPayment", { user_id: person, telegram_payment_charge_id: receipt });
  await database("rpc/plus_refunded", { receipt });
};

const goneBack = async (message: Message, person: number, receipt: string, text: string) => {
  await giveBack(person, receipt).catch(() => null);
  await say(message.chat.id, text);
};

const ring = async (people: string[]) => {
  const r = await fetch(`${env("SUPABASE_URL")}/realtime/v1/api/broadcast`, {
    method: "POST",
    headers: { apikey: keysOf("SUPABASE_SECRET_KEYS")[0], "Content-Type": "application/json" },
    body: JSON.stringify({ messages: people.map(id => ({ topic: `inbox:${id}`, event: "gift", payload: {}, private: false })) }),
    signal: AbortSignal.timeout(5000)
  }).catch(() => null);
  if (!r?.ok) console.error("broadcast", r?.status ?? "no answer");
};

const gifted = async (message: Message, payment: Payment, order: Order) => {
  const person = message.from?.id ?? message.chat.id;
  const receipt = payment.telegram_payment_charge_id;
  const got = await database("rpc/plus_gifted", { receipt, giver: order.who, who: order.to, payer_id: String(person), kind: order.kind, price: payment.total_amount });
  if (!got) return await goneBack(message, person, receipt, "Аккаунта твоего друга больше нет, поэтому я вернул звезды.");
  await ring([order.to!, order.who]);
  await say(message.chat.id, `Подарок у ${got.name}! Crystalfy Plus включен до ${dayOf(got.until)}. Друг увидит его в плеере.`);
  const main = await owner();
  if (main) await say(main, `Подарок: ${payment.total_amount} звезд, ${order.kind === "year" ? "год" : "месяц"}\nНомер платежа: ${receipt}`);
};

const paid = async (message: Message, payment: Payment) => {
  const person = message.from?.id ?? message.chat.id;
  const receipt = payment.telegram_payment_charge_id;
  const order = orderOf(payment.invoice_payload);
  if (!order) {
    console.error("payment without an order", receipt);
    return;
  }
  if (order.to) return await gifted(message, payment, order);
  const until = await database("rpc/plus_paid", { receipt, who: order.who, payer_id: String(person), kind: order.kind, price: payment.total_amount });
  if (!until) {
    if (payment.is_recurring) await telegram("editUserStarSubscription", { user_id: person, telegram_payment_charge_id: receipt, is_canceled: true }).catch(() => null);
    return await goneBack(message, person, receipt, "Этого аккаунта Crystalfy больше нет, поэтому я вернул звезды и отключил продление.");
  }
  const again = payment.is_recurring && !payment.is_first_recurring;
  await say(message.chat.id, again ? `Crystalfy Plus продлен до ${dayOf(until)}.` : `Спасибо! Crystalfy Plus включен до ${dayOf(until)}. Вернись в плеер, он увидит подписку сам.`);
  const main = await owner();
  if (main) await say(main, `${again ? "Продление" : "Новая оплата"}: ${payment.total_amount} звезд, ${order.kind === "year" ? "год" : "месяц"}\nНомер платежа: ${receipt}`);
};

const codeText = (code: string) => code.replace(/(.{4})(?=.)/g, "$1-");

const manage = async (command: string, rest: string): Promise<string> => {
  if (command === "/stats") {
    const r: Report = await database("rpc/plus_report", {});
    return `Plus сейчас у ${r.active}: платят ${r.paying}, пробуют бесплатно ${r.trials}, подарков ${r.gifts}.\nЗвезд за 30 дней: ${r.stars_month}, это около ${(r.stars_month * STAR).toFixed(2)} $.\nЗвезд за все время: ${r.stars_all}.`;
  }
  if (command === "/codes") {
    const [, days, amount, about = ""] = /^(\d{1,4})\s+(\d{1,3})(?:\s+(.+))?$/s.exec(rest) ?? [];
    if (!(+days >= 1 && +days <= 3660 && +amount >= 1 && +amount <= 100)) return "Напиши так: /codes 30 5. Первая цифра дни, вторая сколько кодов, до 100 за раз.";
    const codes: string[] = await database("rpc/plus_make_codes", { amount: +amount, span: +days, people: 1, about: about.slice(0, 200) });
    return `Коды на ${days} дн., каждый на один аккаунт:\n\n${codes.map(codeText).join("\n")}`;
  }
  if (command === "/badge") {
    const [, nick, minus, word = ""] = /^(.+)\s+(-?)(\S+)$/s.exec(rest) ?? [];
    const title = word.toLowerCase();
    if (!Object.hasOwn(HONORS, title)) return `Напиши так: /badge ник значок. Чтобы забрать, поставь перед значком минус. Значки: ${Object.keys(HONORS).join(", ")}.`;
    const name = await database("rpc/honor_give", { nick: nick.trim(), what: HONORS[title], give: !minus });
    return name ? `Значок «${title[0].toUpperCase()}${title.slice(1)}» ${minus ? "убран" : "теперь есть"} у ${name}.` : "Такого ника нет.";
  }
  const [payment] = rest ? await database(`plus_payments?charge=eq.${encodeURIComponent(rest)}&refunded_at=is.null&select=payer`) : [];
  if (!payment) return "Такого платежа нет или звезды уже вернули.";
  await giveBack(+payment.payer, rest);
  return "Звезды вернул, дни из подписки убрал.";
};

const welcome = async (message: Message, key: string) => {
  const id = message.from?.id;
  if (!id || !await database("rpc/plus_enter", { given: key, who: String(id) })) return say(message.chat.id, HELP);
  boss = { id, until: Date.now() + MINUTE };
  return say(message.chat.id, `Готово, ты владелец Crystalfy Plus. Сюда будут приходить оплаты и вопросы людей.\n\n${OWNER_HELP}`);
};

const answer = async (message: Message) => {
  const chat = message.chat.id;
  const text = (message.text ?? "").trim();
  const [, key] = /^\/start own-([0-9a-f]{32})$/.exec(text) ?? [];
  if (key) return await welcome(message, key);
  const main = await owner();
  const mine = !!main && message.from?.id === main;
  const [word] = text.split(/\s+/);
  const command = word.startsWith("/") ? word.split("@")[0].toLowerCase() : "";
  if (["/start", "/help", "/support", "/paysupport"].includes(command)) return say(chat, mine ? OWNER_HELP : HELP);
  if (command === "/terms") return say(chat, `Условия Crystalfy Plus: ${TERMS}`);
  if (mine && ["/stats", "/codes", "/refund", "/badge"].includes(command)) {
    return say(chat, await manage(command, text.slice(word.length).trim()).catch(() => "Не получилось, сервер или Telegram не ответили. Попробуй еще раз."));
  }
  if (command || !text) return say(chat, mine ? OWNER_HELP : HELP);
  if (mine) {
    const to = message.reply_to_message?.from?.is_bot && /^#(\d+) /.exec(message.reply_to_message.text ?? "")?.[1];
    if (!to) return say(chat, OWNER_HELP);
    const sent = await say(+to, `Ответ Crystalfy:\n${text}`);
    return say(chat, sent ? "Ответ отправлен." : "Не дошло: человек мог закрыть чат с ботом.");
  }
  if (!main) return say(chat, `Напиши сюда, ответим: ${SUPPORT}`);
  const name = [message.from?.first_name, message.from?.username && `(@${message.from.username})`].filter(Boolean).join(" ");
  const sent = await say(main, `#${chat} ${name}\n${text.slice(0, 3500)}`);
  return say(chat, sent ? "Передал, ответ придет сюда." : `Не получилось передать. Напиши сюда: ${SUPPORT}`);
};

const receive = async (update: Update | null) => {
  if (update?.pre_checkout_query) return await checkout(update.pre_checkout_query);
  const message = update?.message;
  if (!message || message.chat.type !== "private") return;
  if (message.successful_payment) return await paid(message, message.successful_payment);
  if (message.refunded_payment) return await database("rpc/plus_refunded", { receipt: message.refunded_payment.telegram_payment_charge_id });
  await answer(message);
};

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    if (req.method !== "POST") throw new Refusal(405, "method");
    const mark = req.headers.get("x-telegram-bot-api-secret-token");
    if (mark !== null) {
      if (!token() || !same(mark, await secret())) throw new Refusal(401, "app");
      await receive(await req.json().catch(() => null));
      return reply(200, { ok: true });
    }
    if (!keysOf("SUPABASE_PUBLISHABLE_KEYS").includes(req.headers.get("apikey") ?? "")) throw new Refusal(401, "app");
    const body = await req.json().catch(() => null);
    if (body?.act === "offer") return reply(200, await offer());
    if (body?.act === "buy" && Object.hasOwn(PLANS, body.plan ?? "")) return reply(200, await buy(req, body.plan));
    if (body?.act === "gift" && Object.hasOwn(PLANS, body.plan ?? "") && /^[0-9a-f-]{36}$/.test(String(body.to))) return reply(200, await give(req, body.plan, body.to));
    throw new Refusal(400, "question");
  } catch (e) {
    if (e instanceof Refusal) return reply(e.status, { error: e.reason });
    console.error("plus", e instanceof Error ? e.name : "error");
    return reply(502, { error: "down" });
  }
});
