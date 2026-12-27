"""Session HTTP commune (Google Books et Supabase) avec nouvelles tentatives sur les erreurs passagères."""

from __future__ import annotations

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

# Quota par minute dépassé ou panne passagère : jusqu'à 4 nouvelles tentatives espacées (1, 2, 4, 8 s),
# en respectant l'en-tête Retry-After. Au-delà, l'erreur remonte au lieu de passer pour « aucun résultat ».
# Toutes les méthodes sont retentées : nos requêtes sont rejouables sans effet de bord
# (lectures, patch par id, delete filtré, upsert sur la clé primaire).
RETRY = Retry(total=4, backoff_factor=1, status_forcelist=(429, 500, 502, 503, 504), allowed_methods=None, respect_retry_after_header=True)


def session_with_retry() -> requests.Session:
    s = requests.Session()
    s.mount("https://", HTTPAdapter(max_retries=RETRY))
    return s
