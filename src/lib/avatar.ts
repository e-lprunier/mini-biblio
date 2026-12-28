/** Photo de profil : vérifiée et réduite dans le navigateur avant l'envoi (bucket « avatars », migration 0010). */

export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const AVATAR_PX = 256;
/** Taille maximale du fichier envoyé (même limite que le bucket). */
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
/** Photo choisie : au-delà, on refuse avant même de la décoder (une photo de téléphone fait 2 à 6 Mo). */
export const SOURCE_MAX_BYTES = 15 * 1024 * 1024;

/** Message d'erreur en français, ou null si le fichier choisi est acceptable. */
export function checkAvatarSource(file: { type: string; size: number }): string | null {
  if (!(AVATAR_TYPES as readonly string[]).includes(file.type)) return "Choisis une image JPEG, PNG ou WebP.";
  if (file.size > SOURCE_MAX_BYTES) return "Cette image est trop lourde (15 Mo au plus).";
  return null;
}

/** Recadre au centre en carré de 256 px et encode en WebP (JPEG si le navigateur ne sait pas encoder le WebP). */
export async function toAvatar(file: Blob): Promise<{ blob: Blob; ext: "webp" | "jpg" }> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = AVATAR_PX;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
  bmp.close();
  const encode = (type: string) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, type, 0.85));
  const webp = await encode("image/webp");
  const blob = webp?.type === "image/webp" ? webp : await encode("image/jpeg");
  if (!blob) throw new Error("encodage impossible");
  if (blob.size > AVATAR_MAX_BYTES) throw new Error("image trop lourde");
  return { blob, ext: blob.type === "image/webp" ? "webp" : "jpg" };
}
