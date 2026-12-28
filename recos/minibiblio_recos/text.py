"""Normalisation de texte et clés de dédoublonnage (mêmes règles que l'app TypeScript)."""

from __future__ import annotations

import re
import unicodedata


# Copie exacte de la normalisation de l'app (src/lib/normalize.ts) ; cas communs : tests/normalisation.json.
_LIGATURES = {"œ": "oe", "æ": "ae", "ß": "ss", "ø": "o", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i"}
_LIGATURE_RE = re.compile("[" + "".join(_LIGATURES) + "]")


def normalize(s: str | None) -> str:
    """Minuscules, sans accents, ligatures dépliées (œ → oe), toute ponctuation remplacée par un espace."""
    s = unicodedata.normalize("NFKD", s or "").lower()
    s = _LIGATURE_RE.sub(lambda m: _LIGATURES[m.group(0)], s)
    s = "".join(c for c in s if not unicodedata.category(c).startswith("M"))
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


_LEADING_ARTICLE = re.compile(r"^(?:le|la|les|l|un|une|des|du|the|a|an) (?=\S)")


def _drop_article(n: str) -> str:
    return _LEADING_ARTICLE.sub("", n, count=1)


def saga_key(name: str | None) -> str:
    """« Les Rougon-Macquart » = « rougon macquart »."""
    return _drop_article(normalize(name))


_ROMAN = {"i": 1, "ii": 2, "iii": 3, "iv": 4, "v": 5, "vi": 6, "vii": 7, "viii": 8, "ix": 9, "x": 10,
          "xi": 11, "xii": 12, "xiii": 13, "xiv": 14, "xv": 15}
_NUM = r"(\d{1,4}|[ivx]{1,4}(?![a-z]))"
# Mêmes motifs que `volumeNumbers` côté app : « Tome 3 », « Tomes 3 & 4 », « vol. 2 », « T3 », « #3 »…
_VOLUME = re.compile(
    r"(?:\b(?:tomes?|vol(?:ume)?s?|livres?|book|parties?|part|episodes?)\b\.?|\bt\.?(?=\s?\d)|\bno\.?(?=\s?\d)|n°|#)\s*"
    + _NUM + r"((?:\s*(?:&|et|and|,|-|à|a|to)\s*" + _NUM + r"(?![\d/]))*)"
)
_OF_TOTAL = re.compile(r"(?:^|[^\d/])(\d{1,4})\s*/\s*\d{1,4}(?![\d/])")  # « 3/72 »
_ROMAN_AFTER_COMMA = re.compile(r",\s+([ivx]{1,4})\s*(?=[:\-–—(]|$)")  # « Harry Potter, II : … »


def _fold(s: str) -> str:
    s = unicodedata.normalize("NFD", s or "")
    return "".join(c for c in s if unicodedata.category(c) != "Mn").lower()


def _to_number(raw: str) -> int | None:
    return int(raw) if raw.isdigit() else _ROMAN.get(raw)


def volume_numbers(title: str | None) -> tuple[int, ...]:
    """Numéros de tome lus dans un titre, triés : « (Tomes 5 & 6) » → (5, 6) ; () si aucun."""
    t = _fold(title or "")
    found: set[int] = set()

    def add(raw: str) -> None:
        n = _to_number(raw)
        if n is not None and n <= 9999:
            found.add(n)

    for m in _VOLUME.finditer(t):
        add(m.group(1))
        for more in re.finditer(_NUM, m.group(2)):
            add(more.group(1))
    for m in _OF_TOTAL.finditer(t):
        add(m.group(1))
    for m in _ROMAN_AFTER_COMMA.finditer(t):
        add(m.group(1))
    return tuple(sorted(found))


def same_volumes(a: str, b: str) -> bool:
    """Faux dès que les numéros de tome diffèrent ; un titre sans numéro ne vaut que pour le tome 1."""
    va, vb = volume_numbers(a), volume_numbers(b)
    if not va or not vb:
        other = va or vb
        return other in ((), (1,))
    return va == vb


def core_title(title: str) -> str:
    """Titre sans sous-titre ni numéro de tome : « Le Prince — Édition prestige » → « le prince »,
    « Naruto, Vol. 1 » → « naruto ». Les numéros se comparent à part, avec `same_volumes`."""
    head = _fold(re.split(r"\s[:—–-]\s|\s\(", title or "")[0])
    for pattern in (_VOLUME, _OF_TOTAL, _ROMAN_AFTER_COMMA):
        head = pattern.sub(" ", head)
    return normalize(head)


def title_key(title: str | None) -> str:
    """Comme `titleKey` côté app : sans sous-titre, sans numéro de tome, sans article en tête."""
    return _drop_article(core_title(title or ""))


_PARTICLES = {"de", "du", "des", "van", "von", "der", "den", "del", "della", "da", "di", "le", "la", "les", "and", "et"}


def _surnames(author: str) -> set[str]:
    out: set[str] = set()
    for part in re.split(r"[,;&/]| et | and ", author or ""):
        words = [w for w in normalize(part).split() if len(w) > 2 and w not in _PARTICLES]
        if words:
            out.add(words[-1])
    return out


def same_author(a: str | None, b: str | None) -> bool:
    """« Hugo, Victor » = « Victor Hugo » ; un auteur inconnu ne contredit rien."""
    wa, wb = _surnames(a or ""), _surnames(b or "")
    return not wa or not wb or bool(wa & wb)


def edit_distance(a: str, b: str, max_d: int = 3) -> int:
    if abs(len(a) - len(b)) > max_d:
        return max_d + 1
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i]
        for j in range(1, len(b) + 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] != b[j - 1])))
        if min(cur) > max_d:
            return max_d + 1
        prev = cur
    return prev[len(b)]


