/** Moment signature : la couverture d'un livre ajouté file vers l'onglet où il est rangé (< 600 ms).
    Rien ne bouge si le lecteur a demandé moins d'animations, ou si l'onglet n'est pas visible. */
export async function flyToShelf(from: HTMLElement | null, tab: "/" | "/wishlist"): Promise<void> {
  if (!from || typeof window === "undefined") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const target = [...document.querySelectorAll<HTMLElement>(`[data-shelf-target="${tab}"]`)].find((el) => el.getClientRects().length && el.offsetParent);
  if (!target) return;
  const a = from.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const ghost = from.cloneNode(true) as HTMLElement;
  Object.assign(ghost.style, {
    position: "fixed",
    left: `${a.left}px`,
    top: `${a.top}px`,
    width: `${a.width}px`,
    height: `${a.height}px`,
    margin: "0",
    zIndex: "60",
    pointerEvents: "none",
    transformOrigin: "center",
  });
  ghost.setAttribute("aria-hidden", "true");
  document.body.appendChild(ghost);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const scale = Math.max(0.12, Math.min(b.width / a.width, 0.3));
  try {
    await ghost.animate(
      [
        { transform: "translate(0, 0) scale(1) rotate(0deg)", opacity: 1 },
        { transform: `translate(${dx * 0.45}px, ${dy * 0.3 - 40}px) scale(${(1 + scale) / 2}) rotate(-6deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${dx}px, ${dy}px) scale(${scale}) rotate(0deg)`, opacity: 0.2 },
      ],
      { duration: 520, easing: "cubic-bezier(0.45, 0, 0.2, 1)" },
    ).finished;
  } catch {
    /* animation interrompue */
  } finally {
    ghost.remove();
  }
  target.classList.remove("shelf-glow");
  void target.offsetWidth; // relance l'animation si elle vient de jouer
  target.classList.add("shelf-glow");
  setTimeout(() => target.classList.remove("shelf-glow"), 700);
}
