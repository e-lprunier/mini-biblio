"""Évaluation hors ligne du moteur : le profil de goût replace-t-il un livre aimé parmi des livres « distracteurs » ?

Protocole (pour chaque livre noté ≥ 4★ d'un lecteur) :
  1. on le cache et on recalcule le profil avec le reste de la bibliothèque ;
  2. on le mélange à N distracteurs tirés au hasard, R fois (R tirages : le résultat ne dépend pas d'un tirage chanceux) ;
  3. on note à quel rang chaque méthode le replace (ex-aequo : rang moyen, pas de rang optimiste).

Deux variantes de « cacher » :
  - livre  : on retire le livre seul (ses autres tomes et les autres livres de l'auteur restent dans le profil) ;
  - auteur : on retire TOUS les livres de son auteur — on mesure alors la découverte d'un auteur nouveau, sans fuite.

Deux jeux de distracteurs :
  - facile    : distracteurs généraux, issus de requêtes de genres variés (cuisine, sport, BD… mais aussi
                philosophie, géopolitique : le pool n'est pas fait que de genres éloignés), figés dans un cache versionné ;
  - difficile : les candidats que le moteur trouve vraiment pour ce lecteur (mêmes requêtes Google Books qu'en
                production) : il faut départager des livres du même thème, comme en vrai.
Dans les deux cas, on exclut tout livre que le lecteur possède (ISBN, titre, auteur) : sinon ce ne sont pas des distracteurs.

Méthodes comparées : le moteur, ses variantes (sans poids négatifs, profil non pondéré), TF-IDF sur les textes,
une heuristique « même auteur / mêmes thèmes », et le hasard. Plus l'effet du MMR sur le Hit@10 et la diversité.

Métriques : Hit Rate@10, nDCG@10, MRR, rang médian, avec intervalles de confiance à 95 % (Wilson pour le Hit Rate,
bootstrap sur les livres cachés pour le reste).
Comparaisons :
  - au hasard : sa performance n'a pas à être estimée, elle est connue exactement (Hit Rate@10 = 10/(n+1) avec n
    distracteurs). Le moteur « bat le hasard » si la borne basse de son IC dépasse cette valeur. Comparer deux IC qui se
    recouvrent n'est pas un test (c'est beaucoup trop sévère) ;
  - aux autres méthodes : test apparié, sur les mêmes livres cachés et les mêmes tirages — IC 95 % bootstrap de la
    différence de nDCG@10 par livre caché ; l'écart est démontré si l'intervalle exclut 0.
Lot R3, trois mesures de plus :
  - refus contre ajouts : le moteur classe-t-il un livre mis en wishlist au-dessus d'un livre écarté (« Pas pour moi ») ?
    AUC sur toutes les paires (ajout, refus), chaque paire calculée sans ce livre ajouté dans le profil et sans ce refus
    dans les signaux (pas de fuite) ; comparée au moteur qui ignore les refus, par test apparié sur les mêmes paires ;
  - diversité et calibration du top : MMR, tri pur et MMR + calibration des thèmes (diversité, auteurs distincts,
    écart entre les thèmes du top et ceux du lecteur) ;
  - apprentissage simulé : un lecteur fictif dont les goûts sont la moitié cachée de la bibliothèque réagit chaque nuit
    à 5 livres ; le moteur qui apprend de ses réactions est comparé au moteur fixe, sur les mêmes tirages (apparié).
Attention : les livres cachés d'un même lecteur ne sont pas
indépendants ; avec un seul lecteur, l'intervalle mesure la variabilité entre ses livres, pas entre lecteurs.

Usage : python -m minibiblio_recos.evaluate [--readme ../README.md]   (lecture seule sur la base)
        python -m minibiblio_recos.evaluate --from-json eval-results.json --readme ../README.md   (artefact de la CI)
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import random
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer

from .engine import Liked, book_weight, profile, rank, theme_distribution, unit
from .text import core_title, isbn13, last_name, normalize

log = logging.getLogger("eval")

N_DISTRACTORS = 99   # au plus 99 distracteurs par tirage (1 livre caché + 99)
DRAWS = 20           # tirages de distracteurs par livre caché
MIN_POOL = 20        # en dessous, la variante n'est pas mesurée (et le rapport le dit)
MIN_RATING = 4
K = 10
# Requêtes « par sujet » (subject:) et libres : certaines requêtes libres très générales (« roman », « cuisine »)
# ne renvoyaient aucun livre en français avec résumé ; on en prend davantage, sur plusieurs pages.
EASY_QUERIES = ["roman", "essai politique", "histoire de france", "philosophie", "biographie", "économie", "thriller",
                "science", "cuisine", "voyage", "roman policier", "bande dessinée", "développement personnel", "poésie",
                "art", "sport", "jeunesse", "fantasy", "psychologie", "géopolitique",
                'subject:"Cooking"', 'subject:"Travel"', 'subject:"Sports & Recreation"', 'subject:"Art"', 'subject:"Science"',
                'subject:"Fiction"', 'subject:"Juvenile Fiction"', 'subject:"Health & Fitness"', 'subject:"Nature"',
                'subject:"Religion"', 'subject:"Music"', 'subject:"Gardening"', 'subject:"Comics & Graphic Novels"',
                'subject:"Business & Economics"', 'subject:"Self-Help"', 'subject:"Science Fiction"', 'subject:"Romance"']
EASY_PAGES = 3      # 3 pages de 40 résultats par requête
EASY_TARGET = 150   # taille minimale visée pour que les tirages diffèrent vraiment
EASY_POOL_VERSION = "v2"  # changer EASY_QUERIES / EASY_PAGES impose de changer la version (et la clé de cache de la CI)
HARD_COLLECTION = {"n_favorites": 20, "n_themes": 8, "pages": 3}  # plus large qu'en production (8 favoris, 4 thèmes, 1 page)


@dataclass
class Item:
    """Un livre, du lecteur ou distracteur, avec tout ce dont les méthodes ont besoin."""
    title: str
    author: str
    vec: np.ndarray
    text: str = ""
    categories: list[str] = field(default_factory=list)
    isbn: str | None = None
    weight: float = 0.0  # poids dans le profil (livres du lecteur seulement)


# ───────── Statistiques ─────────

def mid_rank(scores: np.ndarray) -> float:
    """Rang de scores[0] parmi tous ; les ex-aequo partagent le rang moyen (sinon le rang est optimiste)."""
    s0 = scores[0]
    return 1 + float((scores[1:] > s0).sum()) + float((scores[1:] == s0).sum()) / 2


def wilson(k: float, n: int, z: float = 1.96) -> tuple[float, float]:
    """Intervalle de confiance de Wilson pour une proportion (fiable même pour n petit)."""
    if n == 0:
        return (0.0, 1.0)
    p = k / n
    den = 1 + z * z / n
    center = (p + z * z / (2 * n)) / den
    half = z * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return (max(0.0, center - half), min(1.0, center + half))


def bootstrap(values: np.ndarray, b: int = 2000, seed: int = 0) -> tuple[float, float]:
    """IC 95 % de la moyenne, par rééchantillonnage des livres cachés."""
    if len(values) == 0:
        return (0.0, 0.0)
    rng = np.random.default_rng(seed)
    means = rng.choice(values, size=(b, len(values)), replace=True).mean(axis=1)
    return (float(np.percentile(means, 2.5)), float(np.percentile(means, 97.5)))


def summarize(ranks: np.ndarray) -> dict:
    """ranks : (livres cachés × tirages). Métriques moyennées sur les tirages, puis sur les livres."""
    hit = (ranks <= K).mean(axis=1)
    ndcg = np.where(ranks <= K, 1 / np.log2(ranks + 1), 0.0).mean(axis=1)
    rr = (1 / ranks).mean(axis=1)
    med = np.median(ranks, axis=1)
    n = len(hit)
    return {
        "n": n,
        "hit_rate@10": round(float(hit.mean()), 3),
        "hit_rate@10_ic95": [round(x, 3) for x in wilson(float(hit.sum()), n)],
        "ndcg@10": round(float(ndcg.mean()), 3),
        "ndcg@10_ic95": [round(x, 3) for x in bootstrap(ndcg)],
        "mrr": round(float(rr.mean()), 3),
        "mrr_ic95": [round(x, 3) for x in bootstrap(rr)],
        "median_rank": float(np.median(med)),
    }


def per_book(ranks: np.ndarray) -> dict[str, np.ndarray]:
    """Métriques par livre caché (moyennées sur les tirages) : base des tests appariés."""
    return {"hit": (ranks <= K).mean(axis=1), "ndcg": np.where(ranks <= K, 1 / np.log2(ranks + 1), 0.0).mean(axis=1)}


def random_expectation(n_distractors: int) -> dict:
    """Performance exacte du hasard avec 1 livre caché + n distracteurs : le rang est uniforme sur 1..N (N = n + 1).
    Pas besoin de la simuler ni de lui donner un intervalle de confiance."""
    n_items = n_distractors + 1
    top = min(K, n_items)
    return {
        "hit_rate@10": round(top / n_items, 3),
        "ndcg@10": round(sum(1 / np.log2(r + 1) for r in range(1, top + 1)) / n_items, 3),
        "mrr": round(sum(1 / r for r in range(1, n_items + 1)) / n_items, 3),
        "median_rank": (n_items + 1) / 2,
    }


def paired_diff(a: np.ndarray, b: np.ndarray, seed: int = 0) -> dict:
    """Différence moyenne a − b sur les mêmes livres cachés, avec IC 95 % bootstrap (test apparié)."""
    d = np.asarray(a) - np.asarray(b)
    lo, hi = bootstrap(d, seed=seed)
    return {"diff": round(float(d.mean()), 3), "ic95": [round(lo, 3), round(hi, 3)]}


# ───────── Méthodes de classement : (profil, candidats) → scores ─────────

Scorer = Callable[[list[Item], list[Item], random.Random], np.ndarray]


def _embedding_scorer(weight: Callable[[float], float]) -> Scorer:
    def score(prof_items: list[Item], cands: list[Item], rng: random.Random) -> np.ndarray:
        liked = [Liked(i.title, weight(i.weight), i.vec) for i in prof_items if weight(i.weight) != 0]
        p = profile(liked)
        if p is None:
            return np.zeros(len(cands))
        return np.stack([c.vec for c in cands]) @ p
    return score


def tfidf_scorer(prof_items: list[Item], cands: list[Item], rng: random.Random) -> np.ndarray:
    """Référence classique : TF-IDF des textes (titre, auteur, thèmes, résumé), même pondération que le moteur."""
    docs = [normalize(i.text) for i in prof_items + cands]
    try:
        m = TfidfVectorizer(sublinear_tf=True, min_df=1).fit_transform(docs)
    except ValueError:  # vocabulaire vide
        return np.zeros(len(cands))
    w = np.array([i.weight for i in prof_items])
    p = np.asarray(m[: len(prof_items)].T @ w).ravel()
    p = unit(p)
    c = m[len(prof_items):]
    return np.asarray(c @ p).ravel()


def author_theme_scorer(prof_items: list[Item], cands: list[Item], rng: random.Random) -> np.ndarray:
    """Heuristique « librairie » : même auteur qu'un livre aimé, ou thèmes en commun (Jaccard), pondéré par la note."""
    liked = [(last_name(i.author), {normalize(c) for c in i.categories}, i.weight) for i in prof_items if i.weight > 0]
    out = []
    for c in cands:
        a, cats = last_name(c.author), {normalize(x) for x in c.categories}
        s = 0.0
        for la, lc, w in liked:
            s += w * ((1.0 if a and a == la else 0.0) + (len(cats & lc) / len(cats | lc) if cats and lc else 0.0))
        out.append(s)
    return np.array(out)


