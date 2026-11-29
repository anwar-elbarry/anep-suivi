/**
 * Planning des travaux : classement des prestations du bordereau par lot, enchaînement des lots selon l'ordre
 * d'exécution d'un chantier de bâtiment, et calage des tâches entre la date de commencement et la date de fin,
 * en jours ouvrés. Fonctions pures, testées.
 *
 * Le résultat est une proposition de planning à ajuster : durées réparties au prorata des montants (à défaut,
 * à parts égales), sans tenir compte des effectifs, des cadences, des jours fériés ni des intempéries.
 */

import { ajouterJours, ecartJours, normaliser, versDate } from "./calculs";

// ---------------------------------------------------------------------------
// Lots et familles
// ---------------------------------------------------------------------------

/** Familles de lots : une couleur par famille dans le diagramme (7 teintes distinguables, ordre fixe). */
export const FAMILLES = {
  preparation: { libelle: "Préparation", couleur: "#257de0" },
  gros_oeuvre: { libelle: "Gros œuvre", couleur: "#f47230" },
  clos_couvert: { libelle: "Clos et couvert", couleur: "#00b894" },
  techniques: { libelle: "Lots techniques", couleur: "#f2a600" },
  second_oeuvre: { libelle: "Second œuvre", couleur: "#ee7fac" },
  finitions: { libelle: "Menuiseries et finitions", couleur: "#008a17" },
  exterieurs: { libelle: "Extérieurs, divers et réception", couleur: "#6a4ce2" },
} as const;
export type CleFamille = keyof typeof FAMILLES;

interface Lot {
  libelle: string;
  famille: CleFamille;
  /** Part indicative du lot dans la durée d'un chantier courant (sans unité, comparée aux autres lots présents). */
  poids: number;
  /** Lots à engager avant : [lot, part de sa durée écoulée avant que celui-ci démarre] (1 = après son achèvement). */
  apres: [string, number][];
  /** Le lot ne se termine pas avant cette part d'un autre (ex. appareillages posés pendant les peintures). */
  jusqua?: [string, number];
  /** Mots-clés de la désignation (sans accents, en minuscules). */
  mots: string[];
  /** Mots-clés génériques (matériau), retenus seulement si aucun autre mot-clé n'est reconnu : « béton armé pour semelles » est une fondation. */
  motsFaibles?: string[];
}

