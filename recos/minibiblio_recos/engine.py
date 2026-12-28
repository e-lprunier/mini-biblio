"""Profil de lecteur, similarité et diversification (MMR)."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass
class Liked:
    title: str
    weight: float       # > 0 : livre apprécié ; < 0 : livre qui l'a déçu
    vector: np.ndarray  # embedding normalisé


def book_weight(status: str, rating: float | None) -> float:
    """Poids d'un livre dans les goûts.

    Note 5 → +2.5, 4 → +1.5, 3 → +0.5, 2 → -0.5, 1 → -1.5 (un livre détesté repousse ce style).
    Sans note : lu / en cours +0.5, pile / wishlist +0.3 (une envie dit aussi quelque chose), abandonné -0.5."""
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


def rank(
    profile_vec: np.ndarray,
    cand_vecs: np.ndarray,
    liked: list[Liked],
    k: int = 20,
    lambda_: float = 0.75,
) -> list[tuple[int, float, str]]:
    """Maximal Marginal Relevance : pertinence vis-à-vis du profil, pénalisée par la ressemblance
    avec les livres déjà retenus (évite dix livres sur le même sujet).

    Retourne (index du candidat, score de pertinence, titre du livre apprécié le plus proche)."""
    if len(cand_vecs) == 0:
        return []
    relevance = cand_vecs @ profile_vec
    pos = [l for l in liked if l.weight > 0]
    anchors = np.stack([l.vector for l in pos])
    anchor_sim = cand_vecs @ anchors.T  # (candidats × livres aimés)

    chosen: list[int] = []
    remaining = set(range(len(cand_vecs)))
    while remaining and len(chosen) < k:
        if chosen:
            redundancy = (cand_vecs[list(remaining)] @ cand_vecs[chosen].T).max(axis=1)
        else:
            redundancy = np.zeros(len(remaining))
        idx = list(remaining)
        mmr = lambda_ * relevance[idx] - (1 - lambda_) * redundancy
        best = idx[int(np.argmax(mmr))]
        chosen.append(best)
        remaining.remove(best)

    return [(i, float(relevance[i]), pos[int(np.argmax(anchor_sim[i]))].title) for i in chosen]
