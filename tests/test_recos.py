"""Tests du moteur avec un faux modèle d'embeddings (pas de téléchargement, pas de réseau)."""

import sys
from pathlib import Path

import numpy as np
import pytest
import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "recos"))

from minibiblio_recos import run
from minibiblio_recos.candidates import Candidate, keywords
from minibiblio_recos.engine import Liked, book_weight, profile, rank, unit
from minibiblio_recos import evaluate as ev
from minibiblio_recos.candidates import GoogleBooks
from minibiblio_recos.supabase import Supabase
from minibiblio_recos.text import CHUNK_CHARS, MAX_CHUNKS, book_chunks, core_title, isbn13, rec_key, same_volumes, volume_numbers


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

    def search(self, q, max_results=20, start=0, newest=False):
        if start:
            return []
        return [
            Candidate("Le mage du Kremlin", "Giuliano da Empoli", "9782072958687", "Roman politique sur un conseiller de Poutine, la politique russe."),
            Candidate("Le Prince — Édition prestige", "Nicolas Machiavel", None, "Traité politique classique."),
            Candidate("Le Bureau des légendes", "X", None, "Un espion infiltré, roman d'espionnage."),
            Candidate("Recettes de grand-mère", "Y", None, "Cuisine familiale."),
        ]


class FakeSB:
    def __init__(self):
        self.inserted = []
        self.calls = []  # ordre des écritures

    def delete(self, table, **filters):
        self.calls.append(("delete", table, filters))

    def insert(self, table, rows):
        self.calls.append(("insert", table, len(rows)))
        self.tables = getattr(self, "tables", {})
        self.tables.setdefault(table, []).extend(rows)
        if table == "recommendations":
            self.inserted += rows

    def update(self, table, match, values):
        self.calls.append(("update", table, match, values))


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
    # chaque livre a sa source, son rang dans la liste du soir et une explication cohérente avec sa source
    assert [r["rank"] for r in sb.inserted] == list(range(n))
    expected = {"similarite": "Proche de", "voisins": "Proche de", "auteur": "Du même auteur", "theme": "Thème", "nouveaute": "Nouveauté", "decouverte": "Découverte"}
    assert all(r["reason"].startswith(expected[r["source"]]) for r in sb.inserted)


# ───────── Tomes d'une saga : jamais pris pour une autre édition ─────────

def test_volume_numbers_match_the_app_rules():
    assert volume_numbers("La chronique des Bridgerton (Tomes 3 & 4)") == (3, 4)
    assert volume_numbers("La chronique des Bridgerton (Tomes 5 et 6)") == (5, 6)
    assert volume_numbers("Naruto - Tome 1") == (1,)
    assert volume_numbers("Naruto T2") == (2,)
    assert volume_numbers("One Piece (3/72)") == (3,)
    assert volume_numbers("Les Rois maudits, Tome II") == (2,)
    assert volume_numbers("Harry Potter, II : Harry Potter et la chambre des secrets") == (2,)
    for t in ("1984", "Les 4 accords toltèques", "Le livre de la jungle"):
        assert volume_numbers(t) == (), t
    assert core_title("Naruto, Vol. 1") == "naruto"
    assert same_volumes("Dune", "Dune, tome 1") and not same_volumes("Dune", "Dune, tome 2")


class SagaGB:
    def search(self, q, max_results=20, start=0, newest=False):
        if start:
            return []
        return [
            Candidate("La chronique des Bridgerton (Tomes 5 & 6)", "Julia Quinn", None, "Romance politique en Angleterre."),
            Candidate("La chronique des Bridgerton (Tomes 3 et 4)", "Julia Quinn", None, "Romance politique en Angleterre."),
            Candidate("Naruto - Tome 2", "Masashi Kishimoto", None, "Manga politique de ninjas."),
            Candidate("Naruto, Vol. 1", "Masashi Kishimoto", None, "Manga politique de ninjas."),
            Candidate("Harry Potter et la chambre des secrets", "J.K. Rowling", None, "Roman politique de sorciers."),
            Candidate("Harry Potter à l'école des sorciers - édition collector", "J.K. Rowling", None, "Roman politique de sorciers."),
        ]


def test_other_tomes_of_an_owned_saga_can_be_recommended():
    emb = FakeEmbedder()
    books = [
        {"id": "1", "title": "La chronique des Bridgerton (Tomes 3 & 4)", "author": "Julia Quinn", "isbn": None, "categories": [], "summary": "politique", "status": "lu", "rating": 5},
        {"id": "2", "title": "Naruto - Tome 1", "author": "Masashi Kishimoto", "isbn": None, "categories": [], "summary": "politique", "status": "lu", "rating": 5},
        {"id": "3", "title": "Harry Potter à l'école des sorciers", "author": "J. K. Rowling", "isbn": None, "categories": [], "summary": "politique", "status": "lu", "rating": 5},
    ]
    for b, vec in zip(books, emb.encode([b["summary"] for b in books])):
        b["embedding"] = vec
    sb = FakeSB()
    run.recommend_user("u1", books, set(), SagaGB(), emb, sb, dry_run=False)
    titles = {r["title"] for r in sb.inserted}
    assert "La chronique des Bridgerton (Tomes 5 & 6)" in titles
    assert "Naruto - Tome 2" in titles
    assert "Harry Potter et la chambre des secrets" in titles
    # mêmes tomes, autre édition : toujours écartés
    assert "La chronique des Bridgerton (Tomes 3 et 4)" not in titles
    assert "Naruto, Vol. 1" not in titles
    assert "Harry Potter à l'école des sorciers - édition collector" not in titles


def test_collection_books_do_not_shape_tastes():
    assert book_weight("collection", None) == 0.0
    assert book_weight("collection", 5) == 2.5  # une note donnée compte toujours


# ───────── P6 : texte découpé pour être lu en entier par le modèle ─────────

def test_book_chunks_short_and_empty():
    assert book_chunks("Dune", "Frank Herbert", ["SF"], None) == ["Dune. par Frank Herbert. SF"]
    assert book_chunks("Dune", "", [], "Une planète désertique.") == ["Dune. Une planète désertique."]


def test_book_chunks_long_summary_is_split_at_sentences():
    sentence = "Paul Atréides découvre Arrakis et ses vers des sables géants. "
    chunks = book_chunks("Dune", "Frank Herbert", ["SF"], sentence * 40)
    assert len(chunks) == MAX_CHUNKS
    for c in chunks:
        assert c.startswith("Dune. par Frank Herbert. SF. ")
        assert len(c) - len("Dune. par Frank Herbert. SF. ") <= CHUNK_CHARS
        assert c.endswith(".")  # coupé en fin de phrase


