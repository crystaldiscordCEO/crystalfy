import assert from "node:assert/strict";
import { APP_KEY, ASD, boot, DOOR, message, MIRA, OWNER, payment, TOKEN, world } from "./world.ts";

const opened = async (options?: Parameters<typeof world>[0]) => {
  const it = world(options);
  const server = await boot();
  await server.app({ act: "offer" });
  const secret = String(it.used("setWebhook")[0]?.secret_token ?? "");
  it.calls.length = 0;
  return { it, app: server.app, tell: (body: Record<string, unknown>) => server.telegram(body, secret), server };
};

Deno.test("shows the prices and says that payment is open", async () => {
  world();
  const { app } = await boot();
  const res = await app({ act: "offer" }, { session: null });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { open: true, month: 100, year: 750, bot: "CrystalfyPlusBot" });
});

Deno.test("shows the prices before the owner has connected a bot", async () => {
  const it = world({ bot: false });
  const { app } = await boot();
  assert.deepEqual((await app({ act: "offer" })).body, { open: false, month: 100, year: 750, bot: null });
  assert.deepEqual([(await app({ act: "buy", plan: "month" })).status, (await app({ act: "buy", plan: "month" })).body], [503, { error: "closed" }]);
  assert.equal(it.calls.length, 0);
});

Deno.test("shows the prices when Telegram refuses the bot", async () => {
  const it = world();
  it.telegramDown = true;
  const { app } = await boot();
  const res = await app({ act: "offer" });
  assert.deepEqual(res.body, { open: false, month: 100, year: 750, bot: null });
  assert.equal((res.text + it.log.join(" ")).includes(TOKEN), false);
  it.telegramDown = false;
  assert.equal((await app({ act: "offer" })).body.open, true);
});

Deno.test("finds the token inside a whole message from BotFather", async () => {
  for (const pasted of [`Use this token to access the HTTP API:\n${TOKEN}\nKeep your token secure`, `"${TOKEN}"`, `TELEGRAM_BOT_TOKEN=${TOKEN}`, `https://api.telegram.org/bot${TOKEN}/getMe`]) {
    const it = world({ bot: pasted });
    const { app } = await boot();
    assert.equal((await app({ act: "offer" })).body.open, true, pasted);
    assert.equal(it.used("setWebhook").length, 1);
  }
});

Deno.test("puts the bot's number before a token saved without it", async () => {
  const half = TOKEN.split(":")[1];
  const it = world({ bot: half, token: "9154213271:" + half });
  const { app } = await boot();
  assert.deepEqual((await app({ act: "offer" })).body, { open: true, month: 100, year: 750, bot: "CrystalfyPlusBot" });
  assert.equal((await app({ act: "buy", plan: "month" })).status, 200);
  assert.equal(it.log.length, 0);
});

Deno.test("tells the owner in the log that the secret holds no token, without showing it", async () => {
  const it = world({ bot: "Crystalfy Plus Bot" });
  const { app } = await boot();
  assert.deepEqual((await app({ act: "offer" })).body, { open: false, month: 100, year: 750, bot: null });
  assert.equal((await app({ act: "buy", plan: "month" })).status, 503);
  assert.equal(it.calls.length, 0);
  assert.match(it.log.join(" "), /TELEGRAM_BOT_TOKEN holds no token: 18 signs, colon: no, spaces: yes/);
  assert.equal(it.log.join(" ").includes("Crystalfy Plus Bot"), false);
});

Deno.test("connects the bot by itself, once per start", async () => {
  const it = world();
  const { app } = await boot();
  await app({ act: "offer" });
  await app({ act: "offer" });
  assert.equal(it.used("setWebhook").length, 1);
  const hook = it.used("setWebhook")[0];
  assert.equal(hook.url, "https://db.test/functions/v1/plus");
  assert.deepEqual(hook.allowed_updates, ["message", "pre_checkout_query"]);
  assert.match(String(hook.secret_token), /^[0-9a-f]{64}$/);
  assert.equal(String(hook.secret_token).includes("test-bot-token"), false);
});

Deno.test("gives a monthly invoice that renews and a yearly one that does not", async () => {
  const { it, app } = await opened();
  const month = await app({ act: "buy", plan: "month" });
  assert.match(month.body.url, /^https:\/\/t\.me\/\$/);
  await app({ act: "buy", plan: "year" });
  const [first, second] = it.used("createInvoiceLink");
  assert.equal(first.currency, "XTR");
  assert.equal(first.provider_token, "");
  assert.equal(first.subscription_period, 2592000);
  assert.equal(first.payload, "month:" + ASD);
  assert.equal((first.prices as { amount: number }[])[0].amount, 100);
  assert.equal("subscription_period" in second, false);
  assert.equal(second.payload, "year:" + ASD);
  assert.equal((second.prices as { amount: number }[])[0].amount, 750);
  for (const invoice of [first, second]) {
    assert.ok(String(invoice.title).length <= 32);
    assert.ok(String(invoice.description).length <= 255);
    assert.equal((invoice.prices as unknown[]).length, 1);
  }
});

