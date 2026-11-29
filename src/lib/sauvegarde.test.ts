import { describe, expect, it, vi } from "vitest";

vi.mock("./supabase/client", () => ({ supabaseNavigateur: () => ({}) }));
const { preparerLignes } = await import("./sauvegarde");

describe("restauration d'une sauvegarde", () => {
  const moi = "uid-nouveau";

  it("rattache chaque ligne au compte connecté", () => {
    const r = preparerLignes("marches", [{ id: "m1", user_id: "uid-ancien", numero: "12/2026" }], moi);
    expect(r).toEqual({ lignes: [{ id: "m1", user_id: moi, numero: "12/2026" }], ecartees: 0 });
  });

  it("écarte les modèles dont le fichier est resté dans le stockage d'un autre compte", () => {
    const r = preparerLignes("modeles", [{ id: "a", chemin: "uid-ancien/modeles/x.docx" }, { id: "b", chemin: `${moi}/modeles/y.docx` }], moi);
    expect(r.lignes.map((l) => l.id)).toEqual(["b"]);
    expect(r.ecartees).toBe(1);
  });

  it("garde les données d'un document scanné et retire les liens vers des fichiers absents", () => {
    const r = preparerLignes(
      "pieces_jointes",
      [
        { id: "scan", chemin: null, texte: "Mise en demeure…" },
        { id: "fichier-avec-texte", chemin: "uid-ancien/m/pieces/a.pdf", resume: "Courrier" },
        { id: "fichier-seul", chemin: "uid-ancien/m/pieces/b.pdf", texte: "", resume: "" },
      ],
      moi,
    );
    expect(r.lignes.map((l) => [l.id, l.chemin])).toEqual([
      ["scan", null],
      ["fichier-avec-texte", null],
    ]);
    expect(r.ecartees).toBe(1);
    const os = preparerLignes("ordres_service", [{ id: "o", scan_path: "uid-ancien/m/scans/os.pdf" }, { id: "p", scan_path: `${moi}/m/scans/os.pdf` }], moi);
    expect(os.lignes.map((l) => l.scan_path)).toEqual([null, `${moi}/m/scans/os.pdf`]);
  });
});
