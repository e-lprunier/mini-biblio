/* eslint-disable @next/next/no-img-element */
export function Avatar({ url, name, size = 64 }: { url: string | null; name: string; size?: number }) {
  const initial = (name || "?").trim().charAt(0).toUpperCase();
  return url ? (
    <img src={url} alt="" width={size} height={size} referrerPolicy="no-referrer" className="shrink-0 rounded-full object-cover ring-2 ring-brass/50" style={{ width: size, height: size }} />
  ) : (
    <span
      className="gilt flex shrink-0 items-center justify-center rounded-full bg-leather ring-2 ring-brass/50"
      style={{ width: size, height: size, fontSize: size * 0.45 }}
    >
      {initial}
    </span>
  );
}
