"""Tests du moteur avec un faux modèle d'embeddings (pas de téléchargement, pas de réseau)."""

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "recos"))

from minibiblio_recos import run
from minibiblio_recos.candidates import Candidate, keywords
from minibiblio_recos.engine import Liked, book_weight, profile, rank, unit
from minibiblio_recos.evaluate import leave_one_out
from minibiblio_recos.text import core_title, isbn13, rec_key


def v(*xs):
    return unit(np.array(xs, dtype=np.float32))


def test_weights():
    assert book_weight("lu", 5) == 2.5
    assert book_weight("lu", 1) == -1.5
    assert book_weight("abandonne", None) < 0
    assert book_weight("wishlist", None) > 0


def test_profile_pulls_toward_liked_and_away_from_disliked():
    liked = [Liked("A", 2.5, v(1, 0, 0)), Liked("B", -1.5, v(0, 1, 0))]
    p = profile(liked)
    assert p[0] > 0 and p[1] < 0


def test_rank_relevance_and_diversity():
    prof = v(1, 0, 0)
    cands = np.stack([v(1, 0.01, 0), v(1, 0.02, 0), v(0.7, 0, 0.7), v(0, 1, 0)])
    out = rank(prof, cands, [Liked("Le Prince", 2.5, v(1, 0, 0))], k=3, lambda_=0.5)
    order = [i for i, _, _ in out]
    assert order[0] in (0, 1)
    assert 2 in order[:2]  # le MMR fait remonter un livre différent avant le quasi-doublon
    assert out[0][2] == "Le Prince"


def test_text_helpers():
    assert core_title("Le Prince — Édition prestige") == "le prince"
    assert isbn13("2-07-036002-4") == "9782070360024"
    assert rec_key(None, "L'Étranger", "Albert Camus") == "l etranger|camus"


def test_keywords_tfidf():
    docs = [
        "Machiavel conseille le prince sur la conquête et la conservation du pouvoir politique",
        "Une enquête sur les spin doctors populistes et le big data en politique",
        "Un espion de la DGSE traque une taupe au Pakistan",
    ]
    kw = keywords(docs, top_k=3)
    assert any("espion" in k or "dgse" in k or "pakistan" in k for k in kw[2])


class FakeEmbedder(run.Embedder):
    """Plonge les textes dans 3 dimensions selon des mots-clés : politique / espionnage / autre."""

    def __init__(self):
        self.cache = {}

    def encode(self, texts):
        out = []
        for t in texts:
            t = t.lower()
            out.append(v(1 + ("politi" in t) * 3, 1 + ("espion" in t) * 3, 0.5))
        return np.stack(out) if out else np.zeros((0, 3), dtype=np.float32)


class FakeGB:
    calls = 0

    def search(self, q, max_results=20):
        return [
            Candidate("Le mage du Kremlin", "Giuliano da Empoli", "9782072958687", "Roman politique sur un conseiller de Poutine, la politique russe."),
            Candidate("Le Prince — Édition prestige", "Nicolas Machiavel", None, "Traité politique classique."),
            Candidate("Le Bureau des légendes", "X", None, "Un espion infiltré, roman d'espionnage."),
            Candidate("Recettes de grand-mère", "Y", None, "Cuisine familiale."),
        ]


class FakeSB:
    def __init__(self):
        self.inserted = []

    def delete(self, *a, **k):
        pass

    def insert(self, table, rows):
        self.inserted += rows


def test_pipeline_end_to_end_with_fakes():
    emb = FakeEmbedder()
    books = [
        {"id": "1", "title": "Le Prince", "author": "Nicolas Machiavel", "isbn": None, "categories": [], "summary": "politique pouvoir", "status": "lu", "rating": 5},
        {"id": "2", "title": "L'heure des prédateurs", "author": "Giuliano da Empoli", "isbn": None, "categories": [], "summary": "politique mondiale", "status": "lu", "rating": 4},
        {"id": "3", "title": "Livre de cuisine", "author": "Z", "isbn": None, "categories": [], "summary": "cuisine", "status": "lu", "rating": 1},
    ]
    for b, vec in zip(books, emb.encode([b["summary"] for b in books])):
        b["embedding"] = vec
    sb = FakeSB()
    n = run.recommend_user("u1", books, set(), FakeGB(), emb, sb, dry_run=False)
    titles = [r["title"] for r in sb.inserted]
    assert n == len(titles) == 3
    assert titles[0] == "Le mage du Kremlin"          # le plus proche des goûts (politique)
    assert "Le Prince — Édition prestige" not in titles  # autre édition d'un livre possédé
    scores = {r["title"]: r["score"] for r in sb.inserted}
    assert scores["Recettes de grand-mère"] < scores["Le mage du Kremlin"]  # la cuisine (notée 1★) est repoussée
    assert sb.inserted[0]["reason"].startswith("Proche de")


def test_leave_one_out_beats_random():
    emb = FakeEmbedder()
    books = [
        {"title": f"P{i}", "status": "lu", "rating": 5, "embedding": emb.encode(["politique"])[0] + np.float32(0.01 * i)}
        for i in range(5)
    ]
    rng = np.random.default_rng(0)
    distractors = np.stack([unit(rng.normal(size=3).astype(np.float32)) for _ in range(200)])
    res = leave_one_out({"u": books}, distractors, n_distractors=99)
    assert res["hit_rate@10"] > res["random_hit_rate@10"]
