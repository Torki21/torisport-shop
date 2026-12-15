import { json } from "../_helpers.js";
import { laadBon, bonSaldo, bonGeldig, toonCode } from "../_bonnen.js";

// Openbaar: saldo en gegevens van een cadeaubon opvragen met de code (voor de afdrukpagina en "saldo controleren").
export async function onRequestGet({ request, env }) {
  const c = new URL(request.url).searchParams.get("c");
  const b = await laadBon(env, c);
  if (!b) return json({ fout: "Deze code kennen we niet." }, 404);
  return json({ code: toonCode(b.code), codeRuw: b.code, bedrag_cent: b.bedrag_cent, saldo_cent: bonSaldo(b), vervalt: b.vervalt, geldig: bonGeldig(b), naam: b.naam, van: b.van || "", bron: b.bron, boodschap: b.boodschap });
}
