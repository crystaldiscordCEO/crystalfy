type Token = { access_token: string; refresh_token: string | null; expires_at: string };
type Sound = {
  id?: number;
  urn?: string;
  title?: string;
  user?: { username?: string; avatar_url?: string };
  permalink_url?: string;
  artwork_url?: string | null;
  duration?: number;
  genre?: string;
  tag_list?: string;
  playback_count?: number;
};

const SEARCH = "https://api.soundcloud.com/tracks";
const LOGIN = "https://secure.soundcloud.com/oauth/token";
const SOUND = /^https:\/\/[\w-]+(\.[\w-]+)*\.(sndcdn\.com|soundcloud\.cloud)\//;
const FIXED = { access: "playable", limit: "200", linked_partitioning: "true" };
const PRIVATE = ["client_id", "client_secret", "oauth_token"];
const SPARE = 120_000;
const PAUSE = 60;
const LONG_PAUSE = 600;
const PER_MINUTE = { search: 60, play: 20 };
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400"
};

class Refusal extends Error {
  constructor(readonly status: number, readonly reason: string, readonly wait = 0) {
    super(reason);
  }
}

const env = (name: string) => (Deno.env.get(name) ?? "").trim();
const keysOf = (name: string): string[] => Object.values(JSON.parse(env(name) || "{}"));
const reply = (status: number, body: unknown) => Response.json(body, { status, headers: CORS });
const secondsTo = (time: number) => Math.ceil((time - Date.now()) / 1000);

type Work = "search" | "play";
const halted = new Map<Work | "login", { until: number; status: number; reason: string }>();
const halt = (what: Work | "login", status: number, reason: string, wait: number) => {
  halted.set(what, { until: Date.now() + wait * 1000, status, reason });
  return new Refusal(status, reason, wait);
};
const busy = (what: Work | "login", r: Response) => halt(what, 429, "busy", Math.min(3600, Number(r.headers.get("Retry-After")) || PAUSE));
const rested = (work: Work) => {
  for (const what of ["login", work] as const) {
    const stop = halted.get(what);
    if (stop && stop.until > Date.now()) throw new Refusal(stop.status, stop.reason, secondsTo(stop.until));
  }
};

