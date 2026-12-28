"""Normalisation de texte et clés de dédoublonnage (mêmes règles que l'app TypeScript)."""

from __future__ import annotations

import re
import unicodedata


def normalize(s: str | None) -> str:
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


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
