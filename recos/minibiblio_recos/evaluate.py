"""Évaluation hors-ligne du profil de goût, par validation « leave-one-out ».

Pour chaque livre bien noté (≥ 4★) d'un lecteur :
  1. on le retire de sa bibliothèque et on recalcule son profil avec les autres livres ;
  2. on le mélange à N livres « distracteurs » (les livres des autres lecteurs + candidats tirés au hasard) ;
  3. on regarde à quel rang le profil le replace.

Métriques : Hit Rate@10 (le livre caché est-il dans le top 10 ?), rang médian, MRR.
Baseline : un classement aléatoire (Hit Rate@10 attendu = 10 / (N + 1)).

Usage : python -m minibiblio_recos.evaluate   (lecture seule)
"""

from __future__ import annotations

import json
import logging
import random

import numpy as np

from .engine import Liked, book_weight, profile
from .supabase import Supabase, parse_vector

log = logging.getLogger("eval")


def leave_one_out(books_by_user: dict[str, list[dict]], distractors: np.ndarray, n_distractors: int = 99, seed: int = 0):
    rng = random.Random(seed)
    ranks: list[int] = []
    for books in books_by_user.values():
        items = [b for b in books if b["embedding"] is not None]
        for held in [b for b in items if (b["rating"] or 0) >= 4]:
            rest = [
                Liked(b["title"], book_weight(b["status"], b["rating"]), b["embedding"])
                for b in items
                if b is not held and book_weight(b["status"], b["rating"]) != 0
            ]
            prof = profile(rest)
            if prof is None or len(distractors) < 20:
                continue
            n = min(n_distractors, len(distractors))
            pool = distractors[rng.sample(range(len(distractors)), n)]
            scores = np.concatenate([[held["embedding"] @ prof], pool @ prof])
            ranks.append(int((scores > scores[0]).sum()) + 1)
    if not ranks:
        return None
    r = np.array(ranks)
    n = min(n_distractors, len(distractors))
    return {
        "n": len(r),
        "hit_rate@10": round(float((r <= 10).mean()), 3),
        "median_rank": float(np.median(r)),
        "mrr": round(float((1 / r).mean()), 3),
        "random_hit_rate@10": round(10 / (n + 1), 3),
        "random_median_rank": (n + 2) / 2,
        "pool_size": n + 1,
    }


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    sb = Supabase()
    from .run import EMBEDDING_VERSION, Embedder  # import tardif : charge sentence-transformers

    books = sb.select("books", "id,user_id,title,status,rating,embedding,embedding_model")
    by_user: dict[str, list[dict]] = {}
    for b in books:
        # Un vecteur d'une autre version (modèle, découpage) n'est pas comparable aux distracteurs : ignoré.
        current = b["embedding"] and b["embedding_model"] == EMBEDDING_VERSION
        b["embedding"] = np.asarray(parse_vector(b["embedding"]), dtype=np.float32) if current else None
        by_user.setdefault(b["user_id"], []).append(b)

    # Distracteurs : les candidats déjà vectorisés par le moteur (livres que les lecteurs n'ont pas)
    rows = sb.select("recommendations", "title,author,summary,categories", order="user_id,rec_key")
    # Distracteurs variés : des livres « au hasard » de genres très différents
    from .candidates import GoogleBooks
    gb = GoogleBooks()
    for q in ["roman", "essai politique", "histoire de france", "philosophie", "biographie", "économie", "thriller",
              "science", "cuisine", "voyage", "roman policier", "bande dessinée", "développement personnel", "poésie",
              "art", "sport", "jeunesse", "fantasy", "psychologie", "géopolitique"]:
        rows += [{"title": c.title, "author": c.author, "summary": c.summary, "categories": c.categories} for c in gb.search(q, 40)]
    seen = set()
    rows = [r for r in rows if not (r["title"] in seen or seen.add(r["title"]))]
    log.info("Distracteurs : %d livres", len(rows))
    from .text import book_chunks
    emb = Embedder()
    distractors = emb.embed([book_chunks(r["title"], r["author"], r["categories"], r["summary"]) for r in rows])

    res = leave_one_out(by_user, distractors)
    log.info("Résultats leave-one-out : %s", json.dumps(res, ensure_ascii=False))
    with open("eval-results.json", "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
