import { PGlite } from "npm:@electric-sql/pglite@0.3.14";

const read = (name: string) => Deno.readTextFileSync(new URL(`../${name}`, import.meta.url));

const SUPABASE = `
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}', created_at timestamptz not null default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, metadata jsonb, unique (bucket_id, name));
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema public, auth, storage to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant all on storage.objects to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

const ROLES = "anon, authenticated, service_role";
const OPEN = `alter default privileges in schema public grant all on tables to ${ROLES};`;
const CLOSED = `alter default privileges in schema public grant truncate, references, trigger on tables to ${ROLES};`;

export type Row = Record<string, unknown>;

const make = async (tables: string, files: string[]) => {
  const db = new PGlite();
  await db.exec(SUPABASE + tables);
  for (const file of files) {
    await db.exec(read(file));
    await db.exec(read(file));
  }

  const run = async (role: string, who: string, sql: string, params: unknown[] = []): Promise<Row[]> => {
    await db.exec(`set role ${role}; set request.jwt.sub = '${who}';`);
    try {
      return (await db.query<Row>(sql, params)).rows;
    } finally {
      await db.exec("reset role; reset request.jwt.sub;");
    }
  };
  const as = (who: string) => (sql: string, params?: unknown[]) => run("authenticated", who, sql, params);
  const user = async (nickname: string) => {
    const id = crypto.randomUUID();
    await db.query("insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)", [id, `${nickname}@test.dev`, { nickname }]);
    return { id, sql: as(id) };
  };

  return {
    user,
    anon: (sql: string, params?: unknown[]) => run("anon", "", sql, params),
    server: (sql: string, params?: unknown[]) => run("service_role", "", sql, params),
    root: async (sql: string, params: unknown[] = []) => (await db.query<Row>(sql, params)).rows,
    close: () => db.close()
  };
};

export const base = (...files: string[]) => make(OPEN, files);
export const closed = (...files: string[]) => make(CLOSED, files);
