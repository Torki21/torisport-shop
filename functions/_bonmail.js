import { stuurMail, euroTekst } from "./_helpers.js";
import { mailHtml, para, blok, knop, esc } from "./_mail.js";
import { toonCode } from "./_bonnen.js";

const datumNl = (iso) => new Date(iso).toLocaleDateString("nl-BE", { day: "numeric", month: "long", year: "numeric" });

export function bonMail(origin, b, van) {
  const code = toonCode(b.code), link = `${origin}/bon.html?c=${encodeURIComponent(b.code)}`;
  const cadeau = !!van;
  const html = mailHtml(origin, {
    voorbeeld: `Je Torisport cadeaubon van ${euroTekst(b.bedrag_cent)}: code ${code}`,
    titel: cadeau ? `${van} geeft je een cadeaubon` : "Je cadeaubon",
    inhoud: (b.naam ? para("Dag " + esc(b.naam) + ",") : "") +
      para(cadeau ? `${esc(van)} schenkt je een cadeaubon van Torisport.` : "Bedankt voor je bestelling! Hieronder vind je je cadeaubon van Torisport.") +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 18px"><tr><td style="background:#0C352A;border-radius:14px;padding:22px 20px;text-align:center">` +
      `<div style="font:bold 13px Arial,Helvetica,sans-serif;letter-spacing:.12em;color:#E2F707;text-transform:uppercase">Torisport cadeaubon</div>` +
      `<div style="font:bold 40px Arial,Helvetica,sans-serif;color:#ffffff;margin:6px 0 10px">${esc(euroTekst(b.bedrag_cent))}</div>` +
      `<div style="font:bold 22px 'Courier New',monospace;letter-spacing:.08em;color:#E2F707;white-space:nowrap">${esc(code)}</div>` +
      `<div style="font:13px Arial,Helvetica,sans-serif;color:#cfe3da;margin-top:10px">Geldig tot ${esc(datumNl(b.vervalt))}</div></td></tr></table>` +
      (b.boodschap ? blok("Boodschap", esc(b.boodschap).replace(/\n/g, "<br>")) : "") +
      blok("Zo gebruik je je cadeaubon", "Op de webshop: vul de code in de winkelmand in bij “Cadeaubon of kortingscode”. Het saldo wordt van je bestelling afgetrokken en wat overblijft kan je later gebruiken.<br>In de winkel: toon de code of het afgedrukte bonnetje.") +
      knop("Cadeaubon bekijken en afdrukken", link),
    voet: "Deze cadeaubon is niet inruilbaar voor geld. Bewaar de code goed: wie de code heeft, kan de bon gebruiken."
  });
  const tekst = `${cadeau ? van + " schenkt je een cadeaubon van Torisport." : "Je cadeaubon van Torisport."}\n\nBedrag: ${euroTekst(b.bedrag_cent)}\nCode: ${code}\nGeldig tot ${datumNl(b.vervalt)}\n` +
    (b.boodschap ? `\nBoodschap: ${b.boodschap}\n` : "") + `\nGebruik: vul de code in de winkelmand in bij "Cadeaubon of kortingscode", of toon de code in de winkel.\nBekijken en afdrukken: ${link}\n`;
  return { html, tekst, onderwerp: cadeau ? `${van} geeft je een Torisport cadeaubon` : `Je Torisport cadeaubon van ${euroTekst(b.bedrag_cent)}` };
}

// Stuurt elke cadeaubon van een betaalde bestelling naar de ontvanger (of naar de koper als er geen ontvanger is opgegeven)
export async function stuurBonnen(env, origin, o) {
  for (const x of o.bonnen || []) {
    const b = { code: x.code, bedrag_cent: x.cent, vervalt: x.vervalt, naam: x.naam, van: x.van, boodschap: x.boodschap };
    const apart = x.naar && x.naar.toLowerCase() !== o.klant.email.toLowerCase();
    const m = bonMail(origin, b, apart ? (x.van || o.klant.naam || "Iemand") : "");
    await stuurMail(env, x.naar || o.klant.email, m.onderwerp, m.tekst, m.html);
  }
}
