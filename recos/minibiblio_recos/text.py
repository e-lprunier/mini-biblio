"""Normalisation de texte et clés de dédoublonnage (mêmes règles que l'app TypeScript)."""

from __future__ import annotations

import re
import unicodedata


def normalize(s: str | None) -> str:
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def core_title(title: str) -> str:
    """Titre sans sous-titre : « Le Prince — Édition prestige » → « le prince »."""
    return normalize(re.split(r"\s[:—–-]\s|\s\(", title or "")[0])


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