def random_scorer(prof_items: list[Item], cands: list[Item], rng: random.Random) -> np.ndarray:
    return np.array([rng.random() for _ in cands])


SCORERS: dict[str, Scorer] = {
    "moteur": _embedding_scorer(lambda w: w),
    "sans_poids_negatifs": _embedding_scorer(lambda w: max(w, 0.0)),
    "profil_non_pondere": _embedding_scorer(lambda w: 1.0 if w > 0 else 0.0),
    "tfidf": tfidf_scorer,
    "auteur_themes": author_theme_scorer,
    "hasard": random_scorer,
}


# ───────── Protocole ─────────

def owned_by(reader: list[Item]) -> Callable[[Item], bool]:
    """Vrai si le distracteur est (une édition d')un livre du lecteur, ou d'un de ses auteurs."""
    isbns = {isbn13(b.isbn) for b in reader if b.isbn} - {None}
    titles = {core_title(b.title) for b in reader}
    authors = {last_name(b.author) for b in reader} - {""}
    return lambda d: (isbn13(d.isbn) in isbns) or core_title(d.title) in titles or last_name(d.author) in authors


def held_out_cases(reader: list[Item], ratings: list[float | None], protocol: str):
    """(livre caché, livres restant dans le profil) pour chaque livre noté ≥ 4★."""
    for i, (held, r) in enumerate(zip(reader, ratings)):
        if (r or 0) < MIN_RATING:
            continue
        if protocol == "livre":
            rest = [b for j, b in enumerate(reader) if j != i]
        else:  # auteur : on retire tous les livres de cet auteur
            a = last_name(held.author)
            rest = [b for b in reader if not a or last_name(b.author) != a]
        if any(b.weight > 0 for b in rest):
            yield held, rest


