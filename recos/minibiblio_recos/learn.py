"""Apprendre des réactions de chaque lecteur (lot R3).

Une régression logistique par lecteur prédit « ajouté à la wishlist » plutôt que « Pas pour moi » à partir de quelques
caractéristiques du livre proposé : proximité avec ses goûts, source, même auteur qu'un livre aimé, thèmes en commun,
nouveauté. Les caractéristiques de chaque livre montré sont gardées une nuit sur l'autre (table `rec_shown`) : les
réactions du lecteur (`rec_events`) leur donnent une étiquette.

Le modèle part d'un a priori qui reproduit exactement le classement d'avant (la proximité seule) et ne s'en écarte qu'à
mesure que les réactions s'accumulent : un modèle commun à tous les lecteurs, tiré vers cet a priori, puis un modèle par
lecteur, tiré vers le modèle commun (régularisation L2 autour d'un centre). Sans réactions, rien ne change.

Le rang auquel la carte a été montrée entre dans l'apprentissage (un livre vu en premier est plus souvent ajouté, quel
qu'il soit) mais vaut 0 pour classer : on corrige ce biais de position au lieu de l'apprendre."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

import numpy as np

FEATURES_VERSION = "f1"
FEATURES = (
    "biais",
    "proximite",
    "src_auteur",
    "src_theme",
    "src_amis",
    "src_voisins",
    "src_nouveaute",
    "src_decouverte",
    "meme_auteur",
    "themes_communs",
    "nouveaute",
    "rang",
)
N = len(FEATURES)
PROXIMITY, RANK = FEATURES.index("proximite"), FEATURES.index("rang")

# A priori : P(ajout) = σ(8 · proximité − 4). Seule la proximité compte, comme avant R3.
PRIOR = np.zeros(N)
PRIOR[0], PRIOR[PROXIMITY] = -4.0, 8.0

LAM_POOLED = 10.0   # force du rappel du modèle commun vers l'a priori
LAM_USER = 5.0      # force du rappel du modèle d'un lecteur vers le modèle commun
MIN_POOLED = 20     # réactions franches (ajouts + refus), tous lecteurs, pour utiliser le modèle commun
MIN_USER = 5        # réactions franches d'un lecteur pour lui faire un modèle à lui

# Étiquettes : (valeur, poids). Une réaction franche compte pleinement, un signal implicite beaucoup moins.
WISHLIST, REFUSED = (1.0, 1.0), (0.0, 1.0)
OPENED = (1.0, 0.25)          # carte retournée ou lien suivi, sans décision : un peu d'intérêt
IGNORED = (0.0, 0.2)          # montrée au moins 2 jours, sans aucune réaction
IGNORED_MIN_DAYS = 2


def features(
    proximity: float,
    source: str,
    same_author: bool,
    shared_themes: float,
    recent: bool,
    rank: int = 0,
) -> np.ndarray:
    x = np.zeros(N)
    x[0] = 1.0
    x[PROXIMITY] = proximity
    if f"src_{source}" in FEATURES:
        x[FEATURES.index(f"src_{source}")] = 1.0
    x[FEATURES.index("meme_auteur")] = float(same_author)
    x[FEATURES.index("themes_communs")] = shared_themes
    x[FEATURES.index("nouveaute")] = float(recent)
    x[RANK] = min(rank, 40) / 20.0
    return x


def adjusted_relevance(w: np.ndarray, X: np.ndarray) -> np.ndarray:
    """Pertinence apprise, à l'échelle de la proximité : avec l'a priori, c'est exactement la proximité.
    Le rang est mis à 0 (on classe comme si chaque livre était montré en premier)."""
    Z = np.array(X, dtype=float, copy=True)
    Z[:, RANK] = 0.0
    return (Z @ w - PRIOR[0]) / PRIOR[PROXIMITY]


def fit(X: np.ndarray, y: np.ndarray, s: np.ndarray, center: np.ndarray, lam: float, iters: int = 30) -> np.ndarray:
    """Régression logistique pondérée, pénalité L2 autour de `center` (méthode de Newton).
    Sans données, renvoie `center`."""
    w = center.astype(float).copy()
    if len(y) == 0:
        return w
    for _ in range(iters):
        p = 1.0 / (1.0 + np.exp(-np.clip(X @ w, -30, 30)))
        g = X.T @ (s * (y - p)) - lam * (w - center)
        H = -(X.T * (s * p * (1 - p))) @ X - lam * np.eye(len(w))
        step = np.linalg.solve(H, g)
        w -= step
        if np.abs(step).max() < 1e-8:
            break
    return w


@dataclass
class Samples:
    X: np.ndarray
    y: np.ndarray
    s: np.ndarray
    explicit: int  # ajouts + refus


def label(events: list[dict]) -> tuple[float, float] | None:
    kinds = {e["event"] for e in events}
    if "wishlist" in kinds:
        return WISHLIST
    if "ecartee" in kinds:
        return REFUSED
    if "ouverte" in kinds:
        return OPENED
    if len({e.get("day") for e in events if e["event"] == "affichee"}) >= IGNORED_MIN_DAYS:
        return IGNORED
    return None


def samples_by_user(shown: list[dict], events: list[dict]) -> dict[str, Samples]:
    """Chaque livre montré la nuit (caractéristiques connues) et ce que le lecteur en a fait.
    Les livres sans caractéristiques (suggestions calculées à la demande dans l'app) ne servent pas ici."""
    feats: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for r in shown:
        if r.get("features_version") == FEATURES_VERSION and r.get("features") and len(r["features"]) == N:
            feats[(r["user_id"], r["rec_key"])].append(r)
    by_key: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for e in events:
        by_key[(e["user_id"], e["rec_key"])].append(e)

    rows: dict[str, list[tuple[list[float], float, float]]] = defaultdict(list)
    for key, evs in by_key.items():
        lab = label(evs)
        if lab is None or key not in feats:
            continue
        # Les caractéristiques de la dernière nuit où le livre a été proposé avant (ou le jour de) la réaction.
        last = max((e.get("day") or "") for e in evs)
        versions = sorted(feats[key], key=lambda r: r["day"])
        before = [r for r in versions if r["day"] <= last] or versions[:1]
        rows[key[0]].append((before[-1]["features"], *lab))
    out = {}
    for uid, rs in rows.items():
        X = np.array([r[0] for r in rs], dtype=float)
        y = np.array([r[1] for r in rs])
        s = np.array([r[2] for r in rs])
        out[uid] = Samples(X, y, s, int(sum(1 for r in rs if r[2] >= 1.0)))
    return out


def fit_models(samples: dict[str, Samples]) -> tuple[np.ndarray, dict[str, np.ndarray]]:
    """Modèle commun, puis un modèle par lecteur qui a assez réagi. Les autres lecteurs prennent le modèle commun."""
    explicit = sum(sm.explicit for sm in samples.values())
    if explicit >= MIN_POOLED:
        X = np.vstack([sm.X for sm in samples.values()])
        y = np.concatenate([sm.y for sm in samples.values()])
        s = np.concatenate([sm.s for sm in samples.values()])
        pooled = fit(X, y, s, PRIOR, LAM_POOLED)
    else:
        pooled = PRIOR.copy()
    per_user = {uid: fit(sm.X, sm.y, sm.s, pooled, LAM_USER) for uid, sm in samples.items() if sm.explicit >= MIN_USER}
    return pooled, per_user
