"""Génération de candidats : des livres que l'utilisateur n'a pas, trouvés sur Google Books.

Deux sources de requêtes :
- les mots-clés les plus distinctifs (TF-IDF) des résumés de ses livres préférés ;
- ses thèmes favoris (catégories), pondérés par ses notes.
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field

from sklearn.feature_extraction.text import TfidfVectorizer

from .http import session_with_retry
from .text import normalize

API = "https://www.googleapis.com/books/v1/volumes"

# Mots vides français (sklearn ne fournit que l'anglais) + bruit éditorial des 4e de couverture
STOP_FR = set(
    ["a", "ai", "aie", "aient", "aies", "ait", "alors", "as", "au", "aucun", "aucune", "aupres", "auquel", "aura", "aurai", "auraient", "aurais", "aurait", "auras", "aurez", "auriez", "aurions", "aurons", "auront", "aussi", "autre", "autres", "aux", "auxquelles", "auxquels", "avaient", "avais", "avait", "avant", "avec", "avez", "aviez", "avions", "avoir", "avons", "ayant", "ayez", "ayons", "bien", "c", "ca", "car", "ce", "ceci", "cela", "celle", "celles", "celui", "cependant", "certain", "certaine", "certaines", "certains", "ces", "cet", "cette", "ceux", "chacun", "chacune", "chaque", "chez", "ci", "comme", "comment", "d", "dans", "de", "des", "deja", "depuis", "dès", "devant", "doit", "donc", "dont", "du", "elle", "elles", "en", "encore", "entre", "est", "et", "etaient", "etais", "etait", "etant", "ete", "etes", "etre", "eu", "eue", "eues", "eurent", "eus", "eusse", "eut", "eux", "fait", "faire", "fois", "font", "fut", "furent", "hors", "ici", "il", "ils", "j", "je", "jusqu", "l", "la", "le", "les", "leur", "leurs", "lors", "lui", "m", "ma", "mais", "me", "meme", "memes", "mes", "moi", "moins", "mon", "n", "ne", "ni", "non", "nos", "notre", "nous", "on", "ont", "ou", "par", "parce", "pas", "peu", "peut", "plus", "pour", "pourquoi", "puis", "qu", "quand", "que", "quel", "quelle", "quelles", "quels", "qui", "quoi", "s", "sa", "sans", "se", "sera", "ses", "si", "sien", "soi", "soit", "sommes", "son", "sont", "sous", "sur", "t", "ta", "tandis", "te", "tes", "toi", "ton", "tous", "tout", "toute", "toutes", "tres", "tu", "un", "une", "unes", "uns", "vers", "voici", "voila", "vos", "votre", "vous", "y", "livre", "livres", "roman", "auteur", "auteure", "ouvrage", "edition", "editions", "page", "pages", "lecteur", "lecteurs", "histoire", "ans", "annee", "annees", "premier", "premiere", "nouveau", "nouvelle", "grand", "grande", "vie", "monde", "temps", "jour", "jours", "fois", "france", "francais", "francaise"]
)


@dataclass
class Candidate:
    title: str
    author: str
    isbn: str | None
    summary: str
    categories: list[str] = field(default_factory=list)
    cover_url: str | None = None
    queries: set[str] = field(default_factory=set)  # requêtes qui l'ont trouvé (traçabilité)
    published: str | None = None  # « 2025-03-12 », « 2025 »… tel que donné par Google Books
    source: str = "similarite"    # d'où vient le candidat (auteur, thème, amis, nouveauté…)
    reason: str | None = None     # explication déjà connue (« Aimé par Camille (5★) »), sinon calculée au classement
    vector: object = None         # vecteur déjà connu (livre d'un autre lecteur), sinon calculé


def keywords(docs: list[str], top_k: int = 3) -> list[list[str]]:
    """Les `top_k` termes les plus distinctifs de chaque document (TF-IDF calculé sur la bibliothèque)."""
    clean = [normalize(d) for d in docs]
    if sum(1 for d in clean if d) < 2:
        return [[] for _ in docs]
    vec = TfidfVectorizer(stop_words=list(STOP_FR), token_pattern=r"(?u)\b[a-z][a-z]{3,}\b", max_df=0.6, sublinear_tf=True)
    try:
        m = vec.fit_transform(clean)
    except ValueError:  # vocabulaire vide
        return [[] for _ in docs]
    terms = vec.get_feature_names_out()
    out = []
    for i in range(m.shape[0]):
        row = m.getrow(i)
        best = sorted(zip(row.indices, row.data), key=lambda t: -t[1])[:top_k]
        out.append([terms[j] for j, _ in best])
    return out


def _from_item(item: dict) -> Candidate | None:
    v = item.get("volumeInfo") or {}
    title, desc = v.get("title"), v.get("description")
    if not title or not desc or len(desc) < 150:
        return None  # sans résumé, impossible de juger le contenu
    if v.get("language") not in (None, "fr"):
        return None
    ids = v.get("industryIdentifiers") or []
    isbn = next((i["identifier"] for i in ids if i.get("type") == "ISBN_13"), None) or next(
        (i["identifier"] for i in ids if i.get("type") == "ISBN_10"), None
    )
    cover = (v.get("imageLinks") or {}).get("thumbnail")
    subtitle = v.get("subtitle")
    if subtitle and len(subtitle) < 60:
        title = f"{title} — {subtitle}"
    return Candidate(
        title=title,
        author=", ".join(v.get("authors") or []),
        isbn=isbn,
        summary=re.sub(r"<[^>]+>", " ", desc).strip(),
        categories=v.get("categories") or [],
        cover_url=cover.replace("http:", "https:").replace("&edge=curl", "") if cover else None,
        published=v.get("publishedDate"),
    )


class GoogleBooks:
    def __init__(self, key: str | None = None):
        self.key = key or os.environ.get("GOOGLE_BOOKS_API_KEY")
        self.cache: dict[str, list[Candidate]] = {}
        self.calls = 0
        self.s = session_with_retry()

    def search(self, q: str, max_results: int = 20, start: int = 0, newest: bool = False) -> list[Candidate]:
        """Candidats pour une requête. Lève une exception si Google Books reste indisponible après
        les nouvelles tentatives : un échec n'est ni mis en cache ni confondu avec « aucun résultat »."""
        key = (q if start == 0 else f"{q}#{start}") + ("#recent" if newest else "")
        if key in self.cache:
            return self.cache[key]
        params = {"q": q, "maxResults": max_results, "startIndex": start, "printType": "books", "langRestrict": "fr"}
        if newest:
            params["orderBy"] = "newest"
        if self.key:
            params["key"] = self.key
        self.calls += 1
        r = self.s.get(API, params=params, timeout=20)  # RetryError / ConnectionError si l'échec persiste
        if r.status_code == 400:
            items = []  # requête refusée (syntaxe) : définitivement sans résultat
        else:
            r.raise_for_status()
            items = r.json().get("items", [])
        out = [c for c in (_from_item(i) for i in items) if c]
        for c in out:
            c.queries.add(q)
        self.cache[key] = out
        return out