def similar_titles(a: str, b: str) -> bool:
    ka, kb = title_key(a), title_key(b)
    if not ka or not kb or ka == kb:
        return bool(ka) and ka == kb
    short = min(len(ka), len(kb))
    if short >= 8 and edit_distance(ka, kb, 3) <= max(1, short // 12):
        return True
    wa = {w for w in ka.split() if len(w) > 2}
    wb = {w for w in kb.split() if len(w) > 2}
    if len(wa) < 2 or len(wb) < 2:
        return False
    common = len(wa & wb)
    return common >= 2 and common / min(len(wa), len(wb)) >= 0.99


def same_book(a: tuple, b: tuple) -> str | None:
    """(titre, auteur, isbn) × 2 → "exact", "edition", "maybe" ou None, comme `sameBook` côté app."""
    (ta, aa, ia), (tb, ab, ib) = a, b
    x = isbn13(ia)
    if x and x == isbn13(ib):
        return "exact"
    ka, kb = title_key(ta), title_key(tb)
    if not ka or not kb or not same_volumes(ta, tb) or not same_author(aa, ab):
        return None
    prefix = len(ka) > 6 and len(kb) > 6 and (ka.startswith(kb + " ") or kb.startswith(ka + " "))
    if ka == kb or prefix:
        return "edition"
    return "maybe" if similar_titles(ta, tb) else None


def last_name(author: str) -> str:
    first = re.split(r",|&| et ", author or "")[0]
    words = normalize(first).split()
    return words[-1] if words else ""


def isbn13(raw: str | None) -> str | None:
    d = re.sub(r"[^0-9Xx]", "", raw or "").upper()
    if len(d) == 13:
        return d
    if len(d) == 10:
        core = "978" + d[:9]
        total = sum(int(c) * (3 if i % 2 else 1) for i, c in enumerate(core))
        return core + str((10 - total % 10) % 10)
    return None


def rec_key(isbn: str | None, title: str, author: str) -> str:
    """Identique à `recKey` côté app : ISBN-13, sinon « titre|nom »."""
    return isbn13(isbn) or f"{normalize(title)[:50]}|{normalize(author).split(' ')[-1] if author else ''}"


CHUNK_CHARS = 350  # le modèle lit au plus 128 tokens (≈ 500 caractères en français), en-tête compris
HEAD_CHARS = 120   # mesuré avec le tokenizer du modèle : en-tête 120 + morceau 350 ≈ 120 tokens au plus
MAX_CHUNKS = 4     # ≈ 1 400 caractères de résumé : au-delà, les 4e de couverture répètent ou citent la presse
CHUNKING = f"chunks{CHUNK_CHARS}x{MAX_CHUNKS}h{HEAD_CHARS}"  # fait partie de la version des vecteurs


def book_chunks(title: str, author: str, categories: list[str] | None, summary: str | None) -> list[str]:
    """Textes à vectoriser pour un livre, chacun assez court pour être lu en entier par le modèle.

    Le modèle tronque silencieusement au-delà de 128 tokens : un seul texte de 2 000 caractères n'en lisait
    qu'un quart. On découpe donc le résumé en morceaux (aux fins de phrase), chacun précédé de l'en-tête
    titre / auteur / thèmes ; le vecteur du livre est la moyenne des morceaux (voir `Embedder.embed`)."""
    head = ". ".join(p.strip() for p in [title or "", f"par {author}" if author else "", ", ".join(categories or [])] if p and p.strip())
    head = head[:HEAD_CHARS]  # titre + auteur + thèmes très longs : on garde la place pour le résumé
    sentences = re.split(r"(?<=[.!?…])\s+", re.sub(r"\s+", " ", summary or "").strip())
    pieces: list[str] = []
    cur = ""
    for s in filter(None, sentences):
        while len(s) > CHUNK_CHARS:  # phrase très longue : on coupe au dernier espace
            cut = s.rfind(" ", 0, CHUNK_CHARS)
            cut = cut if cut > 0 else CHUNK_CHARS
            if cur:
                pieces.append(cur)
                cur = ""
            pieces.append(s[:cut])
            s = s[cut:].strip()
        if cur and len(cur) + 1 + len(s) > CHUNK_CHARS:
            pieces.append(cur)
            cur = s
        else:
            cur = f"{cur} {s}".strip()
    if cur:
        pieces.append(cur)
    pieces = pieces[:MAX_CHUNKS]
    if not pieces:
        return [head]
    return [f"{head}. {p}" if head else p for p in pieces]
