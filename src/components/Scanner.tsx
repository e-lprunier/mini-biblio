"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";

const onVisibility = (cb: () => void) => {
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
};

/** Lecture du code-barres EAN-13 (ISBN 978/979) via la caméra arrière.
    `ignore` : ISBN déjà refusé, que la caméra ne doit pas relire en boucle (elle continue de chercher un autre code). */
export function Scanner({ onIsbn, paused, ignore }: { onIsbn: (isbn: string) => void; paused?: boolean; ignore?: string | null }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const cb = useRef(onIsbn);
  const ignored = useRef(ignore);
  useEffect(() => {
    cb.current = onIsbn;
    ignored.current = ignore;
  }, [onIsbn, ignore]);
  // App en arrière-plan : on coupe la caméra (voyant éteint, batterie), elle repart au retour.
  const visible = useSyncExternalStore(onVisibility, () => document.visibilityState === "visible", () => true);

  useEffect(() => {
    if (paused || !visible) return;
    let controls: IScannerControls | null = null;
    let stopped = false;
    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13]);
    const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });

    reader
      .decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } } },
        video.current!,
        (result) => {
          const text = result?.getText();
          if (text && /^97[89]\d{10}$/.test(text) && text !== ignored.current && !stopped) {
            stopped = true;
            navigator.vibrate?.(60);
            controls?.stop();
            cb.current(text);
          }
        },
      )
      .then((c) => {
        controls = c;
        if (stopped) c.stop();
      })
      .catch((e: unknown) => {
        const name = e instanceof Error ? e.name : "";
        setError(
          name === "NotAllowedError"
            ? "Accès à la caméra refusé. Autorise-le dans les réglages du navigateur, ou tape l'ISBN ci-dessous."
            : "Caméra indisponible sur cet appareil. Tape l'ISBN ci-dessous ou utilise la recherche.",
        );
      });

    return () => {
      stopped = true;
      controls?.stop();
    };
  }, [paused, visible]);

  return (
    <div className={`${error ? "" : "viewfinder "}relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-black ring-1 ring-brass/30`}>
      <video ref={video} className="h-full w-full object-cover" muted playsInline />
      <div className="pointer-events-none absolute inset-[18%_10%] rounded-xl border-2 border-brass/70 shadow-[0_0_0_999px_rgba(10,6,3,0.45)]" />
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-wood-950/90 p-6 text-center text-parchment-dim">
          {error}
        </div>
      )}
    </div>
  );
}