/** Lots dans l'ordre d'exécution. L'ordre de cette liste est celui du planning. */
export const LOTS: Record<string, Lot> = {
  installation: {
    libelle: "Installation de chantier",
    famille: "preparation",
    poids: 3,
    apres: [],
    mots: ["installation de chantier", "installation du chantier", "amenee et repli", "amene et repli", "baraque", "panneau de chantier", "implantation", "cloture de chantier", "etudes d execution", "plans d execution"],
  },
  demolition: {
    libelle: "Démolition et dépose",
    famille: "preparation",
    poids: 5,
    apres: [["installation", 0.6]],
    mots: ["demolition", "depose", "demontage", "piquage", "decapage", "evacuation des gravats", "gravois", "sciage"],
  },
  terrassement: {
    libelle: "Terrassements",
    famille: "preparation",
    poids: 6,
    apres: [["demolition", 0.8], ["installation", 0.6]],
    mots: ["terrassement", "fouille", "deblai", "remblai", "evacuation des terres", "compactage", "tout venant", "nivellement"],
  },
  fondations: {
    libelle: "Fondations et infrastructure",
    famille: "gros_oeuvre",
    poids: 10,
    apres: [["terrassement", 0.6]],
    mots: ["fondation", "semelle", "longrine", "radier", "beton de proprete", "gros beton", "herisson", "dallage", "forme en beton", "amorce de poteau", "micropieu", "pieux", "cuvelage"],
  },
  structure: {
    libelle: "Gros œuvre — structure",
    famille: "gros_oeuvre",
    poids: 24,
    apres: [["fondations", 0.8]],
    mots: ["poteau", "poutre", "dalle", "plancher", "voile", "chainage", "linteau", "escalier", "acrotere", "hourdis", "beton en elevation"],
    motsFaibles: ["beton arme", "beton", "coffrage", "acier", "armature"],
  },
  maconnerie: {
    libelle: "Maçonnerie et cloisons",
    famille: "gros_oeuvre",
    poids: 12,
    apres: [["structure", 0.5]],
    mots: ["maconnerie", "agglo", "brique", "cloison", "double cloison", "mur en", "parpaing", "moellon", "souche", "conduit de fumee"],
  },
  etancheite: {
    libelle: "Étanchéité, charpente et couverture",
    famille: "clos_couvert",
    poids: 6,
    apres: [["structure", 1]],
    mots: ["etancheite", "charpente", "couverture", "tuile", "bac acier", "releve d etancheite", "forme de pente", "gargouille", "descente d eau", "isolation thermique", "zinguerie"],
  },
  plomberie: {
    libelle: "Plomberie et sanitaire",
    famille: "techniques",
    poids: 9,
    apres: [["maconnerie", 0.3]],
    jusqua: ["peinture", 0.7],
    mots: ["plomberie", "sanitaire", "lavabo", "wc", "siege a l anglaise", "siege a la turque", "robinet", "tuyau", "canalisation", "ppr", "pvc", "cuivre", "chauffe eau", "siphon", "evier", "douche", "receveur", "vasque", "urinoir", "alimentation en eau", "colonne montante", "ria", "extincteur", "bache a eau", "surpresseur"],
  },
  electricite: {
    libelle: "Électricité et courants faibles",
    famille: "techniques",
    poids: 9,
    apres: [["maconnerie", 0.3]],
    jusqua: ["peinture", 0.7],
    mots: ["electri", "cable", "cablage", "luminaire", "prise", "interrupteur", "tableau", "disjoncteur", "fourreau", "foureau", "gaine", "eclairage", "mise a la terre", "paratonnerre", "courant faible", "informatique", "telephon", "detection incendie", "hublot", "applique", "reglette", "plafonnier", "foyer lumineux", "armoire", "groupe electrogene", "onduleur", "sonorisation", "videosurveillance", "bloc autonome"],
  },
  cvc: {
    libelle: "Climatisation, ventilation, chauffage",
    famille: "techniques",
    poids: 6,
    apres: [["maconnerie", 0.5]],
    jusqua: ["peinture", 0.5],
    mots: ["climatis", "ventilation", "vmc", "split", "chauffage", "desenfumage", "extracteur", "gaine de ventilation", "chaudiere", "radiateur", "pompe a chaleur"],
  },
  enduits: {
    libelle: "Enduits et chapes",
    famille: "second_oeuvre",
    poids: 10,
    apres: [["maconnerie", 0.7], ["plomberie", 0.3], ["electricite", 0.3]],
    mots: ["enduit", "chape", "ragreage", "crepi", "tyrolien"],
  },
  revetements: {
    libelle: "Revêtements de sols et murs",
    famille: "second_oeuvre",
    poids: 10,
    apres: [["enduits", 0.6]],
    mots: ["carrelage", "carreau", "faience", "marbre", "granito", "gres", "plinthe", "revetement", "parquet", "mosaique", "zellige", "seuil", "appui de fenetre", "marche et contremarche", "sol souple", "moquette"],
  },
  faux_plafonds: {
    libelle: "Faux plafonds",
    famille: "second_oeuvre",
    poids: 5,
    apres: [["enduits", 0.8], ["electricite", 0.5]],
    mots: ["faux plafond", "staff", "plaque de platre", "ba13", "ba 13", "plafond suspendu", "dalles minerales"],
  },
  menuiserie: {
    libelle: "Menuiseries",
    famille: "finitions",
    poids: 9,
    apres: [["enduits", 0.5]],
    mots: ["menuiserie", "porte", "fenetre", "chassis", "placard", "aluminium", "vitrage", "vitre", "garde corps", "grille", "ferronnerie", "rideau metallique", "serrure", "quincaillerie", "cadre", "main courante", "volet", "store", "paillasse", "mur rideau", "boiserie"],
  },
  peinture: {
    libelle: "Peinture et finitions",
    famille: "finitions",
    poids: 9,
    apres: [["enduits", 1], ["revetements", 0.5], ["menuiserie", 0.4], ["faux_plafonds", 0.5]],
    mots: ["peinture", "badigeon", "vernis", "laque", "vinylique", "glycerophtalique", "signaletique", "miroir"],
  },
  vrd: {
    libelle: "VRD et aménagements extérieurs",
    famille: "exterieurs",
    poids: 8,
    apres: [["structure", 1]],
    mots: ["vrd", "voirie", "bordure", "pave", "enrobe", "trottoir", "cloture", "mur de cloture", "espace vert", "plantation", "gazon", "amenagement exterieur", "portail", "assainissement", "regard", "buse", "fosse septique", "caniveau", "puits perdu", "reseau exterieur", "terre vegetale", "arrosage"],
  },
  divers: {
    libelle: "Divers",
    famille: "exterieurs",
    poids: 5,
    apres: [["structure", 0.5]],
    mots: [],
  },
  reception: {
    libelle: "Nettoyage et réception",
    famille: "exterieurs",
    poids: 2,
    apres: [],
    mots: ["nettoyage", "reception", "repli de chantier", "repliement", "dossier des ouvrages executes", "plans de recolement"],
  },
};

