"use client";
import { messageBase } from "./fichiers";
import { supabaseNavigateur } from "./supabase/client";

const TABLES = ["marches", "avenants", "reserves", "intervenants", "ordres_service", "pv_reunions", "bpde_lignes", "attachements", "attachement_lignes", "documents", "decomptes", "garanties", "modeles", "pieces_jointes", "planning_taches"] as const;

/** Exporte toutes les données de l'utilisateur au format JSON. */
export async function exporterTout() {
  const sb = supabaseNavigateur();
  const contenu: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    const { data, error } = await sb.from(t).select("*");
    // Table absente (migration non appliquée) : rien à sauvegarder pour elle.
    if (error && (error.code === "PGRST205" || error.code === "42P01")) continue;
    if (error) throw new Error(`${t} : ${messageBase(error)}`);
    contenu[t] = data ?? [];
  }
  return { format: "suivi-travaux", version: 1, date: new Date().toISOString(), donnees: contenu };
}

/**
 * Écarte les lignes qu'une restauration ne peut pas reprendre : celles qui pointent vers un fichier du stockage d'un
 * autre compte (sauvegarde issue d'un autre projet ou d'un autre utilisateur — le fichier n'a pas suivi).
 * Un document scanné garde ses données ; seul le lien vers le fichier est retiré.
 */
export function preparerLignes(table: string, lignes: Record<string, unknown>[], userId: string): { lignes: Record<string, unknown>[]; ecartees: number } {
  const ailleurs = (chemin: unknown) => typeof chemin === "string" && chemin !== "" && !chemin.startsWith(`${userId}/`);
  let ecartees = 0;
  const gardees: Record<string, unknown>[] = [];
  for (const l of lignes) {
    const ligne: Record<string, unknown> = { ...l, user_id: userId };
    if (table === "modeles" && ailleurs(l.chemin)) {
      ecartees++;
      continue;
    }
    if (table === "pieces_jointes" && ailleurs(l.chemin)) {
      if (!l.texte && !l.resume) {
        ecartees++;
        continue;
      }
      ligne.chemin = null;
    }
    if ("scan_path" in ligne && ailleurs(ligne.scan_path)) ligne.scan_path = null;
    gardees.push(ligne);
  }
  return { lignes: gardees, ecartees };
}

/**
 * Restaure une sauvegarde : les lignes sont insérées ou mises à jour (même identifiant),
 * rattachées à l'utilisateur connecté. Les données existantes non présentes dans la sauvegarde sont conservées.
 */
export async function restaurer(json: unknown): Promise<{ total: number; ecartees: number }> {
  const s = json as { format?: string; donnees?: Record<string, Record<string, unknown>[]> };
  if (s?.format !== "suivi-travaux" || !s.donnees) throw new Error("Fichier de sauvegarde non reconnu");
  const sb = supabaseNavigateur();
  const { data } = await sb.auth.getUser();
  if (!data.user) throw new Error("Session expirée");
  let total = 0;
  let ecartees = 0;
  for (const t of TABLES) {
    const prepare = preparerLignes(t, s.donnees[t] ?? [], data.user.id);
    ecartees += prepare.ecartees;
    for (let i = 0; i < prepare.lignes.length; i += 500) {
      const { error } = await sb.from(t).upsert(prepare.lignes.slice(i, i + 500));
      if (error) throw new Error(`${t} : ${messageBase(error)}`);
    }
    total += prepare.lignes.length;
  }
  return { total, ecartees };
}
