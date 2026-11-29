import { describe, expect, it } from "vitest";
import {
  avancementPlanning,
  classerPrestation,
  CLES_LOTS,
  dureeEntre,
  finDepuisDuree,
  genererPlanning,
  JOURS_PAR_DEFAUT,
  joursOuvresEntre,
  prochainJourOuvre,
  statutTache,
  trierTaches,
  type LigneAPlanifier,
} from "./planning";

const l = (numero: string, designation: string, quantite = 10, prix_unitaire: number | null = 100): LigneAPlanifier => ({ id: `b${numero}`, numero, designation, quantite, prix_unitaire });

describe("classement des prestations par lot", () => {
  it.each([
    ["Installation de chantier", "installation"],
    ["Démolition de maçonnerie en agglos", "demolition"],
    ["Dépose de menuiserie bois", "demolition"],
    ["Fouilles en rigoles et en puits", "terrassement"],
    ["Béton armé pour semelles isolées", "fondations"],
    ["Béton de propreté", "fondations"],
    ["Béton armé pour poteaux et poutres", "structure"],
    ["Maçonnerie en agglos de 20", "maconnerie"],
    ["Étanchéité bicouche auto-protégée", "etancheite"],
    ["Tuyau en PPR Ø 25", "plomberie"],
    ["Lavabo en porcelaine vitrifiée", "plomberie"],
    ["Câble U1000 RO2V 3x2,5 mm²", "electricite"],
    ["Foyer lumineux simple allumage", "electricite"],
    ["Climatiseur split system 12 000 BTU", "cvc"],
    ["Enduit intérieur au mortier de ciment", "enduits"],
    ["Chape sous carrelage", "enduits"],
    ["Carrelage en grès cérame y compris chape", "revetements"],
    ["Faux plafond en staff lisse", "faux_plafonds"],
    ["Porte isoplane 0,90 × 2,20", "menuiserie"],
    ["Peinture vinylique sur murs", "peinture"],
    ["Peinture glycérophtalique sur menuiserie", "peinture"],
    ["Regard de visite 60 × 60", "vrd"],
    ["Nettoyage général du chantier", "reception"],
  ])("« %s » → %s", (designation, lot) => {
    expect(classerPrestation(designation)).toBe(lot);
  });

  it("ne devine pas : une désignation sans mot-clé reste non classée", () => {
    expect(classerPrestation("Prestation particulière n° 7")).toBeNull();
  });
});

describe("calendrier des jours ouvrés", () => {
  it("exclut les dimanches par défaut", () => {
    // Du lundi 2 au dimanche 15 mars 2026 : 12 jours ouvrés du lundi au samedi.
    const jours = joursOuvresEntre("2026-03-02", "2026-03-15", JOURS_PAR_DEFAUT);
    expect(jours).toHaveLength(12);
    expect(jours).not.toContain("2026-03-08");
    expect(joursOuvresEntre("2026-03-02", "2026-03-15", [1, 2, 3, 4, 5])).toHaveLength(10);
    expect(joursOuvresEntre("2026-03-15", "2026-03-02", JOURS_PAR_DEFAUT)).toEqual([]);
  });

  it("calcule la fin d'après la durée, et la durée d'après les dates", () => {
    expect(prochainJourOuvre("2026-03-08", JOURS_PAR_DEFAUT)).toBe("2026-03-09"); // dimanche → lundi
    expect(finDepuisDuree("2026-03-02", 1, JOURS_PAR_DEFAUT)).toBe("2026-03-02");
    expect(finDepuisDuree("2026-03-02", 7, JOURS_PAR_DEFAUT)).toBe("2026-03-09"); // saute le dimanche 8
    expect(finDepuisDuree("2026-03-06", 3, [1, 2, 3, 4, 5])).toBe("2026-03-10"); // vendredi, lundi, mardi
    expect(dureeEntre("2026-03-02", "2026-03-09", JOURS_PAR_DEFAUT)).toBe(7);
    expect(dureeEntre("2026-03-08", "2026-03-08", JOURS_PAR_DEFAUT)).toBe(1);
  });
});

