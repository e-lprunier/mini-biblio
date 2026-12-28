"""Sources de candidats et répartition des places entre elles (lot R2).

Sources, en plus des mots-clés et des thèmes de `candidates_for` (source « similarite ») :
- « auteur » : les autres livres des auteurs aimés, une page de résultats différente chaque nuit ;
- « nouveaute » : les parutions de moins d'un an de ces auteurs ;
- « theme » : les thèmes aimés cherchés en texte libre (Google indexe mal les sujets français en `subject:`) ;
- « amis » : les livres notés 4★ ou plus par les amis (« Aimé par Camille (5★) ») ;
- « voisins » : les livres des bibliothèques que le lecteur peut voir (amis, profils publics), les plus proches de ses goûts ;
- « decouverte » : des livres proches de ses goûts, mais d'un thème absent de sa bibliothèque.

Seules les bibliothèques déjà visibles par le lecteur dans l'application (amis, profils publics, hors blocages)
servent de source : on ne révèle rien d'une bibliothèque privée.

La répartition est un bandit de Thompson : chaque source a une loi Bêta(1 + ajouts, 1 + refus) tirée de
`rec_events` ; à chaque place, on tire un nombre par source et la plus haute fournit son meilleur livre suivant.
Les sources qui plaisent prennent plus de place, sans jamais faire disparaître les autres."""

from __future__ import annotations

import zlib
from collections import Counter
from datetime import date, timedelta

import numpy as np

from .candidates import Candidate, GoogleBooks
from .text import last_name, normalize

SOURCES = ("similarite", "auteur", "theme", "amis", "voisins", "nouveaute", "decouverte")
MAX_PER_AUTHOR = 2
MAX_DISCOVERY = 3
FRIEND_MIN_RATING = 4


def night_index(day: date) -> int:
    return day.toordinal()


def rng_for(uid: str, day: date) -> np.random.Generator:
    """Hasard reproductible : le même lecteur, le même jour, obtient la même liste."""
    return np.random.default_rng(zlib.crc32(f"{uid}|{day.isoformat()}".encode()))


def favorite_authors(favorites: list[dict], n: int = 4) -> list[tuple[str, str]]:
    """(auteur, titre aimé) pour les n auteurs préférés, dans l'ordre des goûts."""
    out: dict[str, tuple[str, str]] = {}
    for b in favorites:
        a = (b["author"] or "").split(",")[0].strip()
        if a and last_name(a) not in out:
            out[last_name(a)] = (a, b["title"])
    return list(out.values())[:n]


def author_candidates(authors: list[tuple[str, str]], gb: GoogleBooks, day: date) -> list[Candidate]:
    """Les livres des auteurs aimés, avec une page de résultats qui tourne sur trois nuits."""
    out: list[Candidate] = []
    start = 20 * (night_index(day) % 3)
    for author, title in authors:
        found = gb.search(f'inauthor:"{author}"', 20, start=start) or (gb.search(f'inauthor:"{author}"', 20) if start else [])
        for c in found:
            out.append(_tag(c, "auteur", f"Du même auteur que « {title} »"))
    return out


def recent(published: str | None, day: date, days: int = 365) -> bool:
    if not published or not published[:4].isdigit():
        return False
    y, m, d = (published.split("-") + ["01", "01"])[:3]
    try:
        return date(int(y), int(m or 1), int(d or 1)) >= day - timedelta(days=days)
    except ValueError:
        return False


def new_release_candidates(authors: list[tuple[str, str]], gb: GoogleBooks, day: date) -> list[Candidate]:
    out: list[Candidate] = []
    for author, _ in authors:
        for c in gb.search(f'inauthor:"{author}"', 20, newest=True):
            if recent(c.published, day):
                out.append(_tag(c, "nouveaute", f"Nouveauté de {author}"))
    return out


def theme_text_candidates(themes: list[tuple[str, str]], gb: GoogleBooks) -> list[Candidate]:
    """Les thèmes aimés en texte libre : « Services de renseignements » trouve des livres que `subject:` rate."""
    out: list[Candidate] = []
    for theme, title in themes:
        words = " ".join(w for w in normalize(theme).split() if len(w) > 2 and not w.isdigit())
        if words:
            for c in gb.search(words, 20):
                out.append(_tag(c, "theme", f"Thème « {theme} », comme « {title} »"))
    return out


