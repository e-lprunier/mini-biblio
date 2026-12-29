"""Pipeline complet, lancé chaque nuit par GitHub Actions :

1. vectorise les livres de la base sans embedding, ou dont l'embedding vient d'un autre modèle ;
2. pour chaque lecteur : profil de goût → candidats de plusieurs sources (Google Books, bibliothèques des amis…)
   → classement (pertinence, diversité) → répartition des places entre sources (bandit) → table `recommendations`.

Une erreur sur un lecteur n'arrête pas les autres : ses anciennes recommandations sont conservées,
et le job se termine en erreur (code 1) pour que l'échec se voie dans GitHub Actions.

Usage : python -m minibiblio_recos.run [--dry-run] [--user <uuid>]
"""

from __future__ import annotations

import argparse
import logging
import sys
import time
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta, timezone

import numpy as np
import requests

from .candidates import Candidate, GoogleBooks, keywords
from .engine import Liked, book_weight, profile, rank, theme_distribution
from .learn import FEATURES_VERSION, adjusted_relevance, features, fit_models, samples_by_user
from .sources import (
    author_candidates,
    discovery_pool,
    favorite_authors,
    recent,
    library_candidates,
    new_release_candidates,
    rng_for,
    source_stats,
    theme_text_candidates,
    thompson_select,
)
from .supabase import Supabase, format_vector, parse_vector
from .text import CHUNKING, book_chunks, core_title, isbn13, last_name, normalize, rec_key, same_book, same_volumes, title_key

MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"  # 384 dimensions, français OK
# Révision figée du modèle sur Hugging Face : une mise à jour du dépôt ne change pas les vecteurs en silence.
MODEL_REVISION = "e8f8c211226b894fcb81acc59f3b34ba3efd5f42"
# Stocké dans books.embedding_model : tout vecteur calculé autrement (autre modèle, autre découpage) est recalculé.
EMBEDDING_VERSION = f"{MODEL}@{MODEL_REVISION[:12]}/{CHUNKING}"
TOP_K = 20
CALIBRATION = 0.05      # poids de la calibration des thèmes dans le classement (lot R3)
BANDIT_DAYS = 90        # réactions qui comptent pour répartir les places entre sources
LEARN_DAYS = 180        # réactions et livres montrés qui servent à apprendre ; au-delà, les livres montrés sont effacés
VAGUE = {"fiction", "general", "french fiction", "literary collections", "biography autobiography", "history", "romans", "roman", "livres", "social science", "political science"}

log = logging.getLogger("recos")


class Embedder:
    def __init__(self):
        from sentence_transformers import SentenceTransformer  # import tardif : lourd

        self.model = SentenceTransformer(MODEL, revision=MODEL_REVISION, device="cpu")
        self.cache: dict[str, np.ndarray] = {}

    def encode(self, texts: list[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, 384), dtype=np.float32)
        return self.model.encode(texts, batch_size=32, normalize_embeddings=True, show_progress_bar=False).astype(np.float32)

    def embed(self, chunk_lists: list[list[str]]) -> np.ndarray:
        """Un vecteur par livre : moyenne (renormalisée) des vecteurs de ses morceaux de texte."""
        flat = [t for chunks in chunk_lists for t in chunks]
        if not flat:
            return np.zeros((0, 384), dtype=np.float32)
        vecs = self.encode(flat)
        out, i = [], 0
        for chunks in chunk_lists:
            m = vecs[i : i + len(chunks)].mean(axis=0)
            out.append(m / (np.linalg.norm(m) or 1.0))
            i += len(chunks)
        return np.stack(out).astype(np.float32)

    def embed_cached(self, keys: list[str], chunk_lists: list[list[str]]) -> np.ndarray:
        missing = [i for i, k in enumerate(keys) if k not in self.cache]
        if missing:
            vecs = self.embed([chunk_lists[i] for i in missing])
            for i, v in zip(missing, vecs):
                self.cache[keys[i]] = v
        return np.stack([self.cache[k] for k in keys]) if keys else np.zeros((0, 384), dtype=np.float32)