Deno.test("sells only to a signed in account", async () => {
  const { it, app } = await opened();
  assert.equal((await app({ act: "buy", plan: "month" }, { session: null })).status, 401);
  assert.deepEqual((await app({ act: "buy", plan: "month" }, { session: "forged" })).body, { error: "signin" });
  assert.equal(it.used("createInvoiceLink").length, 0);
});

Deno.test("refuses callers without the app key and broken questions", async () => {
  const { app } = await opened();
  assert.equal((await app({ act: "offer" }, { key: "wrong" })).status, 401);
  for (const body of ["not json", "null", {}, { act: "steal" }, { act: "buy" }, { act: "buy", plan: "forever" }, { act: "buy", plan: "constructor" }]) assert.equal((await app(body)).status, 400, JSON.stringify(body));
  assert.equal((await app(null, { method: "GET" })).status, 405);
});

Deno.test("answers the browser check before a request", async () => {
  world();
  const { app } = await boot();
  const res = await app(null, { method: "OPTIONS" });
  assert.equal(res.status, 204);
  assert.match(res.headers.get("access-control-allow-headers") ?? "", /apikey/);
  assert.match(res.headers.get("access-control-allow-headers") ?? "", /authorization/);
});

Deno.test("stops one account from asking for invoices without end", async () => {
  const { app } = await opened();
  const answers = [];
  for (let i = 0; i < 12; i++) answers.push((await app({ act: "buy", plan: "month" })).status);
  assert.deepEqual([answers.filter(s => s === 200).length, answers.at(-1)], [10, 429]);
});

Deno.test("believes only Telegram", async () => {
  const { it, server } = await opened();
  const forged = await server.telegram(payment("year:" + ASD, "free"), "0".repeat(64));
  assert.equal(forged.status, 401);
  assert.equal((await server.telegram(payment("year:" + ASD, "free"), "")).status, 401);
  assert.equal(it.paid.length, 0);
});

Deno.test("nobody passes for Telegram while there is no bot", async () => {
  const it = world({ bot: false });
  const server = await boot();
  for (const secret of ["", "0".repeat(64)]) assert.equal((await server.telegram(payment("year:" + ASD, "free"), secret)).status, 401);
  assert.equal(it.paid.length, 0);
});

Deno.test("allows the payment when the account exists", async () => {
  const { it, tell } = await opened();
  const ask = (payload: string) => tell({ pre_checkout_query: { id: "q", from: { id: 500 }, currency: "XTR", total_amount: 100, invoice_payload: payload } });
  await ask("month:" + ASD);
  assert.deepEqual(it.used("answerPreCheckoutQuery"), [{ pre_checkout_query_id: "q", ok: true }]);
  await ask("month:22222222-2222-4222-8222-222222222222");
  await ask("rubbish");
  it.databaseDown = true;
  await ask("month:" + ASD);
  const refusals = it.used("answerPreCheckoutQuery").slice(1);
  assert.deepEqual(refusals.map(r => r.ok), [false, false, false]);
  assert.ok(refusals.every(r => String(r.error_message).length > 10));
});

Deno.test("turns Plus on after the payment and tells both sides", async () => {
  const { it, tell } = await opened();
  const res = await tell(payment("month:" + ASD, "charge-1", { is_recurring: true, is_first_recurring: true, subscription_expiration_date: 1 }));
  assert.equal(res.status, 200);
  assert.deepEqual(it.paid, [{ receipt: "charge-1", who: ASD, payer_id: "500", kind: "month", price: 100 }]);
  assert.match(it.said(500)[0], /21\.01\.2027/);
  assert.match(it.said(OWNER)[0], /100/);
});

Deno.test("asks Telegram to send the payment again when the database is down", async () => {
  const { it, tell } = await opened();
  it.databaseDown = true;
  assert.equal((await tell(payment("month:" + ASD, "charge-1"))).status, 502);
  assert.equal(it.said(500).length, 0);
  it.databaseDown = false;
  assert.equal((await tell(payment("month:" + ASD, "charge-1"))).status, 200);
  assert.equal(it.paid.length, 1);
});