def sample_size(pool_size: int, n_distractors: int = N_DISTRACTORS) -> int:
    """Distracteurs par tirage : au plus 99, et au plus 3/4 du pool pour que les tirages diffèrent les uns des autres
    (avec n = taille du pool, les 20 tirages seraient identiques)."""
    return min(n_distractors, max(MIN_POOL, 3 * pool_size // 4), pool_size)


def evaluate_reader(reader: list[Item], ratings: list[float | None], pool: list[Item], protocol: str,
                    scorers: dict[str, Scorer] = SCORERS, draws: int = DRAWS, n_distractors: int = N_DISTRACTORS,
                    seed: int = 0) -> tuple[dict[str, list[list[float]]], dict]:
    """Rangs (livre caché × tirage) de chaque méthode, et ce qui a vraiment été utilisé (taille du pool, n par tirage).
    Les mêmes tirages servent à toutes les méthodes."""
    owned = owned_by(reader)
    pool = [d for d in pool if not owned(d)]
    out: dict[str, list[list[float]]] = {name: [] for name in scorers}
    if len(pool) < MIN_POOL:
        log.warning("  pool trop petit (%d distracteurs, minimum %d) : variante ignorée", len(pool), MIN_POOL)
        return out, {"pool": len(pool), "distracteurs": 0, "ignore": True}
    n = sample_size(len(pool), n_distractors)
    for h, (held, rest) in enumerate(held_out_cases(reader, ratings, protocol)):
        rng = random.Random(f"{seed}-{protocol}-{h}")
        samples = [rng.sample(range(len(pool)), n) for _ in range(draws)]
        for name, scorer in scorers.items():
            ranks = []
            for d, idx in enumerate(samples):
                cands = [held] + [pool[i] for i in idx]
                ranks.append(mid_rank(scorer(rest, cands, random.Random(f"{seed}-{h}-{d}"))))
            out[name].append(ranks)
    return out, {"pool": len(pool), "distracteurs": n, "ignore": False}


def _themes(categories: list[str]) -> list[str]:
    from .run import VAGUE
    return sorted({normalize(c) for c in categories} - VAGUE - {""})


def theme_gap(chosen: list[Item], target: dict[str, float]) -> float:
    """KL(q ‖ p̃) entre les thèmes du lecteur (q) et ceux d'une liste (p̃, lissée comme dans le moteur)."""
    from .engine import CALIBRATION_ALPHA
    if not target:
        return 0.0
    p = theme_distribution([(1.0, _themes(c.categories)) for c in chosen])
    out = 0.0
    for t, qt in target.items():
        pt = (1 - CALIBRATION_ALPHA) * p.get(t, 0.0) + CALIBRATION_ALPHA * qt
        out += qt * np.log(qt / pt)
    return float(out)


def mmr_effect(reader: list[Item], ratings: list[float | None], pool: list[Item], draws: int = DRAWS,
               n_distractors: int = N_DISTRACTORS, seed: int = 0) -> dict:
    """Le MMR (λ = 0,75) coûte-t-il en pertinence, et que gagne-t-il en diversité, face au tri pur (λ = 1) ?
    Et la calibration des thèmes (lot R3) en plus du MMR ?
    Diversité du top 10 : 1 − similarité cosinus moyenne entre ses livres ; écart de thèmes : KL(thèmes du lecteur ‖ top 10)."""
    from .run import CALIBRATION
    owned = owned_by(reader)
    pool = [d for d in pool if not owned(d)]
    if len(pool) < MIN_POOL:
        return {}
    n = sample_size(len(pool), n_distractors)
    variants = {"lambda=0.75": (0.75, 0.0), "lambda=1": (1.0, 0.0), "calibre": (0.75, CALIBRATION)}
    res: dict[str, dict[str, list[float]]] = {k: {"hit": [], "div": [], "auteurs": [], "ecart_themes": []} for k in variants}
    for h, (held, rest) in enumerate(held_out_cases(reader, ratings, "livre")):
        liked = [Liked(b.title, b.weight, b.vec) for b in rest if b.weight != 0]
        p = profile(liked)
        target = theme_distribution([(b.weight, _themes(b.categories)) for b in rest])
        rng = random.Random(f"{seed}-mmr-{h}")
        for _ in range(draws):
            cands = [held] + [pool[i] for i in rng.sample(range(len(pool)), n)]
            vecs = np.stack([c.vec for c in cands])
            themes = [_themes(c.categories) for c in cands]
            for key, (lam, cal) in variants.items():
                top = [i for i, _, _ in rank(p, vecs, liked, k=K, lambda_=lam, themes=themes, target=target, calibration=cal)]
                sims = vecs[top] @ vecs[top].T
                res[key]["hit"].append(float(0 in top))
                res[key]["div"].append(float(1 - sims[np.triu_indices(len(top), 1)].mean()))
                res[key]["auteurs"].append(float(len({last_name(cands[i].author) for i in top})))
                res[key]["ecart_themes"].append(theme_gap([cands[i] for i in top], target))
    return {k: {"hit_rate@10": round(float(np.mean(v["hit"])), 3), "diversite_top10": round(float(np.mean(v["div"])), 3),
                "auteurs_top10": round(float(np.mean(v["auteurs"])), 2), "ecart_themes_top10": round(float(np.mean(v["ecart_themes"])), 3)}
            for k, v in res.items() if v["hit"]}


def refusal_profile(rest: list[Item], refused: list[Item]) -> tuple[np.ndarray | None, np.ndarray | None]:
    """Profil sans et avec les refus, avec la même règle que le moteur : tous les refus ensemble pèsent au plus
    la moitié des goûts positifs."""
    liked = [Liked(b.title, b.weight, b.vec) for b in rest if b.weight != 0]
    plain = profile(liked)
    if not refused:
        return plain, plain
    pos = sum(l.weight for l in liked if l.weight > 0)
    w = -min(1.0, 0.5 * pos / len(refused))
    return plain, profile(liked + [Liked(r.title, w, r.vec) for r in refused])


def refusals_vs_adds(reader: list[Item], added: list[tuple[int, Item]], refused: list[Item]) -> dict:
    """Pour chaque paire (livre ajouté à la wishlist, livre écarté) : le moteur met-il l'ajout au-dessus ?
    `added` : (index du livre dans `reader`, livre vectorisé comme un refus : titre, auteur, thèmes, sans résumé)."""
    with_ref, without = [], []
    for ai, a in added:
        rest = [b for j, b in enumerate(reader) if j != ai]
        for ri, r in enumerate(refused):
            others = [x for j, x in enumerate(refused) if j != ri]
            plain, signed = refusal_profile(rest, others)
            if plain is None:
                continue
            for prof, out in ((signed, with_ref), (plain, without)):
                sa, sr = float(a.vec @ prof), float(r.vec @ prof)
                out.append(1.0 if sa > sr else 0.5 if sa == sr else 0.0)
    if not with_ref:
        return {}
    w, wo = np.array(with_ref), np.array(without)
    return {"paires": len(w), "ajouts": len(added), "refus": len(refused),
            "auc_moteur": round(float(w.mean()), 3), "auc_moteur_ic95": [round(x, 3) for x in bootstrap(w)],
            "auc_sans_refus": round(float(wo.mean()), 3), "apparie": paired_diff(w, wo)}


def simulate_learning(reader: list[Item], pool: list[Item], nights: int = 7, per_night: int = 5, splits: int = 20,
                      seed: int = 0) -> dict:
    """Lecteur fictif : ses vrais goûts sont la moitié (tirée au sort) de ses livres aimés, cachée au moteur.
    Chaque nuit, il réagit aux `per_night` premiers livres proposés : ajout si le livre ressemble à ses goûts cachés
    (au-dessus du 70e centile du pool), refus sinon. Le moteur « apprend » refait sa régression chaque nuit ; le moteur
    « fixe » garde l'a priori. Mêmes tirages pour les deux : la différence est appariée.
    Mesures : part d'ajouts des nuits 4 à 7 (une fois qu'il y a de quoi apprendre), renouvellement du top 20."""
    from .learn import LAM_USER, PRIOR, adjusted_relevance, features, fit
    owned = owned_by(reader)
    pool = [d for d in pool if not owned(d)]
    liked_items = [b for b in reader if b.weight > 0]
    if len(pool) < MIN_POOL or len(liked_items) < 4:
        return {}
    pool_vecs = np.stack([c.vec for c in pool])
    pool_themes = [_themes(c.categories) for c in pool]
    late = {"apprend": [], "fixe": []}
    renewal = {"apprend": [], "fixe": []}
    for sp in range(splits):
        rng = random.Random(f"{seed}-simu-{sp}")
        hidden = rng.sample(range(len(liked_items)), len(liked_items) // 2)
        truth = np.stack([liked_items[i].vec for i in hidden])
        visible = [b for j, b in enumerate(liked_items) if j not in hidden] + [b for b in reader if b.weight < 0]
        liked = [Liked(b.title, b.weight, b.vec) for b in visible]
        prof = profile(liked)
        appeal = (pool_vecs @ truth.T).max(axis=1)
        threshold = float(np.quantile(appeal, 0.7))
        authors = {last_name(b.author) for b in visible if b.weight > 0} - {""}
        liked_themes = {t for b in visible if b.weight > 0 for t in _themes(b.categories)}
        proximity = pool_vecs @ prof

        def feats(i: int, pos: int = 0) -> np.ndarray:
            th = pool_themes[i]
            shared = len(set(th) & liked_themes) / len(th) if th else 0.0
            return features(float(proximity[i]), "similarite", last_name(pool[i].author) in authors, shared, False, pos)

        X_all = np.stack([feats(i) for i in range(len(pool))])
        for variant in late:
            remaining = list(range(len(pool)))
            hist_X, hist_y, accepted, prev_top = [], [], [], None
            for night in range(nights):
                w = fit(np.array(hist_X), np.array(hist_y), np.ones(len(hist_y)), PRIOR, LAM_USER) if variant == "apprend" and hist_y else PRIOR
                rel = adjusted_relevance(w, X_all[remaining])
                ranked = [remaining[i] for i, _, _ in rank(prof, pool_vecs[remaining], liked, k=20, relevance=rel)]
                if prev_top is not None:
                    renewal[variant].append(len(set(ranked) - set(prev_top)) / max(1, len(ranked)))
                prev_top = ranked
                shown = ranked[:per_night]
                for pos, i in enumerate(shown):
                    y = float(appeal[i] >= threshold)
                    hist_X.append(feats(i, pos))
                    hist_y.append(y)
                    if night >= 3:
                        accepted.append(y)
                    remaining.remove(i)
            late[variant].append(float(np.mean(accepted)) if accepted else 0.0)
    a, f = np.array(late["apprend"]), np.array(late["fixe"])
    return {"tirages": splits, "nuits": nights, "par_nuit": per_night,
            "ajouts_nuits_4_7": {"apprend": round(float(a.mean()), 3), "fixe": round(float(f.mean()), 3)},
            "apparie": paired_diff(a, f),
            "renouvellement_top20": {k: round(float(np.mean(v)), 3) for k, v in renewal.items() if v}}


def run_evaluation(readers: dict[str, tuple[list[Item], list[float | None]]], pools: dict[str, Callable[[str], list[Item]]],
                   draws: int = DRAWS, reactions: dict[str, tuple[list[tuple[int, Item]], list[Item]]] | None = None) -> dict:
    """readers : lecteur → (livres, notes). pools : nom → fonction (lecteur → distracteurs).
    reactions : lecteur → (livres ajoutés à la wishlist, livres écartés), pour la mesure « refus contre ajouts »."""
    results: dict = {}
    mmr: dict = {}
    learning: dict = {}
    refusals: dict = {}
    for uid, (added, refused) in (reactions or {}).items():
        if added and refused and uid in readers:
            refusals[uid[:8]] = refusals_vs_adds(readers[uid][0], added, refused)
    comparisons: dict = {}  # pool → protocole → hasard exact et tests appariés
    used: dict = {}  # pool → protocole → [{pool, distracteurs, ignore} par lecteur] : le rapport affiche le n réel
    for pool_name, make_pool in pools.items():
        for protocol in ("livre", "auteur"):
            ranks: dict[str, list[list[float]]] = {name: [] for name in SCORERS}
            for uid, (reader, ratings) in readers.items():
                pool = make_pool(uid)
                reader_ranks, info = evaluate_reader(reader, ratings, pool, protocol, draws=draws)
                used.setdefault(pool_name, {}).setdefault(protocol, []).append(info)
                for name, r in reader_ranks.items():
                    ranks[name] += r
                if protocol == "livre" and pool_name == "difficile":
                    mmr[uid[:8]] = mmr_effect(reader, ratings, pool, draws=draws)
                    learning[uid[:8]] = simulate_learning(reader, pool)
            if ranks["moteur"]:
                arrays = {name: np.array(r) for name, r in ranks.items()}
                results.setdefault(pool_name, {})[protocol] = {name: summarize(a) for name, a in arrays.items()}
                n_used = min(i["distracteurs"] for i in used[pool_name][protocol] if not i["ignore"])
                ref = per_book(arrays["moteur"])
                comparisons.setdefault(pool_name, {})[protocol] = {
                    "hasard_exact": random_expectation(n_used),
                    "apparie_ndcg@10": {name: paired_diff(ref["ndcg"], per_book(a)["ndcg"])
                                        for name, a in arrays.items() if name not in ("moteur", "hasard")},
                }
    return {"resultats": results, "comparaisons": comparisons, "mmr": mmr, "pools": used,
            "refus_contre_ajouts": refusals, "apprentissage_simule": learning}


# ───────── Rapport ─────────

def _fmt(x: float) -> str:
    return f"{x:.2f}".replace(".", ",")


LABELS = {"moteur": "**Moteur** (embeddings, poids ±)", "sans_poids_negatifs": "Moteur sans poids négatifs",
          "profil_non_pondere": "Profil non pondéré", "tfidf": "TF-IDF sur les textes",
          "auteur_themes": "Même auteur / mêmes thèmes", "hasard": "Hasard"}
SHORT = {"sans_poids_negatifs": "le moteur sans poids négatifs", "profil_non_pondere": "le profil non pondéré",
         "tfidf": "TF-IDF", "auteur_themes": "« même auteur / mêmes thèmes »"}
POOL_LABELS = {"facile": "distracteurs généraux", "difficile": "vrais candidats du moteur (même thème)"}
PROTOCOL_LABELS = {"livre": "livre caché seul", "auteur": "tous les livres de l'auteur cachés"}


def markdown(res: dict) -> str:
    """Tableaux du README, générés à partir du JSON (pas de chiffres recopiés à la main)."""
    lines = []
    for pool_name, by_protocol in res.get("pools", {}).items():
        for protocol, infos in by_protocol.items():
            by_scorer = res["resultats"].get(pool_name, {}).get(protocol)
            if not by_scorer:
                size = max((i["pool"] for i in infos), default=0)
                lines += [f"**{POOL_LABELS[pool_name].capitalize()}, {PROTOCOL_LABELS[protocol]}** : variante non mesurée — "
                          f"seulement {size} distracteurs après exclusion des livres et auteurs du lecteur (minimum {MIN_POOL}).", ""]
                continue
            measured = [i for i in infos if not i["ignore"]]
            n_used = min(i["distracteurs"] for i in measured)
            size = min(i["pool"] for i in measured)
            lines += [f"**{POOL_LABELS[pool_name].capitalize()}, {PROTOCOL_LABELS[protocol]}** (n = {by_scorer['moteur']['n']} livres "
                      f"cachés ; {res['parametres']['tirages']} tirages de {n_used} distracteurs parmi {size})", "",
                      "| Méthode | Hit Rate@10 [IC 95 %] | nDCG@10 | MRR | Rang médian |", "|---|---|---|---|---|"]
            comp = res.get("comparaisons", {}).get(pool_name, {}).get(protocol, {})
            exact = comp.get("hasard_exact")
            for name, m in by_scorer.items():
                if name == "hasard" and exact:  # valeur exacte, pas une estimation : pas d'intervalle
                    lines.append(f"| Hasard (valeur exacte) | {_fmt(exact['hit_rate@10'])} | {_fmt(exact['ndcg@10'])} "
                                 f"| {_fmt(exact['mrr'])} | {_fmt(exact['median_rank']).replace(',00', '')} |")
                    continue
                lo, hi = m["hit_rate@10_ic95"]
                lines.append(f"| {LABELS[name]} | {_fmt(m['hit_rate@10'])} [{_fmt(lo)} – {_fmt(hi)}] | {_fmt(m['ndcg@10'])} "
                             f"| {_fmt(m['mrr'])} | {_fmt(m['median_rank']).replace(',00', '')} |")
            lines += ["", verdict(by_scorer, exact, comp.get("apparie_ndcg@10")), ""]
    for uid, eff in res["mmr"].items():
        if eff:
            a, b = eff["lambda=0.75"], eff["lambda=1"]
            lines.append(f"*MMR (vrais candidats) : Hit@10 {_fmt(a['hit_rate@10'])} avec MMR contre {_fmt(b['hit_rate@10'])} sans ; "
                         f"diversité du top 10 {_fmt(a['diversite_top10'])} contre {_fmt(b['diversite_top10'])}.*")
            if (c := eff.get("calibre")) and "ecart_themes_top10" in a:
                lines.append(f"*Calibration des thèmes (en plus du MMR) : Hit@10 {_fmt(c['hit_rate@10'])} contre {_fmt(a['hit_rate@10'])} ; "
                             f"écart aux thèmes du lecteur {_fmt(c['ecart_themes_top10'])} contre {_fmt(a['ecart_themes_top10'])} (plus bas = plus fidèle) ; "
                             f"auteurs distincts dans le top 10 {_fmt(c['auteurs_top10'])} contre {_fmt(a['auteurs_top10'])}.*")
    for uid, r in res.get("refus_contre_ajouts", {}).items():
        if r:
            lo, hi = r["auc_moteur_ic95"]
            d = r["apparie"]
            lines.append(f"*Refus contre ajouts ({r['paires']} paires : {r['ajouts']} livres en wishlist × {r['refus']} « Pas pour moi ») : "
                         f"le moteur classe l'ajout au-dessus du refus dans {_fmt(r['auc_moteur'])} des paires [{_fmt(lo)} – {_fmt(hi)}] "
                         f"(hasard : 0,50), contre {_fmt(r['auc_sans_refus'])} s'il ignore les refus "
                         f"(écart apparié {_signed(d['diff'])} [{_signed(d['ic95'][0])} ; {_signed(d['ic95'][1])}]).*")
    for uid, sim in res.get("apprentissage_simule", {}).items():
        if sim:
            d = sim["apparie"]
            shown = "démontré" if d["ic95"][0] > 0 else "pas démontré" if d["ic95"][1] >= 0 else "négatif"
            ren = sim.get("renouvellement_top20", {})
            lines.append(f"*Apprentissage simulé ({sim['tirages']} lecteurs fictifs, {sim['nuits']} nuits, {sim['par_nuit']} réactions par nuit) : "
                         f"part d'ajouts des nuits 4 à 7 {_fmt(sim['ajouts_nuits_4_7']['apprend'])} en apprenant contre "
                         f"{_fmt(sim['ajouts_nuits_4_7']['fixe'])} sans (écart {_signed(d['diff'])} [{_signed(d['ic95'][0])} ; {_signed(d['ic95'][1])}], gain {shown}) ; "
                         f"renouvellement du top 20 d'une nuit à l'autre {_fmt(ren.get('apprend', 0))} contre {_fmt(ren.get('fixe', 0))}.*")
    p = res["parametres"]
    lines += ["", f"*Mesuré le {p['date'][:10]} (commit `{p['commit'][:7]}`, {p['lecteurs']} lecteur(s), modèle `{p['embeddings']}`). "
                  "Les livres cachés d'un même lecteur ne sont pas indépendants : avec un seul lecteur, ces intervalles décrivent "
                  "ma bibliothèque, pas les lecteurs en général. Régénéré par `python -m minibiblio_recos.evaluate --readme`.*"]
    return "\n".join(lines)


NOISE = 0.05  # écart de Hit Rate@10 en dessous duquel on ne parle pas d'amélioration (ancien format, sans tests appariés)


def _disjoint(a: list[float], b: list[float]) -> bool:
    return a[0] > b[1] or b[0] > a[1]


def _signed(x: float) -> str:
    return ("−" if round(x, 2) < 0 else "+") + _fmt(abs(x))  # pas de « −0,00 »


def verdict(by_scorer: dict, exact: dict | None = None, paired: dict | None = None) -> str:
    """Phrase de lecture du tableau, déduite des chiffres (et non écrite à la main).
    - Hasard : la borne basse de l'IC du moteur doit dépasser la valeur exacte du hasard.
    - Autres méthodes : test apparié (IC bootstrap de la différence de nDCG@10 par livre caché, qui doit exclure 0).
    Sans `exact` ni `paired` (ancien eval-results.json), retombe sur la comparaison d'intervalles, plus sévère."""
    m = by_scorer["moteur"]
    parts = []
    if exact:
        lo = m["hit_rate@10_ic95"][0]
        if lo > exact["hit_rate@10"]:
            parts.append(f"**le moteur bat le hasard** (Hit Rate@10 : borne basse {_fmt(lo)} > {_fmt(exact['hit_rate@10'])}, valeur exacte du hasard)")
        else:
            parts.append(f"**l'avantage sur le hasard n'est pas démontré** (Hit Rate@10 : borne basse {_fmt(lo)} ≤ {_fmt(exact['hit_rate@10'])}, valeur exacte du hasard)")
    elif (rnd := by_scorer.get("hasard")):
        if _disjoint(m["hit_rate@10_ic95"], rnd["hit_rate@10_ic95"]):
            parts.append("le moteur fait mieux que le hasard (intervalles disjoints)")
        else:
            parts.append("l'avantage sur le hasard n'est pas démontré (intervalles qui se recouvrent)")

    if paired:
        better, worse, same = [], [], []
        for name, p in paired.items():
            lo, hi = p["ic95"]
            txt = f"{SHORT.get(name, name)} ({_signed(p['diff'])} [{_signed(lo)} ; {_signed(hi)}])"
            (better if lo > 0 else worse if hi < 0 else same).append(txt)
        if better:
            parts.append("meilleur que " + ", ".join(better))
        if worse:
            parts.append("moins bon que " + ", ".join(worse))
        if same:
            parts.append("pas de différence démontrée avec " + ", ".join(same))
        parts.append("écarts de nDCG@10 du moteur, test apparié sur les mêmes livres cachés, IC 95 %")
    else:
        for name, what in (("profil_non_pondere", "la pondération par la note"), ("sans_poids_negatifs", "les poids négatifs")):
            if name not in by_scorer:
                continue
            d = m["hit_rate@10"] - by_scorer[name]["hit_rate@10"]
            if round(d, 2) <= 0 or d < NOISE:
                parts.append(f"{what} : pas de gain mesurable")
            else:
                parts.append(f"{what} : +{_fmt(d)} en Hit Rate@10, à confirmer")
    return "*Lecture : " + " ; ".join(parts) + ".*"


def update_readme(path: Path, md: str) -> None:
    s = path.read_text(encoding="utf-8")
    start, end = "<!-- EVAL:START -->", "<!-- EVAL:END -->"
    a, b = s.index(start) + len(start), s.index(end)
    path.write_text(s[:a] + "\n" + md + "\n" + s[b:], encoding="utf-8")


# ───────── Données ─────────

def _item(title, author, categories, summary, isbn, vec, weight=0.0) -> Item:
    from .text import book_chunks
    return Item(title=title or "", author=author or "", vec=vec, text=" ".join(book_chunks(title, author, categories, summary)),
                categories=categories or [], isbn=isbn, weight=weight)


def easy_pool(gb, emb, cache_dir: Path) -> list[Item]:
    """Distracteurs « faciles », récupérés une fois puis figés dans un cache versionné (même pool chaque nuit)."""
    path = cache_dir / f"distracteurs-faciles-{EASY_POOL_VERSION}.json"
    if path.exists():
        rows = json.loads(path.read_text(encoding="utf-8"))
    else:
        rows, counts = [], {}
        for q in EASY_QUERIES:
            counts[q] = 0
            for page in range(EASY_PAGES):
                found = gb.search(q, 40, start=40 * page)
                counts[q] += len(found)
                rows += [{"title": c.title, "author": c.author, "summary": c.summary, "categories": c.categories, "isbn": c.isbn} for c in found]
        log.info("Distracteurs faciles par requête : %s", counts)
        seen: set[str] = set()
        rows = [r for r in rows if not ((k := f"{core_title(r['title'])}|{last_name(r['author'])}") in seen or seen.add(k))]
        if len(rows) < EASY_TARGET:
            log.warning("Pool facile : %d livres seulement (objectif %d)", len(rows), EASY_TARGET)
        cache_dir.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(rows, ensure_ascii=False), encoding="utf-8")
    return _embed_rows(rows, emb)


def _embed_rows(rows: list[dict], emb) -> list[Item]:
    from .text import book_chunks
    vecs = emb.embed([book_chunks(r["title"], r["author"], r["categories"], r["summary"]) for r in rows])
    return [_item(r["title"], r["author"], r["categories"], r["summary"], r.get("isbn"), v) for r, v in zip(rows, vecs)]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--readme", type=Path, help="met à jour la section <!-- EVAL --> de ce README")
    ap.add_argument("--draws", type=int, default=DRAWS)
    ap.add_argument("--cache", type=Path, default=Path("eval-cache"))
    ap.add_argument("--from-json", type=Path, help="ne recalcule rien : régénère le tableau à partir d'un eval-results.json (artefact de la CI)")
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(message)s")

    if args.from_json:
        md = markdown(json.loads(args.from_json.read_text(encoding="utf-8")))
        print(md)
        if args.readme:
            update_readme(args.readme, md)
        return

    from .candidates import GoogleBooks
    from .run import EMBEDDING_VERSION, Embedder, candidates_for, count_reads  # import tardif : charge sentence-transformers
    from .supabase import Supabase, parse_vector

    sb, gb, emb = Supabase(), GoogleBooks(), Embedder()
    books = sb.select("books", "id,user_id,title,author,isbn,categories,summary,status,rating,embedding,embedding_model")
    count_reads(sb, books)
    readers: dict[str, tuple[list[Item], list[float | None]]] = {}
    raw: dict[str, list[dict]] = {}
    for b in books:
        b["categories"] = b["categories"] or []
        # Un vecteur d'une autre version n'est pas comparable aux distracteurs : livre ignoré.
        if not b["embedding"] or b["embedding_model"] != EMBEDDING_VERSION:
            continue
        vec = np.asarray(parse_vector(b["embedding"]), dtype=np.float32)
        it = _item(b["title"], b["author"], b["categories"], b["summary"], b["isbn"], vec, book_weight(b["status"], b["rating"], b.get("reads", 1)))
        items, ratings = readers.setdefault(b["user_id"], ([], []))
        items.append(it)
        ratings.append(b["rating"])
        raw.setdefault(b["user_id"], []).append(b)

    easy = easy_pool(gb, emb, args.cache)
    log.info("Distracteurs faciles : %d livres", len(easy))

    hard_cache: dict[str, list[Item]] = {}

    def hard_pool(uid: str) -> list[Item]:
        if uid in hard_cache:
            return hard_cache[uid]
        cands = candidates_for(raw[uid], gb, **HARD_COLLECTION)
        rows = [{"title": c.title, "author": c.author, "summary": c.summary, "categories": c.categories, "isbn": c.isbn} for c in cands]
        seen: set[str] = set()
        rows = [r for r in rows if not ((k := f"{core_title(r['title'])}|{last_name(r['author'])}") in seen or seen.add(k))]
        log.info("Distracteurs difficiles pour %s : %d livres", uid[:8], len(rows))
        hard_cache[uid] = _embed_rows(rows, emb)
        return hard_cache[uid]

    # Refus contre ajouts : livres en wishlist et livres écartés (avec leurs détails), vectorisés pareil
    # (titre, auteur, thèmes, sans résumé) pour ne pas avantager les uns.
    from .text import book_chunks
    try:
        dismissed = sb.select("rec_dismissed", "user_id,rec_key,title,author,categories", order="user_id,rec_key")
    except Exception as e:  # noqa: BLE001 — base sans détails des refus : mesure ignorée
        log.warning("Refus indisponibles (%s) : mesure « refus contre ajouts » ignorée", type(e).__name__)
        dismissed = []
    reactions: dict[str, tuple[list[tuple[int, Item]], list[Item]]] = {}
    for uid, rows in raw.items():
        refused_rows = [d for d in dismissed if d["user_id"] == uid and d.get("title")]
        wish = [(j, b) for j, b in enumerate(rows) if b["status"] == "wishlist"]
        if not refused_rows or not wish:
            continue
        texts = [book_chunks(b["title"], b["author"], b["categories"], None) for _, b in wish]
        texts += [book_chunks(d["title"], d.get("author") or "", d.get("categories") or [], None) for d in refused_rows]
        vecs = emb.embed(texts)
        added = [(j, _item(b["title"], b["author"], b["categories"], None, b["isbn"], v)) for (j, b), v in zip(wish, vecs[: len(wish)])]
        refused = [_item(d["title"], d.get("author"), d.get("categories") or [], None, None, v) for d, v in zip(refused_rows, vecs[len(wish):])]
        reactions[uid] = (added, refused)

    res = run_evaluation(readers, {"facile": lambda uid: easy, "difficile": hard_pool}, draws=args.draws, reactions=reactions)
    res["parametres"] = {
        "date": datetime.now(timezone.utc).isoformat(),
        "commit": os.environ.get("GITHUB_SHA", "local"),
        "embeddings": EMBEDDING_VERSION,
        "lecteurs": len(readers),
        "distracteurs_max": N_DISTRACTORS,
        "tirages": args.draws,
        "pool_facile": len(easy),
    }
    Path("eval-results.json").write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    md = markdown(res)
    print(md)
    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):  # résumé lisible dans l'onglet Actions
        with open(summary, "a", encoding="utf-8") as f:
            f.write("## Évaluation du moteur\n\n" + md + "\n")
    if args.readme:
        update_readme(args.readme, md)


if __name__ == "__main__":
    main()