def embed_books(sb: Supabase, emb: Embedder, books: list[dict], dry_run: bool) -> None:
    """Vectorise les livres sans embedding ou vectorisés par une autre version (modèle, révision, découpage).

    Le trigger `books_embedding_obsolete` (migration 0003) remet embedding à null quand le titre, l'auteur,
    les thèmes ou le résumé changent : on ne garde jamais un vecteur calculé sur un ancien texte."""
    todo = [b for b in books if b.get("embedding") is None or b.get("embedding_model") != EMBEDDING_VERSION]
    log.info("Livres à vectoriser : %d / %d", len(todo), len(books))
    vecs = emb.embed([book_chunks(b["title"], b["author"], b["categories"], b["summary"]) for b in todo])
    for b, v in zip(todo, vecs):
        b["embedding"] = v
        b["embedding_model"] = EMBEDDING_VERSION
        if not dry_run:
            sb.update("books", {"id": b["id"]}, {"embedding": format_vector(v), "embedding_model": EMBEDDING_VERSION})


def candidates_for(user_books: list[dict], gb: GoogleBooks, n_favorites: int = 8, n_themes: int = 4, pages: int = 1) -> list[Candidate]:
    """Candidats Google Books pour un lecteur. Les valeurs par défaut sont celles de la production ;
    l'évaluation en demande davantage (plus de livres préférés, de thèmes et de pages de résultats)."""
    weighted = sorted(((book_weight(b["status"], b["rating"], b.get("reads", 1)), b) for b in user_books), key=lambda t: -t[0])
    favorites = [b for w, b in weighted if w > 0][:n_favorites]
    queries: list[str] = []

    # 1) mots-clés distinctifs des résumés des livres préférés (TF-IDF calculé sur toute la bibliothèque).
    #    Le titre est exclu : il donnerait des requêtes qui ramènent… le même titre.
    with_summary = [b for b in user_books if b["summary"] and len(b["summary"]) >= 150]
    kws = keywords([b["summary"] for b in with_summary], top_k=3)
    by_id = {b["id"]: k for b, k in zip(with_summary, kws)}
    for b in favorites:
        title_words = set(normalize(b["title"]).split())
        terms = [t for t in by_id.get(b["id"], []) if t not in title_words]
        if len(terms) >= 2:
            queries.append(" ".join(terms))

    # 2) thèmes favoris
    themes: Counter[str] = Counter()
    for w, b in weighted:
        if w > 0:
            for c in b["categories"] or []:
                if normalize(c) not in VAGUE:
                    themes[c] += w
    queries += [f'subject:"{c}"' for c, _ in themes.most_common(n_themes)]

    # 3) repli : peu de résumés et de thèmes → on part des auteurs préférés
    if len(queries) < 3:
        authors = [b["author"].split(",")[0].strip() for b in favorites if b["author"]]
        queries += [f'inauthor:"{a}"' for a in dict.fromkeys(authors)][:4]

    log.info("  %d requête(s) Google Books", len(dict.fromkeys(queries)))  # pas leur texte : auteurs et thèmes du lecteur
    found: list[Candidate] = []
    for q in dict.fromkeys(queries):
        for page in range(pages):
            batch = gb.search(q, 40, start=40 * page)
            found += batch
            if not batch:
                break
    return found


# Un auteur écarté autant de fois n'est plus proposé (même règle que l'application, src/lib/recoSignals.ts).
AUTHOR_REFUSALS_MAX = 3


def refusal_signals(refused: list[dict], liked: list[Liked], emb: Embedder) -> tuple[list[Liked], set[str]]:
    """Les « Pas pour moi » : des vecteurs qui repoussent le profil, et les auteurs à ne plus proposer.

    Le résumé du livre écarté n'est pas gardé : on vectorise son titre, son auteur et ses thèmes. Tous les refus
    ensemble pèsent au plus la moitié des goûts positifs, pour qu'une série de refus ne retourne pas le profil."""
    known = [r for r in refused if r.get("title")]
    authors = Counter(last_name(r["author"]) for r in refused if r.get("author"))
    banned = {a for a, n in authors.items() if a and n >= AUTHOR_REFUSALS_MAX}
    if not known:
        return [], banned
    pos = sum(l.weight for l in liked if l.weight > 0)
    w = -min(1.0, 0.5 * pos / len(known))
    keys = [f"refus|{r['rec_key']}" for r in known]
    vecs = emb.embed_cached(keys, [book_chunks(r["title"], r.get("author") or "", r.get("categories") or [], None) for r in known])
    return [Liked(r["title"], w, vec) for r, vec in zip(known, vecs)], banned


