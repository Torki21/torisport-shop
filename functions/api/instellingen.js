import { json } from "../_helpers.js";
import { laadPrijsregels } from "../_prijs.js";
import { laadArtikelAanpassingen } from "../_beheer.js";

// Openbaar: de kortingen en aanpassingen die de eigenaar op de website bewaarde (de site past ze toe bij het laden).
export async function onRequestGet({ request, env }) {
  const origin = new URL(request.url).origin;
  return json({ prijsregels: await laadPrijsregels(env, origin), artikelen: await laadArtikelAanpassingen(env) });
}