Deno.test("a silent Telegram does not repeat a recorded payment", async () => {
  const { it, tell } = await opened();
  it.telegramDown = true;
  assert.equal((await tell(payment("month:" + ASD, "charge-1"))).status, 200);
  assert.equal(it.paid.length, 1);
});

Deno.test("gives the stars back when the account is gone", async () => {
  const { it, tell } = await opened();
  await tell(payment("month:22222222-2222-4222-8222-222222222222", "charge-9", { is_recurring: true }));
  assert.deepEqual(it.used("refundStarPayment"), [{ user_id: 500, telegram_payment_charge_id: "charge-9" }]);
  assert.deepEqual(it.used("editUserStarSubscription"), [{ user_id: 500, telegram_payment_charge_id: "charge-9", is_canceled: true }]);
  assert.deepEqual(it.refunded, ["charge-9"]);
});

Deno.test("a refund in Telegram ends the paid days", async () => {
  const { it, tell } = await opened();
  await tell(message(500, "", { text: undefined, refunded_payment: { currency: "XTR", total_amount: 100, invoice_payload: "month:" + ASD, telegram_payment_charge_id: "charge-1" } }));
  assert.deepEqual(it.refunded, ["charge-1"]);
});

Deno.test("answers the commands Telegram requires", async () => {
  const { it, tell } = await opened();
  for (const text of ["/start", "/help", "/paysupport", "/support"]) await tell(message(500, text));
  await tell(message(500, "/terms@CrystalfyPlusBot"));
  const said = it.said(500);
  assert.equal(said.length, 5);
  assert.ok(said.slice(0, 4).every(t => /верн/i.test(t)));
  assert.match(said[4], /https:\/\/crystaldiscordceo\.github\.io\/crystaldiscord\/plus-terms\.html/);
  assert.equal(it.said(OWNER).length, 0);
});

Deno.test("the secret link makes a person the owner, once", async () => {
  const { it, tell } = await opened({ owner: false });
  await tell(message(700, "/start own-" + DOOR));
  assert.match(it.said(700)[0], /владелец[^]*\/codes/);
  await tell(message(700, "/stats"));
  assert.match(it.said(700)[1], /950/);
  await tell(message(800, "/start own-" + DOOR));
  await tell(message(800, "/stats"));
  assert.equal(it.said(800).length, 2);
  assert.ok(it.said(800).every(t => !/\/codes|950/.test(t)));
  assert.equal(it.owner, "700");
});

Deno.test("a wrong link is an ordinary start", async () => {
  const { it, tell } = await opened({ owner: false });
  for (const text of ["/start own-", "/start own-xyz", "/start own-" + "0".repeat(32), "own-" + DOOR, "/help own-" + DOOR]) await tell(message(700, text));
  assert.equal(it.said(700).length, 5);
  assert.ok(it.said(700).every(t => !/\/codes/.test(t)));
  assert.equal(it.owner, null);
});

Deno.test("asks the database who the owner is once a minute, not for every message", async () => {
  const { it, tell } = await opened();
  for (const text of ["/start", "Привет", "/terms", "/stats"]) await tell(message(OWNER, text));
  assert.equal(it.ownerAsked, 1);
});

Deno.test("a payment counts even when the owner can not be found", async () => {
  const { it, tell } = await opened();
  it.ownerDown = true;
  assert.equal((await tell(payment("month:" + ASD, "charge-1"))).status, 200);
  assert.equal(it.paid.length, 1);
  assert.equal(it.said(500).length, 1);
  assert.equal(it.said(OWNER).length, 0);
  it.ownerDown = false;
  await tell(payment("month:" + ASD, "charge-2"));
  assert.equal(it.said(OWNER).length, 1);
});