def recommend_user(
    uid: str,
    user_books: list[dict],
    dismissed: set[str],
    gb: GoogleBooks,
    emb: Embedder,
    sb: Supabase,
    dry_run: bool,
    now: str | None = None,
    refused: list[dict] | None = None,
    visible: list[dict] | None = None,
    friends: dict[str, str] | None = None,
    events: list[dict] | None = None,
    day: date | None = None,
    model: np.ndarray | None = None,
) -> int:
    liked = [
        Liked(b["title"], book_weight(b["status"], b["rating"], b.get("reads", 1)), np.asarray(b["embedding"], dtype=np.float32))
        for b in user_books
        if b.get("embedding") is not None and book_weight(b["status"], b["rating"], b.get("reads", 1)) != 0
    ]
    negatives, banned_authors = refusal_signals(refused or [], liked, emb)
    liked += negatives
    prof = profile(liked)
    if prof is None:
        log.info("  pas assez de signal (aucun livre apprécié)")
        return 0

    # Exclusions : livres possédés (ISBN, titre+auteur, autres éditions), recos écartées
    owned_isbn = {isbn13(b["isbn"]) for b in user_books if b["isbn"]}
    # Un autre tome d'une saga possédée n'est pas « déjà possédé » : les numéros de tome doivent concorder.
    owned = [(title_key(b["title"]), b) for b in user_books]

    def is_new(c: Candidate) -> bool:
        if isbn13(c.isbn) in owned_isbn or last_name(c.author) in banned_authors:
            return False
        ct = title_key(c.title)
        for t, b in owned:
            # même livre selon la normalisation commune (doute compris : on ne recommande pas un livre peut-être déjà là),
            # ou titre possédé contenu dans le titre proposé (« Dune » dans « Dune : édition illustrée »)
            if same_book((c.title, c.author, c.isbn), (b["title"], b["author"], b["isbn"])):
                return False
            if len(t) >= 6 and f" {t} " in f" {ct} " and same_volumes(c.title, b["title"]):
                return False
        return rec_key(c.isbn, c.title, c.author) not in dismissed

    day = day or datetime.now(timezone.utc).date()
    weighted = sorted(((book_weight(b["status"], b["rating"], b.get("reads", 1)), b) for b in user_books), key=lambda t: -t[0])
    favorites = [b for w, b in weighted if w > 0]
    authors = favorite_authors(favorites)
    theme_weight: Counter[str] = Counter()
    theme_title: dict[str, str] = {}
    for w, b in weighted:
        if w > 0:
            for c in b["categories"] or []:
                if normalize(c) not in VAGUE:
                    theme_weight[c] += w
                    theme_title.setdefault(c, b["title"])
    themes = [(t, theme_title[t]) for t, _ in theme_weight.most_common(4)]

    raw = candidates_for(user_books, gb)  # mots-clés des résumés et sujets : source « similarite »
    raw += author_candidates(authors, gb, day)
    raw += new_release_candidates(authors, gb, day)
    raw += theme_text_candidates(themes, gb)
    raw += library_candidates(visible or [], friends or {})

    # Un même livre trouvé par plusieurs sources : une seule fiche, qui compte dans chacune (et garde chaque explication).
    uniq: dict[str, Candidate] = {}
    found_by: dict[str, dict[str, str | None]] = {}
    for c in raw:
        if is_new(c):
            k = f"{core_title(c.title)[:40]}|{last_name(c.author)}"
            if k in uniq:
                uniq[k].queries |= c.queries
                if uniq[k].vector is None and c.vector is not None:
                    uniq[k].vector = c.vector
            else:
                uniq[k] = c
            found_by.setdefault(k, {}).setdefault(c.source, c.reason)
    keys_u = list(uniq)
    cands = [uniq[k] for k in keys_u]
    by_source = Counter(s for k in keys_u for s in found_by[k])
    log.info("  candidats retenus : %d (%s)", len(cands), ", ".join(f"{s} {n}" for s, n in sorted(by_source.items())))
    if not cands:
        return 0
    now = now or datetime.now(timezone.utc).isoformat()

    keys = [rec_key(c.isbn, c.title, c.author) for c in cands]
    todo = [i for i, c in enumerate(cands) if c.vector is None]
    vecs = np.zeros((len(cands), len(prof)), dtype=np.float32)
    if todo:
        computed = emb.embed_cached([keys[i] for i in todo], [book_chunks(cands[i].title, cands[i].author, cands[i].categories, cands[i].summary) for i in todo])
        vecs[todo] = computed
    for i, c in enumerate(cands):
        if c.vector is not None:
            vecs[i] = c.vector

    # Caractéristiques de chaque candidat (lot R3) : la pertinence apprise des réactions du lecteur en dépend.
    liked_authors = {last_name(b["author"] or "") for w, b in weighted if w > 0} - {""}
    def themes_of(cats: list[str] | None) -> list[str]:
        return sorted({normalize(t) for t in (cats or [])} - VAGUE - {""})
    liked_themes = {t for w, b in weighted if w > 0 for t in themes_of(b["categories"])}
    cand_themes = [themes_of(c.categories) for c in cands]
    proximity = vecs @ prof

    def feats(i: int, src: str, pos: int = 0) -> np.ndarray:
        th = cand_themes[i]
        shared = len(set(th) & liked_themes) / len(th) if th else 0.0
        return features(float(proximity[i]), src, last_name(cands[i].author) in liked_authors, shared, recent(cands[i].published, day), pos)

    X = np.stack([feats(i, next(iter(found_by[k]))) for i, k in enumerate(keys_u)])
    learned = adjusted_relevance(model, X) if model is not None else None
    target = theme_distribution([(w, themes_of(b["categories"])) for w, b in weighted])
    # Classement général : pertinence (apprise s'il y a assez de réactions), diversité (MMR), thèmes calibrés.
    ranked = rank(prof, vecs, liked, k=len(cands), relevance=learned, themes=cand_themes, target=target, calibration=CALIBRATION)
    order = [i for i, _, _ in ranked]
    relevance = {i: score for i, score, _ in ranked}
    anchor = {i: a for i, _, a in ranked}
    pools: dict[str, list[int]] = {}
    for i, k in enumerate(keys_u):
        for src in found_by[k]:
            pools.setdefault(src, []).append(i)
    user_themes = {normalize(c) for b in user_books for c in (b["categories"] or [])}
    pools["decouverte"] = discovery_pool(cands, vecs @ prof, user_themes, VAGUE)
    chosen = thompson_select(order, pools, source_stats(events or []), TOP_K, rng_for(uid, day), [last_name(c.author) for c in cands])

    def explain(i: int, src: str) -> str:
        known = found_by[keys_u[i]].get(src)
        if known:
            return known
        if src == "decouverte":
            theme = next((t for t in cands[i].categories if normalize(t) not in VAGUE), cands[i].categories[0])
            return f"Découverte : {theme}"
        return f"Proche de « {anchor[i]} »"

    rows = [
        {
            "user_id": uid,
            "rec_key": keys[i],
            "isbn": isbn13(cands[i].isbn),
            "title": cands[i].title,
            "author": cands[i].author,
            "cover_url": cands[i].cover_url,
            "summary": cands[i].summary[:3000],
            "categories": cands[i].categories,
            "score": round(relevance[i], 4),
            "reason": explain(i, src),
            "source": src,
            "rank": pos,
            "computed_at": now,
        }
        for pos, (i, src) in enumerate(chosen)
    ]
    if rows:
        log.info("  places par source : %s", ", ".join(f"{s} {n}" for s, n in sorted(Counter(r["source"] for r in rows).items())))
    # Journaux publics (dépôt public) : des nombres seulement, jamais de titres, d'auteurs ni de motifs.
    if rows:
        scores = [r["score"] for r in rows]
        log.info("  %d recommandation(s), score %.3f à %.3f", len(rows), min(scores), max(scores))
    if not dry_run:
        # D'abord écrire les nouvelles (upsert), ensuite seulement effacer celles de la nuit précédente :
        # si l'écriture échoue, le lecteur garde ses anciennes recommandations au lieu d'une liste vide.
        try:
            sb.insert("recommendations", rows)
        except requests.HTTPError:
            # Base pas encore migrée (0014) : sans la source ni le rang, la liste reste utilisable.
            sb.insert("recommendations", [{k: v for k, v in r.items() if k not in ("source", "rank")} for r in rows])
        sb.delete("recommendations", user_id=f"eq.{uid}", computed_at=f"lt.{now}")
        # Ce qui a été montré, avec ses caractéristiques : les réactions de demain lui donneront une étiquette.
        shown = [
            {"user_id": uid, "rec_key": r["rec_key"], "day": day.isoformat(), "source": r["source"],
             "features": [round(float(v), 5) for v in feats(i, r["source"], r["rank"])], "features_version": FEATURES_VERSION}
            for r, (i, _) in zip(rows, chosen)
        ]
        try:
            sb.insert("rec_shown", shown)
        except requests.HTTPError as e:
            log.warning("  livres montrés non enregistrés (%s) : pas d'apprentissage sur cette nuit", describe_error(e))
    return len(rows)


