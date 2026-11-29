import "server-only";
import { z } from "zod";
import { anthropicConfigure, appelerAnthropic } from "./iaAnthropic";
import { ErreurIA, type ContenuSource, type Effort } from "./iaCommun";
import { appelerOpenRouter, openRouterConfigure } from "./iaOpenRouter";
import type { PropositionDocument } from "./types";
import {
  PARAMETRES_CPS,
  SchemaBpdeIA,
  SchemaDocumentIA,
  SchemaFormulaireIA,
  SchemaLotsIA,
  SchemaModeleIA,
  SchemaParametresIA,
  SchemaPropositions,
  type BpdeIA,
  type DocumentIA,
  type FormulaireIA,
  type ModeleIA,
  type ParametresIA,
} from "./schemasIA";
import type { ChampScan } from "./scanValeurs";
import { promptInterne, type DemandeModele } from "./modeles/prompt";
import { CLES_LOTS, LOTS } from "./planning";

export { ErreurIA };
export type { ContenuSource };

const SYSTEME = `Tu assistes un chargé de suivi des travaux d'un marché public de travaux de bâtiment.
Ta tâche : proposer la liste des documents que l'entreprise titulaire doit fournir (fiches techniques, notes de calcul,
plans d'exécution, méthodologies de mise en œuvre, procès-verbaux d'essais ou de contrôle, agréments et avis techniques,
garanties, échantillons, PV de réception de supports, etc.).

Règles :
- Ne propose que des documents justifiés par le texte fourni ou par la nature de la prestation. N'invente jamais une norme,
  un article ou une exigence ; si l'article du CPS n'est pas identifiable, mets article_cps à null.
- Un document par exigence concrète ; pas de doublon ; intitulés courts et précis, en français.
- Regroupe par prestation (ex. « Étanchéité », « Béton armé », « Plomberie »).
- Ce sont des suggestions qui seront relues par le chargé de suivi : reste factuel.`;

export type Fournisseur = "openrouter" | "anthropic";

/**
 * Fournisseur d'IA utilisé : IA_FOURNISSEUR s'il est renseigné, sinon OpenRouter (modèles gratuits) dès que sa clé
 * est présente, sinon Anthropic. null : aucune clé, fonctions d'IA inactives.
 */
export function fournisseurIA(): Fournisseur | null {
  const voulu = (process.env.IA_FOURNISSEUR ?? "").trim().toLowerCase();
  if (voulu === "openrouter") return openRouterConfigure() ? "openrouter" : null;
  if (voulu === "anthropic") return anthropicConfigure() ? "anthropic" : null;
  if (openRouterConfigure()) return "openrouter";
  if (anthropicConfigure()) return "anthropic";
  return null;
}

export const iaConfiguree = () => fournisseurIA() !== null;

/** Appel au fournisseur configuré, avec un document (facultatif) et une sortie structurée validée par Zod. */
function appelerModele<S extends z.ZodType>(source: ContenuSource | null, systeme: string, consigne: string, schema: S, effort: Effort): Promise<z.infer<S>> {
  const f = fournisseurIA();
  if (f === "openrouter") return appelerOpenRouter(source, systeme, consigne, schema);
  if (f === "anthropic") return appelerAnthropic(source, systeme, consigne, schema, effort);
  throw new ErreurIA("Aucune clé d'IA configurée sur le serveur (OPENROUTER_API_KEY ou ANTHROPIC_API_KEY)", 500);
}

/**
 * Documents à fournir d'après un document (CPS, liste de prestations). Un document long arrive par parties,
 * préparées par le navigateur : `repere` indique au modèle quelle partie il a sous les yeux.
 */
export async function proposerDocuments(source: ContenuSource, consigne: string, effort: Effort = "medium", repere = ""): Promise<PropositionDocument[]> {
  const sortie = await appelerModele(source, SYSTEME, `${consigne}${repere ? `\n${repere}` : ""}`, SchemaPropositions, effort);
  return sortie.documents
    .map((d) => ({
      nom: d.nom.trim(),
      prestation: d.prestation.trim(),
      article_cps: d.article_cps?.trim() || null,
      justification: d.justification.trim(),
    }))
    .filter((d) => d.nom);
}

// ---------------------------------------------------------------------------
// Paramètres du marché lus dans le CPS
// ---------------------------------------------------------------------------

