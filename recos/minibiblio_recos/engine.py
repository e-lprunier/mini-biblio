"""Profil de lecteur, similarité et diversification (MMR)."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass
class Liked:
    title: str
    weight: float       # > 0 : livre apprécié ; < 0 : livre qui l'a déçu
    vector: np.ndarray  # embedding normalisé


# Une relecture est un signal fort (on relit ce qu'on aime) : même règle que le moteur à la demande (recommend.ts).
REREAD_BOOST = 1.5


def book_weight(status: str, rating: float | None, reads: int = 1) -> float:
    """Poids d'un livre dans les goûts.

    Note 5 → +2.5, 4 → +1.5, 3 → +0.5, 2 → -0.5, 1 → -1.5 (un livre détesté repousse ce style).
    Sans note : lu / en cours +0.5, pile / wishlist +0.3 (une envie dit aussi quelque chose), abandonné -0.5.
    Relu (2 lectures ou plus) : poids ×1,5, ou +1,5 sans note. La note est celle de la relecture la plus récente :
    relu puis noté 2★, le livre repousse comme avant."""
    if reads >= 2 and (not rating or float(rating) > 2.5):
        return (float(rating) - 2.5) * REREAD_BOOST if rating else 1.5
    if rating:
        return float(rating) - 2.5
    # « collection » (possédé, pas prévu à la lecture) ne dit rien des goûts : poids nul, comme un statut inconnu.
    return {"lu": 0.5, "en_cours": 0.5, "pile": 0.3, "wishlist": 0.3, "abandonne": -0.5, "collection": 0.0}.get(status, 0.0)


def unit(v: np.ndarray) -> np.ndarray:
    n = np.linalg.norm(v)
    return v / n if n else v


def profile(liked: list[Liked]) -> np.ndarray | None:
    """Vecteur de goût : moyenne pondérée (les poids négatifs éloignent)."""
    pos = [l for l in liked if l.weight > 0]
    if not pos:
        return None
    acc = sum(l.weight * l.vector for l in liked)
    return unit(np.asarray(acc, dtype=np.float32))


CALIBRATION_ALPHA = 0.01  # lissage de Steck : p̃ = (1 − α)·p + α·q, pour que la divergence reste finie
CALIBRATION_DEPTH = 40    # seuls les premiers livres retenus sont calibrés (la page n'en montre que 20)


def theme_distribution(items: list[tuple[float, list[str]]]) -> dict[str, float]:
    """Répartition des thèmes d'un ensemble de livres pondérés : chaque livre répartit son poids sur ses thèmes."""
    acc: dict[str, float] = {}
    for w, themes in items:
        if w > 0 and themes:
            for t in themes:
                acc[t] = acc.get(t, 0.0) + w / len(themes)
    total = sum(acc.values())
    return {t: v / total for t, v in acc.items()} if total else {}


def _theme_matrix(themes: list[list[str]], target: dict[str, float]) -> tuple[np.ndarray, np.ndarray]:
    """Lignes : répartition de chaque candidat sur les thèmes visés, plus une case « autre ». Et q (avec 0 pour « autre »)."""
    vocab = {t: j for j, t in enumerate(target)}
    M = np.zeros((len(themes), len(vocab) + 1))
    for i, ts in enumerate(themes):
        for t in ts:
            M[i, vocab.get(t, len(vocab))] += 1.0 / len(ts)
    q = np.array([*target.values(), 0.0])
    return M, q


def rank(
    profile_vec: np.ndarray,
    cand_vecs: np.ndarray,
    liked: list[Liked],
    k: int = 20,
    lambda_: float = 0.75,
    relevance: np.ndarray | None = None,
    themes: list[list[str]] | None = None,
    target: dict[str, float] | None = None,
    calibration: float = 0.0,
) -> list[tuple[int, float, str]]:
    """Maximal Marginal Relevance : pertinence vis-à-vis du profil, pénalisée par la ressemblance
    avec les livres déjà retenus (évite dix livres sur le même sujet).

    `relevance` remplace la proximité au profil (pertinence apprise des réactions, lot R3).
    Avec `calibration` > 0, la liste suit aussi la répartition des thèmes du lecteur (`target`) : chaque choix est
    pénalisé de calibration × KL(q ‖ p̃), q = thèmes du lecteur, p̃ = thèmes de la liste (Steck, RecSys 2018).

    Retourne (index du candidat, score de pertinence, titre du livre apprécié le plus proche)."""
    if len(cand_vecs) == 0:
        return []
    if relevance is None:
        relevance = cand_vecs @ profile_vec
    pos = [l for l in liked if l.weight > 0]
    anchors = np.stack([l.vector for l in pos])
    anchor_sim = cand_vecs @ anchors.T  # (candidats × livres aimés)

    calibrate = calibration > 0 and bool(target) and themes is not None
    if calibrate:
        M, q = _theme_matrix(themes, target)
        has = M.sum(axis=1) > 0
        acc, n_acc = np.zeros(M.shape[1]), 0.0

    chosen: list[int] = []
    remaining = set(range(len(cand_vecs)))
    while remaining and len(chosen) < k:
        idx = list(remaining)
        if chosen:
            redundancy = (cand_vecs[idx] @ cand_vecs[chosen].T).max(axis=1)
        else:
            redundancy = np.zeros(len(idx))
        mmr = lambda_ * relevance[idx] - (1 - lambda_) * redundancy
        if calibrate and len(chosen) < CALIBRATION_DEPTH:
            denom = n_acc + has[idx]
            p = (acc + M[idx]) / np.where(denom > 0, denom, 1.0)[:, None]
            p_s = (1 - CALIBRATION_ALPHA) * p + CALIBRATION_ALPHA * q
            mask = q > 0
            kl = (q[mask] * np.log(q[mask] / p_s[:, mask])).sum(axis=1)
            mmr = mmr - calibration * kl
        best = idx[int(np.argmax(mmr))]
        chosen.append(best)
        remaining.remove(best)
        if calibrate:
            acc += M[best]
            n_acc += float(has[best])

    return [(i, float(relevance[i]), pos[int(np.argmax(anchor_sim[i]))].title) for i in chosen]