def library_candidates(visible: list[dict], friends: dict[str, str]) -> list[Candidate]:
    """Livres des bibliothèques visibles : ceux qu'un ami a aimés (avec son prénom), sinon « voisins »."""
    out: list[Candidate] = []
    for b in visible:
        if b.get("embedding") is None or b["status"] == "abandonne":
            continue
        rating = b.get("rating") or 0
        name = friends.get(b["user_id"])
        if name and rating >= FRIEND_MIN_RATING:
            stars = f"{rating:g}".replace(".", ",")
            source, reason = "amis", f"Aimé par {name} ({stars}★)"
        elif rating and rating < 3:
            continue  # un livre que son lecteur n'a pas aimé n'est pas une bonne suggestion
        else:
            source, reason = "voisins", None
        out.append(
            Candidate(
                title=b["title"],
                author=b["author"] or "",
                isbn=b.get("isbn"),
                summary=b.get("summary") or "",
                categories=b.get("categories") or [],
                cover_url=b.get("cover_url"),
                source=source,
                reason=reason,
                vector=np.asarray(b["embedding"], dtype=np.float32),
            )
        )
    return out


def _tag(c: Candidate, source: str, reason: str) -> Candidate:
    # Google Books met en cache ses réponses : on copie pour ne pas changer la source d'un candidat déjà vu ailleurs.
    return Candidate(c.title, c.author, c.isbn, c.summary, list(c.categories), c.cover_url, set(c.queries), c.published, source, reason, c.vector)


def discovery_pool(cands: list[Candidate], relevance: np.ndarray, user_themes: set[str], vague: set[str]) -> list[int]:
    """Livres assez proches des goûts (au-dessus de la médiane) mais d'un thème absent de la bibliothèque."""
    if len(cands) == 0:
        return []
    median = float(np.median(relevance))
    out = []
    for i, c in enumerate(cands):
        themes = {normalize(t) for t in c.categories} - vague - {""}
        if themes and not themes & user_themes and relevance[i] >= median:
            out.append(i)
    return out


def source_stats(events: list[dict]) -> dict[str, tuple[int, int]]:
    """(ajouts, refus) par source, à partir du journal des réactions."""
    wins: Counter[str] = Counter()
    losses: Counter[str] = Counter()
    for e in events:
        if e.get("source") in SOURCES:
            if e["event"] == "wishlist":
                wins[e["source"]] += 1
            elif e["event"] == "ecartee":
                losses[e["source"]] += 1
    return {s: (wins[s], losses[s]) for s in SOURCES}


def thompson_select(
    order: list[int],
    pools: dict[str, list[int]],
    stats: dict[str, tuple[int, int]],
    k: int,
    rng: np.random.Generator,
    author_of: list[str],
) -> list[tuple[int, str]]:
    """Choisit k livres : à chaque place, la source au plus haut tirage Bêta donne son meilleur livre restant.

    `order` est le classement général (pertinence et diversité, MMR) ; chaque source le suit dans cet ordre.
    Au plus 2 livres par auteur et 3 découvertes ; un livre n'est pris qu'une fois."""
    rank_of = {i: r for r, i in enumerate(order)}
    queues = {s: sorted((i for i in ids if i in rank_of), key=rank_of.__getitem__) for s, ids in pools.items()}
    taken: set[int] = set()
    per_author: Counter[str] = Counter()
    per_source: Counter[str] = Counter()
    out: list[tuple[int, str]] = []
    while len(out) < k:
        live = []
        for s, q in queues.items():
            while q and (q[0] in taken or per_author[author_of[q[0]]] >= MAX_PER_AUTHOR):
                q.pop(0)
            if q and not (s == "decouverte" and per_source[s] >= MAX_DISCOVERY):
                live.append(s)
        if not live:
            break
        draws = {s: rng.beta(1 + stats.get(s, (0, 0))[0], 1 + stats.get(s, (0, 0))[1]) for s in sorted(live)}
        s = max(draws, key=draws.__getitem__)
        i = queues[s].pop(0)
        taken.add(i)
        per_author[author_of[i]] += 1
        per_source[s] += 1
        out.append((i, s))
    return out
