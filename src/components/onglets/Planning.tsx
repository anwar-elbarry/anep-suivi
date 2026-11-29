"use client";
import { CalendarRange, FileSpreadsheet, Plus, Printer, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { aujourdhuiUtc, calculerDelais, formatDate, versIso } from "@/lib/calculs";
import { appelerRouteIA, iaActivee, inserer, modifier, supprimer, supprimerParMarche } from "@/lib/donnees";
import { exporterPlanningCsv, exporterPlanningExcel } from "@/lib/exportPlanning";
import {
  avancementPlanning,
  classerPrestation,
  CLES_LOTS,
  couleurLot,
  dureeEntre,
  finDepuisDuree,
  genererPlanning,
  JOURS_PAR_DEFAUT,
  joursOuvresEntre,
  libelleLot,
  LOTS,
  NOMS_JOURS,
  prochainJourOuvre,
  statutTache,
  trierTaches,
  type LigneAPlanifier,
  type StatutTache,
} from "@/lib/planning";
import type { PlanningTache } from "@/lib/types";
import { ImportBpde } from "../ImportBpde";
import { Gantt, type ZoomGantt } from "../planning/Gantt";
import { ChampNombre, Chiffre, Erreur, Vide } from "../ui";
import type { PropsOnglet } from "./types";

const COULEURS_STATUT: Record<StatutTache, string> = {
  "Non démarrée": "bg-slate-200/80 text-slate-700",
  "En cours": "bg-bleu-pale text-bleu-texte",
  Terminée: "bg-encre text-white",
  "En retard": "bg-rouge-pale text-rouge-fonce",
};
const ZOOMS: { cle: ZoomGantt; libelle: string }[] = [
  { cle: "jours", libelle: "Jours" },
  { cle: "semaines", libelle: "Semaines" },
  { cle: "mois", libelle: "Mois" },
];

/** Planning des travaux : paramètres, génération à partir du bordereau, diagramme de Gantt et tableau modifiable. */
export function OngletPlanning({ dossier, recharger, allerA }: PropsOnglet) {
  const { marche, bpde } = dossier;
  const auj = aujourdhuiUtc();
  const delais = useMemo(() => calculerDelais(marche, dossier.ordres, auj), [marche, dossier.ordres, auj]);

  // Paramètres : ceux du dernier planning généré, à défaut les dates du marché (OS de démarrage, fin prévue).
  const [debut, setDebut] = useState(marche.planning_debut ?? (delais.dateDemarrage ? versIso(delais.dateDemarrage) : (marche.date_debut ?? "")) ?? "");
  const [fin, setFin] = useState(marche.planning_fin ?? (delais.finPrevue ? versIso(delais.finPrevue) : "") ?? "");
  const [jours, setJours] = useState<number[]>(marche.planning_jours?.length ? marche.planning_jours : JOURS_PAR_DEFAUT);
  const [ajouterJalons, setAjouterJalons] = useState(true);
  const [classerIA, setClasserIA] = useState(true);

  const [zoom, setZoom] = useState<ZoomGantt>("semaines");
  const [etat, setEtat] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  /** Modifications en cours d'enregistrement, appliquées tout de suite à l'affichage (diagramme compris). */
  const [modifs, setModifs] = useState<Record<string, Partial<PlanningTache>>>({});
  const [surligne, setSurligne] = useState<string | null>(null);

  const taches = useMemo(() => trierTaches(dossier.planning.map((t) => ({ ...t, ...modifs[t.id] }))), [dossier.planning, modifs]);
  const nbJoursOuvres = useMemo(() => joursOuvresEntre(debut, fin, jours).length, [debut, fin, jours]);
  const nonReconnues = useMemo(() => bpde.filter((l) => !classerPrestation(l.designation)).length, [bpde]);
  const enRetard = taches.filter((t) => statutTache(t, auj) === "En retard").length;
  const lots = [...new Set(taches.map((t) => t.lot))];

  async function generer() {
    setErreur(null);
    setNotes([]);
    if (taches.length && !confirm(`Le planning actuel (${taches.length} tâches) sera remplacé. Les avancements déjà saisis sont repris pour les mêmes prestations. Continuer ?`)) return;
    try {
      const lignes: LigneAPlanifier[] = bpde.map((l) => ({
        id: l.id,
        numero: l.numero,
        designation: l.designation,
        quantite: Number(l.quantite) || 0,
        prix_unitaire: l.prix_unitaire === null ? null : Number(l.prix_unitaire),
      }));
      const complement: string[] = [];
      // Prestations sans mot-clé reconnu : classées par l'IA si elle est activée, sinon dans « Divers ».
      const inconnues = lignes.map((l, i) => ({ i, designation: l.designation })).filter((x) => !classerPrestation(x.designation));
      if (inconnues.length && classerIA && (await iaActivee())) {
        setEtat(`L'IA classe ${inconnues.length} prestation(s) non reconnue(s)…`);
        try {
          const { classes } = await appelerRouteIA<{ classes: { i: number; lot: string }[] }>("planning-lots", { marcheId: marche.id, lignes: inconnues.slice(0, 300) });
          for (const c of classes) if (lignes[c.i] && LOTS[c.lot] && c.lot !== "divers") lignes[c.i].lot = c.lot;
        } catch (e) {
          complement.push(`Classement par l'IA indisponible (${e instanceof Error ? e.message : e}).`);
        }
      }
      setEtat("Calcul du planning…");
      const r = genererPlanning(lignes, { debut, fin, jours, ajouterJalons });
      const acquis = new Map(dossier.planning.filter((t) => t.bpde_ligne_id && Number(t.avancement) > 0).map((t) => [t.bpde_ligne_id!, Number(t.avancement)]));
      setEtat("Enregistrement…");
      await supprimerParMarche("planning_taches", marche.id);
      const aInserer = r.taches.map((t) => ({ ...t, marche_id: marche.id, avancement: (t.bpde_ligne_id && acquis.get(t.bpde_ligne_id)) || 0 }));
      for (let i = 0; i < aInserer.length; i += 400) await inserer("planning_taches", aInserer.slice(i, i + 400));
      await modifier("marches", marche.id, { planning_debut: debut, planning_fin: fin, planning_jours: jours });
      setModifs({});
      await recharger();
      setNotes([`Planning généré : ${r.taches.length} tâches sur ${r.joursOuvres} jours ouvrés.`, ...r.avertissements, ...complement]);
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
    } finally {
      setEtat(null);
    }
  }

  /** Enregistre une modification ; l'affichage (tableau et diagramme) est mis à jour sans attendre. */
  async function maj(t: PlanningTache, patch: Partial<PlanningTache>) {
    setErreur(null);
    setModifs((m) => ({ ...m, [t.id]: { ...m[t.id], ...patch } }));
    try {
      await modifier("planning_taches", t.id, patch);
      await recharger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
    } finally {
      setModifs((m) => {
        const reste = { ...m };
        delete reste[t.id];
        return reste;
      });
    }
  }

  // Début, fin et durée restent cohérents : changer le début ou la durée déplace la fin ; changer la fin recalcule la durée.
  const majDebut = (t: PlanningTache, v: string) => {
    if (!v) return;
    const d = prochainJourOuvre(v, jours);
    maj(t, { date_debut: d, date_fin: finDepuisDuree(d, t.duree_jours, jours) });
  };
  const majFin = (t: PlanningTache, v: string) => {
    if (!v) return;
    if (v < t.date_debut) return setErreur("La date de fin ne peut pas précéder la date de début de la tâche.");
    maj(t, { date_fin: v, duree_jours: dureeEntre(t.date_debut, v, jours) });
  };
  const majDuree = (t: PlanningTache, n: number | null) => {
    const duree = Math.max(1, Math.round(n ?? 1));
    if (duree !== Number(t.duree_jours)) maj(t, { duree_jours: duree, date_fin: finDepuisDuree(t.date_debut, duree, jours) });
  };

  async function ajouterTache() {
    setErreur(null);
    try {
      const d = prochainJourOuvre(debut || versIso(auj), jours);
      await inserer("planning_taches", {
        marche_id: marche.id,
        ordre: Math.max(0, ...taches.map((t) => t.ordre)) + 1,
        lot: "divers",
        designation: "Nouvelle tâche",
        date_debut: d,
        date_fin: finDepuisDuree(d, 5, jours),
        duree_jours: 5,
      });
      await recharger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
    }
  }

  function montrer(t: PlanningTache) {
    setSurligne(t.id);
    document.getElementById(`tache-${t.id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  if (!dossier.planningDisponible) {
    return (
      <section className="carte p-5 text-sm text-slate-600">
        <p className="flex items-center gap-2 font-semibold text-encre">
          <CalendarRange size={16} /> Planning des travaux
        </p>
        <p className="mt-1">
          Indisponible : base de données à mettre à jour. Appliquez le fichier <code>supabase/migrations/20261202000000_planning.sql</code> (voir README).
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <Erreur message={erreur} />

      {/* Paramètres */}
      <div className="carte p-4 sm:p-5">
        <h2 className="mb-3 font-semibold">Paramètres du planning</h2>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="space-y-3">
            <div>
              <span className="etiquette">Bordereau des prix (BPDE)</span>
              {bpde.length ? (
                <p className="text-sm">
                  <strong>{bpde.length}</strong> prestation(s) du bordereau du marché.{" "}
                  <button className="text-bleu-texte underline" onClick={() => allerA("bpde")}>
                    Voir ou modifier le BPDE
                  </button>
                </p>
              ) : (
                <p className="mb-2 text-sm text-slate-600">Aucun bordereau pour ce marché : importez-le (Excel, CSV, PDF ou scan) pour générer le planning.</p>
              )}
              <div className="mt-2">
                <ImportBpde marcheId={marche.id} nbExistant={bpde.length} onImporte={recharger} />
              </div>
            </div>
            {nonReconnues > 0 && (
              <label className="flex items-start gap-2 text-sm text-slate-600">
                <input type="checkbox" className="mt-1" checked={classerIA} onChange={(e) => setClasserIA(e.target.checked)} />
                <span>
                  <Sparkles size={13} className="mr-1 inline" />
                  Faire classer par l&apos;IA les {nonReconnues} prestation(s) dont le lot n&apos;est pas reconnu (1 requête) ; sinon elles vont dans « Divers ».
                </span>
              </label>
            )}
            <label className="flex items-start gap-2 text-sm text-slate-600">
              <input type="checkbox" className="mt-1" checked={ajouterJalons} onChange={(e) => setAjouterJalons(e.target.checked)} />
              <span>Ajouter l&apos;installation de chantier et le nettoyage / réception s&apos;ils ne figurent pas au bordereau.</span>
            </label>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="etiquette">Date de commencement des travaux</span>
                <input className="champ" type="date" value={debut} onChange={(e) => setDebut(e.target.value)} />
              </label>
              <label className="block">
                <span className="etiquette">Date prévue de fin des travaux</span>
                <input className="champ" type="date" value={fin} min={debut || undefined} onChange={(e) => setFin(e.target.value)} />
              </label>
            </div>
            <fieldset>
              <legend className="etiquette">Jours travaillés</legend>
              <div className="flex flex-wrap gap-1.5">
                {[1, 2, 3, 4, 5, 6, 0].map((j) => {
                  const actif = jours.includes(j);
                  return (
                    <button
                      key={j}
                      type="button"
                      aria-pressed={actif}
                      className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${actif ? "bg-encre text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200"}`}
                      onClick={() => setJours(actif ? jours.filter((x) => x !== j) : [...jours, j].sort())}
                    >
                      {NOMS_JOURS[j]}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <div className="flex flex-wrap items-center gap-3">
              <button className="btn-primaire" onClick={generer} disabled={!!etat || !bpde.length || !debut || !fin || nbJoursOuvres < 1}>
                <CalendarRange size={15} className={etat ? "animate-pulse" : ""} /> {etat ?? "Générer le planning détaillé"}
              </button>
              <span className="text-sm text-slate-600">
                {debut && fin ? (nbJoursOuvres > 0 ? `${nbJoursOuvres} jours ouvrés entre ces dates` : "Aucun jour ouvré entre ces dates") : "Renseignez les deux dates"}
              </span>
            </div>
          </div>
        </div>
        {notes.length > 0 && (
          <ul className="mt-4 rounded-lg border border-bleu/30 bg-bleu-pale px-4 py-2 text-sm text-bleu-texte">
            {notes.map((n) => (
              <li key={n}>• {n}</li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-slate-500">
          Le planning est une proposition : les prestations sont classées par lot, enchaînées dans l&apos;ordre d&apos;exécution d&apos;un chantier de bâtiment (avec recouvrement des
          lots) et réparties au prorata des montants entre les deux dates. Il ne tient compte ni des effectifs, ni des cadences, ni des jours fériés, ni des intempéries : ajustez-le
          dans le tableau. Il ne vaut pas planning contractuel.
        </p>
      </div>

      {taches.length === 0 ? (
        <Vide>Aucun planning pour ce marché. Renseignez les dates, puis « Générer le planning détaillé ».</Vide>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Chiffre label="Tâches" valeur={taches.length} sous={`${lots.length} lot(s)`} />
            <Chiffre label="Période" valeur={`${formatDate(taches.reduce((a, t) => (t.date_debut < a ? t.date_debut : a), taches[0].date_debut))}`} sous={`au ${formatDate(taches.reduce((a, t) => (t.date_fin > a ? t.date_fin : a), taches[0].date_fin))}`} />
            <Chiffre label="Avancement du planning" valeur={`${avancementPlanning(taches).toFixed(0)} %`} sous="pondéré par la durée des tâches" />
            <Chiffre label="Tâches en retard" valeur={enRetard} sous="fin dépassée, non terminées" alerte={enRetard > 0} />
          </div>

          {/* Diagramme */}
          <div className="carte p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <h2 className="font-semibold">Diagramme de Gantt</h2>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                <div className="flex rounded-full bg-slate-100 p-1" role="group" aria-label="Échelle du diagramme">
                  {ZOOMS.map((z) => (
                    <button key={z.cle} aria-pressed={zoom === z.cle} className={`rounded-full px-3 py-1 text-xs font-medium ${zoom === z.cle ? "bg-encre text-white" : "text-slate-600 hover:bg-white"}`} onClick={() => setZoom(z.cle)}>
                      {z.libelle}
                    </button>
                  ))}
                </div>
                <a className="btn" href={`/marches/${marche.id}/imprimer?doc=planning`} target="_blank" rel="noopener">
                  <Printer size={15} /> PDF
                </a>
                <button className="btn" onClick={() => exporterPlanningExcel(dossier, jours)}>
                  <FileSpreadsheet size={15} /> Excel
                </button>
                <button className="btn" onClick={() => exporterPlanningCsv(dossier, jours)}>
                  CSV
                </button>
              </div>
            </div>
            <Gantt taches={taches} debut={marche.planning_debut ?? debut} fin={marche.planning_fin ?? fin} jours={jours} zoom={zoom} onChoisir={montrer} />
          </div>

          {/* Tableau */}
          <div className="carte overflow-x-auto">
            <div className="flex items-center justify-between px-4 py-3">
              <h2 className="font-semibold">Tableau détaillé</h2>
              <button className="btn" onClick={ajouterTache}>
                <Plus size={15} /> Tâche
              </button>
            </div>
            <table className="tableau">
              <thead>
                <tr>
                  <th className="w-12">N°</th>
                  <th className="w-72">Lot</th>
                  <th>Désignation de la prestation</th>
                  <th className="w-36">Début</th>
                  <th className="w-36">Fin</th>
                  <th className="num w-24">Durée (j)</th>
                  <th className="num w-24">Avanc. (%)</th>
                  <th className="w-28">Statut</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {taches.map((t) => {
                  const statut = statutTache(t, auj);
                  return (
                    <tr key={t.id} id={`tache-${t.id}`} className={surligne === t.id ? "bg-bleu-pale/70" : ""}>
                      <td className="pt-4 tabular-nums text-slate-500">{t.ordre}</td>
                      <td>
                        <span className="flex items-center gap-2">
                          <span className="inline-block h-3 w-1.5 shrink-0 rounded-sm" style={{ background: couleurLot(t.lot) }} aria-hidden />
                          <select className="champ px-2 py-1" value={t.lot} aria-label="Lot" onChange={(e) => maj(t, { lot: e.target.value })}>
                            {CLES_LOTS.map((c) => (
                              <option key={c} value={c}>
                                {libelleLot(c)}
                              </option>
                            ))}
                          </select>
                        </span>
                      </td>
                      <td>
                        <textarea
                          className="champ px-2 py-1"
                          rows={1}
                          key={t.designation}
                          defaultValue={t.designation}
                          aria-label="Désignation"
                          onBlur={(e) => {
                            const v = e.target.value.trim();
                            if (v && v !== t.designation) maj(t, { designation: v });
                          }}
                        />
                        {t.numero && <span className="text-xs text-slate-500">Prix n° {t.numero}</span>}
                      </td>
                      <td>
                        <input className="champ px-2 py-1" type="date" value={t.date_debut} aria-label="Date de début" onChange={(e) => majDebut(t, e.target.value)} />
                      </td>
                      <td>
                        <input className="champ px-2 py-1" type="date" value={t.date_fin} min={t.date_debut} aria-label="Date de fin" onChange={(e) => majFin(t, e.target.value)} />
                      </td>
                      <td>
                        <ChampNombre className="champ px-2 py-1 text-right" valeur={Number(t.duree_jours)} onChange={(n) => majDuree(t, n)} aria-label="Durée en jours ouvrés" />
                      </td>
                      <td>
                        <ChampNombre
                          className="champ px-2 py-1 text-right"
                          valeur={Number(t.avancement) || 0}
                          onChange={(n) => {
                            const v = Math.min(100, Math.max(0, n ?? 0));
                            if (v !== (Number(t.avancement) || 0)) maj(t, { avancement: v });
                          }}
                          aria-label="Avancement en pour cent"
                        />
                      </td>
                      <td className="pt-3.5">
                        <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${COULEURS_STATUT[statut]}`}>{statut}</span>
                      </td>
                      <td>
                        <button
                          className="btn-icone hover:text-rouge-fonce"
                          aria-label={`Supprimer la tâche ${t.ordre}`}
                          onClick={async () => {
                            if (!confirm(`Supprimer la tâche « ${t.designation} » du planning ?`)) return;
                            try {
                              await supprimer("planning_taches", t.id);
                              await recharger();
                            } catch (e) {
                              setErreur(e instanceof Error ? e.message : String(e));
                            }
                          }}
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">
            Durées en jours ouvrés ({jours.map((j) => NOMS_JOURS[j]).join(", ")}). Modifier le début ou la durée d&apos;une tâche déplace sa fin ; modifier la fin recalcule sa durée. Les
            autres tâches ne sont pas décalées automatiquement.
          </p>
        </>
      )}
    </section>
  );
}