const SYSTEME_PARAMETRES = `Tu lis le CPS (cahier des prescriptions spéciales) d'un marché public de travaux pour en extraire des paramètres
financiers et de délai. Règles strictes :
- Ne renseigne une valeur que si le CPS la fixe explicitement ; sinon ne la mentionne pas. Ne déduis jamais une valeur d'un texte
  réglementaire que le CPS se contente de citer (ex. « conformément au CCAG ») : signale-le dans remarques.
- Pour chaque valeur, donne l'article et une citation exacte et courte du CPS.
- Convertis dans l'unité demandée et signale toute conversion ou ambiguïté dans remarques.
- Pour la révision des prix, recopie la formule et liste les indices avec leur coefficient ; la partie fixe n'est pas un indice.

Paramètres recherchés et unités :
${Object.entries(PARAMETRES_CPS)
  .map(([cle, libelle]) => `- ${cle} : ${libelle}`)
  .join("\n")}`;

/** Paramètres lus dans une partie du CPS ; les parties sont fusionnées par versParametresCps() côté navigateur. */
export function extraireParametres(source: ContenuSource, contexte: string, repere = ""): Promise<ParametresIA> {
  return appelerModele(source, SYSTEME_PARAMETRES, `${contexte}\nExtrais les paramètres du marché à partir de ce CPS.${repere ? `\n${repere}` : ""}`, SchemaParametresIA, "high");
}

// ---------------------------------------------------------------------------
// Tableaux de prix : bordereau des prix (BPDE) ou attachement
// ---------------------------------------------------------------------------

const SYSTEME_TABLEAU = `Tu transcris en lignes de données un tableau de prix d'un marché public de travaux : bordereau des prix - détail
estimatif (BPDE) ou attachement (quantités exécutées).
Règles strictes :
- Une ligne par prix : numéro, désignation, unité, quantité, prix unitaire hors taxes, prix total. Respecte l'ordre du document.
- Recopie les chiffres tels qu'ils sont écrits, convertis en nombres décimaux (« 1 234,50 » → 1234.5). Ne calcule, n'arrondis et ne
  corrige aucune valeur, même si quantité × prix unitaire ne donne pas le prix total : signale l'écart dans remarques.
- Une valeur absente ou illisible vaut null et est signalée dans remarques (numéro de prix concerné). Ne devine jamais un chiffre.
- Ignore les titres de chapitre, sous-totaux, reports, totaux, TVA et montants en lettres.
- Si le document ne contient pas un tel tableau, renvoie une liste vide et dis-le dans remarques.`;

export async function lireBpde(source: ContenuSource, contexte: string, nature: "bpde" | "attachement" = "bpde", repere = ""): Promise<BpdeIA> {
  const quoi =
    nature === "attachement"
      ? "Ce document est un attachement : transcris les prestations avec la quantité exécutée (si plusieurs colonnes de quantités, prends la quantité de la période, à défaut la quantité cumulée, et précise laquelle dans remarques)."
      : "Ce document est le bordereau des prix : transcris ses lignes de prix.";
  const sortie = await appelerModele(source, SYSTEME_TABLEAU, `${contexte}\n${quoi}${repere ? `\n${repere}` : ""}`, SchemaBpdeIA, "medium");
  return { lignes: sortie.lignes.filter((l) => l.designation.trim()), remarques: sortie.remarques.map((r) => r.trim()).filter(Boolean) };
}

// ---------------------------------------------------------------------------
// Formulaire rempli à partir d'un document scanné
// ---------------------------------------------------------------------------

const SYSTEME_FORMULAIRE = `Tu lis un document scanné d'un marché public de travaux et tu en extrais les valeurs demandées pour remplir un
formulaire de suivi. Règles strictes :
- Ne renseigne un champ que si le document donne sa valeur ; un champ absent du document n'apparaît pas dans ta réponse.
  Ne devine rien et ne complète rien de mémoire.
- Dates au format AAAA-MM-JJ. Nombres en chiffres, point décimal, sans unité ni séparateur de milliers.
- Champ à choix : réponds par l'un des choix proposés, exactement tel qu'il est écrit, seulement si le document permet de trancher.
- Champs de texte : recopie fidèlement, sans reformuler les noms, numéros et références ; résume sobrement les textes longs.
- Signale dans remarques toute valeur illisible, raturée, ambiguë ou contradictoire, et dis-le si le document ne correspond pas au type attendu.`;