def count_reads(sb: Supabase, books: list[dict]) -> None:
    """Nombre de lectures de chaque livre (journal, migration 0016) : 2 et plus = relu, un goût affirmé.
    Base pas encore migrée : une lecture par livre, comme avant."""
    try:
        rows = sb.select("readings", "id,book_id")
    except requests.HTTPError:
        logging.warning("Journal des lectures indisponible : relectures ignorées")
        return
    reads = Counter(r["book_id"] for r in rows)
    for b in books:
        b["reads"] = max(1, reads.get(b["id"], 0))
    logging.info("Relectures : %d livre(s) lu(s) plus d'une fois", sum(1 for n in reads.values() if n >= 2))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="calcule sans rien écrire dans la base")
    ap.add_argument("--user", help="ne traiter qu'un utilisateur (uuid)")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")

    t0 = time.time()
    sb, gb, emb = Supabase(), GoogleBooks(), Embedder()
    books = sb.select("books", "id,user_id,title,author,isbn,categories,summary,cover_url,status,rating,embedding,embedding_model")
    for b in books:
        b["embedding"] = parse_vector(b["embedding"])
        b["categories"] = b["categories"] or []
    embed_books(sb, emb, books, args.dry_run)
    count_reads(sb, books)

    dismissed: dict[str, set[str]] = defaultdict(set)
    refused: dict[str, list[dict]] = defaultdict(list)
    try:
        rows = sb.select("rec_dismissed", "user_id,rec_key,title,author,categories", order="user_id,rec_key")
    except requests.HTTPError:
        # Base pas encore migrée (0013) : les clés seules, qui masquent sans repousser.
        rows = sb.select("rec_dismissed", "user_id,rec_key", order="user_id,rec_key")
    for d in rows:
        dismissed[d["user_id"]].add(d["rec_key"])
        refused[d["user_id"]].append(d)

    by_user: dict[str, list[dict]] = defaultdict(list)
    for b in books:
        by_user[b["user_id"]].append(b)

    users = {uid: ub for uid, ub in by_user.items() if not args.user or uid == args.user}
    social = load_social(sb, by_user)
    prune_shown(sb, args.dry_run)
    total, failed = recommend_all(users, dismissed, gb, emb, sb, args.dry_run, refused, social)

    log.info("Terminé : %d recommandations, %d appels Google Books, %.0f s", total, gb.calls, time.time() - t0)
    if failed:
        log.error("Échec pour %d lecteur(s) sur %d : %s", len(failed), len(users), ", ".join(u[:8] for u in failed))
        sys.exit(1)