export const CLES_LOTS = Object.keys(LOTS);
export const libelleLot = (cle: string) => LOTS[cle]?.libelle ?? cle;
export const couleurLot = (cle: string) => FAMILLES[LOTS[cle]?.famille ?? "exterieurs"].couleur;
const rangLot = (cle: string) => {
  const i = CLES_LOTS.indexOf(cle);
  return i < 0 ? CLES_LOTS.indexOf("divers") : i;
};

/**
 * Lot d'exécution d'une prestation d'après sa désignation ; null si aucun mot-clé n'est reconnu.
 * Le mot-clé placé le plus tôt dans la désignation l'emporte : « Dépose de menuiserie » est une dépose,
 * « Carrelage y compris chape » un revêtement, « Peinture sur menuiserie » une peinture.
 */
export function classerPrestation(designation: string): string | null {
  const texte = ` ${normaliser(designation)} `;
  const chercher = (mots: (lot: Lot) => string[]) => {
    let meilleur: { cle: string; position: number; longueur: number } | null = null;
    for (const [cle, lot] of Object.entries(LOTS)) {
      for (const mot of mots(lot)) {
        // Mot entier (ou début de mot pour les radicaux : « electri », « climatis », « telephon »).
        const position = texte.indexOf(` ${mot}`);
        if (position < 0) continue;
        if (!meilleur || position < meilleur.position || (position === meilleur.position && mot.length > meilleur.longueur)) {
          meilleur = { cle, position, longueur: mot.length };
        }
      }
    }
    return meilleur?.cle ?? null;
  };
  return chercher((lot) => lot.mots) ?? chercher((lot) => lot.motsFaibles ?? []);
}

// ---------------------------------------------------------------------------
// Calendrier des jours ouvrés
// ---------------------------------------------------------------------------

/** Jours ouvrés par défaut : du lundi au samedi (0 = dimanche … 6 = samedi). */
export const JOURS_PAR_DEFAUT = [1, 2, 3, 4, 5, 6];
export const NOMS_JOURS = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Dates ouvrées entre deux dates incluses (au plus dix ans). */
export function joursOuvresEntre(debut: string, fin: string, jours: number[]): string[] {
  const d = versDate(debut);
  const f = versDate(fin);
  if (!d || !f || f < d || !jours.length) return [];
  const dates: string[] = [];
  for (let x = d, n = 0; x <= f && n < 3660; x = ajouterJours(x, 1), n++) {
    if (jours.includes(x.getUTCDay())) dates.push(iso(x));
  }
  return dates;
}