const table = (query: string, init: RequestInit = {}) =>
  fetch(`${env("SUPABASE_URL")}/rest/v1/soundcloud_token?${query}`, {
    ...init,
    headers: { apikey: keysOf("SUPABASE_SECRET_KEYS")[0], "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }
  });

const savedToken = async (): Promise<Token | null> => {
  const r = await table("id=eq.main&select=access_token,refresh_token,expires_at");
  if (r.ok) return (await r.json())[0] ?? null;
  console.error("soundcloud_token read", r.status);
  return null;
};

const login = async (form: Record<string, string>, headers: Record<string, string> = {}): Promise<Token | null> => {
  const r = await fetch(LOGIN, { method: "POST", headers: { Accept: "application/json; charset=utf-8", ...headers }, body: new URLSearchParams(form), signal: AbortSignal.timeout(10_000) });
  if (r.status === 429) throw busy("login", r);
  const got = r.ok ? await r.json() : null;
  if (!got?.access_token) {
    console.error("soundcloud login", form.grant_type, r.status);
    return null;
  }
  const token = { access_token: got.access_token, refresh_token: got.refresh_token ?? null, expires_at: new Date(Date.now() + (got.expires_in ?? 3600) * 1000).toISOString() };
  const kept = await table("on_conflict=id", { method: "POST", body: JSON.stringify({ id: "main", ...token }) });
  if (!kept.ok) console.error("soundcloud_token write", kept.status);
  return token;
};

const usable = (token: Token | null, refused?: string) => token && token.access_token !== refused && Date.parse(token.expires_at) - Date.now() > SPARE ? token : null;

const renew = async (refused?: string): Promise<Token> => {
  const client_id = env("SOUNDCLOUD_CLIENT_ID");
  const client_secret = env("SOUNDCLOUD_CLIENT_SECRET");
  const saved = await savedToken();
  const ready = usable(saved, refused);
  if (ready) return ready;
  if (saved?.refresh_token) {
    const next = await login({ grant_type: "refresh_token", client_id, client_secret, refresh_token: saved.refresh_token }) ?? usable(await savedToken(), refused);
    if (next) return next;
  }
  const next = await login({ grant_type: "client_credentials" }, { Authorization: "Basic " + btoa(`${client_id}:${client_secret}`) });
  if (!next) throw halt("login", 502, "rejected", PAUSE);
  return next;
};

let token: Token | null = null;
let renewing: Promise<Token> | null = null;
const tokenFor = async (refused?: string) => {
  const ready = usable(token, refused);
  if (ready) return ready;
  renewing ??= renew(refused).finally(() => { renewing = null; });
  return token = await renewing;
};

const send = (url: string, { access_token }: Token, init: RequestInit = {}) =>
  fetch(url, { ...init, headers: { Authorization: "OAuth " + access_token, Accept: "application/json; charset=utf-8" }, signal: AbortSignal.timeout(12_000) });

const search = async (question: string) => {
  rested("search");
  const first = await tokenFor();
  let r = await send(SEARCH + question, first);
  if (r.status === 401) r = await send(SEARCH + question, await tokenFor(first.access_token));
  if (r.status === 401) throw halt("search", 502, "rejected", PAUSE);
  if (r.status === 429) throw busy("search", r);
  if (r.status === 404) return {};
  if (!r.ok) {
    console.error("soundcloud search", r.status);
    throw new Refusal(502, "down");
  }
  return await r.json();
};

const soundOf = async (id: string): Promise<string | null> => {
  rested("play");
  const token = await tokenFor();
  const ask = async (url: string, init?: RequestInit) => {
    const r = await send(url, token, init);
    if (r.status === 429) throw busy("play", r);
    if (r.status === 401) throw halt("play", 502, "rejected", LONG_PAUSE);
    return r;
  };
  const list = await ask(`${SEARCH}/soundcloud:tracks:${id}/streams`);
  if (list.status === 403 || list.status === 404) return null;
  if (!list.ok) {
    console.error("soundcloud streams", list.status);
    throw new Refusal(502, "down");
  }
  const { hls_aac_160_url, hls_mp3_128_url } = await list.json();
  const url = String(hls_aac_160_url ?? hls_mp3_128_url ?? "");
  const to = url.startsWith(SEARCH + "/") ? (await ask(url, { method: "HEAD", redirect: "manual" })).headers.get("Location") ?? "" : url;
  return SOUND.test(to) ? to : null;
};

const visits = new Map<string, { until: number; count: number }>();
const admit = (work: Work, req: Request) => {
  const who = work + (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim();
  const seen = visits.get(who);
  if (seen && seen.until > Date.now()) {
    if (++seen.count > PER_MINUTE[work]) throw new Refusal(429, "busy", secondsTo(seen.until));
    return;
  }
  if (visits.size > 5000) visits.clear();
  visits.set(who, { until: Date.now() + 60_000, count: 1 });
};

type Body = { q?: unknown; next?: unknown; like?: unknown; play?: unknown } | null;
const songOf = (x: unknown) => typeof x === "string" && /^\d{1,20}$/.test(x) ? x : null;

const questionOf = (body: Body) => {
  if (songOf(body?.like)) return `/soundcloud:tracks:${body?.like}/related?${new URLSearchParams({ ...FIXED, limit: "50" })}`;
  const q = typeof body?.q === "string" ? body.q.trim() : "";
  const next = typeof body?.next === "string" ? body.next : "";
  if (!q && !next || q.length > 200 || next.length > 2000) throw new Refusal(400, "question");
  const params = new URLSearchParams(next ? next.slice(next.indexOf("?") + 1) : { q });
  PRIVATE.forEach(name => params.delete(name));
  Object.entries(FIXED).forEach(([name, value]) => params.set(name, value));
  return "?" + params;
};

const cursorOf = (href: unknown) => {
  if (typeof href !== "string" || !href.startsWith(SEARCH + "?")) return null;
  const params = new URL(href).searchParams;
  PRIVATE.forEach(name => params.delete(name));
  return params.toString();
};

const brief = (x: Sound) => ({
  id: String(x.urn ?? x.id).split(":").pop(),
  title: x.title,
  user: { username: x.user?.username, avatar_url: x.user?.avatar_url },
  permalink_url: x.permalink_url,
  artwork_url: x.artwork_url,
  duration: x.duration,
  genre: x.genre,
  tag_list: x.tag_list,
  playback_count: x.playback_count
});

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    if (req.method !== "POST") throw new Refusal(405, "method");
    if (!keysOf("SUPABASE_PUBLISHABLE_KEYS").includes(req.headers.get("apikey") ?? "")) throw new Refusal(401, "app");
    const body: Body = await req.json().catch(() => null);
    const song = songOf(body?.play);
    const question = song ? "" : questionOf(body);
    if (!env("SOUNDCLOUD_CLIENT_ID") || !env("SOUNDCLOUD_CLIENT_SECRET")) throw new Refusal(503, "keys");
    admit(song ? "play" : "search", req);
    if (song) return reply(200, { url: await soundOf(song) });
    const found = await search(question);
    return reply(200, { tracks: (found.collection ?? []).map(brief), next: cursorOf(found.next_href) });
  } catch (e) {
    if (e instanceof Refusal) return reply(e.status, e.wait ? { error: e.reason, wait: e.wait } : { error: e.reason });
    console.error("soundcloud", e instanceof Error ? e.name : "error");
    return reply(502, { error: "down" });
  }
});
