/* Terugwin en bonus in het beheer: omzetbonus instellen en slapende klanten een mail sturen. */
(function () {
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function e$(i) { return document.getElementById(i); }
  function api(k, q) { var b = {}; b[k] = q; return fetch("/api/beheer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }).then(function (r) { return r.json(); }); }
  function eur(c) { return "€ " + ((c || 0) / 100).toLocaleString("nl-BE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function dat(t) { return new Date(t).toLocaleDateString("nl-BE"); }
  var BONUS = { actief: false, tiers: [] };
  var STANDAARD_TEKST = "Dag {naam},\n\nHet is al een tijdje geleden dat je nog iets bij Torisport bestelde. We hopen dat alles goed gaat op de baan!\n\nHeb je materiaal nodig voor het nieuwe seizoen, of loopt er iets niet zoals het moet? Laat het ons gerust weten, we helpen je graag verder.\n\nMet sportieve groeten,\nTorisport";

  function tekenMkt() {
    var root = e$("mk-inhoud"); root.textContent = ""; root.appendChild(el("p", "zacht", "Laden…"));
    api("bonus", { actie: "lees" }).then(function (j) { BONUS = j.bonus || BONUS; root.textContent = ""; bonusKaart(root); terugwinKaart(root); }).catch(function () { root.textContent = "Laden is niet gelukt."; });
  }
  function bonusKaart(root) {
    var k = el("div", "kaart"); k.appendChild(el("strong", "", "Omzetbonus"));
    k.appendChild(el("div", "zacht", "Een klant die in een kalenderjaar een drempel haalt (artikelomzet excl. BTW, zonder cadeaubonnen) krijgt automatisch een bonus als tegoed, met een bedankmail. Elke drempel keert maar één keer per jaar uit. De klant ziet zijn voortgang in Mijn account. Een bonus kost marge: kies bedragen waar je mee kan leven."));
    var v = el("label", "vink"); var c = el("input"); c.type = "checkbox"; c.checked = !!BONUS.actief; v.appendChild(c); v.appendChild(el("span", "", "Omzetbonus is actief (klanten krijgen de bonus en zien hun voortgang)")); k.appendChild(v);
    var v2 = el("label", "vink"); var c2 = el("input"); c2.type = "checkbox"; c2.checked = !!BONUS.voordeel; v2.appendChild(c2); v2.appendChild(el("span", "", "Toon klanten in Mijn account het blok “Jouw voordeel” (wat ze al bespaarden)")); k.appendChild(v2);
    var lijst = el("div"); k.appendChild(lijst);
    var rijen = (BONUS.tiers || []).map(function (t) { return { vanaf: t.vanaf_cent / 100, bonus: t.bonus_cent / 100 }; });
    function teken() {
      lijst.textContent = "";
      rijen.forEach(function (r, i) {
        var d = el("div", "rij"); d.style.alignItems = "end"; d.style.margin = "6px 0";
        var a = el("div"); a.appendChild(el("label", "", "Vanaf omzet (€ excl. BTW)")); var x = el("input"); x.type = "text"; x.setAttribute("inputmode", "decimal"); x.value = String(r.vanaf || "").replace(".", ","); x.onchange = function () { r.vanaf = parseFloat(String(x.value).replace(",", ".")) || 0; }; a.appendChild(x);
        var b = el("div"); b.appendChild(el("label", "", "Bonus als tegoed (€)")); var y = el("input"); y.type = "text"; y.setAttribute("inputmode", "decimal"); y.value = String(r.bonus || "").replace(".", ","); y.onchange = function () { r.bonus = parseFloat(String(y.value).replace(",", ".")) || 0; }; b.appendChild(y);
        var w = el("button", "knop rand", "Verwijder"); w.type = "button"; w.onclick = function () { rijen.splice(i, 1); teken(); };
        d.appendChild(a); d.appendChild(b); d.appendChild(w); lijst.appendChild(d);
      });
    }
    teken();
    var kn = el("div"); kn.style.cssText = "display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px";
    var nw = el("button", "knop rand", "+ Drempel toevoegen"); nw.type = "button"; nw.onclick = function () { if (rijen.length < 6) { rijen.push({ vanaf: 0, bonus: 0 }); teken(); } };
    var bw = el("button", "knop", "Bewaren"); bw.type = "button"; var m = el("span", "zacht", "");
    bw.onclick = function () {
      var tiers = rijen.map(function (r) { return { vanaf_cent: Math.round(r.vanaf * 100), bonus_cent: Math.round(r.bonus * 100) }; });
      if (tiers.some(function (t) { return t.vanaf_cent < 1000 || t.bonus_cent < 100 || t.bonus_cent > 50000; })) { m.style.color = "#a33a22"; m.textContent = "Elke drempel is minstens € 10 omzet, met een bonus van € 1 tot € 500."; return; }
      if (c.checked && !tiers.length) { m.style.color = "#a33a22"; m.textContent = "Voeg minstens één drempel toe."; return; }
      bw.disabled = true; api("bonus", { actie: "bewaar", bonus: { actief: c.checked, voordeel: c2.checked, tiers: tiers } }).then(function (j) { bw.disabled = false; BONUS = j.bonus; m.style.color = "#1f7a4d"; m.textContent = (j.bonus.actief ? "Bewaard. De bonus is actief vanaf de volgende betaalde bestelling." : "Bewaard (bonus staat uit).") + (j.bonus.voordeel ? " “Jouw voordeel” is zichtbaar voor klanten." : " “Jouw voordeel” is verborgen."); }).catch(function () { bw.disabled = false; m.style.color = "#a33a22"; m.textContent = "Bewaren is niet gelukt."; });
    };
    kn.appendChild(nw); kn.appendChild(bw); kn.appendChild(m); k.appendChild(kn); root.appendChild(k);
  }
  function terugwinKaart(root) {
    var k = el("div", "kaart"); k.appendChild(el("strong", "", "Slapende klanten terughalen"));
    k.appendChild(el("div", "zacht", "Klanten die vroeger bestelden maar al een tijd niet meer. Enkel klanten die toestemming gaven voor mails over acties en nieuws komen in de lijst. Iedereen krijgt een afmeldlink in de mail. Een klant krijgt maximaal één terugwin-mail per jaar."));
    var r = el("div", "rij"); r.style.margin = "10px 0";
    var a = el("div"); a.appendChild(el("label", "", "Laatste bestelling is meer dan")); var s = el("select"); [[6, "6 maanden geleden"], [9, "9 maanden geleden"], [12, "12 maanden geleden"], [18, "18 maanden geleden"]].forEach(function (x) { var o = el("option", "", x[1]); o.value = x[0]; s.appendChild(o); }); s.value = "9"; a.appendChild(s);
    var b = el("div"); b.style.alignSelf = "end"; var z = el("button", "knop rand", "Klanten zoeken"); z.type = "button"; b.appendChild(z);
    r.appendChild(a); r.appendChild(b); k.appendChild(r);
    var uit = el("div"); k.appendChild(uit); root.appendChild(k);
    z.onclick = function () { uit.textContent = "Zoeken…"; api("terugwin", { actie: "lijst", maanden: +s.value }).then(function (j) { uit.textContent = ""; lijst(uit, j); }).catch(function () { uit.textContent = "Zoeken is niet gelukt."; }); };
  }
  function lijst(uit, j) {
    var inf = el("p", "zacht", j.klanten.length + " klant" + (j.klanten.length === 1 ? "" : "en") + " gevonden" + (j.zonderToestemming ? " · " + j.zonderToestemming + " overgeslagen (geen toestemming voor mails)" : "") + (j.recentGemaild ? " · " + j.recentGemaild + " kregen het afgelopen jaar al een terugwin-mail" : "") + "."); uit.appendChild(inf);
    if (!j.klanten.length) return;
    var w = el("div"); w.style.overflowX = "auto"; var t = el("table", "tg"), h = el("tr"); ["", "Klant", "E-mail", "Bestellingen", "Omzet excl. BTW", "Laatste"].forEach(function (x) { h.appendChild(el("th", "", x)); }); t.appendChild(h);
    var vinks = [];
    j.klanten.forEach(function (k) { var tr = el("tr"), td = el("td"), c = el("input"); c.type = "checkbox"; c.checked = true; vinks.push({ c: c, e: k.email }); td.appendChild(c); tr.appendChild(td); tr.appendChild(el("td", "", (k.bedrijf ? k.bedrijf + " – " : "") + (k.naam || ""))); tr.appendChild(el("td", "", k.email)); tr.appendChild(el("td", "", String(k.aantal))); tr.appendChild(el("td", "", eur(k.omzet_cent))); tr.appendChild(el("td", "", dat(k.laatste))); t.appendChild(tr); });
    w.appendChild(t); uit.appendChild(w);
    var d1 = el("div"); d1.style.marginTop = "12px"; d1.appendChild(el("label", "", "Bericht (gebruik {naam} voor de voornaam en {code} voor een kortingscode)")); var ta = el("textarea"); ta.style.minHeight = "190px"; ta.value = STANDAARD_TEKST; d1.appendChild(ta); uit.appendChild(d1);
    var d2 = el("div"); d2.style.maxWidth = "320px"; d2.appendChild(el("label", "", "Kortingscode (optioneel, maak ze aan bij Cadeaubonnen en codes)")); var ci = el("input"); ci.type = "text"; ci.placeholder = "bv. TERUG10"; d2.appendChild(ci); uit.appendChild(d2);
    var kn = el("div"); kn.style.cssText = "display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px"; var sb = el("button", "knop", "Verstuur naar de aangevinkte klanten"); sb.type = "button"; var m = el("span", "zacht", "");
    sb.onclick = function () {
      var emails = vinks.filter(function (x) { return x.c.checked; }).map(function (x) { return x.e; });
      if (!emails.length) { m.style.color = "#a33a22"; m.textContent = "Vink minstens één klant aan."; return; }
      if (ta.value.indexOf("{code}") > -1 && !ci.value.trim()) { m.style.color = "#a33a22"; m.textContent = "Je gebruikt {code} in het bericht maar vulde geen kortingscode in."; return; }
      if (!window.confirm("Mail versturen naar " + emails.length + " klant(en)? Dit kan je niet terugdraaien.")) return;
      sb.disabled = true; m.style.color = ""; m.textContent = "Bezig…";
      api("terugwin", { actie: "stuur", emails: emails, bericht: ta.value, code: ci.value }).then(function (r) { sb.disabled = false; if (r.fout) { m.style.color = "#a33a22"; m.textContent = r.fout; return; } m.style.color = "#1f7a4d"; m.textContent = r.verstuurd + " mail(s) verstuurd." + (r.overgeslagen.length ? " Overgeslagen: " + r.overgeslagen.join(", ") : ""); })
        .catch(function () { sb.disabled = false; m.style.color = "#a33a22"; m.textContent = "Versturen is niet gelukt."; });
    };
    kn.appendChild(sb); kn.appendChild(m); uit.appendChild(kn);
  }
  window.tekenMkt = tekenMkt;
})();