export async function remplirFormulaire(source: ContenuSource, contexte: string, document: string, champs: ChampScan[], repere = ""): Promise<FormulaireIA> {
  const liste = champs
    .map((c) => {
      const nature =
        c.type === "date" ? "date" : c.type === "nombre" ? "nombre" : c.type === "liste" ? `choix parmi : ${(c.options ?? []).map((o) => `« ${o.label} »`).join(", ")}` : "texte";
      return `- ${c.cle} : ${c.label.replace(/\s*\*$/, "")} (${nature})`;
    })
    .join("\n");
  const sortie = await appelerModele(
    source,
    SYSTEME_FORMULAIRE,
    `${contexte}\nType de document attendu : ${document}.\nChamps à extraire (clé : libellé) :\n${liste}${repere ? `\n${repere}` : ""}`,
    SchemaFormulaireIA,
    "medium",
  );
  const cles = new Set(champs.map((c) => c.cle));
  return { valeurs: sortie.valeurs.filter((v) => cles.has(v.cle) && v.valeur.trim()), remarques: sortie.remarques.map((r) => r.trim()).filter(Boolean) };
}

// ---------------------------------------------------------------------------
// Document scanné conservé sous forme de données (titre, date, résumé, texte)
// ---------------------------------------------------------------------------

const SYSTEME_DOCUMENT = `Tu lis un document scanné d'un marché public de travaux pour en conserver le contenu sous forme de données,
le fichier lui-même n'étant pas gardé. Règles strictes :
- titre : intitulé court et précis du document (nature, numéro, objet). type_document : sa nature en deux ou trois mots.
- date_document : date du document au format AAAA-MM-JJ, chaîne vide si elle n'y figure pas.
- references : numéros et références utiles (n° de marché, d'OS, de courrier, de caution…), chaîne vide s'il n'y en a pas.
- resume : l'essentiel en quelques phrases — qui, quoi, montants, dates, décisions, délais.
- texte : transcription fidèle et complète du contenu lisible, dans l'ordre, tableaux rendus ligne par ligne. Ne résume pas,
  n'invente rien ; remplace un passage illisible par [illisible].
- remarques : parties illisibles, pages manquantes, mentions manuscrites douteuses.`;

export function lireDocument(source: ContenuSource, contexte: string, onglet: string, repere = ""): Promise<DocumentIA> {
  return appelerModele(source, SYSTEME_DOCUMENT, `${contexte}\nDocument classé dans l'onglet « ${onglet} » de la fiche du marché.${repere ? `\n${repere}` : ""}`, SchemaDocumentIA, "medium");
}

// ---------------------------------------------------------------------------
// Conception d'un modèle de document
// ---------------------------------------------------------------------------

const SYSTEME_MODELE = `Tu conçois des modèles de documents administratifs (décomptes, bordereaux d'envoi, notes et décisions,
courriers, procès-verbaux) pour le suivi de marchés publics de travaux. Les modèles sont remplis automatiquement par une
application à partir de balises entre accolades. Tu respectes strictement la syntaxe et le catalogue fournis, tu n'inventes
aucune référence juridique et tu restes sobre : le document doit pouvoir être signé tel quel après relecture.`;

export async function concevoirModele(d: DemandeModele): Promise<ModeleIA> {
  return appelerModele(null, SYSTEME_MODELE, promptInterne(d), SchemaModeleIA, "medium");
}

// ---------------------------------------------------------------------------
// Planning des travaux : lot d'exécution d'une prestation
// ---------------------------------------------------------------------------

const SYSTEME_LOTS = `Tu classes des prestations d'un bordereau des prix de marché public de travaux de bâtiment dans le lot
d'exécution auquel elles appartiennent, pour établir un planning de chantier. Règles :
- Réponds pour chaque prestation par la clé d'un lot de la liste fournie, exactement telle qu'elle est écrite.
- Choisis le lot pendant lequel la prestation est réalisée sur le chantier (une fourniture suit le lot de sa pose).
- Si la désignation ne permet vraiment pas de trancher, réponds « divers ». N'invente pas de lot.`;

export async function classerLots(contexte: string, lignes: { i: number; designation: string }[]): Promise<{ i: number; lot: string }[]> {
  const lots = CLES_LOTS.map((c) => `- ${c} : ${LOTS[c].libelle}`).join("\n");
  const liste = lignes.map((l) => `${l.i} | ${l.designation.replace(/\s+/g, " ").trim()}`).join("\n");
  const sortie = await appelerModele(null, SYSTEME_LOTS, `${contexte}\nLots (clé : libellé) :\n${lots}\n\nPrestations à classer (indice | désignation) :\n${liste}`, SchemaLotsIA, "medium");
  const indices = new Set(lignes.map((l) => l.i));
  return sortie.classes.filter((c) => indices.has(c.i) && c.lot in LOTS);
}
