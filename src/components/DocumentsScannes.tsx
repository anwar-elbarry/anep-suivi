"use client";
import { FileSpreadsheet, FileText, Image as IconeImage, Paperclip, ScanLine, ScanText, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { formatDate } from "@/lib/calculs";
import { inserer, modifier, ouvrirFichier, supprimer, supprimerFichier, televerser } from "@/lib/donnees";
import { CONSERVER_FICHIERS, EXTENSIONS_ACCEPTEES, extensionAcceptee, extensionDe, TAILLE_MAX_MO, tailleLisible } from "@/lib/fichiers";
import { FORMATS_SCAN, scanner } from "@/lib/scan";
import type { DocumentIA } from "@/lib/schemasIA";
import { versDateIso } from "@/lib/scanValeurs";
import type { DossierMarche, PieceJointe } from "@/lib/types";
import { Champ, Erreur, Modal } from "./ui";

/** Ce que l'on scanne habituellement dans chaque onglet (texte d'aide). */
const EXEMPLES: Record<string, string> = {
  apercu: "marché signé, notification, pièces générales du dossier",
  intervenants: "agréments, attestations, pouvoirs",
  delais: "courriers, mises en demeure, demandes de prolongation",
  planning: "planning de l'entreprise, plannings recalés, notes de phasage",
  pv: "feuilles de présence, annexes des PV",
  attachements: "métrés, croquis cotés, attachements contradictoires",
  documents: "bordereaux de transmission, visas, avis du bureau de contrôle",
  financier: "ordres de paiement, factures, situations",
  garanties: "mainlevées, attestations, courriers des organismes",
  avenants: "rapports de présentation, notes justificatives, approbations",
  reception: "PV de réception, levées de réserves",
  physique: "rapports d'avancement, comptes rendus de visite",
  decompte: "projet de décompte signé, pièces justificatives",
  bpde: "bordereau des prix signé, sous-détails de prix",
};

interface Fiche {
  id?: string;
  nom: string;
  type_document: string;
  date_document: string;
  reference: string;
  resume: string;
  texte: string;
  remarques: string[];
}

/** Réunit les parties d'un document lu en plusieurs requêtes. */
function assembler(lots: DocumentIA[]): Fiche {
  const premier = (f: (l: DocumentIA) => string) => lots.map(f).find((x) => x.trim())?.trim() ?? "";
  return {
    nom: premier((l) => l.titre),
    type_document: premier((l) => l.type_document),
    date_document: lots.map((l) => versDateIso(l.date_document)).find(Boolean) ?? "",
    reference: [...new Set(lots.map((l) => l.references.trim()).filter(Boolean))].join(" ; "),
    resume: lots.map((l) => l.resume.trim()).filter(Boolean).join(" "),
    texte: lots.map((l) => l.texte.trim()).filter(Boolean).join("\n\n"),
    remarques: [...new Set(lots.flatMap((l) => l.remarques.map((r) => r.trim())).filter(Boolean))],
  };
}

function Icone({ piece }: { piece: PieceJointe }) {
  const ext = extensionDe(piece.nom);
  const I = !piece.chemin ? ScanText : ["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(ext) ? IconeImage : ext === "xlsx" ? FileSpreadsheet : FileText;
  return <I size={17} className="mt-0.5 shrink-0 text-bleu-texte" />;
}

/**
 * Documents scannés d'un onglet de la fiche marché, affichés sous chaque onglet.
 * Le document (photo, PDF) est lu par l'IA puis abandonné : seules ses données (titre, date, références, résumé,
 * texte) sont enregistrées, après relecture. Le dépôt de fichiers n'est proposé que si leur conservation est activée.
 */
export function DocumentsScannes({ dossier, onglet, libelle, recharger }: { dossier: DossierMarche; onglet: string; libelle: string; recharger: () => Promise<void> }) {
  const entreeScan = useRef<HTMLInputElement>(null);
  const entreeFichier = useRef<HTMLInputElement>(null);
  const [etat, setEtat] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [fiche, setFiche] = useState<Fiche | null>(null);
  const pieces = dossier.pieces.filter((p) => p.onglet === onglet);

  async function scannerDocument(fichiers: File[]) {
    if (!fichiers.length || etat) return;
    setErreur(null);
    try {
      const lots = await scanner<DocumentIA>("document", { marcheId: dossier.marche.id, onglet: libelle }, fichiers, setEtat);
      const lue = assembler(lots);
      if (!lue.texte && !lue.resume) throw new Error("Aucun contenu lisible dans ce document.");
      setFiche({ ...lue, nom: lue.nom || fichiers[0].name.replace(/\.[^.]+$/, "") });
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
    } finally {
      setEtat(null);
    }
  }

  async function deposer(fichiers: File[]) {
    if (!fichiers.length || etat) return;
    setErreur(null);
    const refus: string[] = [];
    for (const [i, f] of fichiers.entries()) {
      setEtat(fichiers.length > 1 ? `Envoi ${i + 1} / ${fichiers.length}…` : "Envoi…");
      try {
        if (!extensionAcceptee(f.name)) throw new Error("format non accepté (PDF, image, Word .docx, Excel .xlsx ou texte)");
        const chemin = await televerser(dossier.marche.id, "pieces", f);
        try {
          await inserer("pieces_jointes", { marche_id: dossier.marche.id, onglet, nom: f.name.slice(0, 200), chemin, taille: f.size });
        } catch (e) {
          await supprimerFichier(chemin); // pas de fichier orphelin si l'enregistrement échoue
          throw e;
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        refus.push(message.includes(f.name) ? message : `« ${f.name} » : ${message}`);
      }
    }
    setEtat(null);
    if (refus.length) setErreur(refus.join(" — "));
    await recharger();
  }

  async function retirer(p: PieceJointe) {
    if (!confirm(`Supprimer « ${p.nom} » ?`)) return;
    try {
      await supprimer("pieces_jointes", p.id);
      await supprimerFichier(p.chemin);
      await recharger();
    } catch (e) {
      setErreur(e instanceof Error ? e.message : String(e));
    }
  }

  function ouvrir(p: PieceJointe) {
    if (p.chemin) ouvrirFichier(p.chemin).catch((e) => setErreur(e instanceof Error ? e.message : String(e)));
    else setFiche({ id: p.id, nom: p.nom, type_document: p.type_document ?? "", date_document: p.date_document ?? "", reference: p.reference ?? "", resume: p.resume ?? "", texte: p.texte ?? "", remarques: [] });
  }

  if (!dossier.piecesDisponibles) {
    return (
      <section className="no-print carte mt-6 p-4 text-sm text-slate-600" aria-label="Documents scannés">
        <p className="flex items-center gap-2 font-semibold text-encre">
          <ScanLine size={16} /> Documents scannés
        </p>
        <p className="mt-1">
          Indisponibles : base de données à mettre à jour. Appliquez les fichiers <code>20261129000000_pieces_jointes.sql</code> et{" "}
          <code>20261130000000_documents_scannes.sql</code> de <code>supabase/migrations/</code> (voir README).
        </p>
      </section>
    );
  }

  return (
    <section className="no-print carte mt-6 p-4 sm:p-5" aria-label={`Documents scannés — ${libelle}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="flex items-center gap-2 font-semibold">
          <ScanLine size={16} /> Documents scannés — {libelle}
          {pieces.length > 0 && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{pieces.length}</span>}
        </h2>
        <div className="ml-auto flex flex-wrap gap-2">
          {CONSERVER_FICHIERS && (
            <button className="btn" onClick={() => entreeFichier.current?.click()} disabled={!!etat}>
              <Upload size={15} /> Ajouter des fichiers
            </button>
          )}
          <button className="btn-primaire" onClick={() => entreeScan.current?.click()} disabled={!!etat}>
            <ScanLine size={15} className={etat ? "animate-pulse" : ""} /> {etat ?? "Scanner un document"}
          </button>
        </div>
        <input
          ref={entreeScan}
          type="file"
          multiple
          hidden
          accept={FORMATS_SCAN}
          onChange={(e) => {
            const f = [...(e.target.files ?? [])];
            e.target.value = "";
            scannerDocument(f);
          }}
        />
        <input
          ref={entreeFichier}
          type="file"
          multiple
          hidden
          accept={`${EXTENSIONS_ACCEPTEES},application/pdf,image/*`}
          onChange={(e) => {
            const f = [...(e.target.files ?? [])];
            e.target.value = "";
            deposer(f);
          }}
        />
      </div>
      <p className="mt-1 text-xs text-slate-500">
        Photo ou PDF d&apos;un document de cet onglet{EXEMPLES[onglet] ? ` (${EXEMPLES[onglet]})` : ""} : l&apos;IA le lit et ses données sont enregistrées — titre, date,
        références, résumé et texte. Le fichier lui-même n&apos;est pas conservé{CONSERVER_FICHIERS ? `, sauf dépôt par « Ajouter des fichiers » (${TAILLE_MAX_MO} Mo max.)` : ""}.
      </p>
      <div className="mt-3">
        <Erreur message={erreur} />
      </div>
      {pieces.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 px-4 py-5 text-center text-sm text-slate-500">Aucun document scanné dans cet onglet.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {pieces.map((p) => (
            <li key={p.id} className="flex items-start gap-3 py-2.5">
              <Icone piece={p} />
              <button className="min-w-0 flex-1 text-left" title={p.chemin ? `Ouvrir « ${p.nom} »` : "Voir les données du document"} onClick={() => ouvrir(p)}>
                <span className="block truncate text-sm font-medium hover:underline">{p.nom}</span>
                {p.chemin ? (
                  <span className="flex items-center gap-1 text-xs text-slate-500">
                    <Paperclip size={11} /> Fichier conservé · {tailleLisible(Number(p.taille))}
                  </span>
                ) : (
                  <>
                    <span className="block truncate text-xs text-slate-500">
                      {[p.type_document, p.date_document ? formatDate(p.date_document) : "", p.reference].filter(Boolean).join(" · ")}
                    </span>
                    {p.resume && <span className="mt-0.5 line-clamp-2 block text-xs text-slate-600">{p.resume}</span>}
                  </>
                )}
              </button>
              <span className="mt-0.5 shrink-0 text-xs tabular-nums text-slate-500" title="Date d'enregistrement">
                {formatDate(p.created_at.slice(0, 10))}
              </span>
              <button className="btn-icone hover:text-rouge-fonce" aria-label={`Supprimer ${p.nom}`} title="Supprimer" onClick={() => retirer(p)}>
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {fiche && <FicheDocument fiche={fiche} marcheId={dossier.marche.id} onglet={onglet} onFermer={() => setFiche(null)} onEnregistre={recharger} />}
    </section>
  );
}

/** Relecture des données lues dans un document avant enregistrement, ou consultation / correction d'un document enregistré. */
function FicheDocument({ fiche, marcheId, onglet, onFermer, onEnregistre }: { fiche: Fiche; marcheId: string; onglet: string; onFermer: () => void; onEnregistre: () => Promise<void> }) {
  const [v, setV] = useState(fiche);
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const champ = (cle: "nom" | "type_document" | "date_document" | "reference" | "resume" | "texte") => ({
    value: v[cle],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV({ ...v, [cle]: e.target.value }),
  });

  async function enregistrer(e: React.FormEvent) {
    e.preventDefault();
    setEnvoi(true);
    setErreur(null);
    try {
      const valeurs = {
        nom: v.nom.trim().slice(0, 200) || "Document scanné",
        type_document: v.type_document.trim(),
        date_document: v.date_document || null,
        reference: v.reference.trim(),
        resume: v.resume.trim(),
        texte: v.texte.trim(),
        taille: v.texte.length,
      };
      if (fiche.id) await modifier("pieces_jointes", fiche.id, valeurs);
      else await inserer("pieces_jointes", { ...valeurs, marche_id: marcheId, onglet, chemin: null });
      await onEnregistre();
      onFermer();
    } catch (err) {
      setErreur(err instanceof Error ? err.message : String(err));
    } finally {
      setEnvoi(false);
    }
  }

  return (
    <Modal titre={fiche.id ? "Document scanné" : "Données lues dans le document"} ouvert onFermer={onFermer} large>
      <Erreur message={erreur} />
      {!fiche.id && (
        <p className="mb-3 text-sm text-slate-600">
          Vérifiez et corrigez ces données avant de les enregistrer : le fichier scanné n&apos;est pas conservé, elles en seront la seule trace dans l&apos;application.
        </p>
      )}
      {v.remarques.length > 0 && (
        <ul className="mb-3 rounded-lg border border-bleu/30 bg-bleu-pale px-4 py-2 text-sm text-bleu-texte">
          {v.remarques.map((r) => (
            <li key={r}>• {r}</li>
          ))}
        </ul>
      )}
      <form onSubmit={enregistrer} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Champ label="Titre *" className="sm:col-span-3">
          <input className="champ" required maxLength={200} {...champ("nom")} />
        </Champ>
        <Champ label="Nature du document">
          <input className="champ" {...champ("type_document")} />
        </Champ>
        <Champ label="Date du document">
          <input className="champ" type="date" {...champ("date_document")} />
        </Champ>
        <Champ label="Références">
          <input className="champ" {...champ("reference")} />
        </Champ>
        <Champ label="Résumé" className="sm:col-span-3">
          <textarea className="champ" rows={3} {...champ("resume")} />
        </Champ>
        <Champ label="Texte du document" className="sm:col-span-3">
          <textarea className="champ font-mono text-xs" rows={12} {...champ("texte")} />
        </Champ>
        <div className="flex justify-end gap-2 sm:col-span-3">
          <button type="button" className="btn" onClick={onFermer}>
            {fiche.id ? "Fermer" : "Ne pas enregistrer"}
          </button>
          <button className="btn-primaire" disabled={envoi}>
            {envoi ? "Enregistrement…" : fiche.id ? "Enregistrer les corrections" : "Enregistrer les données"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