Deno.test("carries questions to the owner and answers back", async () => {
  const { it, tell } = await opened();
  await tell(message(500, "Оплатил, а Plus не включился"));
  assert.match(it.said(OWNER)[0], /^#500 Илья \(@ilya\)\nОплатил, а Plus не включился$/);
  assert.equal(it.said(500).length, 1);
  await tell(message(OWNER, "Сейчас включу", { reply_to_message: { from: { is_bot: true }, text: it.said(OWNER)[0] } }));
  assert.match(it.said(500)[1], /Сейчас включу/);
});

Deno.test("points to the support chat when no owner is set", async () => {
  const { it, tell } = await opened({ owner: false });
  await tell(message(500, "Помогите"));
  assert.match(it.said(500)[0], /https:\/\/t\.me\/crystaldiscrod/);
  await tell(payment("month:" + ASD, "charge-1"));
  assert.equal(it.paid.length, 1);
});

Deno.test("the owner sees the income and makes codes", async () => {
  const { it, tell } = await opened();
  await tell(message(OWNER, "/stats"));
  assert.match(it.said(OWNER)[0], /950/);
  assert.match(it.said(OWNER)[0], /12\.35/);
  await tell(message(OWNER, "/codes 30 3 розыгрыш в дискорде"));
  assert.deepEqual(it.codes, [{ amount: 3, span: 30, people: 1, about: "розыгрыш в дискорде" }]);
  assert.match(it.said(OWNER)[1], /AAAA-BBBB-CCC2\nAAAA-BBBB-CCC3\nAAAA-BBBB-CCC4/);
  for (const bad of ["/codes", "/codes 0 5", "/codes 30 500", "/codes x y"]) await tell(message(OWNER, bad));
  assert.equal(it.codes.length, 1);
});

Deno.test("the owner gives and takes back special badges", async () => {
  const { it, tell } = await opened();
  await tell(message(OWNER, "/badge ночной кай тестировщик"));
  await tell(message(OWNER, "/badge Ночной Кай -Тестировщик"));
  assert.deepEqual(it.honors, [{ nick: "ночной кай", what: "tester", give: true }, { nick: "Ночной Кай", what: "tester", give: false }]);
  assert.match(it.said(OWNER)[0], /Значок «Тестировщик» теперь есть у Ночной Кай/);
  assert.match(it.said(OWNER)[1], /Значок «Тестировщик» убран у Ночной Кай/);
  await tell(message(OWNER, "/badge никто друг"));
  assert.match(it.said(OWNER)[2], /Такого ника нет/);
  for (const bad of ["/badge", "/badge кай", "/badge кай король"]) await tell(message(OWNER, bad));
  assert.equal(it.honors.length, 3);
  for (const text of it.said(OWNER).slice(3)) assert.match(text, /Напиши так: \/badge ник значок/);
  await tell(message(500, "/badge ночной кай создатель"));
  assert.equal(it.honors.length, 3);
});

Deno.test("the owner gives money back by the receipt", async () => {
  const { it, tell } = await opened();
  it.payments.set("charge-1", "500");
  await tell(message(OWNER, "/refund charge-1"));
  assert.deepEqual(it.used("refundStarPayment"), [{ user_id: 500, telegram_payment_charge_id: "charge-1" }]);
  assert.deepEqual(it.refunded, ["charge-1"]);
  await tell(message(OWNER, "/refund nothing"));
  assert.equal(it.used("refundStarPayment").length, 1);
});

Deno.test("a refund that Telegram refused does not end Plus", async () => {
  const { it, tell } = await opened();
  it.payments.set("charge-1", "500");
  it.telegramDown = true;
  assert.equal((await tell(message(OWNER, "/refund charge-1"))).status, 200);
  assert.deepEqual(it.refunded, []);
});

Deno.test("other people can not use the owner commands", async () => {
  const { it, tell } = await opened();
  it.payments.set("charge-1", "500");
  for (const text of ["/stats", "/codes 30 3", "/refund charge-1"]) await tell(message(500, text));
  assert.deepEqual([it.codes.length, it.refunded.length, it.used("refundStarPayment").length], [0, 0, 0]);
  assert.ok(it.said(500).every(t => !/950/.test(t)));
});

Deno.test("keeps quiet in groups", async () => {
  const { it, tell } = await opened();
  await tell(message(500, "/start", { chat: { id: -100, type: "supergroup" } }));
  assert.equal(it.calls.length, 0);
});

Deno.test("never shows its keys", async () => {
  const { it, app, tell } = await opened();
  it.telegramDown = true;
  const texts = [await app({ act: "buy", plan: "month" }), await tell(message(500, "/start"))].map(r => r.text);
  const all = texts.join(" ") + it.log.join(" ");
  for (const secret of [TOKEN, "sb_secret_test"]) assert.equal(all.includes(secret), false);
  assert.ok(APP_KEY);
});

Deno.test("a gift is one payment for a friend, by month too", async () => {
  const { it, app } = await opened();
  const month = await app({ act: "gift", plan: "month", to: MIRA });
  assert.match(month.body.url, /^https:\/\/t\.me\/\$/);
  assert.equal(month.body.name, "mira");
  await app({ act: "gift", plan: "year", to: MIRA });
  const [first, second] = it.used("createInvoiceLink");
  assert.equal(first.payload, `gift-month:${ASD}:${MIRA}`);
  assert.equal(second.payload, `gift-year:${ASD}:${MIRA}`);
  assert.deepEqual([first, second].map(x => (x.prices as { amount: number }[])[0].amount), [100, 750]);
  for (const invoice of [first, second]) {
    assert.equal("subscription_period" in invoice, false);
    assert.ok(String(invoice.payload).length <= 128);
    assert.ok(String(invoice.title).length <= 32);
    assert.ok(String(invoice.description).length <= 255);
    assert.match(String(invoice.description), /mira/);
    assert.match(String(invoice.description), /не продлевается/);
  }
});

Deno.test("a gift goes only from a signed in account to a real friend", async () => {
  const { it, app } = await opened();
  assert.equal((await app({ act: "gift", plan: "month", to: MIRA }, { session: null })).status, 401);
  it.friends.clear();
  const stranger = await app({ act: "gift", plan: "month", to: MIRA });
  assert.deepEqual([stranger.status, stranger.body], [404, { error: "friend" }]);
  for (const to of [undefined, "", "mira", 5, `${MIRA}:x`, ASD]) assert.equal((await app({ act: "gift", plan: "month", to })).status, 400, String(to));
  assert.equal((await app({ act: "gift", plan: "forever", to: MIRA })).status, 400);
  assert.equal(it.used("createInvoiceLink").length, 0);
});

Deno.test("before the money moves a gift is checked once more", async () => {
  const { it, tell } = await opened();
  await tell({ pre_checkout_query: { id: "q1", invoice_payload: `gift-month:${ASD}:${MIRA}` } });
  it.friends.clear();
  await tell({ pre_checkout_query: { id: "q2", invoice_payload: `gift-month:${ASD}:${MIRA}` } });
  it.databaseDown = true;
  await tell({ pre_checkout_query: { id: "q3", invoice_payload: `gift-year:${ASD}:${MIRA}` } });
  const [yes, no, down] = it.used("answerPreCheckoutQuery");
  assert.equal(yes.ok, true);
  assert.equal(no.ok, false);
  assert.match(String(no.error_message), /друга больше нет/);
  assert.equal(down.ok, false);
  assert.match(String(down.error_message), /не списаны/);
});

Deno.test("a paid gift reaches the friend, the giver and the owner hear about it", async () => {
  const { it, tell } = await opened();
  await tell(payment(`gift-month:${ASD}:${MIRA}`, "g1"));
  assert.deepEqual(it.gifted, [{ receipt: "g1", giver: ASD, who: MIRA, payer_id: "500", kind: "month", price: 100 }]);
  assert.equal(it.paid.length, 0);
  assert.match(it.said(500)[0], /mira/);
  assert.match(it.said(500)[0], /21\.01\.2027/);
  assert.match(it.said(OWNER)[0], /Подарок: 100 звезд, месяц/);
  assert.match(it.said(OWNER)[0], /g1/);
});

Deno.test("a gift for an account that is gone is paid back", async () => {
  const { it, tell } = await opened();
  it.people.delete(MIRA);
  await tell(payment(`gift-month:${ASD}:${MIRA}`, "g1"));
  assert.deepEqual(it.used("refundStarPayment"), [{ user_id: 500, telegram_payment_charge_id: "g1" }]);
  assert.deepEqual(it.refunded, ["g1"]);
  assert.match(it.said(500)[0], /вернул звезды/);
  assert.equal(it.said(OWNER).length, 0);
});

Deno.test("the owner sees how many gifts there were", async () => {
  const { it, tell } = await opened();
  await tell(message(OWNER, "/stats"));
  assert.match(it.said(OWNER)[0], /подарков 2/i);
});

Deno.test("both players hear about the gift at once and nothing private travels there", async () => {
  const { it, tell } = await opened();
  await tell(payment(`gift-month:${ASD}:${MIRA}`, "g1"));
  assert.deepEqual(it.told, [MIRA, ASD].map(id => ({ topic: `inbox:${id}`, event: "gift", payload: {}, private: false })));
  it.radioDown = true;
  await tell(payment(`gift-year:${ASD}:${MIRA}`, "g2"));
  assert.equal(it.gifted.length, 2);
  assert.equal(it.said(500).length, 2);
});

Deno.test("the invoice sells only what is not free", async () => {
  const { it, app } = await opened();
  await app({ act: "buy", plan: "month" });
  await app({ act: "buy", plan: "year" });
  for (const { description } of it.used("createInvoiceLink")) {
    assert.doesNotMatch(String(description), /облак/i);
    assert.match(String(description), /профил/i);
    assert.match(String(description), /комнат/i);
  }
});