def test_book_chunks_very_long_sentence_is_cut_at_spaces():
    chunks = book_chunks("T", "", [], "mot " * 300)
    assert all(len(c) <= CHUNK_CHARS + 3 for c in chunks) and all(not c.endswith("mo") for c in chunks)


def test_embed_averages_chunks_and_normalizes():
    emb = FakeEmbedder()
    out = emb.embed([["politique"], ["politique", "espion"]])
    assert out.shape == (2, 3)
    assert np.allclose(np.linalg.norm(out, axis=1), 1)
    assert out[1][1] > out[0][1]  # le 2e morceau (espionnage) compte dans le vecteur du livre


# ───────── P5 : un vecteur d'une autre version est recalculé ─────────

def test_embed_books_recomputes_missing_and_outdated_vectors():
    sb = FakeSB()
    books = [
        {"id": "a", "title": "A", "author": "", "categories": [], "summary": "politique", "embedding": [1, 0, 0], "embedding_model": run.EMBEDDING_VERSION},
        {"id": "b", "title": "B", "author": "", "categories": [], "summary": "espion", "embedding": [1, 0, 0], "embedding_model": "ancien-modele"},
        {"id": "c", "title": "C", "author": "", "categories": [], "summary": None, "embedding": None, "embedding_model": None},
    ]
    run.embed_books(sb, FakeEmbedder(), books, dry_run=False)
    updated = {c[2]["id"]: c[3] for c in sb.calls if c[0] == "update"}
    assert set(updated) == {"b", "c"}
    assert all(v["embedding_model"] == run.EMBEDDING_VERSION for v in updated.values())
    assert books[0]["embedding"] == [1, 0, 0]  # à jour : inchangé


# ───────── P7 : on écrit les nouvelles recos avant d'effacer les anciennes ─────────

def _books(emb):
    books = [
        {"id": "1", "title": "Le Prince", "author": "Nicolas Machiavel", "isbn": None, "categories": [], "summary": "politique pouvoir", "status": "lu", "rating": 5},
        {"id": "2", "title": "Livre de cuisine", "author": "Z", "isbn": None, "categories": [], "summary": "cuisine", "status": "lu", "rating": 1},
    ]
    for b, vec in zip(books, emb.encode([b["summary"] for b in books])):
        b["embedding"] = vec
    return books


def test_recos_are_upserted_before_stale_ones_are_deleted():
    emb, sb = FakeEmbedder(), FakeSB()
    run.recommend_user("u1", _books(emb), set(), FakeGB(), emb, sb, dry_run=False, now="2026-12-27T03:23:00+00:00")
    # écrire les nouvelles, effacer les anciennes, puis garder la trace de ce qui a été montré (lot R3)
    assert [(c[0], c[1]) for c in sb.calls] == [("insert", "recommendations"), ("delete", "recommendations"), ("insert", "rec_shown")]
    assert sb.calls[1][2] == {"user_id": "eq.u1", "computed_at": "lt.2026-12-27T03:23:00+00:00"}
    assert all(r["computed_at"] == "2026-12-27T03:23:00+00:00" for r in sb.inserted)


def test_failed_insert_keeps_previous_recos():
    class FailingSB(FakeSB):
        def insert(self, table, rows):
            raise requests.HTTPError("500")

    emb, sb = FakeEmbedder(), FailingSB()
    with pytest.raises(requests.HTTPError):
        run.recommend_user("u1", _books(emb), set(), FakeGB(), emb, sb, dry_run=False)
    assert not any(c[0] == "delete" for c in sb.calls)


# ───────── P8 : un lecteur en erreur n'arrête pas les autres ─────────

def test_one_failing_reader_does_not_stop_the_others():
    class FlakyGB(FakeGB):
        def search(self, q, max_results=20, start=0, newest=False):
            if "cuisine" in q or self.fail:
                raise requests.ConnectionError("réseau")
            return super().search(q, max_results, start)

    emb, sb = FakeEmbedder(), FakeSB()
    gb = FlakyGB()
    gb.fail = False
    good = _books(emb)
    bad = [dict(b, id="x" + b["id"]) for b in good]

    calls = []
    original = run.candidates_for

    def candidates_for(user_books, gb_):
        calls.append(user_books[0]["id"])
        gb_.fail = user_books[0]["id"].startswith("x")
        return original(user_books, gb_)

    run.candidates_for = candidates_for
    try:
        total, failed = run.recommend_all({"bad": bad, "good": good}, {}, gb, emb, sb, dry_run=False)
    finally:
        run.candidates_for = original
    assert failed == ["bad"]
    assert total > 0 and calls == ["x1", "1"]
    assert {c[2]["user_id"] for c in sb.calls if c[0] == "delete"} == {"eq.good"}


# ───────── Lot 6 : journaux publics sans titres ni auteurs ─────────

def test_logs_contain_numbers_only(caplog):
    """Les journaux GitHub Actions du dépôt public ne doivent révéler ni titres, ni auteurs, ni requêtes."""
    class LeakyGB(FakeGB):
        def search(self, q, max_results=20, start=0, newest=False):
            if self.fail:  # message d'erreur HTTP réaliste : il contient l'URL, donc la requête
                raise requests.HTTPError(f"429 for url: https://www.googleapis.com/books/v1/volumes?q={q}")
            return super().search(q, max_results, start)

    emb, sb = FakeEmbedder(), FakeSB()
    books = _books(emb)
    gb = LeakyGB()
    gb.fail = False
    caplog.set_level("INFO")
    run.recommend_user("u1", books, set(), gb, emb, sb, dry_run=True, now="2026-12-27T03:23:00+00:00")
    gb.fail = True
    run.recommend_all({"u2": books}, {}, gb, emb, sb, dry_run=True)
    text = caplog.text + "".join(str(r.exc_info) for r in caplog.records if r.exc_info)
    assert sb.inserted == [] and "recommandation(s)" in caplog.text and "HTTPError" in caplog.text
    for secret in ["Le Prince", "Machiavel", "cuisine", "politique", "googleapis", "Proche de"]:
        assert secret not in text, secret
    assert all(r.exc_info is None for r in caplog.records)


class FakeResponse:
    def __init__(self, status, payload=None):
        self.status_code, self.payload = status, payload or {}

    def json(self):
        return self.payload

    def raise_for_status(self):
        if self.status_code >= 400:
            raise requests.HTTPError(str(self.status_code))