/** Premier jour ouvré à partir d'une date (elle-même si elle est ouvrée). */
export function prochainJourOuvre(date: string, jours: number[]): string {
  let d = versDate(date);
  if (!d || !jours.length) return date;
  for (let n = 0; n < 7 && !jours.includes(d.getUTCDay()); n++) d = ajouterJours(d, 1);
  return iso(d);
}

/** Date de fin d'une tâche de `duree` jours ouvrés commençant à `debut`. */
export function finDepuisDuree(debut: string, duree: number, jours: number[]): string {
  let d = versDate(prochainJourOuvre(debut, jours));
  if (!d || !jours.length) return debut;
  for (let reste = Math.max(1, Math.round(duree)) - 1, n = 0; reste > 0 && n < 36600; n++) {
    d = ajouterJours(d, 1);
    if (jours.includes(d.getUTCDay())) reste--;
  }
  return iso(d);
}

/** Durée en jours ouvrés entre deux dates incluses (au moins 1). */
export function dureeEntre(debut: string, fin: string, jours: number[]): number {
  return Math.max(1, joursOuvresEntre(debut, fin, jours).length);
}

// ---------------------------------------------------------------------------
// Génération
// ---------------------------------------------------------------------------

export interface LigneAPlanifier {
  id?: string | null;
  numero: string;
  designation: string;
  quantite: number;
  prix_unitaire: number | null;
  /** Lot imposé (classement par l'IA ou correction de l'utilisateur) ; à défaut, classement par mots-clés. */
  lot?: string | null;
}

export interface TachePlanifiee {
  ordre: number;
  lot: string;
  numero: string;
  designation: string;
  date_debut: string;
  date_fin: string;
  duree_jours: number;
  /** Numéros d'ordre des tâches à engager avant celle-ci. */
  dependances: number[];
  avancement: number;
  bpde_ligne_id: string | null;
}

export interface OptionsPlanning {
  debut: string;
  fin: string;
  jours: number[];
  /** Ajoute l'installation de chantier et le nettoyage / réception s'ils ne figurent pas au bordereau. */
  ajouterJalons?: boolean;
}

export interface ResultatPlanning {
  taches: TachePlanifiee[];
  joursOuvres: number;
  avertissements: string[];
}

/** Part du recouvrement entre deux tâches successives d'un même lot (elles se chevauchent en fin / début). */
const RECOUVREMENT = 0.35;

