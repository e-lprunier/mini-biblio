/* Tests de la RLS et des fonctions d'amitié (migrations 0001 → 0018), sur un Postgres en mémoire (PGlite).
   Lancer : npm run test:db
   L'environnement imite Supabase : rôles anon / authenticated, auth.users, auth.uid() lu dans la session,
   droits par défaut accordés aux deux rôles (comme sur Supabase), RLS active.
   pgvector n'existe pas dans PGlite : la colonne embedding devient real[] (sans effet sur la RLS). */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const dir = join(import.meta.dirname, "..", "migrations");
const migrations = readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
const load = (f) =>
  readFileSync(join(dir, f), "utf8")
    .replace(/create extension if not exists vector;/i, "")
    .replace(/vector\(384\)/g, "real[]");

const BOOTSTRAP = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb not null default '{}', created_at timestamptz not null default now());
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  -- Bouchon du schéma storage de Supabase (assez pour tester les politiques du bucket avatars)
  create schema storage;
  create table storage.buckets (id text primary key, name text not null, public boolean not null default false,
                                file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets (id),
                                name text not null, owner uuid default auth.uid());
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema storage to anon, authenticated;
  grant all on storage.objects to anon, authenticated;
  grant select on storage.buckets to anon, authenticated;
  grant usage on schema public to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