describe("génération du planning", () => {
  const bordereau = [
    l("701", "Peinture vinylique sur murs et plafonds", 4200, 35),
    l("101", "Fouilles en rigoles", 350, 60),
    l("201", "Béton armé pour semelles", 85, 1400),
    l("202", "Béton armé pour poteaux, poutres et dalles", 420, 1500),
    l("301", "Maçonnerie en agglos de 20", 1800, 140),
    l("401", "Tuyau en PPR", 600, 45),
    l("402", "Câble électrique 3x2,5", 2500, 18),
    l("501", "Enduit intérieur", 5200, 55),
    l("601", "Carrelage en grès cérame", 1300, 180),
    l("602", "Porte isoplane", 45, 1600),
    l("999", "Prestation particulière", 1, 5000),
  ];
  const options = { debut: "2026-03-02", fin: "2026-12-31", jours: JOURS_PAR_DEFAUT };
  const r = genererPlanning(bordereau, options);
  const parLot = (lot: string) => r.taches.filter((t) => t.lot === lot);
  const debut = (lot: string) => parLot(lot)[0].date_debut;

  it("couvre toutes les prestations, plus l'installation et la réception", () => {
    expect(r.taches).toHaveLength(bordereau.length + 2);
    for (const b of bordereau) expect(r.taches.some((t) => t.bpde_ligne_id === b.id)).toBe(true);
    expect(r.taches[0]).toMatchObject({ lot: "installation", ordre: 1 });
    expect(r.taches.at(-1)!.lot).toBe("reception");
    expect(r.avertissements[0]).toContain("1 prestation(s) non reconnue(s)");
    expect(parLot("divers")[0].designation).toBe("Prestation particulière");
  });

  it("tient exactement entre la date de commencement et la date de fin", () => {
    expect(Math.min(...r.taches.map((t) => Date.parse(t.date_debut)))).toBe(Date.parse("2026-03-02"));
    expect(Math.max(...r.taches.map((t) => Date.parse(t.date_fin)))).toBe(Date.parse("2026-12-31"));
    expect(r.joursOuvres).toBe(joursOuvresEntre(options.debut, options.fin, JOURS_PAR_DEFAUT).length);
  });

  it("ne planifie que des jours ouvrés, avec des durées cohérentes", () => {
    for (const t of r.taches) {
      expect(new Date(t.date_debut).getUTCDay()).not.toBe(0);
      expect(new Date(t.date_fin).getUTCDay()).not.toBe(0);
      expect(t.date_fin >= t.date_debut).toBe(true);
      expect(t.duree_jours).toBe(dureeEntre(t.date_debut, t.date_fin, JOURS_PAR_DEFAUT));
    }
  });

  it("respecte l'ordre d'exécution d'un chantier, avec des lots qui se recouvrent", () => {
    const ordre = ["installation", "terrassement", "fondations", "structure", "maconnerie", "enduits", "revetements", "peinture", "reception"];
    for (let i = 1; i < ordre.length; i++) expect(debut(ordre[i]) >= debut(ordre[i - 1])).toBe(true);
    // Lots techniques engagés pendant la maçonnerie, avant les enduits.
    expect(debut("plomberie") > debut("maconnerie") && debut("plomberie") <= debut("enduits")).toBe(true);
    expect(debut("electricite") <= debut("enduits")).toBe(true);
    // Recouvrement : la maçonnerie commence avant la fin de la structure.
    expect(debut("maconnerie") < parLot("structure").at(-1)!.date_fin).toBe(true);
    // La réception clôt le planning, après la fin de tous les autres lots.
    const finAutres = Math.max(...r.taches.filter((t) => t.lot !== "reception").map((t) => Date.parse(t.date_fin)));
    expect(Date.parse(debut("reception")) >= finAutres - 86_400_000 * 2).toBe(true);
  });

  it("donne plus de durée aux lots les plus lourds et lie les tâches entre elles", () => {
    const duree = (lot: string) => dureeEntre(debut(lot), parLot(lot).at(-1)!.date_fin, JOURS_PAR_DEFAUT);
    expect(duree("structure")).toBeGreaterThan(duree("terrassement"));
    expect(parLot("fondations")[0].dependances).toEqual([parLot("terrassement")[0].ordre]);
    expect(r.taches[0].dependances).toEqual([]);
    expect(new Set(r.taches.map((t) => t.ordre)).size).toBe(r.taches.length);
  });

  it("suit un lot imposé et fonctionne sans prix", () => {
    const sansPrix = genererPlanning([{ ...l("1", "Prestation particulière", 0, null), lot: "peinture" }, l("2", "Carrelage", 10, null)], { ...options, ajouterJalons: false });
    expect(sansPrix.taches.map((t) => t.lot)).toEqual(["revetements", "peinture"]);
    expect(sansPrix.avertissements.join(" ")).toContain("parts égales");
    expect(sansPrix.taches[0].date_debut).toBe("2026-03-02");
    expect(sansPrix.taches.at(-1)!.date_fin).toBe("2026-12-31");
  });

  it("tient dans un délai très court et refuse les paramètres impossibles", () => {
    const court = genererPlanning(bordereau, { debut: "2026-03-02", fin: "2026-03-04", jours: JOURS_PAR_DEFAUT });
    expect(court.taches.every((t) => t.date_debut >= "2026-03-02" && t.date_fin <= "2026-03-04")).toBe(true);
    expect(court.avertissements.join(" ")).toContain("Délai court");
    expect(() => genererPlanning(bordereau, { debut: "2026-03-10", fin: "2026-03-02", jours: JOURS_PAR_DEFAUT })).toThrow("antérieure");
    expect(() => genererPlanning(bordereau, { debut: "2026-03-08", fin: "2026-03-08", jours: JOURS_PAR_DEFAUT })).toThrow("Aucun jour ouvré");
    expect(() => genererPlanning([], options)).toThrow("bordereau");
  });
});

describe("suivi du planning", () => {
  const auj = new Date(Date.UTC(2026, 5, 15));
  it("donne le statut d'une tâche", () => {
    expect(statutTache({ date_debut: "2026-07-01", date_fin: "2026-07-10", avancement: 0 }, auj)).toBe("Non démarrée");
    expect(statutTache({ date_debut: "2026-06-10", date_fin: "2026-06-20", avancement: 0 }, auj)).toBe("En cours");
    expect(statutTache({ date_debut: "2026-06-01", date_fin: "2026-06-10", avancement: 60 }, auj)).toBe("En retard");
    expect(statutTache({ date_debut: "2026-06-01", date_fin: "2026-06-10", avancement: 100 }, auj)).toBe("Terminée");
  });

  it("pondère l'avancement d'ensemble par la durée et trie par lot", () => {
    expect(avancementPlanning([{ duree_jours: 30, avancement: 100 }, { duree_jours: 10, avancement: 0 }])).toBe(75);
    expect(avancementPlanning([])).toBe(0);
    expect(trierTaches([{ lot: "peinture", ordre: 1 }, { lot: "structure", ordre: 9 }, { lot: "structure", ordre: 2 }]).map((t) => t.ordre)).toEqual([2, 9, 1]);
    expect(CLES_LOTS[0]).toBe("installation");
  });
});
