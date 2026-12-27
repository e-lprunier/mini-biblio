/** Traduction des erreurs de Supabase Auth (renvoyées en anglais) et champ auquel les rattacher. */

export type AuthField = "email" | "password" | "captcha" | "form";
export type AuthMessage = { field: AuthField; text: string };

type MaybeAuthError = { code?: string; status?: number; message?: string } | null | undefined;

const ACCOUNT_EXISTS: AuthMessage = { field: "email", text: "Un compte existe déjà avec cet e-mail. Connecte-toi ou réinitialise ton mot de passe." };

const BY_CODE: Record<string, AuthMessage> = {
  invalid_credentials: { field: "password", text: "E-mail ou mot de passe incorrect." },
  user_already_exists: ACCOUNT_EXISTS,
  email_exists: ACCOUNT_EXISTS,
  email_address_invalid: { field: "email", text: "Cette adresse e-mail n'est pas valide." },
  email_not_confirmed: { field: "email", text: "Confirme d'abord ton adresse : ouvre le lien reçu par e-mail." },
  weak_password: { field: "password", text: "Mot de passe trop faible : 8 caractères minimum." },
  same_password: { field: "password", text: "Choisis un mot de passe différent de l'ancien." },
  captcha_failed: { field: "captcha", text: "La vérification anti-robot a échoué. Réessaie." },
  over_email_send_rate_limit: { field: "form", text: "Trop d'e-mails envoyés. Réessaie dans quelques minutes." },
  over_request_rate_limit: { field: "form", text: "Trop de tentatives. Réessaie dans quelques minutes." },
  signup_disabled: { field: "form", text: "Les inscriptions sont fermées pour le moment." },
  otp_expired: { field: "form", text: "Ce lien a expiré ou a déjà servi. Demande un nouvel e-mail." },
};

export function authMessage(error: MaybeAuthError): AuthMessage {
  if (error?.code && BY_CODE[error.code]) return BY_CODE[error.code];
  if (error?.status === 429) return BY_CODE.over_request_rate_limit;
  const m = error?.message?.toLowerCase() ?? "";
  if (m.includes("captcha")) return BY_CODE.captcha_failed;
  if (m.includes("password") && m.includes("character")) return BY_CODE.weak_password;
  if (m.includes("fetch") || m.includes("network")) return { field: "form", text: "Connexion impossible. Vérifie ton réseau et réessaie." };
  return { field: "form", text: "Une erreur est survenue. Réessaie dans un instant." };
}
