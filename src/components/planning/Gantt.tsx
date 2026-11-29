"use client";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { ajouterJours, aujourdhuiUtc, ecartJours, formatDate, versDate } from "@/lib/calculs";
import { couleurLot, etendue, FAMILLES, libelleLot, LOTS, statutTache, type CleFamille } from "@/lib/planning";
import type { PlanningTache } from "@/lib/types";

export type ZoomGantt = "jours" | "semaines" | "mois";
const PX_PAR_JOUR: Record<ZoomGantt, number> = { jours: 28, semaines: 9, mois: 3.2 };
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/**
 * Diagramme de Gantt du planning : une ligne par tâche, regroupées par lot, barres colorées par famille de lots,
 * jalons de début et de fin des travaux, repère du jour. À l'écran : zoom, lots repliables, info-bulle, clic vers
 * le tableau. `largeurFixe` (impression) ajuste l'échelle à la largeur donnée, sans défilement ni interaction.
 */
export function Gantt({
  taches,
  debut,
  fin,
  jours,
  zoom = "semaines",
  largeurFixe,
  onChoisir,
}: {
  taches: PlanningTache[];
  debut?: string | null;
  fin?: string | null;
  /** Jours travaillés (0 = dimanche … 6 = samedi). */
  jours: number[];
  zoom?: ZoomGantt;
  largeurFixe?: number;
  onChoisir?: (t: PlanningTache) => void;
}) {
  const impression = largeurFixe !== undefined;
  const [replies, setReplies] = useState<Set<string>>(new Set());
  const [bulle, setBulle] = useState<{ t: PlanningTache; x: number; y: number } | null>(null);
  const auj = aujourdhuiUtc();
  const plage = useMemo(() => etendue(taches, debut, fin), [taches, debut, fin]);
  const groupes = useMemo(() => {
    const g: { lot: string; taches: PlanningTache[] }[] = [];
    for (const t of taches) {
      if (g.at(-1)?.lot === t.lot) g.at(-1)!.taches.push(t);
      else g.push({ lot: t.lot, taches: [t] });
    }
    return g;
  }, [taches]);

  if (!plage || !taches.length) return null;

  // Un jour de marge de part et d'autre, pour que jalons et barres ne touchent pas les bords.
  const origine = ajouterJours(plage.debut, -1);
  const nbJours = plage.jours + 2;
  const largeurLibelles = impression ? 210 : 260;
  const px = impression ? (largeurFixe - largeurLibelles) / nbJours : PX_PAR_JOUR[zoom];
  const largeur = nbJours * px;
  const hLigne = impression ? 17 : 30;
  const hBarre = impression ? 9 : 14;
  const x = (iso: string | Date) => ecartJours(origine, typeof iso === "string" ? versDate(iso)! : iso) * px;

  // Graduation : mois, puis semaines (lundis) ou jours selon l'échelle.
  const mois: { x: number; l: number; texte: string }[] = [];
  for (let d = new Date(Date.UTC(origine.getUTCFullYear(), origine.getUTCMonth(), 1)); ecartJours(origine, d) < nbJours; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
    const suivant = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    const g = Math.max(0, ecartJours(origine, d)) * px;
    const dr = Math.min(nbJours, ecartJours(origine, suivant)) * px;
    mois.push({ x: g, l: dr - g, texte: dr - g > 70 ? `${MOIS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : dr - g > 30 ? MOIS[d.getUTCMonth()] : "" });
  }
  const tousLesJours = Array.from({ length: nbJours }, (_, i) => ajouterJours(origine, i));
  const detailJours = px >= 18;
  const detailSemaines = px >= 5;
  const lundis = tousLesJours.filter((d) => d.getUTCDay() === 1);
  const xAuj = auj >= origine && ecartJours(origine, auj) < nbJours ? x(auj) + px / 2 : null;

  const familles = [...new Set(groupes.map((g) => LOTS[g.lot]?.famille ?? "exterieurs"))] as CleFamille[];
  const basculer = (lot: string) =>
    setReplies((r) => {
      const s = new Set(r);
      if (!s.delete(lot)) s.add(lot);
      return s;
    });

  const cellule = `sticky left-0 z-10 flex shrink-0 items-center border-r border-slate-200 bg-white ${impression ? "px-1.5" : "px-3"}`;

  return (
    <figure className="m-0" style={{ printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }}>
      <figcaption className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 ${impression ? "mb-1 text-[9px]" : "mb-3 text-xs"}`}>
        {familles.map((f) => (
          <span key={f} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-4 rounded-[3px]" style={{ background: FAMILLES[f].couleur }} />
            {FAMILLES[f].libelle}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rotate-45 bg-encre" /> Début et fin des travaux
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-4 rounded-[3px] bg-slate-300">
            <span className="block h-full w-1/2 rounded-l-[3px] bg-encre/45" />
          </span>
          Part réalisée
        </span>
        {xAuj !== null && (
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 border-l-2 border-encre/70" /> Aujourd&apos;hui ({formatDate(auj)})
          </span>
        )}
      </figcaption>

      <div
        className={impression ? "" : "max-h-[70vh] overflow-auto rounded-2xl border border-slate-200 bg-white"}
        role="img"
        aria-label={`Diagramme de Gantt : ${taches.length} tâches du ${formatDate(plage.debut)} au ${formatDate(plage.fin)}. Le tableau détaillé reprend les mêmes données.`}
        onMouseLeave={() => setBulle(null)}
      >
        <div className="relative" style={{ width: largeurLibelles + largeur }}>
          {/* Graduation */}
          <div className={`flex border-b border-slate-200 bg-white ${impression ? "" : "sticky top-0 z-20"}`} style={{ height: impression ? 24 : 44 }}>
            <div className={`${cellule} z-30 font-medium text-slate-500 ${impression ? "text-[9px]" : "text-xs"}`} style={{ width: largeurLibelles }}>
              Lot / prestation
            </div>
            <div className="relative" style={{ width: largeur }}>
              {mois.map((m) => (
                <div key={m.x} className={`absolute top-0 overflow-hidden whitespace-nowrap border-l border-slate-200 pl-1.5 font-medium text-slate-600 ${impression ? "text-[8px] leading-[12px]" : "pt-1 text-xs"}`} style={{ left: m.x, width: m.l }}>
                  {m.texte}
                </div>
              ))}
              {detailJours
                ? tousLesJours.map((d, i) => (
                    <div key={i} className={`absolute bottom-0.5 text-center text-[10px] tabular-nums ${jours.includes(d.getUTCDay()) ? "text-slate-500" : "text-slate-300"}`} style={{ left: i * px, width: px }}>
                      {d.getUTCDate()}
                    </div>
                  ))
                : detailSemaines &&
                  !impression &&
                  lundis.map((d) => (
                    <div key={d.getTime()} className="absolute bottom-0.5 pl-1 text-[10px] tabular-nums text-slate-400" style={{ left: x(d) }}>
                      {d.getUTCDate()}
                    </div>
                  ))}
            </div>
          </div>

          {/* Fond : jours non travaillés, traits des mois et des semaines, repère du jour */}
          <div className="pointer-events-none absolute bottom-0" style={{ left: largeurLibelles, width: largeur, top: impression ? 24 : 44 }}>
            {detailJours && tousLesJours.map((d, i) => (jours.includes(d.getUTCDay()) ? null : <div key={i} className="absolute inset-y-0 bg-slate-100/80" style={{ left: i * px, width: px }} />))}
            {detailSemaines && lundis.map((d) => <div key={d.getTime()} className="absolute inset-y-0 border-l border-slate-100" style={{ left: x(d) }} />)}
            {mois.map((m) => (
              <div key={m.x} className="absolute inset-y-0 border-l border-slate-200" style={{ left: m.x }} />
            ))}
            {xAuj !== null && <div className="absolute inset-y-0 border-l-2 border-encre/70" style={{ left: xAuj }} />}
          </div>

          {/* Jalons */}
          <div className="relative flex border-b border-slate-100" style={{ height: hLigne }}>
            <div className={`${cellule} font-medium ${impression ? "text-[9px]" : "text-xs"}`} style={{ width: largeurLibelles }}>
              Jalons
            </div>
            <div className="relative" style={{ width: largeur }}>
              {[
                { date: debut, texte: "Début des travaux", gauche: false },
                { date: fin, texte: "Fin prévue", gauche: true },
              ].map(
                (j) =>
                  j.date &&
                  versDate(j.date) && (
                    <div key={j.texte} className="absolute top-1/2 flex -translate-y-1/2 items-center gap-1.5 whitespace-nowrap" style={j.gauche ? { right: largeur - x(j.date) - px / 2 - 5 } : { left: x(j.date) + px / 2 - 5 }}>
                      {j.gauche && <span className={`text-slate-600 ${impression ? "text-[8px]" : "text-[11px]"}`}>{j.texte} · {formatDate(j.date)}</span>}
                      <span className="inline-block h-2.5 w-2.5 shrink-0 rotate-45 bg-encre ring-2 ring-white" />
                      {!j.gauche && <span className={`text-slate-600 ${impression ? "text-[8px]" : "text-[11px]"}`}>{j.texte} · {formatDate(j.date)}</span>}
                    </div>
                  ),
              )}
              {xAuj !== null && !impression && (
                <span className="absolute top-0 -translate-x-1/2 rounded-b bg-encre px-1 text-[9px] font-medium leading-[13px] text-white" style={{ left: xAuj }}>
                  Aujourd&apos;hui
                </span>
              )}
            </div>
          </div>

          {groupes.map((g) => {
            const replie = !impression && replies.has(g.lot);
            const d0 = g.taches.reduce((a, t) => (t.date_debut < a ? t.date_debut : a), g.taches[0].date_debut);
            const d1 = g.taches.reduce((a, t) => (t.date_fin > a ? t.date_fin : a), g.taches[0].date_fin);
            const couleur = couleurLot(g.lot);
            return (
              <div key={g.lot + g.taches[0].id} style={{ breakInside: "avoid-page" }}>
                <div className="relative flex border-b border-slate-100 bg-slate-50/70" style={{ height: hLigne }}>
                  <div className={`${cellule} !bg-slate-50`} style={{ width: largeurLibelles }}>
                    {impression ? (
                      <span className="truncate text-[9px] font-semibold">{libelleLot(g.lot)}</span>
                    ) : (
                      <button className="flex min-w-0 items-center gap-1 text-left text-xs font-semibold" onClick={() => basculer(g.lot)} aria-expanded={!replie} title={replie ? "Déplier le lot" : "Replier le lot"}>
                        {replie ? <ChevronRight size={14} className="shrink-0" /> : <ChevronDown size={14} className="shrink-0" />}
                        <span className="truncate">{libelleLot(g.lot)}</span>
                        <span className="shrink-0 font-normal text-slate-500">({g.taches.length})</span>
                      </button>
                    )}
                  </div>
                  <div className="relative" style={{ width: largeur }}>
                    <div className="absolute top-1/2 -translate-y-1/2 rounded-[2px]" style={{ left: x(d0) + 1, width: Math.max(3, x(d1) - x(d0) + px - 2), height: impression ? 4 : 6, background: couleur }} />
                  </div>
                </div>
                {!replie &&
                  g.taches.map((t) => {
                    const l = Math.max(4, x(t.date_fin) - x(t.date_debut) + px - 2);
                    const retard = statutTache(t, auj) === "En retard";
                    const avancement = Math.min(100, Math.max(0, Number(t.avancement) || 0));
                    return (
                      <div
                        key={t.id}
                        className={`relative flex border-b border-slate-100 ${impression ? "" : "hover:bg-slate-50/80"}`}
                        style={{ height: hLigne }}
                        onMouseMove={impression ? undefined : (e) => setBulle({ t, x: e.clientX, y: e.clientY })}
                      >
                        <div className={`${cellule} ${impression ? "text-[8.5px]" : "text-xs"} text-slate-700`} style={{ width: largeurLibelles }}>
                          <span className="mr-1.5 shrink-0 tabular-nums text-slate-400">{t.ordre}</span>
                          <span className="truncate" title={t.designation}>
                            {t.designation}
                          </span>
                        </div>
                        <div className="relative" style={{ width: largeur }}>
                          <button
                            type="button"
                            tabIndex={impression ? -1 : 0}
                            className={`absolute top-1/2 block -translate-y-1/2 overflow-hidden rounded-[4px] ${impression ? "" : "cursor-pointer outline-offset-2 focus-visible:outline-2 focus-visible:outline-encre"}`}
                            style={{ left: x(t.date_debut) + 1, width: l, height: hBarre, background: couleur }}
                            aria-label={`${t.designation} : du ${formatDate(t.date_debut)} au ${formatDate(t.date_fin)}, ${t.duree_jours} jour(s) ouvré(s), ${avancement} % réalisé`}
                            onClick={() => onChoisir?.(t)}
                            onFocus={impression ? undefined : (e) => {
                              const r = e.currentTarget.getBoundingClientRect();
                              setBulle({ t, x: r.left, y: r.bottom });
                            }}
                            onBlur={() => setBulle(null)}
                          >
                            {avancement > 0 && <span className="block h-full bg-encre/45" style={{ width: `${avancement}%` }} />}
                          </button>
                          {retard && (
                            <span className={`absolute top-1/2 -translate-y-1/2 whitespace-nowrap font-medium text-rouge-fonce ${impression ? "text-[8px]" : "text-[11px]"}`} style={{ left: x(t.date_debut) + l + 6 }}>
                              ▲ retard
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            );
          })}
        </div>
      </div>

      {bulle && !impression && (
        <div
          className="pointer-events-none fixed z-50 w-64 rounded-2xl border border-slate-200 bg-white p-3 text-xs shadow-xl"
          style={{ left: Math.min(bulle.x + 14, (typeof window === "undefined" ? 1200 : window.innerWidth) - 272), top: bulle.y + 16 }}
        >
          <p className="font-medium text-encre">{bulle.t.designation}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-slate-500">
            <span className="inline-block h-2 w-3 rounded-[2px]" style={{ background: couleurLot(bulle.t.lot) }} />
            {libelleLot(bulle.t.lot)}
            {bulle.t.numero ? ` · prix n° ${bulle.t.numero}` : ""}
          </p>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 tabular-nums">
            <dt className="text-slate-500">Début</dt>
            <dd>{formatDate(bulle.t.date_debut)}</dd>
            <dt className="text-slate-500">Fin</dt>
            <dd>{formatDate(bulle.t.date_fin)}</dd>
            <dt className="text-slate-500">Durée</dt>
            <dd>{bulle.t.duree_jours} jour(s) ouvré(s)</dd>
            <dt className="text-slate-500">Avancement</dt>
            <dd>
              {Number(bulle.t.avancement) || 0} % · {statutTache(bulle.t, auj)}
            </dd>
          </dl>
        </div>
      )}
    </figure>
  );
}
