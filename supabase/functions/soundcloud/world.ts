export const ID = "test-client-id";
export const SECRET = "test-client-secret";
export const APP_KEY = "sb_publishable_test";
export const DB_KEY = "sb_secret_test";

type Row = { id: string; access_token: string; refresh_token: string | null; expires_at: string };
type Track = Record<string, unknown>;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

export const song = (n: number, more: Track = {}): Track => ({
  urn: `soundcloud:tracks:${n}`,
  title: `Песня ${n}`,
  user: { username: `user${n}`, avatar_url: "https://i1.sndcdn.com/avatar-large.jpg", followers_count: 5 },
  permalink_url: `https://soundcloud.com/user${n}/song`,
  artwork_url: null,
  duration: 154000,
  genre: "Phonk",
  tag_list: "a b",
  playback_count: 10,
  access: "playable",
  description: "long text",
  stream_url: "https://api.soundcloud.com/stream",
  ...more
});

export const world = (options: { keys?: boolean; row?: Row | null } = {}) => {
  const it = {
    row: options.row ?? null as Row | null,
    issued: 0,
    live: new Set<string>(),
    refreshable: new Set<string>(),
    logins: [] as string[],
    searches: [] as URL[],
    next: null as string | null,
    tracks: [song(1)] as Track[],
    loginStatus: 200,
    searchStatus: 200,
    searchHeaders: {} as Record<string, string>,
    streams: {
      hls_aac_160_url: "https://api.soundcloud.com/tracks/soundcloud:tracks:77/streams/aac/hls",
      hls_mp3_128_url: "https://api.soundcloud.com/tracks/soundcloud:tracks:77/streams/mp3/hls",
      preview_mp3_128_url: "https://api.soundcloud.com/tracks/soundcloud:tracks:77/streams/cut/preview"
    } as Record<string, string>,
    streamStatus: 200,
    streamHeaders: {} as Record<string, string>,
    streamed: [] as string[],
    leads: "https://playback.media-streaming.soundcloud.cloud/abc/aac_160k/playlist.m3u8?expires=1&Signature=s",
    tableStatus: 0,
    beforeRefresh: null as null | (() => void),
    log: [] as string[]
  };

  const give = () => {
    const n = ++it.issued;
    it.live.add(`access-${n}`);
    it.refreshable.add(`refresh-${n}`);
    return json({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: 3599, token_type: "Bearer", scope: "" });
  };

  const login = async (req: Request) => {
    const form = new URLSearchParams(await req.text());
    const kind = form.get("grant_type") ?? "";
    it.logins.push(kind);
    if (it.loginStatus !== 200) return json({ error: "invalid_client", error_description: `bad ${SECRET}` }, it.loginStatus);
    if (kind === "client_credentials") {
      return req.headers.get("Authorization") === "Basic " + btoa(`${ID}:${SECRET}`) ? give() : json({ error: "invalid_client" }, 401);
    }
    it.beforeRefresh?.();
    const known = it.refreshable.delete(form.get("refresh_token") ?? "");
    return known && form.get("client_id") === ID && form.get("client_secret") === SECRET ? give() : json({ error: "invalid_grant" }, 400);
  };

  const search = (req: Request, url: URL) => {
    it.searches.push(url);
    if (!it.live.has((req.headers.get("Authorization") ?? "").replace("OAuth ", ""))) return json({ code: 401 }, 401);
    if (it.searchStatus !== 200) return json({ code: it.searchStatus }, it.searchStatus, it.searchHeaders);
    return json({ collection: it.tracks, next_href: it.next });
  };

  const stream = (req: Request, url: URL) => {
    it.streamed.push(`${req.method} ${url.pathname}`);
    if (!it.live.has((req.headers.get("Authorization") ?? "").replace("OAuth ", ""))) return json({ code: 401 }, 401);
    if (it.streamStatus !== 200) return json({ code: it.streamStatus }, it.streamStatus, it.streamHeaders);
    if (url.pathname.endsWith("/streams")) return json(it.streams);
    if (req.redirect !== "manual") throw new Error("the redirect is followed");
    return new Response(null, { status: 302, headers: { Location: it.leads } });
  };

  const table = async (req: Request) => {
    if (it.tableStatus) return json({ message: "relation does not exist" }, it.tableStatus);
    if (req.headers.get("apikey") !== DB_KEY) return json({ message: "denied" }, 401);
    if (req.method === "GET") return json(it.row ? [it.row] : []);
    it.row = { ...it.row, ...await req.json() } as Row;
    return new Response(null, { status: 201 });
  };

  globalThis.fetch = async (input, init) => {
    const req = new Request(input as string, init);
    const url = new URL(req.url);
    if (url.host === "db.test" && url.pathname === "/rest/v1/soundcloud_token") return await table(req);
    if (url.host === "secure.soundcloud.com" && url.pathname === "/oauth/token") return await login(req);
    if (url.host === "api.soundcloud.com" && /^\/tracks(\/soundcloud:tracks:\d+\/related)?$/.test(url.pathname)) return search(req, url);
    if (url.host === "api.soundcloud.com" && /^\/tracks\/soundcloud:tracks:\d+\/streams(\/\w+\/\w+)?$/.test(url.pathname)) return stream(req, url);
    throw new Error(`unexpected request to ${url.origin}${url.pathname}`);
  };

  for (const kind of ["log", "warn", "error"] as const) console[kind] = (...words: unknown[]) => { it.log.push(words.join(" ")); };

  Deno.env.set("SUPABASE_URL", "https://db.test");
  Deno.env.set("SUPABASE_PUBLISHABLE_KEYS", JSON.stringify({ default: APP_KEY }));
  Deno.env.set("SUPABASE_SECRET_KEYS", JSON.stringify({ default: DB_KEY }));
  if (options.keys === false) {
    Deno.env.delete("SOUNDCLOUD_CLIENT_ID");
    Deno.env.delete("SOUNDCLOUD_CLIENT_SECRET");
  } else {
    Deno.env.set("SOUNDCLOUD_CLIENT_ID", ID);
    Deno.env.set("SOUNDCLOUD_CLIENT_SECRET", SECRET);
  }
  return it;
};

let instances = 0;
export const boot = async () => {
  let handle: (req: Request) => Promise<Response> = () => Promise.reject(new Error("Deno.serve was not called"));
  Object.defineProperty(Deno, "serve", { configurable: true, value: (fn: typeof handle) => { handle = fn; } });
  await import(`./index.ts?instance=${++instances}`);
  return async (body: unknown, more: { key?: string; ip?: string; method?: string } = {}) => {
    const method = more.method ?? "POST";
    const res = await handle(new Request("https://db.test/functions/v1/soundcloud", {
      method,
      headers: { apikey: more.key ?? APP_KEY, "x-forwarded-for": more.ip ?? "10.0.0.1", "Content-Type": "application/json" },
      body: method === "POST" ? typeof body === "string" ? body : JSON.stringify(body) : undefined
    }));
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, body: text ? JSON.parse(text) : null };
  };
};