`;

let db;
const ids = {};

/** Exécute une requête en tant que lecteur (null = visiteur non connecté). */
async function as(user, sql, params = []) {
  await db.exec(user ? `set role authenticated; select set_config('request.jwt.claim.sub', '${ids[user]}', false);` : `set role anon; select set_config('request.jwt.claim.sub', '', false);`);
  try {
    return (await db.query(sql, params)).rows;
  } finally {
    await db.exec("reset role; select set_config('request.jwt.claim.sub', '', false);");
  }
}
const admin = async (sql, params = []) => (await db.query(sql, params)).rows;
const titles = (rows) => rows.map((r) => r.title).sort();

async function addUser(name, { isPublic = false, username = name } = {}) {
  const [{ id }] = await admin("insert into auth.users (id, email) values (gen_random_uuid(), $1) returning id", [`${name}@exemple.test`]);
  ids[name] = id;
  if (username) await admin("update public.profiles set username = $1, display_name = $2, is_public = $3 where id = $4", [username, name.toUpperCase(), isPublic, id]);
  await as(name, "insert into public.books (title, author, status, review) values ($1, 'Auteur', 'pile', 'avis secret')", [`Livre de ${name}`]);
}

before(async () => {
  db = new PGlite();
  await db.exec(BOOTSTRAP);
  for (const f of migrations) await db.exec(load(f));
  await addUser("alice");
  await addUser("bob");
  await addUser("carol", { isPublic: true });
  await addUser("dan");
  await addUser("eve");
});

test("la migration 0005 est rejouable", async () => {
  await db.exec(load("0005_amis.sql"));
});

test("sans amitié : chacun ne voit que ses livres, plus ceux des profils publics", async () => {
  assert.deepEqual(titles(await as("alice", "select title from public.books")), ["Livre de alice", "Livre de carol"]);
  assert.deepEqual(titles(await as(null, "select title from public.books")), ["Livre de carol"]);
});

test("une demande en attente ne donne accès à rien", async () => {
  assert.equal((await as("alice", "select public.send_friend_request('bob') r"))[0].r, "envoyee");
  assert.equal((await as("alice", "select public.send_friend_request('bob') r"))[0].r, "envoyee"); // pas de doublon
  assert.equal((await admin("select count(*)::int n from public.friendships"))[0].n, 1);
  assert.deepEqual(titles(await as("alice", "select title from public.books")), ["Livre de alice", "Livre de carol"]);
  const recues = await as("bob", "select username, relation from public.my_friends()");
  assert.deepEqual(recues, [{ username: "alice", relation: "recue" }]);
  assert.equal((await admin("select count(*)::int n from public.notification_events where kind = 'friend_request'"))[0].n, 1);
});

test("amis : A voit les livres privés de B, pas ceux de C (privé, non ami)", async () => {
  await as("bob", "select public.respond_friend_request($1, true)", [ids.alice]);
  assert.deepEqual(titles(await as("alice", "select title from public.books")), ["Livre de alice", "Livre de bob", "Livre de carol"]);
  assert.deepEqual(titles(await as("bob", "select title from public.books")), ["Livre de alice", "Livre de bob", "Livre de carol"]);
  assert.ok(!titles(await as("alice", "select title from public.books")).includes("Livre de dan"));
  assert.equal((await admin("select count(*)::int n from public.notification_events where kind = 'friend_accepted' and user_id = $1", [ids.alice]))[0].n, 1);
  // profile_lookup : un ami privé montre son nom, un inconnu privé non
  const [b] = await as("alice", "select display_name, relation, id from public.profile_lookup('bob')");
  assert.deepEqual([b.display_name, b.relation, b.id], ["BOB", "ami", ids.bob]);
  const [d] = await as("alice", "select display_name, relation, id from public.profile_lookup('dan')");
  assert.deepEqual([d.display_name, d.relation, d.id], ["", "aucune", null]);
});

test("écritures directes interdites : tout passe par les fonctions", async () => {
  await assert.rejects(as("dan", "insert into public.friendships (requester, addressee, status) values ($1, $2, 'accepted')", [ids.dan, ids.alice]));
  await assert.rejects(as("dan", "insert into public.activity (user_id, book_id, kind, title) select $1, id, 'termine', 'x' from public.books limit 1", [ids.dan]));
  await assert.rejects(as(null, "select public.send_friend_request('alice')"));
  await assert.rejects(as(null, "select * from public.my_friends()"));
});

test("fil : commencé, terminé avec la note, un seul événement par jour, jamais l'avis", async () => {
  const [{ id }] = await as("bob", "select id from public.books where title = 'Livre de bob'");
  await as("bob", "update public.books set status = 'en_cours' where id = $1", [id]);
  await as("bob", "update public.books set status = 'lu', finished_at = current_date where id = $1", [id]);
  await as("bob", "update public.books set status = 'en_cours' where id = $1", [id]);
  await as("bob", "update public.books set status = 'lu' where id = $1", [id]);
  await as("bob", "update public.books set rating = 4.5 where id = $1", [id]);
  // « a ajouté » (0011) : le livre de départ de bob, ajouté « À lire » ; testé à part
  const feed = await as("alice", "select * from public.friend_feed() where kind <> 'ajoute'");
  assert.deepEqual(feed.map((e) => [e.kind, e.username, e.rating === null ? null : Number(e.rating)]).sort(), [
    ["commence", "bob", null],
    ["termine", "bob", 4.5],
  ]);
  assert.ok(!JSON.stringify(feed).includes("avis secret"));
  assert.equal((await as("carol", "select * from public.friend_feed()")).length, 0);
  assert.equal((await as("carol", "select * from public.activity where user_id <> $1", [ids.carol])).length, 0); // les siens seulement
  // pagination
  const page2 = await as("alice", "select * from public.friend_feed($1, 1) where kind <> 'ajoute'", [Math.min(...feed.map((e) => Number(e.id)))]);
  assert.equal(page2.length, 0);
});

test("fil : un import en lot ou un ancien livre « Lu » ne crée pas d'événement", async () => {
  const before = (await admin("select count(*)::int n from public.activity"))[0].n;
  await as("bob", "insert into public.books (title, status) select 'Import ' || g, 'wishlist' from generate_series(1, 5) g");
  await as("bob", "insert into public.books (title, status, rating) values ('Coup de cœur', 'lu', 5)");
  assert.equal((await admin("select count(*)::int n from public.activity"))[0].n, before);
  await as("bob", "insert into public.books (title, status) values ('Envie', 'wishlist')");
  assert.equal((await admin("select count(*)::int n from public.activity where kind = 'wishlist'"))[0].n, 1);
});

test("refus silencieux : pas de nouvelle demande pendant 30 jours", async () => {
  assert.equal((await as("dan", "select public.send_friend_request('alice') r"))[0].r, "envoyee");
  await as("alice", "select public.respond_friend_request($1, false)", [ids.dan]);
  assert.equal((await as("dan", "select public.send_friend_request('alice') r"))[0].r, "envoyee"); // même réponse
  assert.equal((await as("dan", "select * from public.my_friends()")).length, 0); // rien n'est recréé
  assert.equal((await as("dan", "select * from public.friend_declines")).length, 0); // le refus reste invisible
  await admin("update public.friend_declines set declined_at = now() - interval '31 days'");
  await as("dan", "select public.send_friend_request('alice')");
  assert.equal((await as("alice", "select username from public.my_friends() where relation = 'recue'"))[0].username, "dan");
  await as("dan", "select public.remove_friend($1)", [ids.alice]); // annulation
  assert.equal((await as("alice", "select * from public.my_friends() where relation = 'recue'")).length, 0);
});

test("bloquer : plus d'amitié, plus de profil, plus de livres, plus de recherche, plus de demande", async () => {
  await admin("update public.profiles set is_public = true where username = 'bob'");
  await as("bob", "select public.block_user('alice')");
  assert.ok(!titles(await as("alice", "select title from public.books")).some((t) => t.includes("bob") || t.includes("Import")));
  assert.equal((await as("alice", "select * from public.profile_lookup('bob')")).length, 0);
  assert.equal((await as("alice", "select * from public.profiles where username = 'bob'")).length, 0);
  assert.equal((await as("alice", "select * from public.search_profiles('bob')")).length, 0);
  assert.equal((await as("alice", "select public.send_friend_request('bob') r"))[0].r, "indisponible");
  assert.equal((await as("alice", "select * from public.friend_feed()")).length, 0);
  assert.equal((await as("bob", "select relation from public.my_friends()"))[0].relation, "bloque");
  // les autres voient toujours le profil public de bob
  assert.ok(titles(await as("carol", "select title from public.books")).includes("Livre de bob"));
  await as("bob", "select public.unblock_user($1)", [ids.alice]);
  assert.equal((await as("alice", "select * from public.profile_lookup('bob')")).length, 1);
  await admin("update public.profiles set is_public = false where username = 'bob'");
});

test("recherche : préfixe, 3 caractères, trois colonnes, sans pseudo par défaut", async () => {
  assert.equal((await as("alice", "select * from public.search_profiles('ca')")).length, 0);
  const r = await as("alice", "select * from public.search_profiles('CAR')");
  assert.deepEqual(r, [{ username: "carol", display_name: "CAROL", avatar_url: null }]);
  await addUser("frank", { username: null }); // garde son pseudo lecteur_xxxxxxxx
  assert.equal((await as("alice", "select * from public.search_profiles('lecteur_')")).length, 0);
  assert.equal((await as("alice", "select * from public.search_profiles('a_c')")).length, 0); // « _ » n'est pas un joker
  await assert.rejects(as(null, "select * from public.search_profiles('car')"));
});

test("pseudo et invitation", async () => {
  assert.equal((await as("alice", "select public.username_available('carol') r"))[0].r, "pris");
  assert.equal((await as("alice", "select public.username_available('alice') r"))[0].r, "actuel");
  assert.equal((await as("alice", "select public.username_available('nouvelle.lectrice') r"))[0].r, "libre");
  assert.equal((await as("alice", "select public.username_available('A!') r"))[0].r, "invalide");
  const [{ invite_code }] = await admin("select invite_code from public.profiles where username = 'dan'");
  assert.match(invite_code, /^[0-9a-f]{12}$/);
  const [inv] = await as(null, "select * from public.invite_lookup($1)", [invite_code]); // visible avant inscription
  assert.equal(inv.username, "dan");
  assert.equal((await as("eve", "select public.send_friend_request(p_invite => $1) r", [invite_code]))[0].r, "envoyee");
  // demande croisée : dan demande eve à son tour → amis
  assert.equal((await as("dan", "select public.send_friend_request('eve') r"))[0].r, "amis");
  assert.equal((await as("eve", "select public.send_friend_request('eve') r"))[0].r, "soi");
});

test("limite : 20 demandes par 24 h", async () => {
  for (let i = 0; i < 20; i++) await addUser(`cible${i}`);
  const sent = await admin("select count(*)::int n from public.notification_events where actor_id = $1 and kind = 'friend_request'", [ids.carol]);
  for (let i = 0; i < 20 - sent[0].n; i++) await as("carol", "select public.send_friend_request($1)", [`cible${i}`]);
  await assert.rejects(as("carol", "select public.send_friend_request('eve')"), /Trop de demandes/); // 21e lecteur distinct
});

test("progression et objectif : bornes, et le fil ignore les pages", async () => {
  const [{ id }] = await as("bob", "select id from public.books where title = 'Livre de bob'");
  await as("bob", "update public.books set status = 'en_cours' where id = $1", [id]);
  const [{ n: before }] = await admin("select count(*)::int n from public.activity where book_id = $1", [id]);
  await as("bob", "update public.books set current_page = 120 where id = $1", [id]);
  const [{ n: after }] = await admin("select count(*)::int n from public.activity where book_id = $1", [id]);
  assert.equal(after, before);
  await assert.rejects(as("bob", "update public.books set current_page = -1 where id = $1", [id]));
  await as("bob", "update public.profiles set reading_goal = 24 where id = $1", [ids.bob]);
  await assert.rejects(as("bob", "update public.profiles set reading_goal = 0 where id = $1", [ids.bob]));
  // impossible de fixer l'objectif d'un autre lecteur
  await as("alice", "update public.profiles set reading_goal = 99 where id = $1", [ids.bob]);
  assert.equal((await admin("select reading_goal from public.profiles where id = $1", [ids.bob]))[0].reading_goal, 24);
});

test("citations et prêts : privés, même pour les amis et les profils publics", async () => {
  // alice voit le livre public de carol, pas ses citations ni ses prêts
  const [{ id }] = await as("carol", "select id from public.books where title = 'Livre de carol'");
  await as("carol", "insert into public.quotes (book_id, text, page) values ($1, 'Une phrase', 12)", [id]);
  await as("carol", "insert into public.loans (book_id, borrower) values ($1, 'Julie')", [id]);
  assert.equal((await as("carol", "select * from public.quotes")).length, 1);
  assert.equal((await as("alice", "select * from public.quotes")).length, 0);
  assert.equal((await as("alice", "select * from public.loans")).length, 0);
  assert.equal((await as("alice", "select count(*)::int n from public.books where id = $1", [id]))[0].n, 1); // le livre, lui, est visible
  await assert.rejects(as(null, "select * from public.loans"));
  // impossible d'écrire sur le livre d'un autre, ou à son nom
  await assert.rejects(as("alice", "insert into public.quotes (book_id, text) values ($1, 'intrus')", [id]));
  await assert.rejects(as("alice", "insert into public.quotes (user_id, book_id, text) values ($1, $2, 'intrus')", [ids.carol, id]));
  await as("alice", "update public.loans set borrower = 'Moi' where book_id = $1", [id]);
  assert.equal((await admin("select borrower from public.loans where book_id = $1", [id]))[0].borrower, "Julie");
  // un seul prêt en cours par livre ; une fois rendu, on peut le reprêter
  await assert.rejects(as("carol", "insert into public.loans (book_id, borrower) values ($1, 'Paul')", [id]));
  await as("carol", "update public.loans set returned_on = current_date where book_id = $1", [id]);
  await as("carol", "insert into public.loans (book_id, borrower) values ($1, 'Paul')", [id]);
  // supprimer le livre efface ses citations et ses prêts
  await as("carol", "delete from public.books where id = $1", [id]);
  assert.equal((await admin("select count(*)::int n from public.quotes where book_id = $1", [id]))[0].n, 0);
  assert.equal((await admin("select count(*)::int n from public.loans where book_id = $1", [id]))[0].n, 0);
});

test("sagas : bornes, et le fil ignore la saga", async () => {
  const [{ id }] = await as("alice", "select id from public.books where title = 'Livre de alice'");
  const [{ n: before }] = await admin("select count(*)::int n from public.activity where book_id = $1", [id]);
  await as("alice", "update public.books set series = 'Dune', series_index = 2.5 where id = $1", [id]);
  await as("alice", "update public.books set series = '' where id = $1", [id]);
  assert.equal((await admin("select count(*)::int n from public.activity where book_id = $1", [id]))[0].n, before);
  await assert.rejects(as("alice", "update public.books set series_index = -1 where id = $1", [id]));
  await assert.rejects(as("alice", "update public.books set series = repeat('x', 201) where id = $1", [id]));
});

test("deux comptes sans lien : ni lecture, ni modification, ni suppression chez l'autre", async () => {
  const [{ id }] = await admin("select id from public.books where user_id = $1 limit 1", [ids.alice]);
  assert.equal((await as("eve", "select id from public.books where id = $1", [id])).length, 0);
  assert.equal((await as("eve", "update public.books set title = 'pirate' where id = $1 returning id", [id])).length, 0);
  assert.equal((await as("eve", "delete from public.books where id = $1 returning id", [id])).length, 0);
  assert.equal((await as("eve", "update public.profiles set bio = 'pirate' where id = $1 returning id", [ids.alice])).length, 0);
  assert.equal((await as("eve", "select id from public.profiles where id = $1", [ids.alice])).length, 0, "profil privé invisible");
  await as("alice", "insert into public.rec_dismissed (rec_key) values ('cle-alice')");
  assert.equal((await as("eve", "select rec_key from public.rec_dismissed")).length, 0);
  assert.equal((await as("eve", "delete from public.rec_dismissed returning rec_key")).length, 0);
  assert.equal((await admin("select title from public.books where id = $1", [id]))[0].title, "Livre de alice");
});

test("valeurs « fiables » : user_id, id, dates, embedding, invitation et recos hors d'atteinte", async () => {
  const [{ id }] = await admin("select id from public.books where user_id = $1 limit 1", [ids.alice]);
  for (const set of ["user_id = '" + ids.bob + "'", "id = gen_random_uuid()", "created_at = now() - interval '9 years'", "updated_at = now()", "embedding = null", "embedding_model = 'faux'"])
    await assert.rejects(as("alice", `update public.books set ${set} where id = $1`, [id]), /permission denied/, set);
  await assert.rejects(as("alice", "insert into public.books (title, author, status, user_id) values ('x', 'y', 'pile', $1)", [ids.bob]), /permission denied/);
  await assert.rejects(as("alice", "insert into public.books (title, author, status, embedding_model) values ('x', 'y', 'pile', 'faux')"), /permission denied/);
  for (const set of ["invite_code = 'choisi'", "created_at = now()", "avatar_url = 'https://exemple.test/a.png'", "id = gen_random_uuid()"])
    await assert.rejects(as("alice", `update public.profiles set ${set} where id = $1`, [ids.alice]), /permission denied/, set);
  await assert.rejects(as("alice", "insert into public.recommendations (user_id, title) values ($1, 'x')", [ids.alice]), /permission denied/);
  await assert.rejects(as(null, "insert into public.books (title, author, status) values ('x', 'y', 'pile')"), /permission denied/);
  // Ce que l'app fait reste permis : import avec sa date, modification, profil, upsert d'une reco écartée.
  await as("alice", "insert into public.books (title, author, status, created_at) values ('Importé', 'A', 'lu', '2020-01-01')");
  await admin("update public.books set embedding_model = 'm' where id = $1", [id]);
  await as("alice", "update public.books set title = 'Livre de alice', review = 'ok' where id = $1", [id]);
  assert.equal((await admin("select embedding_model from public.books where id = $1", [id]))[0].embedding_model, "m", "titre identique : embedding gardé");
  await as("alice", "update public.books set summary = 'nouveau résumé' where id = $1", [id]);
  assert.equal((await admin("select embedding_model from public.books where id = $1", [id]))[0].embedding_model, null, "contenu changé : embedding obsolète");
  await as("alice", "update public.profiles set bio = 'Lectrice', display_name = 'Alice' where id = $1", [ids.alice]);
  await as("alice", "insert into public.rec_dismissed (rec_key) values ('cle-alice') on conflict (user_id, rec_key) do update set rec_key = excluded.rec_key");
});

test("bornes côté base : textes trop longs refusés", async () => {
  const [{ id }] = await admin("select id from public.books where user_id = $1 limit 1", [ids.alice]);
  for (const set of ["title = repeat('x', 501)", "title = '   '", "author = repeat('x', 301)", "review = repeat('x', 5001)", "summary = repeat('x', 20001)",
                     "isbn = repeat('9', 21)", "page_count = -1", "published_year = 3000", "categories = array_fill('x'::text, array[21])"])
    await assert.rejects(as("alice", `update public.books set ${set} where id = $1`, [id]), /violates check constraint/, set);
  await assert.rejects(as("alice", "update public.profiles set bio = repeat('x', 501) where id = $1", [ids.alice]), /violates check constraint/);
  await assert.rejects(as("alice", "update public.profiles set display_name = repeat('x', 101) where id = $1", [ids.alice]), /violates check constraint/);
  await assert.rejects(as("alice", "insert into public.rec_dismissed (rec_key) values (repeat('x', 301))"), /violates check constraint/);
});

test("la migration 0010 est rejouable", async () => {
  await db.exec(load("0010_collection_avatars.sql"));
});

test("« Dans ma collection » : statut accepté, jamais dans le fil", async () => {
  const before = (await admin("select count(*)::int n from public.activity where user_id = $1", [ids.eve]))[0].n;
  await as("eve", "insert into public.books (title, author, status) values ('Beau livre', 'X', 'collection')");
  const [{ id }] = await as("eve", "select id from public.books where title = 'Livre de eve'");
  await as("eve", "update public.books set status = 'collection' where id = $1", [id]);
  assert.equal((await as("eve", "select count(*)::int n from public.books where status = 'collection'"))[0].n, 2);
  assert.equal((await admin("select count(*)::int n from public.activity where user_id = $1", [ids.eve]))[0].n, before);
});

test("la migration 0011 est rejouable", async () => {
  await db.exec(load("0011_fil_ajouts.sql"));
});

test("fil : « a ajouté un livre » (À lire, ou wishlist achetée), avec l'id du livre ; rien pour la collection", async () => {
  await as("eve", "insert into public.books (title, author, status) values ('Nouveau livre', 'E', 'pile')");
  await as("eve", "insert into public.books (title, author, status) values ('Rêve', 'E', 'wishlist')");
  const [{ id: reve }] = await as("eve", "select id from public.books where title = 'Rêve'");
  await as("eve", "update public.books set status = 'pile' where id = $1", [reve]);
  await as("eve", "insert into public.books (title, author, status) values ('Objet', 'E', 'collection')");
  const feed = await as("dan", "select kind, title, book_id from public.friend_activity() where kind = 'ajoute'");
  assert.deepEqual(feed.map((e) => e.title).filter((t) => t !== "Livre de eve").sort(), ["Nouveau livre", "Rêve"]);
  assert.ok(!feed.some((e) => e.title === "Objet"));
  const [{ id: nouveau }] = await as("eve", "select id from public.books where title = 'Nouveau livre'");
  assert.ok(feed.some((e) => e.book_id === nouveau));
  // le livre est lisible par l'ami depuis le fil
  assert.equal((await as("dan", "select title from public.books where id = $1", [nouveau]))[0].title, "Nouveau livre");
  assert.equal((await as("carol", "select * from public.friend_activity() where kind = 'ajoute'")).length, 0);
  await assert.rejects(as(null, "select * from public.friend_activity()"));
  // un lot de plus de 3 livres « À lire » (ajout de tomes en masse côté import) ne crée rien
  const before = (await admin("select count(*)::int n from public.activity where kind = 'ajoute'"))[0].n;
  await as("eve", "insert into public.books (title, status) select 'Lot ' || g, 'pile' from generate_series(1, 4) g");
  assert.equal((await admin("select count(*)::int n from public.activity where kind = 'ajoute'"))[0].n, before);
});

test("photo de profil : seulement son dossier, seulement par set_my_avatar", async () => {
  const url = (who, file = "avatar-1.webp") => `https://abcd.supabase.co/storage/v1/object/public/avatars/${ids[who]}/${file}`;
  await as("dan", "select public.set_my_avatar($1)", [url("dan")]);
  assert.equal((await admin("select avatar_url from public.profiles where id = $1", [ids.dan]))[0].avatar_url, url("dan"));
  await assert.rejects(as("dan", "select public.set_my_avatar($1)", [url("eve")]));                       // dossier d'un autre
  await assert.rejects(as("dan", "select public.set_my_avatar('https://pixel-espion.example/a.png')"));  // autre site
  await assert.rejects(as("dan", "select public.set_my_avatar($1)", [url("dan", "a.svg")]));             // format refusé
  await assert.rejects(as(null, "select public.set_my_avatar(null)"));
  await assert.rejects(as("dan", "update public.profiles set avatar_url = null where id = $1", [ids.dan])); // colonne non modifiable
  await as("dan", "select public.set_my_avatar(null)");
  assert.equal((await admin("select avatar_url from public.profiles where id = $1", [ids.dan]))[0].avatar_url, null);

  const [bucket] = await admin("select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'avatars'");
  assert.deepEqual([bucket.public, Number(bucket.file_size_limit), bucket.allowed_mime_types], [true, 2097152, ["image/jpeg", "image/png", "image/webp"]]);
  await as("dan", "insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${ids.dan}/avatar-1.webp`]);
  await assert.rejects(as("dan", "insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${ids.eve}/avatar-1.webp`]));
  await assert.rejects(as("dan", "insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${ids.dan}/sous/dossier.webp`]));
  await assert.rejects(as(null, "insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${ids.dan}/x.webp`]));
  await as("eve", "insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${ids.eve}/avatar-2.webp`]);
  await as("dan", "delete from storage.objects where bucket_id = 'avatars'");  // ne touche que son dossier
  assert.deepEqual((await admin("select name from storage.objects")).map((r) => r.name), [`${ids.eve}/avatar-2.webp`]);
});

test("la migration 0012 est rejouable", async () => {
  await db.exec(load("0012_doublons.sql"));
});

test("doublons : jamais deux livres du même lecteur avec le même ISBN (ISBN-10 = ISBN-13)", async () => {
  await as("alice", "insert into public.books (title, author, isbn, status) values ('Dune', 'Frank Herbert', '9782221252055', 'pile')");
  await assert.rejects(as("alice", "insert into public.books (title, author, isbn, status) values ('Dune (autre)', 'Herbert', '9782221252055', 'lu')"));
  // même livre en ISBN-10 : refusé aussi
  await as("alice", "insert into public.books (title, author, isbn, status) values ('Fondation', 'Asimov', '9782070360536', 'pile')");
  await assert.rejects(as("alice", "insert into public.books (title, author, isbn, status) values ('Fondation', 'Asimov', '2070360535', 'pile')"));
  // un autre lecteur peut avoir le même livre ; deux livres sans ISBN restent possibles
  await as("bob", "insert into public.books (title, author, isbn, status) values ('Dune', 'Frank Herbert', '9782221252055', 'pile')");
  await as("alice", "insert into public.books (title, author, status) values ('Sans ISBN', 'X', 'pile'), ('Sans ISBN', 'X', 'pile')");
  // la migration refuse de s'appliquer tant qu'il reste des doublons d'ISBN
  await admin("drop index public.books_isbn_unique");
  await admin("insert into public.books (user_id, title, author, isbn, status) values ($1, 'Dune bis', 'Herbert', '9782221252055', 'pile')", [ids.alice]);
  await assert.rejects(db.exec(load("0012_doublons.sql")), /fusionner/);
  await db.exec("rollback"); // la migration a échoué dans sa transaction : on la referme
  await admin("delete from public.books where title = 'Dune bis'");
  await db.exec(load("0012_doublons.sql"));
});

test("fusion de doublons : citations et prêts passent sur la fiche gardée, les doubles sont supprimés", async () => {
  const [{ id: keep }] = await as("alice", "insert into public.books (title, author, status) values ('L''étendard sanglant est levé', 'Benjamin Dierstein', 'en_cours') returning id");
  const [{ id: dup }] = await as("alice", "insert into public.books (title, author, status, series, series_index) values ('L’étendard sanglant est levé', 'Benjamin Dierstein', 'en_cours', 'Bleus, Blancs, Rouges', 2) returning id");
  await as("alice", "insert into public.quotes (book_id, text) values ($1, 'Une citation')", [dup]);
  await as("alice", "insert into public.loans (book_id, borrower) values ($1, 'Paul'), ($2, 'Zoé')", [keep, dup]);
  // personne d'autre ne peut fusionner (ni lire) ces fiches
  await assert.rejects(as("bob", "select public.absorb_books($1, array[$2]::uuid[])", [keep, dup]), /introuvable/);
  await assert.rejects(as(null, "select public.absorb_books($1, array[$2]::uuid[])", [keep, dup]));
  await assert.rejects(as("alice", "select public.absorb_books($1, array[$1]::uuid[])", [keep]), /invalide/);
  await as("alice", "select public.absorb_books($1, array[$2]::uuid[])", [keep, dup]);
  assert.equal((await as("alice", "select count(*)::int n from public.books where id = $1", [dup]))[0].n, 0);
  assert.deepEqual((await as("alice", "select text from public.quotes where book_id = $1", [keep])).map((r) => r.text), ["Une citation"]);
  const loans = await as("alice", "select borrower, returned_on is null as en_cours from public.loans where book_id = $1 order by borrower", [keep]);
  assert.deepEqual(loans.map((l) => [l.borrower, l.en_cours]), [["Paul", true], ["Zoé", false]]); // un seul prêt en cours
});

test("la migration 0013 est rejouable", async () => {
  await db.exec(load("0013_ecoute_recos.sql"));
});

test("recos écartées : le livre écarté garde ses détails, sans toucher aux autres colonnes", async () => {
  await as("alice", "insert into public.rec_dismissed (rec_key, title, author, categories, source, seed) values ('9782070000001', 'Un livre', 'Un Auteur', array['Thème'], 'auteur', 'Un Auteur')");
  // une ancienne recommandation écartée (clé seule) reste valable
  await as("alice", "insert into public.rec_dismissed (rec_key) values ('ancienne|cle')");
  assert.deepEqual((await as("alice", "select rec_key, source from public.rec_dismissed where rec_key in ('9782070000001', 'ancienne|cle') order by rec_key")).map((r) => [r.rec_key, r.source]), [
    ["9782070000001", "auteur"],
    ["ancienne|cle", null],
  ]);
  await assert.rejects(as("alice", "insert into public.rec_dismissed (rec_key, source) values ('x', 'inconnue')"));
  await assert.rejects(as("alice", "insert into public.rec_dismissed (rec_key, user_id) values ('y', $1)", [ids.bob]));
  assert.equal((await as("bob", "select count(*)::int n from public.rec_dismissed"))[0].n, 0);
});

test("journal des recos : chacun n'écrit et ne lit que ses réactions, en ajout seul", async () => {
  await as("alice", "insert into public.rec_events (rec_key, source, event, position) values ('k1', 'theme', 'affichee', 0), ('k1', 'theme', 'ouverte', 0)");
  await as("alice", "insert into public.rec_events (rec_key, event, duration_ms) values ('k1', 'duree', 4200)");
  assert.equal((await as("alice", "select count(*)::int n from public.rec_events"))[0].n, 3);
  assert.equal((await as("bob", "select count(*)::int n from public.rec_events"))[0].n, 0);
  // pas au nom d'un autre, pas de visiteur, pas de modification ni de suppression, valeurs bornées
  await assert.rejects(as("bob", "insert into public.rec_events (user_id, rec_key, event) values ($1, 'k', 'affichee')", [ids.alice]));
  await assert.rejects(as(null, "insert into public.rec_events (rec_key, event) values ('k', 'affichee')"));
  await assert.rejects(as(null, "select * from public.rec_events"));
  await assert.rejects(as("alice", "update public.rec_events set event = 'wishlist'"));
  await assert.rejects(as("alice", "delete from public.rec_events"));
  await assert.rejects(as("alice", "insert into public.rec_events (rec_key, event) values ('k', 'clic')"));
  await assert.rejects(as("alice", "insert into public.rec_events (rec_key, event) values ('k', 'duree')"));
  await assert.rejects(as("alice", "insert into public.rec_events (rec_key, event, day) values ('k', 'affichee', '2000-01-01')"));
});

test("la migration 0014 est rejouable", async () => {
  await db.exec(load("0014_sources_recos.sql"));
  await db.exec(load("0014_sources_recos.sql"));
});

test("recos de plusieurs sources : source et rang écrits par le moteur, lus par leur seul lecteur", async () => {
  await admin(
    "insert into public.recommendations (user_id, rec_key, title, author, score, reason, source, rank) values ($1, 'r-ami', 'Livre aimé', 'X', 0.5, 'Aimé par Bob (5★)', 'amis', 0), ($1, 'r-nouv', 'Nouveau', 'Y', 0.4, 'Nouveauté de Y', 'nouveaute', 1)",
    [ids.alice],
  );
  assert.deepEqual((await as("alice", "select source from public.recommendations where rec_key like 'r-%' order by rank")).map((r) => r.source), ["amis", "nouveaute"]);
  assert.equal((await as("bob", "select count(*)::int n from public.recommendations where rec_key like 'r-%'"))[0].n, 0);
  await assert.rejects(admin("insert into public.recommendations (user_id, rec_key, title, score, source) values ($1, 'r-x', 'x', 0, 'inconnue')", [ids.alice]));
  // les nouvelles sources sont acceptées dans le journal et les refus
  await as("alice", "insert into public.rec_events (rec_key, source, event) values ('r-ami', 'amis', 'wishlist'), ('r-nouv', 'decouverte', 'affichee')");
  await as("alice", "insert into public.rec_dismissed (rec_key, author, source) values ('r-nouv', 'Y', 'nouveaute')");
  await assert.rejects(as("alice", "insert into public.rec_events (rec_key, source, event) values ('k', 'inconnue', 'affichee')"));
});

test("suppression de compte : amitiés, fil et événements effacés", async () => {
  await as("dan", "select public.delete_my_account()");
  for (const t of ["friendships", "activity", "notification_events", "blocks", "friend_declines"]) {
    const col = { friendships: "requester", activity: "user_id", notification_events: "actor_id", blocks: "blocker", friend_declines: "requester" }[t];
    const other = { friendships: "addressee", activity: "user_id", notification_events: "user_id", blocks: "blocked", friend_declines: "addressee" }[t];
    const [{ n }] = await admin(`select count(*)::int n from public.${t} where $1 in (${col}, ${other})`, [ids.dan]);
    assert.equal(n, 0, t);
  }
});

test("la migration 0015 est rejouable", async () => {
  await db.exec(load("0015_apprentissage_recos.sql"));
  await db.exec(load("0015_apprentissage_recos.sql"));
});

test("livres montrés : écrits par le moteur seul, chacun ne lit que les siens", async () => {
  await admin(
    "insert into public.rec_shown (user_id, rec_key, day, source, features, features_version) values ($1, 'm-1', current_date, 'amis', '{1,0.5,0}', 'f1'), ($2, 'm-2', current_date, null, '{1,0.2,0}', 'f1')",
    [ids.alice, ids.bob],
  );
  assert.deepEqual((await as("alice", "select rec_key from public.rec_shown")).map((r) => r.rec_key), ["m-1"]);
  await assert.rejects(as("alice", "insert into public.rec_shown (user_id, rec_key, day, features, features_version) values ($1, 'x', current_date, '{1}', 'f1')", [ids.alice]), /permission denied/);
  await assert.rejects(as("alice", "update public.rec_shown set source = 'auteur'"), /permission denied/);
  await assert.rejects(as("alice", "delete from public.rec_shown"), /permission denied/);
  await assert.rejects(as(null, "select * from public.rec_shown"), /permission denied/);
  await assert.rejects(admin("insert into public.rec_shown (user_id, rec_key, day, source, features, features_version) values ($1, 'm-3', current_date, 'inconnue', '{1}', 'f1')", [ids.alice]));
});

test("suppression de compte : le journal des recos part avec le compte", async () => {
  await as("eve", "insert into public.rec_events (rec_key, event) values ('k', 'affichee')");
  await as("eve", "select public.delete_my_account()");
  assert.equal((await admin("select count(*)::int n from public.rec_events where user_id = $1", [ids.eve]))[0].n, 0);
  assert.equal((await admin("select count(*)::int n from public.rec_shown where user_id = $1", [ids.eve]))[0].n, 0);
});

/* ───────── 0016 : journal des lectures ───────── */

/** Lectures d'un livre, dans l'ordre : [date, note, estimée]. */
const readingsOf = async (bookId) =>
  (await admin("select read_on::text d, rating, estimated from public.readings where book_id = $1 order by read_on, created_at", [bookId]))
    .map((r) => [r.d, r.rating === null ? null : Number(r.rating), r.estimated]);
const bookOf = async (bookId) => {
  const [b] = await admin("select rating, finished_at::text f from public.books where id = $1", [bookId]);
  return [b.rating === null ? null : Number(b.rating), b.f];
};

test("la migration 0016 est rejouable", async () => {
  await db.exec(load("0016_relectures.sql"));
  await db.exec(load("0016_relectures.sql"));
});

test("relectures : la première lecture est reprise de l'existant, sans doublon", async () => {
  await addUser("gus");
  await addUser("hana");
  await as("gus", "select public.send_friend_request('hana')");
  await as("hana", "select public.respond_friend_request($1, true)", [ids.gus]);
  // Livres « Lu » d'avant 0016 : triggers coupés pour imiter l'état de la base avant la migration.
  await db.exec("set session_replication_role = replica");
  const [{ id: dated }] = await admin("insert into public.books (user_id, title, status, rating, finished_at) values ($1, 'Daté', 'lu', 3, '2023-03-12') returning id", [ids.gus]);
  const [{ id: fil }] = await admin("insert into public.books (user_id, title, status, rating) values ($1, 'Vu dans le fil', 'lu', 4) returning id", [ids.gus]);
  await admin("insert into public.activity (user_id, book_id, kind, title, day) values ($1, $2, 'termine', 'Vu dans le fil', '2024-05-02')", [ids.gus, fil]);
  const [{ id: undated }] = await admin("insert into public.books (user_id, title, status, created_at) values ($1, 'Sans date', 'lu', '2022-01-15T10:00:00Z') returning id", [ids.gus]);
  const [{ id: pile }] = await admin("insert into public.books (user_id, title, status, rating) values ($1, 'Pas lu', 'pile', 2) returning id", [ids.gus]);
  await db.exec("set session_replication_role = default");
  await db.exec(load("0016_relectures.sql"));
  await db.exec(load("0016_relectures.sql")); // rejouée : rien en double
  assert.deepEqual(await readingsOf(dated), [["2023-03-12", 3, false]]);
  assert.deepEqual(await readingsOf(fil), [["2024-05-02", 4, false]]);
  assert.deepEqual(await bookOf(fil), [4, "2024-05-02"]); // la date du fil devient la date de fin
  assert.deepEqual(await readingsOf(undated), [["2022-01-15", null, true]]);
  assert.deepEqual(await bookOf(undated), [null, null]); // date estimée : la fiche reste « sans date »
  assert.deepEqual(await readingsOf(pile), []);
  // corriger la date estimée : elle devient une vraie date, reprise par la fiche
  await as("gus", "update public.readings set read_on = '2022-02-01' where book_id = $1", [undated]);
  assert.deepEqual(await readingsOf(undated), [["2022-02-01", null, false]]);
  assert.deepEqual(await bookOf(undated), [null, "2022-02-01"]);
});

test("relectures : passer « Lu » crée la lecture, relire ajoute sans écraser, la note suit la plus récente", async () => {
  const [{ id }] = await as("gus", "insert into public.books (title, status) values ('Le Comte', 'en_cours') returning id");
  await as("gus", "update public.books set status = 'lu', finished_at = '2025-06-01', rating = 3 where id = $1", [id]);
  assert.deepEqual(await readingsOf(id), [["2025-06-01", 3, false]]);
  await as("gus", "insert into public.readings (book_id, read_on, rating, review) values ($1, current_date, 4.5, 'Encore mieux')", [id]);
  const today = (await admin("select current_date::text d"))[0].d;
  assert.deepEqual(await readingsOf(id), [["2025-06-01", 3, false], [today, 4.5, false]]);
  assert.deepEqual(await bookOf(id), [4.5, "2025-06-01"]); // note : la plus récente ; fin : la première lecture
  // fil des amis : « a relu », avec la note de la relecture
  const relu = await as("hana", "select kind, rating, book_id from public.friend_activity() where kind = 'relu'");
  assert.deepEqual(relu.map((e) => [e.kind, Number(e.rating), e.book_id]), [["relu", 4.5, id]]);
  // étoiles de la fiche → la lecture la plus récente, la première garde sa note
  await as("gus", "update public.books set rating = 5 where id = $1", [id]);
  assert.deepEqual(await readingsOf(id), [["2025-06-01", 3, false], [today, 5, false]]);
  assert.equal(Number((await as("hana", "select rating from public.friend_activity() where kind = 'relu'"))[0].rating), 5);
  // corriger la première lecture ne change pas la note du livre ; sa date devient la date de fin
  await as("gus", "update public.readings set rating = 2, read_on = '2025-06-02' where book_id = $1 and read_on = '2025-06-01'", [id]);
  assert.deepEqual(await bookOf(id), [5, "2025-06-02"]);
  // « Terminé le » modifié (ancienne version de l'app) → la première lecture
  await as("gus", "update public.books set finished_at = '2025-06-03' where id = $1", [id]);
  assert.deepEqual((await readingsOf(id))[0], ["2025-06-03", 2, false]);
  // une seule lecture par jour
  await assert.rejects(as("gus", "insert into public.readings (book_id, read_on) values ($1, current_date)", [id]), /readings_un_par_jour/);
  // une relecture ancienne n'apparaît pas dans le fil
  await as("gus", "insert into public.readings (book_id, read_on, rating) values ($1, '2025-12-24', 4)", [id]);
  assert.equal((await as("hana", "select * from public.friend_activity() where kind = 'relu'")).length, 1);
});

test("relectures : suppression, jamais la dernière lecture d'un livre « Lu »", async () => {
  const [{ id }] = await as("gus", "insert into public.books (title, status, finished_at, rating) values ('Dune', 'lu', '2020-01-10', 3) returning id");
  await as("gus", "insert into public.readings (book_id, read_on, rating) values ($1, '2024-08-01', 5)", [id]);
  assert.deepEqual(await bookOf(id), [5, "2020-01-10"]);
  // supprimer la relecture : la note revient à celle de la lecture restante
  await as("gus", "delete from public.readings where book_id = $1 and read_on = '2024-08-01'", [id]);
  assert.deepEqual(await bookOf(id), [3, "2020-01-10"]);
  await assert.rejects(as("gus", "delete from public.readings where book_id = $1", [id]), /derniere lecture/);
  // après un changement de statut, la lecture peut partir ; le livre garde sa note
  await as("gus", "update public.books set status = 'pile' where id = $1", [id]);
  await as("gus", "delete from public.readings where book_id = $1", [id]);
  assert.deepEqual(await readingsOf(id), []);
  assert.deepEqual(await bookOf(id), [3, "2020-01-10"]);
  // supprimer le livre emporte ses lectures
  const [{ id: other }] = await as("gus", "insert into public.books (title, status, finished_at) values ('Éphémère', 'lu', '2021-02-02') returning id");
  await as("gus", "delete from public.books where id = $1", [other]);
  assert.deepEqual(await readingsOf(other), []);
});

test("relectures : visibles comme les livres, écrites par leur seul lecteur", async () => {
  await addUser("ines", { isPublic: true });
  await addUser("joel");
  const [{ id: gusBook }] = await as("gus", "select id from public.books where title = 'Le Comte'");
  const [{ id: inesBook }] = await as("ines", "insert into public.books (title, status, finished_at, rating) values ('Public', 'lu', '2024-01-01', 4) returning id");
  const seen = async (user, bookId) => (await as(user, "select count(*)::int n from public.readings where book_id = $1", [bookId]))[0].n;
  assert.ok((await seen("hana", gusBook)) > 0); // amie
  assert.equal(await seen("joel", gusBook), 0); // inconnu, profil privé
  assert.equal(await seen(null, gusBook), 0);
  assert.equal(await seen("joel", inesBook), 1); // profil public
  assert.equal(await seen(null, inesBook), 1);
  // personne n'écrit dans le journal d'un autre
  await assert.rejects(as("hana", "insert into public.readings (book_id, read_on) values ($1, '2020-01-01')", [gusBook]), /row-level security/);
  await assert.rejects(as("hana", "insert into public.readings (user_id, book_id, read_on) values ($1, $2, '2020-01-01')", [ids.gus, gusBook]), /permission denied/);
  assert.equal((await as("hana", "update public.readings set rating = 1 where book_id = $1 returning id", [gusBook])).length, 0);
  assert.equal((await as("hana", "delete from public.readings where book_id = $1 returning id", [gusBook])).length, 0);
  await assert.rejects(as(null, "insert into public.readings (book_id, read_on) values ($1, '2020-01-01')", [inesBook]), /permission denied/);
  // ni « estimée », ni l'auteur d'une lecture ne s'écrivent depuis l'app
  await assert.rejects(as("gus", "update public.readings set estimated = true where book_id = $1", [gusBook]), /permission denied/);
  await assert.rejects(as("gus", "update public.readings set user_id = $1 where book_id = $2", [ids.hana, gusBook]), /permission denied/);
  // ni vers le livre d'un autre
  const [{ id: hanaBook }] = await as("hana", "insert into public.books (title, status) values ('À Hana', 'pile') returning id");
  await assert.rejects(as("gus", "update public.readings set book_id = $1 where book_id = $2", [hanaBook, gusBook]), /row-level security/);
  // bornes
  await assert.rejects(as("gus", "insert into public.readings (book_id, read_on, rating) values ($1, '2019-01-01', 4.3)", [gusBook]), /readings_ok/);
});

test("relectures : la fusion de doublons garde toutes les lectures, une par jour", async () => {
  const [{ id: keep }] = await as("gus", "insert into public.books (title, status, finished_at, rating) values ('Fondation', 'lu', '2019-05-05', 4) returning id");
  const [{ id: dup }] = await as("gus", "insert into public.books (title, status, finished_at, rating) values ('Fondation (poche)', 'lu', '2019-05-05', 4) returning id");
  await as("gus", "insert into public.readings (book_id, read_on, rating) values ($1, '2023-09-09', 5)", [dup]);
  await as("gus", "select public.absorb_books($1, array[$2]::uuid[])", [keep, dup]);
  assert.deepEqual(await readingsOf(keep), [["2019-05-05", 4, false], ["2023-09-09", 5, false]]);
  assert.deepEqual(await bookOf(keep), [5, "2019-05-05"]);
  // le garde-fou « dernière lecture » reste actif après la fusion
  await as("gus", "delete from public.readings where book_id = $1 and read_on = '2023-09-09'", [keep]);
  await assert.rejects(as("gus", "delete from public.readings where book_id = $1", [keep]), /derniere lecture/);
});

test("suppression de compte : les lectures partent avec le compte", async () => {
  await as("joel", "insert into public.books (title, status, finished_at) values ('À moi', 'lu', '2024-02-02')");
  assert.equal((await admin("select count(*)::int n from public.readings where user_id = $1", [ids.joel]))[0].n, 1);
  await as("joel", "select public.delete_my_account()");
  assert.equal((await admin("select count(*)::int n from public.readings where user_id = $1", [ids.joel]))[0].n, 0);
});

/* ───────── 0017 : Premium (préparation) ───────── */

const quota = async (user, at) =>
  (await admin("select * from public.photo_quota_take($1, $2)", [ids[user], at]))[0];

test("la migration 0017 est rejouable", async () => {
  await db.exec(load("0017_premium.sql"));
  await db.exec(load("0017_premium.sql"));
  // 0016, rejouée plus haut, a remis la liste des types du fil sans « premium » : les migrations se rejouent dans l'ordre.
  await db.exec(load("0018_premium_badge_photos.sql"));
});

test("premium : chacun lit son abonnement, personne ne s'accorde le Premium", async () => {
  await addUser("kim");
  await addUser("lea");
  await admin("insert into public.subscriptions (user_id, plan, source) values ($1, 'premium', 'manual')", [ids.kim]);
  assert.equal((await as("kim", "select plan from public.subscriptions"))[0].plan, "premium");
  assert.equal((await as("lea", "select count(*)::int n from public.subscriptions"))[0].n, 0);
  // écritures directes interdites, y compris sur sa propre ligne
  await assert.rejects(as("lea", "insert into public.subscriptions (user_id, plan) values ($1, 'premium')", [ids.lea]));
  await assert.rejects(as("kim", "update public.subscriptions set current_period_end = null where user_id = $1", [ids.kim]));
  await assert.rejects(as("kim", "delete from public.subscriptions where user_id = $1", [ids.kim]));
  // les fonctions qui décident ou écrivent sont réservées au serveur
  for (const sql of [
    "select public.premium_status($1)",
    "select * from public.photo_quota_take($1)",
    "select * from public.photo_quota_status($1)",
    "select public.photo_quota_give_back($1, 'gratuit')",
    "select private.is_premium($1)",
    "select public.apply_stripe_subscription($1, 'cus_x', 'sub_x', true, 'active', null, now())",
  ])
    await assert.rejects(as("lea", sql, [ids.lea]), /permission denied/, sql);
  // compteur : aucune écriture directe
  await assert.rejects(as("lea", "insert into public.photo_usage (user_id, bucket, used) values ($1, 'gratuit', 0)", [ids.lea]));
  assert.equal((await admin("select premium from public.premium_status($1)", [ids.kim]))[0].premium, true);
  assert.equal((await admin("select premium from public.premium_status($1)", [ids.lea]))[0].premium, false);
});

test("premium : une date de fin passée ou un statut impayé rend gratuit", async () => {
  await admin("update public.subscriptions set current_period_end = now() - interval '1 day' where user_id = $1", [ids.kim]);
  assert.equal((await admin("select premium from public.premium_status($1)", [ids.kim]))[0].premium, false);
  await admin("update public.subscriptions set current_period_end = now() + interval '1 day', status = 'past_due' where user_id = $1", [ids.kim]);
  assert.equal((await admin("select premium from public.premium_status($1)", [ids.kim]))[0].premium, false);
  await admin("update public.subscriptions set current_period_end = null, status = 'active' where user_id = $1", [ids.kim]);
  assert.equal((await admin("select premium from public.premium_status($1)", [ids.kim]))[0].premium, true);
});

test("photos : réservées à Premium, refusées d'emblée sans Premium sans rien compter", async () => {
  const at = "2027-01-10T12:00:00Z";
  for (let i = 0; i < 3; i++)
    assert.deepEqual(await quota("lea", at), { allowed: false, plan: "free", bucket: "gratuit", used: 0, quota: 0 });
  assert.equal((await admin("select count(*)::int n from public.photo_usage where user_id = $1", [ids.lea]))[0].n, 0);
  // rendre une photo sans ligne : sans effet, jamais sous zéro
  await admin("select public.photo_quota_give_back($1, 'gratuit')", [ids.lea]);
  assert.equal((await admin("select count(*)::int n from public.photo_usage where user_id = $1", [ids.lea]))[0].n, 0);
  assert.deepEqual((await admin("select * from public.photo_quota_status($1, $2)", [ids.lea, at]))[0], { plan: "free", bucket: "gratuit", used: 0, quota: 0 });
  // chacun lit son compteur, pas celui des autres
  await quota("kim", at);
  assert.equal((await as("lea", "select count(*)::int n from public.photo_usage"))[0].n, 0);
  assert.equal((await as("kim", "select count(*)::int n from public.photo_usage where user_id = $1", [ids.kim]))[0].n, 1);
  await admin("delete from public.photo_usage where user_id = $1", [ids.kim]);
});

test("photos : 100 par mois civil en Premium, remise à zéro le 1er à minuit heure de Paris", async () => {
  // 31 janvier 23 h 30 à Paris = 22 h 30 UTC : encore janvier
  const jan = "2027-01-31T22:30:00Z";
  for (let i = 1; i <= 100; i++) assert.equal((await quota("kim", jan)).used, i);
  assert.deepEqual(await quota("kim", jan), { allowed: false, plan: "premium", bucket: "2027-01", used: 100, quota: 100 });
  // 1er février 0 h 30 à Paris = 31 janvier 23 h 30 UTC : nouveau mois
  assert.deepEqual(await quota("kim", "2027-01-31T23:30:00Z"), { allowed: true, plan: "premium", bucket: "2027-02", used: 1, quota: 100 });
  // l'heure d'été ne décale rien : 1er avril 0 h 30 à Paris = 31 mars 22 h 30 UTC
  assert.equal((await quota("kim", "2027-03-31T22:30:00Z")).bucket, "2027-04");
  // l'état sans rien compter
  const st = (await admin("select * from public.photo_quota_status($1, '2027-02-15T12:00:00Z')", [ids.kim]))[0];
  assert.deepEqual(st, { plan: "premium", bucket: "2027-02", used: 1, quota: 100 });
});

test("photos : des appels simultanés ne dépassent jamais le quota", async () => {
  await addUser("mia");
  await admin("insert into public.subscriptions (user_id, plan, source) values ($1, 'premium', 'manual')", [ids.mia]);
  const at = "2027-03-03T10:00:00Z";
  await admin("insert into public.photo_usage (user_id, bucket, used) values ($1, '2027-03', 97)", [ids.mia]);
  const results = await Promise.all(Array.from({ length: 12 }, () => quota("mia", at)));
  assert.equal(results.filter((r) => r.allowed).length, 3);
  assert.equal((await admin("select used from public.photo_usage where user_id = $1", [ids.mia]))[0].used, 100);
});

test("webhook Stripe : passe en Premium, ignore un événement plus ancien, repasse en gratuit", async () => {
  await addUser("noe");
  const apply = (user, customer, premium, status, end, at) =>
    admin("select public.apply_stripe_subscription($1, $2, 'sub_noe', $3, $4, $5, $6) ok", [user, customer, premium, status, end, at]);
  const future = new Date(Date.now() + 30 * 86_400_000).toISOString();
  assert.equal((await apply(ids.noe, "cus_noe", true, "active", future, "2027-01-01T00:00:00Z"))[0].ok, true);
  assert.equal((await admin("select premium from public.premium_status($1)", [ids.noe]))[0].premium, true);
  // événement plus ancien : ignoré
  assert.equal((await apply(null, "cus_noe", false, "canceled", null, "2026-12-01T00:00:00Z"))[0].ok, false);
  assert.equal((await admin("select premium from public.premium_status($1)", [ids.noe]))[0].premium, true);
  // fin d'abonnement, retrouvée par le client Stripe seul
  assert.equal((await apply(null, "cus_noe", false, "canceled", null, "2027-01-15T00:00:00Z"))[0].ok, true);
  const [s] = await admin("select plan, status, source, stripe_customer_id from public.subscriptions where user_id = $1", [ids.noe]);
  assert.deepEqual(s, { plan: "free", status: "canceled", source: "stripe", stripe_customer_id: "cus_noe" });
  assert.equal((await admin("select premium from public.premium_status($1)", [ids.noe]))[0].premium, false);
  // client inconnu : rien n'est créé
  assert.equal((await apply(null, "cus_inconnu", true, "active", null, "2027-01-20T00:00:00Z"))[0].ok, false);
});

test("me prévenir au lancement : chacun ajoute ou retire le sien, sans voir les autres", async () => {
  await as("lea", "insert into public.premium_interest default values");
  await as("lea", "insert into public.premium_interest default values on conflict do nothing");
  await assert.rejects(as("lea", "insert into public.premium_interest (user_id) values ($1)", [ids.kim]), /row-level security/);
  assert.equal((await as("kim", "select count(*)::int n from public.premium_interest"))[0].n, 0);
  assert.equal((await as("lea", "select count(*)::int n from public.premium_interest"))[0].n, 1);
  await assert.rejects(as(null, "insert into public.premium_interest default values"));
  await as("lea", "delete from public.premium_interest");
  assert.equal((await admin("select count(*)::int n from public.premium_interest"))[0].n, 0);
});

test("suppression de compte : abonnement, compteur et intérêt partent avec le compte", async () => {
  await as("kim", "insert into public.premium_interest default values");
  await as("kim", "select public.delete_my_account()");
  for (const t of ["subscriptions", "photo_usage", "premium_interest"])
    assert.equal((await admin(`select count(*)::int n from public.${t} where user_id = $1`, [ids.kim]))[0].n, 0, t);
});

/* ───────── 0018 : badge Premium et « est maintenant Premium » dans le fil ───────── */

test("la migration 0018 est rejouable", async () => {
  await db.exec(load("0018_premium_badge_photos.sql"));
  await db.exec(load("0018_premium_badge_photos.sql"));
});

const premiumEvents = async (user) =>
  (await admin("select count(*)::int n from public.activity where user_id = $1 and kind = 'premium'", [ids[user]]))[0].n;
const badge = (viewer, username) => as(viewer, "select public.premium_badge($1) b", [username]).then((r) => r[0].b);

test("fil : devenir Premium publie un seul événement, visible des amis, sans livre", async () => {
  await addUser("oto");
  await addUser("pia");
  await addUser("rui");
  assert.equal((await as("oto", "select public.send_friend_request('pia') r"))[0].r, "envoyee");
  await as("pia", "select public.respond_friend_request($1, true)", [ids.oto]);
  await admin("insert into public.subscriptions (user_id, plan, source) values ($1, 'premium', 'manual')", [ids.oto]);
  assert.equal(await premiumEvents("oto"), 1);
  const feed = await as("pia", "select kind, username, book_id, title from public.friend_activity() where kind = 'premium'");
  assert.deepEqual(feed, [{ kind: "premium", username: "oto", book_id: null, title: "" }]);
  // pas ami : rien dans son fil
  assert.equal((await as("rui", "select count(*)::int n from public.friend_activity() where kind = 'premium'"))[0].n, 0);
  // une mise à jour qui le laisse Premium ne republie rien
  await admin("update public.subscriptions set updated_at = now() where user_id = $1", [ids.oto]);
  assert.equal(await premiumEvents("oto"), 1);
  // redevenir gratuit ne publie rien ; repasser Premium remplace l'ancien événement par un nouveau, en tête du fil
  const [{ id: first }] = await admin("select id from public.activity where user_id = $1 and kind = 'premium'", [ids.oto]);
  await admin("update public.subscriptions set plan = 'free' where user_id = $1", [ids.oto]);
  assert.equal(await premiumEvents("oto"), 1);
  await admin("update public.subscriptions set plan = 'premium' where user_id = $1", [ids.oto]);
  const [{ id: again }] = await admin("select id from public.activity where user_id = $1 and kind = 'premium'", [ids.oto]);
  assert.ok(Number(again) > Number(first));
  // le webhook Stripe publie aussi
  await admin("select public.apply_stripe_subscription($1, 'cus_rui', 'sub_rui', true, 'active', null, now())", [ids.rui]);
  assert.equal(await premiumEvents("rui"), 1);
  // personne ne publie un faux « Premium » à la main
  await assert.rejects(as("pia", "insert into public.activity (user_id, kind, title) values ($1, 'premium', '')", [ids.pia]));
  // un événement de livre garde son livre obligatoire
  await assert.rejects(admin("insert into public.activity (user_id, kind, title) values ($1, 'ajoute', 'x')", [ids.pia]), /activity_livre_ok/);
});

test("badge : visible comme le profil, jamais si l'un a bloqué l'autre", async () => {
  // oto (privé, Premium) : visible par lui-même et son amie pia, pas par rui ni par un visiteur
  assert.equal(await badge("oto", "oto"), true);
  assert.equal(await badge("pia", "OTO"), true);
  assert.equal(await badge("rui", "oto"), false);
  assert.equal(await badge(null, "oto"), false);
  // profil public : visible de tous, même sans être connecté
  await admin("update public.profiles set is_public = true where id = $1", [ids.oto]);
  assert.equal(await badge(null, "oto"), true);
  assert.equal(await badge("rui", "oto"), true);
  // blocage : plus rien
  await as("rui", "select public.block_user('oto')");
  assert.equal(await badge("rui", "oto"), false);
  // non Premium, ou pseudo inconnu : faux
  assert.equal(await badge("pia", "pia"), false);
  assert.equal(await badge(null, "personne_xyz"), false);
});

test("suppression de compte : l'événement Premium part avec le compte", async () => {
  await as("oto", "select public.delete_my_account()");
  assert.equal(await premiumEvents("oto"), 0);
});