class FakeSession:
    def __init__(self, responses):
        self.responses, self.requests = list(responses), []

    def get(self, url, **kw):
        self.requests.append(kw)
        r = self.responses.pop(0)
        if isinstance(r, Exception):
            raise r
        return r


ITEM = {"volumeInfo": {"title": "Le mage du Kremlin", "authors": ["Giuliano da Empoli"], "language": "fr", "description": "x" * 200}}


def test_google_books_failure_is_raised_and_not_cached():
    gb = GoogleBooks(key="k")
    gb.s = FakeSession([requests.exceptions.RetryError("429 x5"), FakeResponse(200, {"items": [ITEM]})])
    with pytest.raises(requests.exceptions.RetryError):
        gb.search("espion")
    assert [c.title for c in gb.search("espion")] == ["Le mage du Kremlin"]  # retentée, pas de [] en cache


def test_google_books_bad_query_is_empty_not_an_error():
    gb = GoogleBooks(key="k")
    gb.s = FakeSession([FakeResponse(400)])
    assert gb.search('subject:""') == [] and gb.search('subject:""') == []
    assert len(gb.s.requests) == 1  # mis en cache : la requête est définitivement invalide


def test_clients_retry_transient_errors():
    for s in (GoogleBooks(key="k").s, Supabase(url="https://x.supabase.co", key="sb_secret_x").s):
        retry = s.get_adapter("https://example.com").max_retries
        assert retry.total >= 3 and 429 in retry.status_forcelist and 503 in retry.status_forcelist


def test_supabase_select_pages_in_a_stable_order():
    sb = Supabase(url="https://x.supabase.co", key="sb_secret_x")
    sb.s = FakeSession([FakeResponse(200, [{"id": i} for i in range(1000)]), FakeResponse(200, [{"id": 1000}])])
    assert len(sb.select("books", "id")) == 1001
    assert all(r["params"]["order"] == "id" for r in sb.s.requests)
    assert [r["headers"]["Range"] for r in sb.s.requests] == ["0-999", "1000-1999"]


# ───────── Évaluation (lot 3) : chiffres calculés à la main ─────────

def test_mid_rank_shares_ties():
    assert ev.mid_rank(np.array([0.5, 0.9, 0.1])) == 2
    assert ev.mid_rank(np.array([0.5, 0.5, 0.5, 0.1])) == 2  # 2 ex-aequo : rang 1 + 2/2, pas 1 (optimiste)


def test_wilson_matches_the_published_interval():
    lo, hi = ev.wilson(4, 13)  # l'ancien README : 4 livres sur 13 dans le top 10
    assert round(lo, 2) == 0.13 and round(hi, 2) == 0.58


def _it(title, author, vec, weight=0.0, cats=(), text=""):
    return ev.Item(title=title, author=author, vec=v(*vec), text=text or title, categories=list(cats), weight=weight)


def _reader():
    books = [
        _it("Le Prince", "Machiavel", (1, 0, 0), 2.5, ["Politique"], "pouvoir prince conquête"),
        _it("Discours sur Tite-Live", "Machiavel", (1, 0.1, 0), 2.5, ["Politique"], "république pouvoir rome"),
        _it("Le Léviathan", "Hobbes", (0.9, 0.1, 0), 1.5, ["Politique"], "état pouvoir contrat"),
        _it("Recettes", "Chef", (0, 0, 1), -1.5, ["Cuisine"], "cuisine recettes"),
    ]
    return books, [5, 5, 4, 1]


def _pool(n=40):
    # Distracteurs tous orthogonaux au thème politique : le moteur doit replacer chaque livre caché 1er.
    return [_it(f"Sport {i}", f"Auteur{i}", (0, 1, (i % 3) * 0.1), cats=["Sport"], text=f"football match {i}") for i in range(n)]


def test_engine_ranks_held_book_first_against_off_topic_pool():
    books, ratings = _reader()
    ranks, info = ev.evaluate_reader(books, ratings, _pool(), "livre", draws=3, n_distractors=20)
    assert info == {"pool": 40, "distracteurs": 20, "ignore": False}
    assert len(ranks["moteur"]) == 3  # 3 livres notés ≥ 4★
    assert all(r == 1 for case in ranks["moteur"] for r in case)
    m = ev.summarize(np.array(ranks["hasard"]))
    assert 1 <= m["median_rank"] <= 21


def test_distractors_by_the_readers_authors_are_excluded():
    books, ratings = _reader()
    pool = _pool() + [_it("L'Art de la guerre", "Machiavel", (1, 0, 0))]  # même auteur, même vecteur que Le Prince
    ranks, info = ev.evaluate_reader(books, ratings, pool, "livre", draws=5, n_distractors=41)
    assert info["pool"] == 40  # le livre de Machiavel a été retiré du pool
    assert all(r == 1 for case in ranks["moteur"] for r in case)  # sinon ex-aequo → rang 1,5


def test_author_protocol_hides_all_books_of_the_author():
    books, ratings = _reader()
    cases = list(ev.held_out_cases(books, ratings, "auteur"))
    held, rest = cases[0]
    assert held.title == "Le Prince" and {b.title for b in rest} == {"Le Léviathan", "Recettes"}
    held, rest = next(c for c in ev.held_out_cases(books, ratings, "livre"))
    assert "Discours sur Tite-Live" in {b.title for b in rest}  # protocole « livre » : l'autre Machiavel reste


def test_baselines_behave_as_expected():
    books, _ = _reader()
    cands = [_it("Nouveau Machiavel", "Machiavel", (0, 1, 0), cats=["Politique"], text="pouvoir prince"),
             _it("Foot", "X", (0, 1, 0), cats=["Sport"], text="football match")]
    at = ev.author_theme_scorer(books, cands, None)
    tf = ev.tfidf_scorer(books, cands, None)
    assert at[0] > at[1] and tf[0] > tf[1]


def test_markdown_and_readme_update(tmp_path):
    books, ratings = _reader()
    res = ev.run_evaluation({"u1": (books, ratings)}, {"facile": lambda uid: _pool(), "difficile": lambda uid: _pool()}, draws=2)
    res["parametres"] = {"date": "2026-12-27T00:00:00", "commit": "abcdef123", "embeddings": "m", "lecteurs": 1, "distracteurs_max": 99, "tirages": 2}
    assert set(res["resultats"]) == {"facile", "difficile"} and set(res["resultats"]["facile"]) == {"livre", "auteur"}
    assert res["mmr"]["u1"]["lambda=1"]["hit_rate@10"] == 1.0
    md = ev.markdown(res)
    assert "n = 3 livres cachés" in md and "IC 95 %" in md and "abcdef1" in md
    assert "2 tirages de 30 distracteurs parmi 40" in md  # le n réellement utilisé, pas « 99 »
    assert "*Lecture :" in md
    readme = tmp_path / "README.md"
    readme.write_text("avant\n<!-- EVAL:START -->\nvieux\n<!-- EVAL:END -->\naprès", encoding="utf-8")
    ev.update_readme(readme, md)
    out = readme.read_text(encoding="utf-8")
    assert "vieux" not in out and out.startswith("avant") and out.endswith("après") and "Hit Rate@10" in out


