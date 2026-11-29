"use client";
import * as XLSX from "xlsx";
import { aujourdhuiUtc, formatDate } from "./calculs";
import { libelleLot, NOMS_JOURS, statutTache, trierTaches } from "./planning";
import type { DossierMarche } from "./types";

const nomFichier = (numero: string, ext: string) => `planning-marche-${numero.replace(/[^\w-]+/g, "-")}.${ext}`;

/** Lignes du planning (en-tête du marché, puis une ligne par tâche), communes aux exports Excel et CSV. */
function lignes(dossier: DossierMarche, jours: number[]): (string | number | null)[][] {
  const { marche: m } = dossier;
  const auj = aujourdhuiUtc();
  const taches = trierTaches(dossier.planning);
  const debut = m.planning_debut ?? taches.reduce((a, t) => (t.date_debut < a ? t.date_debut : a), taches[0]?.date_debut ?? "");
  const fin = m.planning_fin ?? taches.reduce((a, t) => (t.date_fin > a ? t.date_fin : a), taches[0]?.date_fin ?? "");
  return [
    [`Planning des travaux — marché n° ${m.numero}`],
    [m.objet],
    [`Entreprise : ${m.entreprise || "—"}`],
    [`Du ${formatDate(debut)} au ${formatDate(fin)} · jours travaillés : ${jours.map((j) => NOMS_JOURS[j]).join(", ")} · édité le ${formatDate(auj)}`],
    [],
    ["N°", "Lot", "N° de prix", "Désignation de la prestation", "Date de début", "Date de fin", "Durée (jours ouvrés)", "Avancement (%)", "Statut", "Dépend de"],
    ...taches.map((t) => [t.ordre, libelleLot(t.lot), t.numero, t.designation, formatDate(t.date_debut), formatDate(t.date_fin), Number(t.duree_jours), Number(t.avancement) || 0, statutTache(t, auj), (t.dependances ?? []).join(", ")]),
  ];
}

export function exporterPlanningExcel(dossier: DossierMarche, jours: number[]) {
  const ws = XLSX.utils.aoa_to_sheet(lignes(dossier, jours));
  ws["!cols"] = [6, 30, 10, 60, 13, 13, 12, 12, 14, 12].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Planning");
  XLSX.writeFile(wb, nomFichier(dossier.marche.numero, "xlsx"));
}

/** CSV à point-virgule, avec indicateur d'encodage pour qu'Excel lise les accents. */
export function exporterPlanningCsv(dossier: DossierMarche, jours: number[]) {
  const csv = XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(lignes(dossier, jours)), { FS: ";" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" }));
  a.download = nomFichier(dossier.marche.numero, "csv");
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}
