"""Pipeline complet, lancé chaque nuit par GitHub Actions :

1. vectorise les livres de la base qui n'ont pas encore d'embedding ;
2. pour chaque lecteur : profil de goût → candidats Google Books → classement → table `recommendations`.

Usage : python -m minibiblio_recos.run [--dry-run] [--user <uuid>]
"""

from __future__ import annotations

import argparse
import logging
import time
from collections import Counter, defaultdict

import numpy as np

from .candidates import Candidate, GoogleBooks, keywords
from .engine import Liked, book_weight, profile, rank
from .supabase import Supabase, format_vector, parse_vector
from .text import book_text, core_title, isbn13, last_name, normalize, rec_key

MODEL = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"  # 384 dimensions, français OK
TOP_K = 20
VAGUE = {"fiction", "general", "french fiction", "literary collections", "biography autobiography", "history", "romans", "roman", "livres", "social science", "political science"}

log = logging.getLogger("recos")


class Embedder:
    def __init__(self):
        from sentence_transformers import SentenceTransformer  # import tardif : lourd

        self.model = SentenceTransformer(MODEL, device="cpu")
        self.cache: dict[str, np.ndarray] = {}

    def encode(self, texts: list[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, 384), dtype=np.float32)
        return self.model.encode(texts, batch_size=32, normalize_embeddings=True, show_progress_bar=False).astype(np.float32)

    def encode_cached(self, keys: list[str], texts: list[str]) -> np.ndarray:
        missing = [i for i, k in enumerate(keys) if k not in self.cache]
        if missing:
            vecs = self.encode([texts[i] for i in missing])
            for i, v in zip(missing, vecs):
                self.cache[keys[i]] = v
        return np.stack([self.cache[k] for k in keys]) if keys else np.zeros((0, 384), dtype=np.float32)


def embed_books(sb: Supabase, emb: Embedder, books: list[dict], dry_run: bool) -> None:
    todo = [b for b in books if b.get("embedding") is None]
    log.info("Livres à vectoriser : %d / %d", len(todo), len(books))
    vecs = emb.encode([book_text(b["title"], b["author"], b["categories"], b["summary"]) for b in todo])
    for b, v in zip(todo, vecs):
        b["embedding"] = v
        if not dry_run:
            sb.update("books", {"id": b["id"]}, {"embedding": format_vector(v)})


def candidates_for(user_books: list[dict], gb: GoogleBooks) -> list[Candidate]:
    weighted = sorted(((book_weight(b["status"], b["rating"]), b) for b in user_books), key=lambda t: -t[0])
    favorites = [b for w, b in weighted if w > 0][:8]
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
    queries += [f'subject:"{c}"' for c, _ in themes.most_common(4)]

    # 3) repli : peu de résumés et de thèmes → on part des auteurs préférés
    if len(queries) < 3:
        authors = [b["author"].split(",")[0].strip() for b in favorites if b["author"]]
        queries += [f'inauthor:"{a}"' for a in dict.fromkeys(authors)][:4]

    log.info("  requêtes : %s", queries)
    found: list[Candidate] = []
    for q in dict.fromkeys(queries):
        found += gb.search(q, 40)
    return found


def recommend_user(uid: str, user_books: list[dict], dismissed: set[str], gb: GoogleBooks, emb: Embedder, sb: Supabase, dry_run: bool) -> int:
    liked = [
        Liked(b["title"], book_weight(b["status"], b["rating"]), np.asarray(b["embedding"], dtype=np.float32))
        for b in user_books
        if b.get("embedding") is not None and book_weight(b["status"], b["rating"]) != 0
    ]
    prof = profile(liked)
    if prof is None:
        log.info("  pas assez de signal (aucun livre apprécié)")
        return 0

    # Exclusions : livres possédés (ISBN, titre+auteur, autres éditions), recos écartées
    owned_isbn = {isbn13(b["isbn"]) for b in user_books if b["isbn"]}
    owned_titles = {core_title(b["title"]) for b in user_books if len(core_title(b["title"])) >= 6}
    owned_pairs = {(core_title(b["title"]), last_name(b["author"])) for b in user_books}

    def is_new(c: Candidate) -> bool:
        ct = core_title(c.title)
        if isbn13(c.isbn) in owned_isbn or (ct, last_name(c.author)) in owned_pairs:
            return False
        if any(ct == t or ct.startswith(t + " ") or f" {t} " in f" {ct} " for t in owned_titles):
            return False
        return rec_key(c.isbn, c.title, c.author) not in dismissed

    uniq: dict[str, Candidate] = {}
    for c in candidates_for(user_books, gb):
        if is_new(c):
            k = f"{core_title(c.title)[:40]}|{last_name(c.author)}"
            if k in uniq:
                uniq[k].queries |= c.queries
            else:
                uniq[k] = c
    cands = list(uniq.values())
    log.info("  candidats retenus : %d", len(cands))
    if not cands:
        return 0

    keys = [rec_key(c.isbn, c.title, c.author) for c in cands]
    vecs = emb.encode_cached(keys, [book_text(c.title, c.author, c.categories, c.summary) for c in cands])
    ranked = rank(prof, vecs, liked, k=TOP_K)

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
            "score": round(score, 4),
            "reason": f"Proche de « {anchor} »",
        }
        for i, score, anchor in ranked
    ]
    for r in rows[:5]:
        log.info("    %.3f  %s — %s  (%s)", r["score"], r["title"], r["author"], r["reason"])
    if not dry_run:
        sb.delete("recommendations", user_id=f"eq.{uid}")
        sb.insert("recommendations", rows)
    return len(rows)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true", help="calcule sans rien écrire dans la base")
    ap.add_argument("--user", help="ne traiter qu'un utilisateur (uuid)")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")

    t0 = time.time()
    sb, gb, emb = Supabase(), GoogleBooks(), Embedder()
    books = sb.select("books", "id,user_id,title,author,isbn,categories,summary,status,rating,embedding")
    for b in books:
        b["embedding"] = parse_vector(b["embedding"])
        b["categories"] = b["categories"] or []
    embed_books(sb, emb, books, args.dry_run)

    dismissed: dict[str, set[str]] = defaultdict(set)
    for d in sb.select("rec_dismissed", "user_id,rec_key"):
        dismissed[d["user_id"]].add(d["rec_key"])

    by_user: dict[str, list[dict]] = defaultdict(list)
    for b in books:
        by_user[b["user_id"]].append(b)

    total = 0
    for uid, ub in by_user.items():
        if args.user and uid != args.user:
            continue
        log.info("Lecteur %s… (%d livres)", uid[:8], len(ub))
        total += recommend_user(uid, ub, dismissed[uid], gb, emb, sb, args.dry_run)

    log.info("Terminé : %d recommandations, %d appels Google Books, %.0f s", total, gb.calls, time.time() - t0)


if __name__ == "__main__":
    main()