export function genererPlanning(lignes: LigneAPlanifier[], options: OptionsPlanning): ResultatPlanning {
  const calendrier = joursOuvresEntre(options.debut, options.fin, options.jours);
  const N = calendrier.length;
  if (!versDate(options.debut) || !versDate(options.fin)) throw new Error("Renseignez la date de commencement et la date de fin des travaux.");
  if (versDate(options.fin)! < versDate(options.debut)!) throw new Error("La date de fin est antérieure à la date de commencement.");
  if (N < 1) throw new Error("Aucun jour ouvré entre ces deux dates : vérifiez les dates et les jours travaillés.");
  if (!lignes.length) throw new Error("Le bordereau des prix est vide : importez-le ou saisissez ses lignes.");

  const avertissements: string[] = [];
  let nonReconnues = 0;

  // 1. Prestations regroupées par lot, dans l'ordre du bordereau.
  const parLot = new Map<string, { numero: string; designation: string; poids: number; id: string | null }[]>();
  const tousChiffres = lignes.every((l) => (Number(l.prix_unitaire) || 0) > 0 && (Number(l.quantite) || 0) > 0);
  for (const l of lignes) {
    let lot = l.lot && LOTS[l.lot] ? l.lot : classerPrestation(l.designation);
    if (!lot) {
      lot = "divers";
      nonReconnues++;
    }
    const montant = (Number(l.quantite) || 0) * (Number(l.prix_unitaire) || 0);
    parLot.set(lot, [...(parLot.get(lot) ?? []), { numero: l.numero, designation: l.designation, poids: tousChiffres ? montant : 1, id: l.id ?? null }]);
  }
  if (options.ajouterJalons !== false) {
    if (!parLot.has("installation")) parLot.set("installation", [{ numero: "", designation: "Installation de chantier", poids: 0, id: null }]);
    if (!parLot.has("reception")) parLot.set("reception", [{ numero: "", designation: "Nettoyage général et opérations préalables à la réception", poids: 0, id: null }]);
  }
  if (nonReconnues) avertissements.push(`${nonReconnues} prestation(s) non reconnue(s), classée(s) dans « Divers » : corrigez leur lot dans le tableau.`);
  if (!tousChiffres) avertissements.push("Bordereau sans prix (ou quantités) complets : les durées sont réparties à parts égales entre les prestations d'un lot.");

  const presents = CLES_LOTS.filter((c) => parLot.has(c));

  // 2. Durée relative de chaque lot : part indicative, corrigée par le poids financier du lot.
  const montantLot = (c: string) => parLot.get(c)!.reduce((s, t) => s + t.poids, 0);
  const totalMontant = tousChiffres ? presents.reduce((s, c) => s + montantLot(c), 0) : 0;
  const totalPoids = presents.reduce((s, c) => s + LOTS[c].poids, 0);
  const duree = new Map<string, number>();
  for (const c of presents) {
    let d = LOTS[c].poids;
    if (totalMontant > 0 && montantLot(c) > 0) {
      const rapport = montantLot(c) / totalMontant / (LOTS[c].poids / totalPoids);
      d *= 0.6 + 0.4 * Math.min(2.5, Math.max(0.4, rapport));
    }
    duree.set(c, d);
  }

  // 3. Enchaînement : un lot absent transmet ses propres antécédents.
  const antecedents = (c: string, vus = new Set<string>()): [string, number][] => {
    if (vus.has(c)) return [];
    vus.add(c);
    return LOTS[c].apres.flatMap(([p, part]): [string, number][] => (parLot.has(p) ? [[p, part]] : antecedents(p, vus).map(([q]): [string, number] => [q, 1])));
  };
  const debutLot = new Map<string, number>();
  const finLot = new Map<string, number>();
  for (const c of presents) {
    if (c === "reception") continue;
    const d0 = Math.max(0, ...antecedents(c).map(([p, part]) => (debutLot.get(p) ?? 0) + part * (duree.get(p) ?? 0)));
    debutLot.set(c, d0);
    finLot.set(c, d0 + duree.get(c)!);
  }
  // Appareillages : certains lots techniques se prolongent jusqu'aux finitions.
  for (const c of presents) {
    const j = LOTS[c].jusqua;
    if (!j || !debutLot.has(j[0])) continue;
    finLot.set(c, Math.max(finLot.get(c)!, debutLot.get(j[0])! + j[1] * duree.get(j[0])!));
  }
  if (parLot.has("reception")) {
    const finDesAutres = Math.max(0, ...presents.filter((c) => c !== "reception").map((c) => finLot.get(c)!));
    debutLot.set("reception", finDesAutres);
    finLot.set("reception", finDesAutres + duree.get("reception")!);
  }

  // 4. Calage sur les jours ouvrés disponibles : tout tient entre la date de commencement et la date de fin.
  const echelle = N / Math.max(...presents.map((c) => finLot.get(c)!));
  const fenetre = new Map<string, [number, number]>(); // [premier jour, dernier jour] en indices de jours ouvrés
  for (const c of presents) {
    const a = Math.min(N - 1, Math.round(debutLot.get(c)! * echelle));
    const b = Math.min(N, Math.max(a + 1, Math.round(finLot.get(c)! * echelle)));
    fenetre.set(c, [a, b - 1]);
  }
  const dernier = presents.reduce((x, c) => (fenetre.get(c)![1] >= fenetre.get(x)![1] ? c : x), presents[0]);
  fenetre.get(dernier)![1] = N - 1;
  fenetre.get(presents[0])![0] = 0;

  // 5. Tâches de chaque lot : créneaux successifs au prorata, avec recouvrement.
  const taches: TachePlanifiee[] = [];
  const premiere = new Map<string, number>();
  const derniere = new Map<string, number>();
  for (const c of presents) {
    const [a, b] = fenetre.get(c)!;
    const longueur = b - a + 1;
    const elements = parLot.get(c)!;
    const poids = elements.map((e) => Math.sqrt(e.poids) || 1);
    const total = poids.reduce((s, p) => s + p, 0);
    let cumul = 0;
    elements.forEach((e, i) => {
      const debut = Math.min(b, a + Math.floor((longueur * cumul) / total));
      const creneau = (longueur * poids[i]) / total;
      cumul += poids[i];
      const fin = i === elements.length - 1 ? b : Math.min(b, debut + Math.max(1, Math.round(creneau * (1 + RECOUVREMENT))) - 1);
      const ordre = taches.length + 1;
      if (i === 0) premiere.set(c, ordre);
      derniere.set(c, ordre);
      taches.push({
        ordre,
        lot: c,
        numero: e.numero,
        designation: e.designation,
        date_debut: calendrier[debut],
        date_fin: calendrier[fin],
        duree_jours: fin - debut + 1,
        dependances:
          i > 0
            ? [ordre - 1]
            : c === "reception"
              ? presents.filter((p) => p !== "reception" && derniere.has(p)).map((p) => derniere.get(p)!).slice(-1)
              : antecedents(c).map(([p]) => premiere.get(p)!).filter(Boolean),
        avancement: 0,
        bpde_ligne_id: e.id,
      });
    });
  }

  if (taches.length > N * 3) avertissements.push(`Délai court pour ${taches.length} tâches (${N} jours ouvrés) : de nombreuses tâches se superposent.`);
  return { taches, joursOuvres: N, avertissements };
}

