import { z } from "zod";
import { classerLots } from "@/lib/ia";
import { routeMarche } from "@/lib/routeIA";

export const maxDuration = 300;

const Corps = z.object({
  marcheId: z.string().uuid(),
  lignes: z
    .array(z.object({ i: z.number().int().min(0).max(100_000), designation: z.string().max(600) }))
    .min(1)
    .max(300),
});

/** Lot d'exécution des prestations du bordereau que les mots-clés n'ont pas permis de classer (planning des travaux). */
export async function POST(req: Request) {
  return routeMarche(req, Corps, async (c, contexte) => ({ classes: await classerLots(contexte, c.lignes) }));
}
