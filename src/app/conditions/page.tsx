import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Conditions d'utilisation" };

export default function Conditions() {
  return (
    <LegalPage title="Conditions d'utilisation" updated="30 décembre 2026">
      <p>
        Mini-biblio est un projet personnel, gratuit pour l&apos;essentiel, fourni « en l&apos;état », sans garantie de disponibilité. En créant
        un compte, vous acceptez ces conditions.
      </p>

      <h2>Votre compte</h2>
      <p>
        Vous êtes responsable de votre compte et de ce que vous publiez : pseudo, bio, avis. Pas de contenu illégal,
        injurieux ou portant atteinte aux droits d&apos;autrui sur un profil public. Un compte qui ne respecte pas ces
        règles peut être suspendu.
      </p>

      <h2>Contenus des livres</h2>
      <p>
        Les couvertures, résumés et informations des livres proviennent de Google Books, de la BnF et d&apos;Open Library,
        et restent la propriété de leurs auteurs et éditeurs. Les liens d&apos;achat (Fnac, Amazon, Paris Librairies)
        renvoient vers des sites tiers, sans affiliation.
      </p>

      <h2>Usage raisonnable</h2>
      <p>
        Les recherches et recommandations sont limitées pour éviter les abus. N&apos;essayez pas de contourner ces limites
        ni d&apos;accéder aux données d&apos;autres utilisateurs.
      </p>

      <h2>Ajout par photo et Premium</h2>
      <p>
        L&apos;ajout d&apos;un livre par photo est limité : 3 photos offertes par compte, puis 100 par mois civil (heure de
        Paris, remise à zéro le 1er) avec l&apos;offre Premium. Une photo dont la lecture échoue n&apos;est pas décomptée. Le scan
        du code-barres et la recherche restent gratuits et sans ce quota.
      </p>
      <p>
        L&apos;abonnement Premium (3 € par mois ou 25 € par an) n&apos;est pas encore ouvert : aucun paiement n&apos;est possible
        aujourd&apos;hui. Avant son ouverture, des conditions générales de vente (prix, durée, renouvellement, résiliation,
        droit de rétractation) seront publiées ici.
      </p>

      <h2>Données personnelles</h2>
      <p>
        Voir la <Link href="/confidentialite" className="text-brass-light underline underline-offset-4">politique de confidentialité</Link>.
      </p>

      <h2>Évolution</h2>
      <p>Ces conditions peuvent évoluer ; la date de mise à jour figure en haut de la page.</p>
    </LegalPage>
  );
}