// ---------------------------------------------------------------------------
// Suivi
// ---------------------------------------------------------------------------

export type StatutTache = "Non démarrée" | "En cours" | "Terminée" | "En retard";

export function statutTache(t: { date_debut: string; date_fin: string; avancement: number }, aujourdhui: Date): StatutTache {
  const avancement = Number(t.avancement) || 0;
  if (avancement >= 100) return "Terminée";
  const debut = versDate(t.date_debut);
  const fin = versDate(t.date_fin);
  if (fin && fin < aujourdhui) return "En retard";
  if (avancement > 0 || (debut && debut <= aujourdhui)) return "En cours";
  return "Non démarrée";
}

/** Avancement d'ensemble, pondéré par la durée des tâches (0 à 100). */
export function avancementPlanning(taches: { duree_jours: number; avancement: number }[]): number {
  const total = taches.reduce((s, t) => s + (Number(t.duree_jours) || 1), 0);
  if (!total) return 0;
  return taches.reduce((s, t) => s + (Number(t.duree_jours) || 1) * Math.min(100, Math.max(0, Number(t.avancement) || 0)), 0) / total;
}

/** Tâches triées dans l'ordre du planning : par lot (ordre d'exécution), puis par numéro d'ordre. */
export function trierTaches<T extends { lot: string; ordre: number }>(taches: T[]): T[] {
  return [...taches].sort((a, b) => rangLot(a.lot) - rangLot(b.lot) || a.ordre - b.ordre);
}

/** Étendue en jours calendaires d'un planning, pour le dessin du diagramme. */
export function etendue(taches: { date_debut: string; date_fin: string }[], debut?: string | null, fin?: string | null): { debut: Date; fin: Date; jours: number } | null {
  const dates = [debut, fin, ...taches.flatMap((t) => [t.date_debut, t.date_fin])].map((x) => versDate(x)).filter((x): x is Date => !!x);
  if (!dates.length) return null;
  const min = new Date(Math.min(...dates.map((d) => d.getTime())));
  const max = new Date(Math.max(...dates.map((d) => d.getTime())));
  return { debut: min, fin: max, jours: ecartJours(min, max) + 1 };
}
