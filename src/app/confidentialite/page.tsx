import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Confidentialité" };

const CONTACT = "prunier.louis1@gmail.com";

export default function Confidentialite() {
  return (
    <LegalPage title="Politique de confidentialité" updated="27 décembre 2026">
      <p>
        Mini-biblio est une bibliothèque personnelle en ligne, gratuite et sans publicité, éditée à titre personnel par
        Louis Prunier. Cette page explique quelles données sont utilisées et pourquoi.
      </p>

      <h2>Données collectées</h2>
      <ul>
        <li><strong>Compte :</strong> votre adresse e-mail. Avec « Continuer avec Google », Google nous transmet aussi votre nom et votre photo de profil : ils ne sont pas recopiés dans votre profil Mini-biblio. Aucun autre accès à votre compte Google n&apos;est demandé.</li>
        <li><strong>Profil :</strong> le pseudo, le nom affiché, la bio et le choix public ou privé que vous renseignez.</li>
        <li><strong>Bibliothèque :</strong> les livres que vous ajoutez, leur statut, vos notes et vos avis.</li>
        <li><strong>Recommandations :</strong> les suggestions calculées à partir de vos livres et celles que vous écartez.</li>
      </ul>
      <p>
        Aucun cookie n&apos;est déposé à des fins publicitaires ou de mesure. Pour savoir quelles pages sont utilisées,
        le site compte les visites de façon agrégée avec Vercel Web Analytics : pas de cookie, pas d&apos;identifiant
        conservé d&apos;un jour à l&apos;autre, et aucune donnée de votre bibliothèque n&apos;est transmise.
      </p>
      <p>La caméra ne sert qu&apos;à lire le code-barres : aucune image n&apos;est envoyée ni enregistrée.</p>

      <h2>Utilisation</h2>
      <p>
        Ces données servent uniquement à faire fonctionner le service : afficher votre bibliothèque, la synchroniser entre
        vos appareils, vous proposer des recommandations et, si vous rendez votre profil public, le montrer aux autres
        lecteurs. Elles ne sont ni vendues, ni louées, ni utilisées pour de la publicité.
      </p>

      <h2>Visibilité</h2>
      <p>
        Par défaut, votre bibliothèque n&apos;est visible que par vous. Si vous passez votre profil en public, votre
        pseudo, votre nom affiché, votre photo, votre bio et vos livres deviennent visibles par toute personne disposant du
        lien. Vous pouvez le repasser en privé à tout moment depuis la page Profil.
      </p>

      <h2>Hébergement et services tiers</h2>
      <ul>
        <li><strong>Supabase</strong> (base de données et connexion), hébergé dans l&apos;Union européenne (Paris).</li>
        <li><strong>Vercel</strong> (hébergement du site et mesure d&apos;audience agrégée, sans cookie).</li>
        <li><strong>Cloudflare Turnstile</strong> (vérification anti-robot) sur les formulaires de connexion, d&apos;inscription et de mot de passe oublié : Cloudflare analyse des signaux techniques du navigateur pour distinguer un humain d&apos;un robot, sans cookie publicitaire.</li>
        <li><strong>Google</strong>, si vous choisissez la connexion avec Google.</li>
        <li><strong>Google Books, BnF et Open Library :</strong> les titres et ISBN que vous recherchez leur sont envoyés pour retrouver les informations des livres, sans aucune donnée personnelle.</li>
      </ul>

      <h2>Conservation et suppression</h2>
      <p>
        Vos données sont conservées tant que votre compte existe. Vous pouvez supprimer vos livres à tout moment dans
        l&apos;application. Pour supprimer votre compte, utilisez « Supprimer mon compte » en bas de la page Profil :
        votre compte, votre profil, vos livres et vos recommandations sont effacés immédiatement. Une copie peut subsister
        quelques jours dans les sauvegardes automatiques de l&apos;hébergeur, le temps qu&apos;elles soient remplacées. Si vous ne pouvez plus vous
        connecter, écrivez à{" "}
        <a href={`mailto:${CONTACT}`} className="text-brass-light underline underline-offset-4">{CONTACT}</a> :
        la suppression est faite sous 30 jours.
      </p>

      <h2>Vos droits</h2>
      <p>
        Conformément au RGPD, vous pouvez accéder à vos données, les corriger, les supprimer, vous opposer à leur
        traitement ou en demander une copie, en écrivant à{" "}
        <a href={`mailto:${CONTACT}`} className="text-brass-light underline underline-offset-4">{CONTACT}</a>. Vous
        pouvez aussi adresser une réclamation à la CNIL (cnil.fr).
      </p>
    </LegalPage>
  );
}