def visibility(
    uid: str, by_user: dict[str, list[dict]], profiles: dict[str, dict], friendships: list[dict], blocks: list[dict]
) -> tuple[list[dict], dict[str, str]]:
    """Les livres que ce lecteur peut voir dans l'application (amis acceptés, profils publics, hors blocages),
    et le nom affiché de ses amis. Même règle que la sécurité de la table books (migration 0005)."""
    blocked = {b["blocked"] for b in blocks if b["blocker"] == uid} | {b["blocker"] for b in blocks if b["blocked"] == uid}
    friend_ids = {f["addressee"] if f["requester"] == uid else f["requester"] for f in friendships if uid in (f["requester"], f["addressee"])}
    friend_ids -= blocked
    names = {}
    for f in friend_ids:
        p = profiles.get(f) or {}
        name = (p.get("display_name") or "").strip() or (p.get("username") or "").strip()
        if name:
            names[f] = name
    visible = [
        b
        for other, ub in by_user.items()
        if other != uid and other not in blocked and (other in friend_ids or (profiles.get(other) or {}).get("is_public"))
        for b in ub
    ]
    return visible, names


def load_social(sb: Supabase, by_user: dict[str, list[dict]]) -> dict[str, dict]:
    """Pour chaque lecteur : bibliothèques visibles, noms des amis, réactions des 90 derniers jours.
    En cas d'échec (base pas encore migrée…), les recommandations se font sans ces sources."""
    try:
        profiles = {p["id"]: p for p in sb.select("profiles", "id,display_name,username,is_public")}
        friendships = sb.select("friendships", "requester,addressee", order="requester,addressee", status="eq.accepted")
        blocks = sb.select("blocks", "blocker,blocked", order="blocker,blocked")
    except requests.HTTPError as e:
        log.warning("  amis et profils indisponibles (%s) : sources « amis » et « voisins » ignorées", describe_error(e))
        profiles, friendships, blocks = {}, [], []
    today = datetime.now(timezone.utc).date()
    since = (today - timedelta(days=LEARN_DAYS)).isoformat()
    bandit_since = (today - timedelta(days=BANDIT_DAYS)).isoformat()
    try:
        events = sb.select(
            "rec_events", "id,user_id,rec_key,source,event,day", order="id", day=f"gte.{since}", event="in.(wishlist,ecartee,ouverte,affichee)"
        )
    except requests.HTTPError as e:
        log.warning("  journal des réactions indisponible (%s) : répartition égale entre sources, pas d'apprentissage", describe_error(e))
        events = []
    try:
        shown = sb.select("rec_shown", "user_id,rec_key,day,features,features_version", order="user_id,rec_key,day", day=f"gte.{since}")
    except requests.HTTPError as e:
        log.warning("  livres montrés indisponibles (%s) : pas d'apprentissage", describe_error(e))
        shown = []
    samples = samples_by_user(shown, events)
    pooled, per_user = fit_models(samples)
    # Journaux publics : des nombres seulement.
    log.info("Apprentissage : %d réaction(s) franche(s), %d lecteur(s) avec un modèle à eux", sum(s.explicit for s in samples.values()), len(per_user))
    social: dict[str, dict] = {}
    for uid in by_user:
        visible, friends = visibility(uid, by_user, profiles, friendships, blocks)
        social[uid] = {
            "visible": visible,
            "friends": friends,
            "events": [e for e in events if e["user_id"] == uid and (e.get("day") or "") >= bandit_since],
            "model": per_user.get(uid, pooled),
        }
    return social