# ───────── Correctif lot 3 : n réel, variantes ignorées, pagination ─────────

def test_sample_size_keeps_draws_different():
    assert ev.sample_size(500) == 99
    assert ev.sample_size(82) == 61    # avant : 82 → les 20 tirages étaient identiques
    assert ev.sample_size(20) == 20
    assert ev.sample_size(25) == 20


def test_too_small_pool_is_reported_not_hidden():
    books, ratings = _reader()
    res = ev.run_evaluation({"u1": (books, ratings)}, {"facile": lambda uid: _pool(), "difficile": lambda uid: _pool(15)}, draws=2)
    res["parametres"] = {"date": "2026-12-27", "commit": "abc1234", "embeddings": "m", "lecteurs": 1, "tirages": 2}
    assert "difficile" not in res["resultats"]
    assert res["pools"]["difficile"]["livre"] == [{"pool": 15, "distracteurs": 0, "ignore": True}]
    md = ev.markdown(res)
    assert "variante non mesurée — seulement 15 distracteurs" in md


def _m(hit, lo, hi, ndcg=0.2, nlo=0.1, nhi=0.3):
    return {"hit_rate@10": hit, "hit_rate@10_ic95": [lo, hi], "ndcg@10": ndcg, "ndcg@10_ic95": [nlo, nhi]}


def test_random_expectation_is_exact():
    r = ev.random_expectation(99)  # 100 livres : rang uniforme sur 1..100
    assert r["hit_rate@10"] == 0.1 and r["median_rank"] == 50.5
    assert ev.random_expectation(46)["hit_rate@10"] == round(10 / 47, 3)
    # Vérification par simulation : le hasard simulé converge vers la valeur exacte
    rng = np.random.default_rng(0)
    ranks = rng.integers(1, 48, size=(2000, 1)).astype(float)
    assert abs(ev.summarize(ranks)["hit_rate@10"] - ev.random_expectation(46)["hit_rate@10"]) < 0.03


def test_paired_diff_detects_consistent_gap_only():
    a = np.array([0.5, 0.6, 0.4, 0.7, 0.5, 0.6])
    assert ev.paired_diff(a, a - 0.1)["ic95"][0] > 0  # écart constant : démontré même avec 6 livres
    noisy = ev.paired_diff(a, a[::-1])
    assert noisy["ic95"][0] <= 0 <= noisy["ic95"][1]


def test_verdict_uses_exact_random_and_paired_tests():
    # Cas réels du 27/12 : distracteurs généraux, auteur caché (moteur 0,35 [0,17–0,59], hasard exact 0,10)
    text = ev.verdict({"moteur": _m(0.35, 0.17, 0.59)}, {"hit_rate@10": 0.1},
                      {"tfidf": {"diff": 0.13, "ic95": [0.05, 0.21]}, "profil_non_pondere": {"diff": -0.01, "ic95": [-0.03, 0.01]}})
    assert "**le moteur bat le hasard**" in text and "borne basse 0,17 > 0,10" in text
    assert "meilleur que TF-IDF" in text and "pas de différence démontrée avec le profil non pondéré" in text
    # Vrais candidats : borne basse 0,14 sous 10/47 ≈ 0,21
    text = ev.verdict({"moteur": _m(0.30, 0.14, 0.53)}, {"hit_rate@10": 0.213},
                      {"auteur_themes": {"diff": -0.05, "ic95": [-0.15, 0.04]}})
    assert "n'est pas démontré" in text and "bat le hasard" not in text
    assert "pas de différence démontrée avec « même auteur / mêmes thèmes »" in text
    text = ev.verdict({"moteur": _m(0.3, 0.1, 0.5)}, None, {"tfidf": {"diff": -0.1, "ic95": [-0.2, -0.02]}})
    assert "moins bon que TF-IDF" in text


def test_markdown_shows_exact_random_row():
    books, ratings = _reader()
    res = ev.run_evaluation({"u1": (books, ratings)}, {"facile": lambda uid: _pool(), "difficile": lambda uid: _pool()}, draws=2)
    res["parametres"] = {"date": "2026-12-27", "commit": "abc1234", "embeddings": "m", "lecteurs": 1, "tirages": 2}
    md = ev.markdown(res)
    assert "| Hasard (valeur exacte) | 0,32 |" in md  # 30 distracteurs : 10/31
    assert "test apparié" in md and "Distracteurs généraux" in md


def test_candidates_for_can_collect_more_pages():
    class PagedGB:
        def __init__(self):
            self.calls = []

        def search(self, q, max_results=20, start=0, newest=False):
            self.calls.append((q, start))
            return [] if start >= 80 else [Candidate(f"{q} {start}", "A", None, "x" * 200)]

    books = [{"id": "1", "title": "Le Prince", "author": "Machiavel", "isbn": None, "categories": ["Politique"], "summary": None, "status": "lu", "rating": 5}]
    gb = PagedGB()
    run.candidates_for(books, gb)
    assert all(start == 0 for _, start in gb.calls)  # production : une page
    gb = PagedGB()
    found = run.candidates_for(books, gb, pages=3)
    queries = {q for q, _ in gb.calls}
    assert all(sorted(st for q2, st in gb.calls if q2 == q) == [0, 40, 80] for q in queries)
    assert len(found) == 2 * len(queries)  # 2 pages non vides par requête, arrêt à la page vide


# ───────── Normalisation commune avec l'app (tests/normalisation.json) ─────────

import json as _json

from minibiblio_recos.text import normalize as _normalize, saga_key, same_author, same_book, title_key

