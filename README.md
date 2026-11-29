# Suivi des travaux

Application de suivi des marchés publics de travaux : intervenants, délais et ordres de service, PV de réunion,
attachements, documents à fournir, BPDE, état physique, décomptes, révision des prix et retenue de garantie.

- **Front** : Next.js 16 (App Router, React 19, Tailwind CSS 4)
- **Base de données, authentification, fichiers** : Supabase (Postgres + RLS, Auth, Storage)
- **Assistance documentaire** : IA appelée uniquement côté serveur — OpenRouter (modèles gratuits) ou Claude (API Anthropic)

## Mise en route

1. Créez un projet sur [supabase.com](https://supabase.com).
2. Appliquez le schéma : exécutez **dans l'ordre** les fichiers de `supabase/migrations/` dans l'éditeur SQL du projet,
   ou avec la CLI : `supabase link --project-ref <ref>` puis `supabase db push`.
   Le script crée les tables, la sécurité par ligne (chaque utilisateur ne voit que ses données), le journal d'activité
   et le bucket privé `scans` (modèles de documents). **Après chaque mise à jour de l'application, appliquez les nouveaux fichiers**
   de `supabase/migrations/` : sans cela, les fonctions ajoutées affichent « Base de données à mettre à jour ».
3. Dans Supabase > Authentication > URL Configuration, ajoutez aux « Redirect URLs » `http://localhost:3000/auth/callback` et
   `http://localhost:3000/auth/recuperation` (et les mêmes adresses pour l'URL de production, ou `https://votre-site/auth/**`).
   La première sert à la confirmation de l'adresse e-mail, la seconde au lien « Mot de passe oublié ».
   Le dernier fichier, `…_droits_api.sql`, accorde à l'application l'accès aux tables : Supabase ne le fait plus automatiquement
   (projets créés depuis le 30 mai 2026, tous les projets depuis le 30 octobre 2026). Sans lui, l'application affiche
   « permission denied for table … ». Il peut être relancé sans risque.
4. Copiez `.env.example` en `.env.local` et renseignez les clés.
5. Lancez :

```bash
npm install
npm run dev
```

Tests des calculs : `npm test`.

## Organisation

| Dossier | Contenu |
|---|---|
| `src/lib/calculs.ts` | Moteur de calcul pur et testé : délais, BPDE, rapprochement, état physique, décompte, K, retenue |
| `src/lib/donnees.ts` | Accès Supabase côté navigateur (lecture d'un dossier, CRUD, fichiers) |
| `src/lib/excel.ts` | Lecture des fichiers Excel (BPDE, attachements) avec détection des en-têtes |
| `src/lib/ia.ts` | Fonctions d'IA (prompts, lecture par lots, fusion) et choix du fournisseur |
| `src/lib/iaOpenRouter.ts`, `src/lib/openrouterModeles.ts` | Appel à OpenRouter, choix des modèles gratuits, lecture des réponses |
| `src/lib/iaAnthropic.ts` | Appel à Claude (API Anthropic) |
| `src/lib/scan.ts`, `src/lib/scanValeurs.ts` | Lecture d'un document scanné dans le navigateur (texte, ou pages en images) et envoi à l'IA par lots, sans dépôt de fichier |
| `src/components/DocumentsScannes.tsx` | Zone « Documents scannés » sous chaque onglet (table `pieces_jointes`) |
| `src/lib/fichiers.ts` | Taille maximale, type des fichiers déposés, messages d'erreur du stockage |
| `src/app/api/ia/*` | Routes serveur : paramètres et documents depuis le CPS, documents depuis un attachement, lecture du bordereau, création de modèle, état |
| `src/components/onglets/*` | Les dix onglets de la fiche marché |
| `supabase/migrations/` | Schéma SQL, RLS, triggers, stockage |

## Règles de calcul

| Résultat | Règle |
|---|---|
| Fin des travaux | Date d'effet de l'OS de démarrage (à défaut, date de début du marché) + délai en mois + jours d'arrêt (OS d'arrêt → OS de reprise ; un arrêt non repris court jusqu'à aujourd'hui) + jours de prolongation |
| Délai écoulé | Part du délai (hors arrêts) déjà écoulée |
| Avancement physique | Par ligne BPDE : quantité exécutée / quantité marché, plafonnée à 100 %, pondérée par la valeur de la ligne. Attachements additionnés, ou dernier attachement si « cumulatifs » ; attachements rejetés exclus |
| Rapprochement | Ligne d'attachement → BPDE par n° de prix, puis par désignation normalisée (sans accents, casse ni ponctuation) |
| Avancement financier | Σ décomptes (travaux + révision) / montant TTC du marché |
| Retenue de garantie | taux × cumul payé, plafonnée à un % du montant du marché (10 % et 7 % par défaut, modifiables) ; nulle si « remplacée par une caution » |
| Pénalités de retard | taux (‰ du montant TTC par jour) × jours de retard non exonérés, limitées au plafond (% du montant). Retard arrêté à la réception provisoire, à défaut à aujourd'hui. Aucun taux par défaut |
| Remboursement de l'avance | avance × part de l'avancement (cumul travaux TTC / montant) comprise entre le seuil de début et le seuil de fin, linéaire. 0 % et 100 % = au prorata |
| Projet de décompte | Quantités exécutées × prix BPDE (HT) + TVA − décomptes précédents = travaux de la période ; révision = travaux HT × (K − 1) ; net = travaux + révision − retenue − pénalités − remboursement d'avance de la période |
| Avenants | Montant actuel = montant initial + Σ variations des avenants (utilisé pour l'avancement financier, le plafond de retenue, l'avance) ; jours d'avenant ajoutés à la fin prévue ; alerte si le cumul dépasse le seuil saisi |
| Base des pénalités | Au choix : montant initial ou modifié par avenants, TTC ou HT |
| Réception définitive | Saisie, ou prévue = réception provisoire + délai de garantie ; alerte 60 jours avant |
| Coefficient K | K = partie fixe + Σ (part × indice actuel / indice de base), 3 indices maximum ; partie fixe = 1 − Σ parts |

## Hypothèses et limites

L'application ne connaît ni votre CPS, ni la version du CCAG-T applicable, ni vos procédures internes :

- prix unitaires du BPDE lus **hors taxes**, TVA 20 % par défaut (modifiable) ;
- retenue de garantie 10 % plafonnée à 7 % : valeurs de départ à vérifier ;
- formule de révision et indices à recopier depuis le CPS ;
- taux et plafond des pénalités, seuils de remboursement de l'avance : **à saisir d'après le CPS** (aucune valeur par défaut) ;
- autres déductions (frais, sanctions diverses) **non calculées** ;
- les résultats sont une aide à la préparation et au contrôle, **pas un décompte officiel**.

### Fonctions d'IA

- **Paramètres du CPS** (bouton dans la fiche marché) : propose délai, TVA, retenue et plafond, taux, plafond et base des pénalités,
  avance et seuils de remboursement, délai de garantie, indices de révision. Chaque valeur est accompagnée de l'article et d'une citation
  du CPS ; une valeur que le CPS ne fixe pas explicitement reste vide. Vous cochez ce qui est appliqué.
- **Depuis un attachement** : propose, par type de prestation, les documents à fournir (fiches techniques, méthodologies,
  PV d'essais, agréments, garanties…).
- **Depuis le CPS** (PDF, photos, Word .docx ou texte) : propose un document par exigence technique, avec l'article du CPS quand il
  est identifiable.
- **Bordereau des prix** (onglet BPDE) et **prestations d'un attachement** : un classeur Excel est lu directement ; un scan
  (PDF, photos) est transcrit par l'IA (numéro, désignation, unité, quantité, prix unitaire, prix total). Les lignes dont le prix
  total écrit diffère de quantité × prix unitaire sont signalées en rouge dans l'aperçu. Si les colonnes d'un classeur ne sont pas
  reconnues, sa lecture par l'IA est proposée.
- **Formulaires** (ordre de service, PV de réunion, garantie, avenant, décompte, attachement, intervenant, document, réserve) :
  « Scanner le document pour remplir » lit le document et remplit les champs, à vérifier avant d'enregistrer.
- **Documents scannés** (sous chaque onglet) : voir ci-dessous.

### Scanner sans conserver le fichier

Aucun document scanné n'est déposé dans Supabase : le fichier choisi (photo, PDF, Word, Excel, texte) est préparé **dans le
navigateur**, seul son contenu est envoyé à l'IA, et seules les **données extraites** sont enregistrées dans la base.

- PDF contenant du texte, Word, Excel, texte : le texte est extrait et envoyé par parties de 120 000 caractères ;
- PDF scanné ou photos : les pages sont converties en images allégées (1700 px, JPEG) et envoyées par 4 pages ;
- un document long demande donc plusieurs requêtes d'IA ; au-delà de 6, une confirmation est demandée ;
- le stockage Supabase ne sert plus qu'aux modèles de documents (Word / Excel de la bibliothèque).

Conséquence à connaître : sans fichier conservé, les données enregistrées sont la seule trace du document dans l'application.
Elles sont proposées à la relecture avant enregistrement ; l'original (papier ou fichier) est à archiver par ailleurs.
`NEXT_PUBLIC_CONSERVER_FICHIERS=1` rétablit le dépôt des fichiers (trombone par ligne, « Ajouter des fichiers » par onglet).

Rien n'est ajouté sans validation : la liste proposée est relue et cochée avant import. Ce sont des suggestions, à contrôler.
Une lecture de scan peut comporter des erreurs de chiffres : le bordereau importé est à pointer sur le document signé.

Ces fonctions nécessitent une clé d'IA côté serveur (`OPENROUTER_API_KEY` ou `ANTHROPIC_API_KEY`) ; sans elle, l'interface l'indique
avant tout envoi de fichier.

### Fournisseur d'IA

| Variable | Rôle |
|---|---|
| `OPENROUTER_API_KEY` | Clé [OpenRouter](https://openrouter.ai) : active les fonctions d'IA sur les **modèles gratuits** |
| `OPENROUTER_MODELES` | Facultatif : modèles à essayer dans l'ordre, séparés par des virgules (ex. `fournisseur/modele:free,openrouter/free`). Par défaut, les deux meilleurs modèles `:free` du catalogue du moment, puis le routeur `openrouter/free` |
| `ANTHROPIC_API_KEY` | Clé Anthropic (Claude), en remplacement d'OpenRouter |
| `IA_FOURNISSEUR` | Facultatif : `openrouter` ou `anthropic` si les deux clés sont présentes (OpenRouter par défaut) |

Avec les modèles gratuits d'OpenRouter :

- **quotas** : 20 requêtes par minute et 50 par jour ; 1000 par jour une fois 10 $ de crédits achetés sur le compte.
  Un document scanné compte une requête par 4 pages : un CPS scanné de 150 pages en demande 38 ;
- **documents scannés** : ils sont lus par les modèles gratuits capables de lire des images ; aucun moteur de reconnaissance
  payant n'est sollicité ;
- **confidentialité** : les fournisseurs de modèles gratuits peuvent conserver les contenus envoyés ou les réutiliser pour
  l'entraînement (réglage dans openrouter.ai > Settings > Privacy). À apprécier avant d'y envoyer un CPS ou un bordereau ;
- **fiabilité** : les modèles gratuits changent souvent et sont moins précis sur les chiffres ; la relecture des valeurs proposées
  reste indispensable. Aucun modèle payant n'est appelé tant que `OPENROUTER_MODELES` ne désigne que des modèles `:free`.

### Taille des fichiers

Un document scanné n'a pas de limite de taille côté stockage, puisqu'il n'y est pas déposé. La limite de 50 Mo par fichier
(`NEXT_PUBLIC_TAILLE_MAX_MO`, à aligner sur le bucket `scans` et la limite globale du projet Supabase) ne concerne que les
modèles de documents et, si elle est activée, la conservation des fichiers.

## Exports

Menu **Exporter** de la fiche marché :

- **Classeur Excel** : synthèse, projet de décompte, écarts, BPDE, décomptes, documents, garanties, ordres de service ;
- **Impression / PDF** (via la fenêtre d'impression du navigateur) : projet de décompte avec cadres de signature, tableau des écarts,
  fiche de synthèse, liste des documents à fournir. Chaque décompte enregistré s'imprime depuis l'onglet Financier.

Chaque document imprimé porte la mention « document de travail, ne vaut pas décompte officiel ».

## Planning des travaux

Onglet **Planning** : à partir du bordereau des prix du marché (importable sur place : Excel, CSV, PDF ou scan), d'une date de
commencement, d'une date de fin et des jours travaillés (du lundi au samedi par défaut), « Générer le planning détaillé » produit
une tâche par prestation.

| Étape | Règle |
|---|---|
| Classement | Chaque prestation est rattachée à un lot d'exécution d'après les mots-clés de sa désignation (le mot-clé placé le plus tôt l'emporte ; un mot générique comme « béton armé » ne compte qu'à défaut). Les prestations non reconnues sont classées par l'IA si elle est activée (une requête), sinon dans « Divers » |
| Enchaînement | Installation → démolition → terrassements → fondations → structure → maçonnerie → étanchéité ; plomberie, électricité et climatisation engagées pendant la maçonnerie et prolongées jusqu'aux peintures (appareillages) → enduits et chapes → revêtements, faux plafonds, menuiseries → peinture → nettoyage et réception. Les lots se recouvrent |
| Durées | Durée d'un lot = part indicative du lot, corrigée par son poids financier ; dans un lot, tâches successives au prorata de leur montant, avec recouvrement. Sans prix, parts égales |
| Calage | L'ensemble est mis à l'échelle pour tenir exactement entre les deux dates, en jours ouvrés |

Le diagramme de Gantt (échelle jours / semaines / mois, lots repliables, info-bulle, jalons de début et de fin, repère du jour) est
coloré par famille de lots (7 teintes) ; le tableau permet de modifier lot, désignation, dates, durée et avancement, le diagramme
suivant aussitôt. Modifier le début ou la durée déplace la fin ; modifier la fin recalcule la durée ; les autres tâches ne sont pas
décalées. Exports : PDF paysage (impression), Excel et CSV.

Limites : le planning est une proposition à ajuster. Il ne tient compte ni des effectifs, ni des cadences, ni des jours fériés, ni
des intempéries, ni des délais d'approvisionnement, et ne vaut pas planning contractuel. Le moteur est dans `src/lib/planning.ts`
(lots, mots-clés, enchaînements : modifiables), le diagramme dans `src/components/planning/Gantt.tsx`.

## Documents scannés

Sous **chaque onglet** de la fiche marché, « Scanner un document » lit un document de l'onglet (photo ou PDF : courrier, PV,
attestation, mise en demeure…) et en enregistre les données après relecture : titre, nature, date, références, résumé et texte
intégral. Le document se consulte et se corrige ensuite depuis la liste. Le fichier n'est pas conservé.

## Avenants et réception

- Onglet **Avenants** : variation de montant et de délai, prix nouveaux ajoutés au BPDE (repérés « Prix nouveau »).
- Onglet **Réception** : dates de réception provisoire et définitive, délai de garantie, liste des réserves (localisation, responsable,
  délai, levée en un clic, photo), impression de la liste des réserves.

## Garanties et assurances

Onglet **Garanties** : cautions (provisoire, définitive, retenue de garantie, restitution d'avance) et assurances (RC, TRC, décennale)
avec organisme, référence, montant, dates et scan. Alerte 30 jours avant expiration, et alerte si une avance ou une retenue remplacée
n'est pas couverte par la caution correspondante.

## Modèles de documents

Page **Modèles de documents** (lien dans l'en-tête) : déposez par glisser-déposer ou à l'aide du bouton vos modèles Word (.docx) ou
Excel (.xlsx) — décomptes, bordereaux d'envoi, notes ou décisions de pénalités, courriers, bordereaux… La bibliothèque s'enrichit au fil
du temps ; chaque modèle est classé par catégorie, téléchargeable pour modification et remplaçable.

Depuis la fiche d'un marché, **Générer un document** remplit le modèle avec les données du marché et télécharge le fichier produit.
Un modèle peut aussi être déposé directement dans cette fenêtre pour un usage ponctuel.

Syntaxe (dans Word ou Excel) :

| Besoin | Syntaxe |
|---|---|
| Donnée du marché | `{marche_numero}`, `{decompte_net_a_payer}`, `{penalites_montant_lettres}`… (liste complète dans « Données disponibles ») |
| Tableau répété (Word) | dans une ligne de tableau : `{#lignes_decompte}` dans la première cellule, `{/lignes_decompte}` dans la dernière |
| Condition (Word) | `{#en_retard}texte affiché si le délai est dépassé{/en_retard}` |
| Champ à saisir | toute balise hors catalogue, ex. `{destinataire}` : demandée à la génération et mémorisée pour la fois suivante |

Les montants en lettres suivent l'orthographe traditionnelle (« quatre-vingts », « deux cent mille », « deux cents millions ») et sont
exprimés en dirhams. Excel : champs simples uniquement (pas de tableaux répétés). Le remplissage se fait dans le navigateur ;
les modèles sont stockés dans le bucket privé `scans` (`<utilisateur>/modeles/`). Quatre modèles d'exemple sont fournis
(`public/modeles-exemples/`) et s'ajoutent à la bibliothèque en un clic.

### Créer un modèle avec l'IA

Bouton **Créer avec l'IA** (page Modèles) ou icône ✦ sur un modèle existant (variante) :

- **Copier le prompt** : prompt complet (besoin décrit, syntaxe des balises, catalogue des données, règles de rédaction)
  à coller dans l'agent IA de votre choix ; le fichier .docx obtenu se dépose ensuite dans la bibliothèque ;
- **Générer avec l'IA** : l'IA conçoit la structure du document (route `/api/ia/modele`, sortie structurée),
  l'application construit le .docx, l'analyse et l'ajoute à la bibliothèque après relecture.

Le prompt interdit d'inventer des références juridiques (champs à saisir à la place) et impose la mention
« PROJET — À VALIDER » sur les décisions et mises en demeure.

## Interface

Charte : encre `#10141A`, gris `#E4E4E4`, bleu `#83A2DB` (ton soutenu `#5B7FC7` pour les jauges, contraste ≥ 3:1),
rouge `#CE6969` réservé aux alertes, police Outfit (proche de Lufga, police commerciale : remplaçable via `next/font/local`
si vous disposez d'une licence). Cartes arrondies translucides, navigation en pilules, boutons ronds.
Mobile : barre de navigation en bas d'écran, onglets défilants, fenêtres en feuilles montant du bas, tableaux défilant
horizontalement dans leur carte.

## Mot de passe oublié

Page de connexion > **Mot de passe oublié ?** : un lien est envoyé à l'adresse saisie (même message que le compte existe ou non).
Le lien ouvre la page « Nouveau mot de passe », puis l'application. Deux réglages Supabase conditionnent son fonctionnement :
l'adresse `/auth/recuperation` dans les « Redirect URLs » (voir Mise en route) et l'envoi d'e-mails (le service d'envoi intégré de
Supabase est limité à quelques messages par heure ; au-delà, configurez un SMTP dans Authentication > Emails).
Le lien par défaut doit être ouvert dans le navigateur d'où la demande a été faite. Pour un lien valable depuis n'importe quel
appareil, remplacez l'adresse du modèle « Reset Password » par
`{{ .SiteURL }}/auth/recuperation?token_hash={{ .TokenHash }}&type=recovery`.

## Profil

Page **Mon profil** (pastille des initiales dans l'en-tête ; menu « Plus » sur mobile) : nom, fonction, organisme, service, téléphone
et ville, enregistrés dans les métadonnées du compte Supabase (aucune table ni migration). Ces valeurs sont proposées par défaut dans
les champs à saisir des documents générés (`{organisme}`, `{service}`, `{signataire}`, `{ville}`…), tant qu'aucune valeur n'a été
mémorisée pour le modèle. La page affiche aussi l'e-mail du compte, le fournisseur d'IA actif, et permet de changer de mot de passe.

## Données

Les données sont dans Supabase et accessibles depuis n'importe quel poste après connexion. Le bouton **Sauvegarde**
exporte toutes les données en JSON ; **Restaurer** les réimporte (les lignes de même identifiant sont remplacées).
Restaurée sur un autre compte ou un autre projet Supabase, une sauvegarde reprend toutes les données ; les modèles de documents et
les fichiers déposés n'y figurent pas (seule leur référence est sauvegardée) : ils sont à redéposer.
Les documents scannés ne sont pas stockés : seules leurs données le sont. Les fichiers déposés avant ce choix (ou avec
`NEXT_PUBLIC_CONSERVER_FICHIERS=1`) restent dans le bucket privé `scans`, ouverts par lien signé valable 5 minutes.

## Déploiement

Sur Vercel : importez le dépôt, renseignez les variables d'environnement (Supabase et clé d'IA). Les routes d'IA déclarent
`maxDuration = 300` (analyse d'un CPS long) : vérifiez que votre offre l'autorise.