def prune_shown(sb: Supabase, dry_run: bool) -> None:
    """Les livres montrés il y a plus de LEARN_DAYS jours ne servent plus : on les efface."""
    if dry_run:
        return
    before = (datetime.now(timezone.utc).date() - timedelta(days=LEARN_DAYS)).isoformat()
    try:
        sb.delete("rec_shown", day=f"lt.{before}")
    except requests.HTTPError as e:
        log.warning("  nettoyage des livres montrés impossible (%s)", describe_error(e))


def describe_error(e: BaseException) -> str:
    """Résumé d'une erreur sans son message : celui des erreurs HTTP contient l'URL appelée, donc la requête
    Google Books (auteurs, thèmes du lecteur). Les journaux GitHub Actions d'un dépôt public sont lisibles par tous."""
    status = getattr(getattr(e, "response", None), "status_code", None)
    return f"{type(e).__name__}" + (f" (HTTP {status})" if status else "")


def recommend_all(
    by_user: dict[str, list[dict]],
    dismissed: dict[str, set[str]],
    gb: GoogleBooks,
    emb: Embedder,
    sb: Supabase,
    dry_run: bool,
    refused: dict[str, list[dict]] | None = None,
    social: dict[str, dict] | None = None,
) -> tuple[int, list[str]]:
    """Traite chaque lecteur indépendamment : une erreur (réseau, quota, base) n'empêche pas les suivants."""
    now = datetime.now(timezone.utc).isoformat()
    total, failed = 0, []
    for uid, ub in by_user.items():
        log.info("Lecteur %s… (%d livres)", uid[:8], len(ub))
        try:
            total += recommend_user(
                uid, ub, dismissed.get(uid, set()), gb, emb, sb, dry_run, now, (refused or {}).get(uid, []), **(social or {}).get(uid, {})
            )
        except Exception as e:
            # Pas de log.exception : la trace complète afficherait l'URL de la requête (voir describe_error).
            log.error("  échec pour ce lecteur (%s) : ses recommandations précédentes sont conservées", describe_error(e))
            failed.append(uid)
    return total, failed


if __name__ == "__main__":
    main()