_CASES = _json.loads((Path(__file__).parent / "normalisation.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("raw,out", _CASES["normalize"])
def test_normalisation_commune(raw, out):
    assert _normalize(raw) == out


@pytest.mark.parametrize("raw,out", _CASES["titleKey"])
def test_cle_de_titre_commune(raw, out):
    assert title_key(raw) == out


@pytest.mark.parametrize("raw,out", _CASES["sagaKey"])
def test_cle_de_saga_commune(raw, out):
    assert saga_key(raw) == out


@pytest.mark.parametrize("a,b,out", _CASES["sameAuthor"])
def test_meme_auteur_commun(a, b, out):
    assert same_author(a, b) is out and same_author(b, a) is out


@pytest.mark.parametrize("a,b,out", _CASES["sameBook"])
def test_meme_livre_commun(a, b, out):
    assert same_book(tuple(a), tuple(b)) == out


# ───────── R1 : un « Pas pour moi » repousse, et trois refus d'un auteur l'écartent ─────────

def test_refusals_push_the_profile_away_and_ban_an_author_refused_three_times():
    emb = FakeEmbedder()
    liked = [Liked("A", 2.5, v(1, 1, 0.5))]
    refused = [
        {"rec_key": "k1", "title": "Mission secrète", "author": "Jack Beaumont", "categories": ["Espionnage"]},
        {"rec_key": "k2", "title": "Opération espion", "author": "Beaumont, Jack", "categories": []},
        {"rec_key": "k3", "title": None, "author": "Jack Beaumont", "categories": None},  # ancien refus : la clé et l'auteur seulement
        {"rec_key": "k4", "title": None, "author": None, "categories": None},
    ]
    neg, banned = run.refusal_signals(refused, liked, emb)
    assert banned == {"beaumont"}
    assert [n.title for n in neg] == ["Mission secrète", "Opération espion"]
    # tous les refus ensemble pèsent au plus la moitié des goûts positifs
    assert sum(n.weight for n in neg) == pytest.approx(-1.25)
    before = profile(liked)
    after = profile(liked + neg)
    assert after[1] < before[1]  # moins d'espionnage
    assert run.refusal_signals([], liked, emb) == ([], set())


def test_refused_espionage_lowers_espionage_recos():
    base = _rank_scores([])
    after = _rank_scores([{"rec_key": "k", "title": "Espion infiltré", "author": "Q", "categories": ["Espionnage"]}])
    assert after["Le Bureau des légendes"] < base["Le Bureau des légendes"]
    # un auteur refusé trois fois n'est plus proposé
    banned = _rank_scores([{"rec_key": f"k{i}", "title": None, "author": "Giuliano da Empoli", "categories": None} for i in range(3)])
    assert "Le mage du Kremlin" not in banned


def _rank_scores(refused):
    emb, sb = FakeEmbedder(), FakeSB()
    books = [
        {"id": "1", "title": "Le Prince", "author": "Nicolas Machiavel", "isbn": None, "categories": [], "summary": "politique pouvoir", "status": "lu", "rating": 5},
        {"id": "2", "title": "Le chant des espions", "author": "W", "isbn": None, "categories": [], "summary": "espion politique", "status": "lu", "rating": 4},
    ]
    for b, vec in zip(books, emb.encode([b["summary"] for b in books])):
        b["embedding"] = vec
    run.recommend_user("u1", books, set(), FakeGB(), emb, sb, dry_run=False, refused=refused)
    return {r["title"]: r["score"] for r in sb.inserted}


def test_main_falls_back_to_keys_when_the_dismissal_details_are_missing(monkeypatch):
    calls = []

    class OldBaseSB(FakeSB):
        def select(self, table, columns, order="id", **filters):
            calls.append((table, columns))
            if table == "books":
                return []
            if table != "rec_dismissed":
                return []
            if "title" in columns:
                raise requests.HTTPError("400")
            return [{"user_id": "u1", "rec_key": "k"}]

    monkeypatch.setattr(run, "Supabase", OldBaseSB)
    monkeypatch.setattr(run, "GoogleBooks", lambda: FakeGB())
    monkeypatch.setattr(run, "Embedder", FakeEmbedder)
    monkeypatch.setattr(sys, "argv", ["run", "--dry-run"])
    run.main()
    assert ("rec_dismissed", "user_id,rec_key") in calls


# ───────── R2 : plusieurs sources, amis, bandit de Thompson ─────────

from datetime import date as _date

from minibiblio_recos import sources as src


def _book(uid, title, author, rating=None, status="lu", summary="politique pouvoir", emb=None):
    b = {"id": f"{uid}-{title}", "user_id": uid, "title": title, "author": author, "isbn": None, "categories": [], "summary": summary,
         "cover_url": None, "status": status, "rating": rating}
    b["embedding"] = (emb or FakeEmbedder()).encode([summary])[0]
    return b


def test_visibility_follows_the_app_rules():
    by_user = {u: [_book(u, f"Livre de {u}", "A")] for u in ["me", "ami", "public", "prive", "bloque"]}
    profiles = {
        "ami": {"display_name": "Camille", "is_public": False},
        "public": {"display_name": "Pub", "is_public": True},
        "prive": {"display_name": "Privé", "is_public": False},
        "bloque": {"display_name": "Bloqué", "is_public": True},
    }
    friendships = [{"requester": "me", "addressee": "ami"}, {"requester": "bloque", "addressee": "me"}]
    blocks = [{"blocker": "me", "blocked": "bloque"}]
    visible, names = run.visibility("me", by_user, profiles, friendships, blocks)
    assert sorted(b["user_id"] for b in visible) == ["ami", "public"]  # jamais une bibliothèque privée ni bloquée
    assert names == {"ami": "Camille"}


def test_friend_books_carry_the_friend_name_and_neighbours_do_not():
    visible = [
        _book("ami", "Coup de cœur", "X", rating=5),
        _book("ami", "Bien", "Y", rating=4.5),
        _book("ami", "Déçu", "Z", rating=2),
        _book("ami", "Abandonné", "W", status="abandonne"),
        _book("public", "D'un inconnu", "V", rating=5),
    ]
    cands = src.library_candidates(visible, {"ami": "Camille"})
    by_title = {c.title: c for c in cands}
    assert by_title["Coup de cœur"].source == "amis" and by_title["Coup de cœur"].reason == "Aimé par Camille (5★)"
    assert by_title["Bien"].reason == "Aimé par Camille (4,5★)"
    assert "Déçu" not in by_title and "Abandonné" not in by_title
    assert by_title["D'un inconnu"].source == "voisins" and by_title["D'un inconnu"].reason is None  # pas de nom hors amis


def test_recent_and_rotating_author_pages():
    day = _date(2026, 12, 28)
    assert src.recent("2026-05-02", day) and src.recent("2026", day) and not src.recent("2024-12-01", day)
    assert not src.recent(None, day) and not src.recent("vers 1990", day)

    class PagedGB:
        def __init__(self):
            self.starts = []

        def search(self, q, max_results=20, start=0, newest=False):
            self.starts.append(start)
            return [Candidate(f"Livre {start}", "A", None, "x" * 200)]

    starts = set()
    for d in range(3):
        gb = PagedGB()
        src.author_candidates([("A", "Aimé")], gb, day + __import__("datetime").timedelta(days=d))
        starts.add(gb.starts[0])
    assert starts == {0, 20, 40}  # une page différente chaque nuit, sur trois nuits


def test_thompson_respects_caps_and_follows_reactions():
    n = 60
    authors = [f"a{i % 30}" for i in range(n)]
    pools = {"auteur": list(range(0, 30)), "amis": list(range(30, 45)), "decouverte": list(range(45, 60))}
    order = list(range(n))
    uniform = src.source_stats([])
    pick = src.thompson_select(order, pools, uniform, 20, np.random.default_rng(1), authors)
    assert len(pick) == 20 and len({i for i, _ in pick}) == 20
    assert max(__import__("collections").Counter(authors[i] for i, _ in pick).values()) <= src.MAX_PER_AUTHOR
    assert sum(1 for _, s in pick if s == "decouverte") <= src.MAX_DISCOVERY
    assert src.thompson_select(order, pools, uniform, 20, np.random.default_rng(1), authors) == pick  # reproductible

    # une source souvent ajoutée prend plus de places qu'une source souvent refusée
    events = [{"source": "amis", "event": "wishlist"}] * 8 + [{"source": "auteur", "event": "ecartee"}] * 8
    stats = src.source_stats(events)
    assert stats["amis"] == (8, 0) and stats["auteur"] == (0, 8)
    share = lambda st: np.mean([sum(1 for _, s in src.thompson_select(order, pools, st, 10, np.random.default_rng(r), authors) if s == "amis") for r in range(40)])
    assert share(stats) > share(uniform) + 1


def test_engine_no_longer_starves_when_keyword_and_subject_queries_find_nothing():
    class AuthorsOnlyGB:
        calls = 0

        def search(self, q, max_results=20, start=0, newest=False):
            if not q.startswith("inauthor:"):
                return []
            titles = ["Discours", "La Mandragore", "Histoires florentines", "L'Art de la guerre", "Le Mage du Kremlin", "Les Ingénieurs", "L'Heure", "Le Florentin"]
            return [Candidate(t, "Nicolas Machiavel" if i % 2 else "Giuliano da Empoli", None, "politique pouvoir " * 20, published="2026-06-01") for i, t in enumerate(titles)]

    emb, sb = FakeEmbedder(), FakeSB()
    books = [_book("u1", "Le Prince", "Nicolas Machiavel", 5, emb=emb), _book("u1", "Les ingénieurs du chaos", "Giuliano da Empoli", 4, emb=emb)]
    # trois thèmes, donc trois requêtes `subject:` : avant R2, le repli par auteurs n'était pas tenté
    books[0]["categories"] = ["Politique et gouvernement", "Pouvoir (sciences sociales)"]
    books[1]["categories"] = ["Populisme"]
    assert len(run.candidates_for(books, AuthorsOnlyGB())) == 0  # l'ancienne source seule : rien
    n = run.recommend_user("u1", books, set(), AuthorsOnlyGB(), emb, sb, dry_run=False, day=_date(2026, 12, 28))
    assert n >= 4
    assert {r["source"] for r in sb.inserted} <= {"auteur", "nouveaute", "similarite", "decouverte"}


def test_friend_recommendations_end_to_end():
    emb, sb = FakeEmbedder(), FakeSB()
    books = [_book("u1", "Le Prince", "Nicolas Machiavel", 5, emb=emb)]
    visible = [_book("ami", "Le pouvoir et la politique", "Q", rating=5, emb=emb)]
    run.recommend_user("u1", books, set(), FakeGB(), emb, sb, dry_run=False, visible=visible, friends={"ami": "Camille"},
                       day=_date(2026, 12, 28))
    rows = {r["title"]: r for r in sb.inserted}
    assert rows["Le pouvoir et la politique"]["reason"] == "Aimé par Camille (5★)"
    assert rows["Le pouvoir et la politique"]["source"] == "amis"


def test_insert_without_the_new_columns_when_the_base_is_not_migrated():
    class OldTableSB(FakeSB):
        def insert(self, table, rows):
            if any("source" in r for r in rows):
                raise requests.HTTPError("400")
            super().insert(table, rows)

    emb, sb = FakeEmbedder(), OldTableSB()
    n = run.recommend_user("u1", _books(emb), set(), FakeGB(), emb, sb, dry_run=False)
    assert n > 0 and all("source" not in r and "rank" not in r for r in sb.inserted)


# ───────── R3 : apprendre des réactions, calibrer les thèmes ─────────

from minibiblio_recos import learn
from minibiblio_recos.engine import rank as _rank, theme_distribution


def _x(prox, source="similarite", rank=0, same_author=False, shared=0.0, recent=False):
    return learn.features(prox, source, same_author, shared, recent, rank)


def test_without_reactions_the_learned_relevance_is_exactly_the_old_proximity():
    X = np.stack([_x(0.1, "amis", 3), _x(0.7, "auteur", 0, True, 1.0, True), _x(-0.2)])
    assert np.allclose(learn.adjusted_relevance(learn.PRIOR, X), [0.1, 0.7, -0.2])
    pooled, per_user = learn.fit_models({})
    assert np.allclose(pooled, learn.PRIOR) and per_user == {}
    assert np.allclose(learn.fit(np.zeros((0, learn.N)), np.zeros(0), np.zeros(0), learn.PRIOR, 5.0), learn.PRIOR)


def _history(uid, n, liked_source, refused_source, start=0):
    shown, events = [], []
    for i in range(n):
        for src, ev in ((liked_source, "wishlist"), (refused_source, "ecartee")):
            key = f"{uid}-{src}-{i + start}"
            shown.append({"user_id": uid, "rec_key": key, "day": "2026-12-01", "features": list(_x(0.4, src, i % 5)), "features_version": learn.FEATURES_VERSION})
            events.append({"user_id": uid, "rec_key": key, "event": "affichee", "day": "2026-12-01"})
            events.append({"user_id": uid, "rec_key": key, "event": ev, "day": "2026-12-01"})
    return shown, events


def test_a_reader_who_adds_friends_books_and_refuses_author_books_gets_a_model_that_follows():
    shown, events = _history("u1", 6, "amis", "auteur")
    samples = learn.samples_by_user(shown, events)
    assert samples["u1"].explicit == 12
    pooled, per_user = learn.fit_models(samples)
    assert np.allclose(pooled, learn.PRIOR)  # 12 réactions en tout : pas assez pour le modèle commun (20)
    w = per_user["u1"]
    a, b = learn.adjusted_relevance(w, np.stack([_x(0.4, "amis"), _x(0.4, "auteur")]))
    assert a > 0.4 > b  # à proximité égale, le livre d'ami passe devant, celui de l'auteur derrière
    # régularisation : quelques réactions déplacent le modèle sans le renverser — la proximité compte toujours
    assert w[learn.PROXIMITY] > 4


def test_the_pooled_model_needs_enough_reactions_and_readers_without_their_own_get_it():
    s1, e1 = _history("u1", 6, "amis", "auteur")
    s2, e2 = _history("u2", 6, "amis", "auteur")
    s3, e3 = _history("u3", 1, "amis", "auteur")
    pooled, per_user = learn.fit_models(learn.samples_by_user(s1 + s2 + s3, e1 + e2 + e3))
    assert not np.allclose(pooled, learn.PRIOR)  # 26 réactions franches
    assert set(per_user) == {"u1", "u2"}  # u3 (2 réactions) prend le modèle commun


def test_labels_and_features_of_the_right_night():
    assert learn.label([{"event": "ecartee"}, {"event": "wishlist"}]) == learn.WISHLIST
    assert learn.label([{"event": "affichee", "day": "2026-12-01"}]) is None  # vu une seule fois : pas encore un signal
    assert learn.label([{"event": "affichee", "day": "2026-12-01"}, {"event": "affichee", "day": "2026-12-02"}]) == learn.IGNORED
    assert learn.label([{"event": "ouverte"}, {"event": "affichee", "day": "x"}]) == learn.OPENED

    shown = [
        {"user_id": "u", "rec_key": "k", "day": "2026-12-01", "features": list(_x(0.1)), "features_version": learn.FEATURES_VERSION},
        {"user_id": "u", "rec_key": "k", "day": "2026-12-05", "features": list(_x(0.3)), "features_version": learn.FEATURES_VERSION},
        {"user_id": "u", "rec_key": "k", "day": "2026-12-09", "features": list(_x(0.9)), "features_version": learn.FEATURES_VERSION},
        {"user_id": "u", "rec_key": "old", "day": "2026-12-01", "features": [1.0, 0.5], "features_version": "f0"},
    ]
    events = [{"user_id": "u", "rec_key": "k", "event": "wishlist", "day": "2026-12-06"},
              {"user_id": "u", "rec_key": "old", "event": "wishlist", "day": "2026-12-06"},
              {"user_id": "u", "rec_key": "jamais-montre-la-nuit", "event": "ecartee", "day": "2026-12-06"}]
    sm = learn.samples_by_user(shown, events)["u"]
    assert len(sm.y) == 1 and sm.X[0][learn.PROXIMITY] == pytest.approx(0.3)  # la nuit d'avant l'ajout, pas celle d'après


def test_position_bias_is_learned_but_not_used_to_rank():
    X = np.stack([_x(0.4, rank=0), _x(0.4, rank=10)])
    w = learn.PRIOR.copy()
    w[learn.RANK] = -3.0  # « montré loin = moins ajouté »
    a, b = learn.adjusted_relevance(w, X)
    assert a == pytest.approx(b)


def test_calibration_brings_back_a_liked_theme_that_pure_relevance_drowns():
    # Le lecteur aime autant la politique que la cuisine ; les candidats les plus proches sont tous politiques.
    target = theme_distribution([(2.0, ["politique"]), (2.0, ["cuisine"])])
    assert target == {"politique": 0.5, "cuisine": 0.5}
    rng = np.random.default_rng(0)
    vecs = np.array([learn_unit(v) for v in rng.normal(size=(12, 8))])
    prof = learn_unit(np.ones(8))
    relevance = np.array([0.9, 0.88, 0.86, 0.84, 0.82, 0.8, 0.5, 0.48, 0.46, 0.44, 0.42, 0.4])
    themes = [["politique"]] * 6 + [["cuisine"]] * 6
    liked = [Liked("A", 1.0, prof)]
    plain = [i for i, _, _ in _rank(prof, vecs, liked, k=4, lambda_=1.0, relevance=relevance)]
    calibrated = [i for i, _, _ in _rank(prof, vecs, liked, k=4, lambda_=1.0, relevance=relevance, themes=themes, target=target, calibration=0.5)]
    assert all(themes[i] == ["politique"] for i in plain)
    assert sum(themes[i] == ["cuisine"] for i in calibrated) == 1  # compromis : la pertinence garde du poids
    strong = [i for i, _, _ in _rank(prof, vecs, liked, k=4, lambda_=1.0, relevance=relevance, themes=themes, target=target, calibration=5.0)]
    assert sum(themes[i] == ["cuisine"] for i in strong) == 2  # calibration forte : exactement la moitié
    # sans thèmes chez le lecteur : aucune calibration, même ordre
    assert [i for i, _, _ in _rank(prof, vecs, liked, k=4, lambda_=1.0, relevance=relevance, themes=themes, target={}, calibration=0.5)] == plain


def learn_unit(v):
    return v / np.linalg.norm(v)


def test_engine_stores_what_it_showed_and_a_learned_model_changes_the_order():
    emb, sb = FakeEmbedder(), FakeSB()
    run.recommend_user("u1", _books(emb), set(), FakeGB(), emb, sb, dry_run=False, day=_date(2026, 12, 28))
    shown = sb.tables["rec_shown"]
    recos = sb.inserted
    assert [s["rec_key"] for s in shown] == [r["rec_key"] for r in recos]
    assert all(len(s["features"]) == learn.N and s["features_version"] == learn.FEATURES_VERSION and s["day"] == "2026-12-28" for s in shown)
    assert [s["features"][learn.RANK] for s in shown] == [pytest.approx(min(i, 40) / 20) for i in range(len(shown))]

    # Un modèle qui pénalise fortement la proximité inverse le classement : la pertinence apprise est bien utilisée.
    w = learn.PRIOR.copy()
    w[learn.PROXIMITY] = -8.0
    sb2 = FakeSB()
    run.recommend_user("u1", _books(emb), set(), FakeGB(), emb, sb2, dry_run=False, day=_date(2026, 12, 28), model=w)
    assert [r["title"] for r in sb2.inserted] != [r["title"] for r in recos]


def test_load_social_trains_from_the_base_and_logs_numbers_only(caplog):
    s1, e1 = _history("u1", 3, "amis", "auteur")

    class TablesSB(FakeSB):
        def select(self, table, columns, order="id", **filters):
            return {"rec_events": e1, "rec_shown": s1}.get(table, [])

    with caplog.at_level("INFO", logger="recos"):
        social = run.load_social(TablesSB(), {"u1": [], "u2": []})
    assert not np.allclose(social["u1"]["model"], learn.PRIOR)  # 6 réactions franches : modèle à lui
    assert np.allclose(social["u2"]["model"], learn.PRIOR)
    assert "u1-" not in caplog.text and "amis" not in caplog.text  # ni clé de livre ni source dans les journaux publics


# ───────── R3 : évaluation hors ligne étendue ─────────

def test_refusals_vs_adds_counts_pairs_without_leak_and_rewards_listening_to_refusals():
    books, _ = _reader()
    # Le lecteur a mis en wishlist deux livres politiques, mais a écarté des livres « politique + guerre ».
    added = [(1, _it("Discours", "Machiavel", (1, 0.1, 0)))]
    refused = [_it(f"Guerre {i}", f"G{i}", (0.95, 0, 0.3 + 0.01 * i)) for i in range(4)]
    r = ev.refusals_vs_adds(books, added, refused)
    assert r["paires"] == 4 and r["ajouts"] == 1 and r["refus"] == 4
    assert 0 <= r["auc_sans_refus"] <= r["auc_moteur"] <= 1
    assert set(r["apparie"]) == {"diff", "ic95"}
    assert ev.refusals_vs_adds(books, [], refused) == {}


def test_mmr_effect_reports_calibration_and_theme_gap():
    books, ratings = _reader()
    pool = _pool() + [_it(f"Politique {i}", f"P{i}", (1, 0, 0.05 * i), cats=["Politique"]) for i in range(10)]
    eff = ev.mmr_effect(books, ratings, pool, draws=2, n_distractors=20)
    assert set(eff) == {"lambda=0.75", "lambda=1", "calibre"}
    for m in eff.values():
        assert {"hit_rate@10", "diversite_top10", "auteurs_top10", "ecart_themes_top10"} <= set(m)
    # le lecteur n'aime que la politique : un top 10 tout politique a un écart nul ou presque, un top 10 de sport un écart fort
    target = {"politique": 1.0}
    assert ev.theme_gap([_it("a", "x", (1, 0, 0), cats=["Politique"])], target) < 0.05
    assert ev.theme_gap([_it("a", "x", (0, 1, 0), cats=["Sport"])], target) > 3


def test_simulated_learning_is_paired_and_reproducible():
    books, _ = _reader()
    books = books + [_it(f"Essai {i}", f"E{i}", (0.8, 0.2 * (i % 2), 0.1 * i), 1.5, ["Politique"]) for i in range(4)]
    pool = _pool(30) + [_it(f"Pol {i}", f"Q{i}", (1, 0.05 * (i % 4), 0.02 * i), cats=["Politique"]) for i in range(20)]
    sim = ev.simulate_learning(books, pool, nights=5, per_night=3, splits=4)
    assert sim["tirages"] == 4 and set(sim["ajouts_nuits_4_7"]) == {"apprend", "fixe"}
    assert set(sim["renouvellement_top20"]) == {"apprend", "fixe"}
    assert ev.simulate_learning(books, pool, nights=5, per_night=3, splits=4) == sim
    assert ev.simulate_learning(books[:2], pool) == {}  # pas assez de livres aimés pour cacher la moitié


def test_report_includes_the_r3_measures_and_still_reads_old_results():
    books, ratings = _reader()
    books = books + [_it(f"Essai {i}", f"E{i}", (0.8, 0.2 * (i % 2), 0.1 * i), 1.5, ["Politique"]) for i in range(4)]
    ratings = ratings + [4, 4, 4, 4]
    added = [(1, _it("Discours", "Machiavel", (1, 0.1, 0)))]
    refused = [_it("Guerre", "G", (0.9, 0, 0.4))]
    res = ev.run_evaluation({"u1": (books, ratings)}, {"facile": lambda uid: _pool(), "difficile": lambda uid: _pool()},
                            draws=2, reactions={"u1": (added, refused)})
    res["parametres"] = {"date": "2026-12-28", "commit": "abc1234", "lecteurs": 1, "embeddings": "m", "tirages": 2}
    md = ev.markdown(res)
    assert "Refus contre ajouts" in md and "Apprentissage simulé" in md and "Calibration des thèmes" in md
    old = {k: v for k, v in res.items() if k not in ("refus_contre_ajouts", "apprentissage_simule")}
    old["mmr"] = {u: {k: {kk: vv for kk, vv in m.items() if kk in ("hit_rate@10", "diversite_top10")} for k, m in e.items() if k != "calibre"}
                  for u, e in res["mmr"].items()}
    md_old = ev.markdown(old)  # ancien eval-results.json (artefact de la CI) : pas d'erreur, pas de section R3
    assert "Apprentissage simulé" not in md_old and "Calibration" not in md_old


# ───────── Relectures (migration 0016) ─────────


def test_relecture_signal_fort_et_note_la_plus_recente():
    from minibiblio_recos.engine import book_weight

    assert book_weight("lu", 4, reads=2) == pytest.approx(1.5 * 1.5)  # relu et aimé : plus fort qu'un 4★ lu une fois
    assert book_weight("lu", 4, reads=2) > book_weight("lu", 4)
    assert book_weight("lu", None, reads=3) == 1.5  # relu sans note : comme un 4★
    assert book_weight("lu", 2, reads=2) == book_weight("lu", 2) < 0  # relu puis noté 2★ : la note récente décide
    assert book_weight("lu", 4) == 1.5  # une seule lecture : inchangé


def test_count_reads_journal_et_base_pas_encore_migree(caplog):
    class SB:
        def __init__(self, rows=None, fail=False):
            self.rows, self.fail = rows or [], fail

        def select(self, table, columns, order="id", **filters):
            assert table == "readings"
            if self.fail:
                raise requests.HTTPError("404")
            return self.rows

    books = [{"id": "a", "title": "Secret"}, {"id": "b", "title": "Autre"}, {"id": "c", "title": "Pas lu"}]
    with caplog.at_level("INFO"):
        run.count_reads(SB([{"id": 1, "book_id": "a"}, {"id": 2, "book_id": "a"}, {"id": 3, "book_id": "b"}]), books)
    assert [b["reads"] for b in books] == [2, 1, 1]
    assert "Secret" not in caplog.text  # des nombres seulement dans les journaux publics
    fresh = [{"id": "a"}]
    run.count_reads(SB(fail=True), fresh)
    assert "reads" not in fresh[0]  # sans journal : une lecture par livre (valeur par défaut)
