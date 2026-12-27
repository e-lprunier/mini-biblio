"use client";

import { useEffect, useRef, useState } from "react";
import { AtSign, Check, Loader2 } from "lucide-react";
import { useLibrary } from "@/lib/library";
import { isDefaultUsername, usernameAvailable } from "@/lib/friends";

type Check = "libre" | "pris" | "invalide" | "actuel" | null;

/** Choix du pseudo, proposé tant que le lecteur garde son pseudo par défaut (« lecteur_xxxxxxxx »). */
export function PseudoChooser({ title = "Choisis ton pseudo" }: { title?: string }) {
  const { mode, profile, saveProfile } = useLibrary();
  const [value, setValue] = useState("");
  const [check, setCheck] = useState<Check>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const clean = value.trim().toLowerCase();

  useEffect(() => {
    const id = ++seq.current;
    if (clean.length < 3) return;
    const t = setTimeout(() => {
      usernameAvailable(clean)
        .then((r) => id === seq.current && setCheck(r))
        .catch(() => id === seq.current && setCheck(null));
    }, 300);
    return () => clearTimeout(t);
  }, [clean]);

  if (mode !== "cloud" || !profile) return null;
  if (saved)
    return (
      <p className="panel flex items-center justify-center gap-2 p-4 text-parchment" role="status">
        <Check size={18} className="text-brass" /> Tu es désormais @{saved}
      </p>
    );
  if (!isDefaultUsername(profile.username)) return null;

  const status = clean.length < 3 ? null : check;
  async function save() {
    setSaving(true);
    setError(null);
    const err = await saveProfile({ username: clean });
    setSaving(false);
    if (err) setError(err);
    else setSaved(clean);
  }

  return (
    <section className="panel space-y-3 p-5">
      <h2 className="text-lg text-parchment">{title}</h2>
      <p className="text-sm text-parchment-dim">
        Tes amis te trouveront grâce à lui. Tu pourras le changer plus tard dans ton profil.
      </p>
      <label className="relative block">
        <span className="sr-only">Pseudo</span>
        <AtSign size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-parchment-mute" />
        <input
          value={value}
          onChange={(e) => {
            setValue(e.target.value.replace(/\s/g, ""));
            setCheck(null);
          }}
          maxLength={30}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="ex. marie.lit"
          aria-describedby="pseudo-etat"
          className="field !pl-9"
        />
      </label>
      <p id="pseudo-etat" className="min-h-5 text-sm" aria-live="polite">
        {clean.length > 0 && clean.length < 3 && <span className="text-parchment-mute">3 caractères au moins.</span>}
        {status === null && clean.length >= 3 && <Loader2 size={14} className="inline animate-spin text-brass" />}
        {status === "libre" && <span className="text-brass-light">Disponible</span>}
        {status === "actuel" && <span className="text-parchment-mute">C&apos;est déjà ton pseudo.</span>}
        {status === "pris" && <span className="text-alert">Déjà pris.</span>}
        {status === "invalide" && <span className="text-alert">Minuscules, chiffres, « . » ou « _ » seulement (30 au plus).</span>}
      </p>
      {error && (
        <p role="alert" className="text-sm text-alert">
          {error}
        </p>
      )}
      <button onClick={save} disabled={status !== "libre" || saving} className="btn-brass w-full py-2.5 disabled:opacity-50">
        {saving ? "Enregistrement…" : "Choisir ce pseudo"}
      </button>
    </section>
  );
}
