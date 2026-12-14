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


def book_text(title: str, author: str, categories: list[str] | None, summary: str | None) -> str:
    """Texte vectorisé : le résumé porte l'essentiel du sens, titre et thèmes aident quand il est court."""
    parts = [title or "", f"par {author}" if author else "", ", ".join(categories or []), summary or ""]
    return ". ".join(p.strip() for p in parts if p and p.strip())[:2000]
