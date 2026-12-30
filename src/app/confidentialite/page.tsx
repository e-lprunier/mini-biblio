import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Confidentialité" };

const CONTACT = "prunier.louis1@gmail.com";

export default function Confidentialite() {
  return (
    <LegalPage title="Politique de confidentialité" updated="30 décembre 2026">
      <p>
        Mini-biblio est une bibliothèque personnelle en ligne, gratuite et sans publicité, éditée à titre personnel par
        Louis Prunier. Cette page explique quelles données sont utilisées et pourquoi.
      </p>

      <h2>Données collectées</h2>
      <ul>
        <li><strong>Compte :</strong> votre adresse e-mail. Avec « Continuer avec Google », Google nous transmet aussi votre nom et votre photo de profil : ils ne sont pas recopiés dans votre profil Mini-biblio. Aucun autre accès à votre compte Google n&apos;est demandé.</li>
        <li><strong>Profil :</strong> le pseudo, le nom affiché, la bio et le choix public ou privé que vous renseignez.</li>
        <li><strong>Photo de profil :</strong> si vous en choisissez une, elle est réduite à 256 × 256 pixels dans votre navigateur avant l&apos;envoi, puis enregistrée chez Supabase. Elle est visible, comme votre nom, par vos amis, par les personnes qui ouvrent votre lien d&apos;invitation ou votre profil public, et dans la recherche par pseudo. Quiconque connaît son adresse peut l&apos;afficher. Une nouvelle photo remplace l&apos;ancienne, « Retirer » l&apos;efface, et elle est supprimée avec votre compte.</li>
        <li><strong>Bibliothèque :</strong> les livres que vous ajoutez, leur statut, vos notes, vos avis et la page atteinte dans vos lectures en cours (elle n&apos;apparaît pas dans le fil de vos amis).</li>
        <li><strong>Citations et notes de lecture :</strong> les passages que vous recopiez, avec la page et votre note. Ils restent privés : ni vos amis ni les visiteurs de votre page publique ne les voient.</li>
        <li><strong>Prêts :</strong> le prénom ou le nom que vous saisissez pour la personne à qui vous prêtez un livre, et les dates de prêt et de retour. Ces informations restent privées ; la personne n&apos;est pas contactée. Ne saisissez que ce dont vous avez besoin pour vous en souvenir.</li>
        <li><strong>Objectif de lecture :</strong> le nombre de livres que vous vous fixez pour l&apos;année, si vous en choisissez un. Il est enregistré avec votre profil et n&apos;est pas affiché sur votre page publique.</li>
        <li><strong>Recommandations :</strong> les suggestions calculées à partir de vos livres et celles que vous écartez.</li>
        <li><strong>Amis :</strong> les demandes d&apos;ami envoyées et reçues, vos amis, les lecteurs que vous bloquez, et un lien d&apos;invitation personnel. Un refus est conservé 30 jours, sans que l&apos;autre lecteur en soit informé, pour empêcher une nouvelle demande.</li>
        <li><strong>Photos de couverture et Premium :</strong> le nombre de photos envoyées (100 par mois, réservé à Premium), votre formule (gratuite ou Premium), son statut et sa date de fin, et, si vous la demandez, votre inscription à « Me prévenir au lancement ». Les photos elles-mêmes ne sont pas conservées. Le fait d&apos;être Premium (et lui seul : ni la formule, ni la date) est visible par ceux qui voient votre profil, sous forme d&apos;un badge, et vos amis le voient dans leur fil quand vous devenez Premium.</li>
        <li><strong>Fil d&apos;activité :</strong> quand vous commencez un livre, le terminez (avec votre note) ou l&apos;ajoutez à votre wishlist, un événement est enregistré pour vos amis : titre, auteur, couverture et note. Le texte de vos avis n&apos;y figure jamais. Les livres importés en lot et les lectures anciennes n&apos;y apparaissent pas.</li>
      </ul>
      <p>
        Aucun cookie n&apos;est déposé à des fins publicitaires ou de mesure. Pour savoir quelles pages sont utilisées,
        le site compte les visites de façon agrégée avec Vercel Web Analytics : pas de cookie, pas d&apos;identifiant
        conservé d&apos;un jour à l&apos;autre, et aucune donnée de votre bibliothèque n&apos;est transmise.
      </p>
      <p>Le scanner lit le code-barres directement dans votre navigateur : l&apos;image de la caméra n&apos;est ni envoyée ni enregistrée. Seule une photo que vous choisissez d&apos;envoyer pour « Ajouter par photo » quitte votre appareil (voir Anthropic ci-dessous).</p>

      <h2>Utilisation</h2>
      <p>
        Ces données servent uniquement à faire fonctionner le service : afficher votre bibliothèque, la synchroniser entre
        vos appareils, vous proposer des recommandations, la partager avec vos amis et, si vous rendez votre profil public, la montrer aux autres
        lecteurs. Elles ne sont ni vendues, ni louées, ni utilisées pour de la publicité.
      </p>

      <h2>Visibilité</h2>
      <p>
        Par défaut, votre bibliothèque n&apos;est visible que par vous et par vos amis. Une amitié est réciproque : elle
        n&apos;existe que si vous acceptez la demande. Vos amis voient alors vos livres, leur statut, vos notes et vos avis,
        même si votre profil est privé, ainsi que votre fil d&apos;activité. Vous pouvez retirer un ami à tout moment,
        sans qu&apos;il en soit prévenu.
      </p>
      <p>
        Si vous passez votre profil en public, votre pseudo, votre nom affiché, votre photo, votre bio et vos livres
        deviennent visibles par toute personne disposant du lien. Vous pouvez le repasser en privé à tout moment depuis la
        page Profil.
      </p>
      <p>
        Pour qu&apos;on puisse vous ajouter en ami, la recherche par pseudo affiche votre pseudo, votre nom affiché et votre
        photo, jamais vos livres. Les pseudos attribués automatiquement à l&apos;inscription (« lecteur_… ») n&apos;y
        apparaissent pas. Votre lien d&apos;invitation montre votre nom et votre photo à qui l&apos;ouvre. Un lecteur que
        vous bloquez ne peut plus vous trouver, voir votre profil ni vous envoyer de demande.
      </p>

      <h2>Hébergement et services tiers</h2>
      <ul>
        <li><strong>Supabase</strong> (base de données, connexion et stockage des photos de profil), hébergé dans l&apos;Union européenne (Paris).</li>
        <li><strong>Vercel</strong> (hébergement du site et mesure d&apos;audience agrégée, sans cookie).</li>
        <li><strong>Cloudflare Turnstile</strong> (vérification anti-robot) sur les formulaires de connexion, d&apos;inscription et de mot de passe oublié : Cloudflare analyse des signaux techniques du navigateur pour distinguer un humain d&apos;un robot, sans cookie publicitaire.</li>
        <li><strong>Resend</strong> (envoi des e-mails) : quand vous créez un compte ou demandez un nouveau mot de passe, votre adresse e-mail et le lien à usage unique lui sont transmis pour vous envoyer le message. Aucun e-mail publicitaire n&apos;est envoyé.</li>
        <li><strong>Google</strong>, si vous choisissez la connexion avec Google.</li>
        <li><strong>Anthropic (Claude)</strong>, seulement si vous ajoutez un livre par photo : la photo, réduite dans votre navigateur, lui est envoyée pour la seule identification du livre (titre, auteur, ISBN), sans votre nom ni votre adresse e-mail. Mini-biblio ne la conserve pas : elle n&apos;est ni enregistrée ni journalisée, seul le nombre de photos envoyées est compté. Anthropic la traite selon ses <a href="https://www.anthropic.com/legal/commercial-terms" className="text-brass underline underline-offset-4">conditions commerciales</a> et sa <a href="https://www.anthropic.com/legal/privacy" className="text-brass underline underline-offset-4">politique de confidentialité</a>, qui excluent l&apos;entraînement de ses modèles sur ces données.</li>
        <li><strong>Stripe</strong>, quand l&apos;abonnement Premium sera ouvert (il ne l&apos;est pas encore) : le paiement se fera sur une page Stripe ; vos coordonnées bancaires ne passeront jamais par Mini-biblio, qui ne recevra que l&apos;identifiant client Stripe, l&apos;état de l&apos;abonnement et sa date de fin.</li>
        <li><strong>Google Books, BnF et Open Library :</strong> les titres et ISBN que vous recherchez, ainsi que le nom et l&apos;auteur de vos sagas en cours pour trouver le tome suivant (une fois par semaine au plus), leur sont envoyés pour retrouver les informations des livres, sans aucune donnée personnelle.</li>
        <li><strong>GitHub :</strong> le calcul des recommandations tourne chaque nuit sur les serveurs de GitHub Actions. Il lit les titres, auteurs, thèmes et résumés de vos livres, ainsi que vos statuts et vos notes, pour calculer vos suggestions ; rien n&apos;y est conservé après le calcul et les journaux n&apos;affichent ni titre ni adresse. GitHub conserve aussi la sauvegarde de la base, faite chaque nuit : elle est chiffrée avant d&apos;être envoyée, ne peut être ouverte qu&apos;avec une clé gardée hors ligne par l&apos;éditeur, et chaque sauvegarde est effacée au bout de 30 jours.</li>
      </ul>

      <h2>Conservation et suppression</h2>
      <p>
        Vos données sont conservées tant que votre compte existe. Vous pouvez supprimer vos livres à tout moment dans
        l&apos;application. Pour supprimer votre compte, utilisez « Supprimer mon compte » en bas de la page Profil :
        votre compte, votre profil, vos livres, vos citations, vos prêts, vos recommandations, vos amitiés, votre fil d&apos;activité, votre abonnement et votre compteur de photos sont effacés immédiatement (un abonnement payant en cours doit d&apos;abord être résilié). Une copie chiffrée peut subsister
        jusqu&apos;à 30 jours dans les sauvegardes, le temps qu&apos;elles soient effacées ; elles ne servent qu&apos;à reconstruire le service après un incident. Si vous ne pouvez plus vous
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
