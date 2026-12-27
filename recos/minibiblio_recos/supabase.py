"""Accès à la base via l'API REST de Supabase (PostgREST), avec la clé service_role.

La clé service_role contourne la RLS : elle ne doit vivre que dans les secrets GitHub,
jamais dans le code ni dans l'app."""

from __future__ import annotations

import json
import os
from typing import Any

from .http import session_with_retry


class Supabase:
    def __init__(self, url: str | None = None, key: str | None = None):
        self.url = (url or os.environ["SUPABASE_URL"]).rstrip("/") + "/rest/v1"
        key = key or os.environ["SUPABASE_SERVICE_ROLE_KEY"]
        self.s = session_with_retry()
        self.s.headers.update({"apikey": key, "Content-Type": "application/json"})
        # Ancien format (JWT « service_role ») : aussi en Authorization. Nouveau format « sb_secret_… » : apikey seul.
        if not key.startswith("sb_"):
            self.s.headers["Authorization"] = f"Bearer {key}"

    def select(self, table: str, columns: str, order: str = "id", **filters: str) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        start = 0
        while True:
            r = self.s.get(
                f"{self.url}/{table}",
                params={"select": columns, "order": order, **filters},  # ordre stable : pas de ligne sautée entre deux pages
                headers={"Range": f"{start}-{start + 999}"},
                timeout=60,
            )
            r.raise_for_status()
            batch = r.json()
            rows += batch
            if len(batch) < 1000:
                return rows
            start += 1000

    def update(self, table: str, match: dict[str, str], values: dict[str, Any]) -> None:
        params = {k: f"eq.{v}" for k, v in match.items()}
        r = self.s.patch(f"{self.url}/{table}", params=params, data=json.dumps(values), timeout=60)
        r.raise_for_status()

    def delete(self, table: str, **filters: str) -> None:
        r = self.s.delete(f"{self.url}/{table}", params=filters, timeout=60)
        r.raise_for_status()

    def insert(self, table: str, rows: list[dict[str, Any]]) -> None:
        if not rows:
            return
        r = self.s.post(
            f"{self.url}/{table}",
            data=json.dumps(rows),
            headers={"Prefer": "resolution=merge-duplicates,return=minimal"},
            timeout=60,
        )
        r.raise_for_status()


def parse_vector(v: Any) -> list[float] | None:
    """pgvector arrive en texte « [0.1,0.2,…] » via l'API REST."""
    if v is None:
        return None
    if isinstance(v, str):
        return json.loads(v)
    return list(v)


def format_vector(v) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in v) + "]"
