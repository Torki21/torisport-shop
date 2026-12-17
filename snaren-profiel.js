/* Gedeelde snaren-logica: profiel (controle, kracht, comfort, spin, duurzaamheid) en voor- en nadelen per snaar.
   Gebruikt door snarenhulp.html en door de productpagina's in index.html. Eigen waarden per snaar: snarenprofielen.csv. */
(function () {
  var DIM = [["controle", "Controle"], ["kracht", "Kracht"], ["comfort", "Comfort"], ["spin", "Spin"], ["duur", "Duurzaamheid"]];
  // basisprofiel per soort snaar (1 tot 5); per snaar aan te passen in snarenprofielen.csv
  var BASIS = {
    "Polyester": { controle: 5, kracht: 2, comfort: 2, spin: 5, duur: 4,
      u: "Een harde, strakke snaar. Je kunt er hard mee uithalen en de bal blijft goed in de baan. Gekozen door spelers die veel topspin slaan.",
      v: ["Veel controle: de bal gaat waar je hem wilt hebben", "Veel spin", "Gaat lang mee, ook als je hard slaat"],
      n: ["Hard voor je arm en elleboog", "Verliest na enkele weken spanning: laat hem tijdig vervangen", "Minder kracht uit de snaar zelf"] },
    "Multifilament": { controle: 3, kracht: 4, comfort: 5, spin: 3, duur: 2,
      u: "Een zachte snaar, opgebouwd uit veel dunne draadjes. Ze veert goed en is aangenaam voor je arm.",
      v: ["Zacht voor arm, elleboog en pols", "Geeft veel kracht zonder dat je hard hoeft te slaan", "Prettig gevoel bij de bal"],
      n: ["Slijt sneller: kans op rafelen of breken", "Minder controle als je erg hard slaat", "Minder spin dan polyester"] },
    "Natuurdarm": { controle: 4, kracht: 5, comfort: 5, spin: 3, duur: 2,
      u: "De duurste en meest ervaren keuze: gemaakt van natuurlijke darm. Beste gevoel en comfort, ook veel kracht.",
      v: ["Beste gevoel en comfort van alle snaren", "Houdt zijn spanning lang vast", "Veel kracht en toch controle"],
      n: ["Duur", "Bang voor vocht: niet ideaal bij regen of in een vochtige tas", "Slijt vrij snel bij veel spin"] },
    "Synthetische darm": { controle: 3, kracht: 3, comfort: 3, spin: 3, duur: 4,
      u: "Een betrouwbare allrounder voor een vriendelijke prijs. Alles in evenwicht, niets extreems.",
      v: ["Goede prijs voor de kwaliteit", "Gaat redelijk lang mee", "Geschikt voor bijna elke speler"],
      n: ["Minder gevoel dan natuurdarm", "Minder spin dan polyester en minder comfort dan multifilament"] },
    "Kevlar": { controle: 4, kracht: 1, comfort: 1, spin: 3, duur: 5,
      u: "Een extreem sterke snaar die bijna niet kapotgaat. Wordt meestal gebruikt in combinatie met een zachtere snaar.",
      v: ["Gaat het langst mee", "Goede controle"],
      n: ["Zeer hard: kans op blessures aan arm of elleboog", "Weinig kracht en weinig gevoel", "Meestal alleen goed in een hybride set"] },
    "Hybride": { controle: 4, kracht: 3, comfort: 3, spin: 4, duur: 3,
      u: "Twee snaren gecombineerd: meestal een harde in de lengte (controle en spin) en een zachte in de breedte (comfort).",
      v: ["Combineert controle en comfort", "Je kiest zelf welke eigenschap het meest telt"],
      n: ["Twee soorten snaar nodig, of een vooraf gemaakte set", "Prijs ligt vaak hoger dan één soort snaar"] },
    "Onbekend": { controle: 3, kracht: 3, comfort: 3, spin: 3, duur: 3, u: "", v: [], n: [] }
  };

  function soortVan(p) {
    var spec = ""; (p.specs || []).forEach(function (s) { if (/soort snaar/i.test(s[0])) spec = s[1]; });
    var t = ((p.titel || "") + " " + (p.type || "") + " " + (p.tags || []).join(" ") + " " + spec).toLowerCase();
    if (/hybride|hybrid/.test(t) || /\//.test(spec)) return "Hybride";
    if (/polyester|\bpoly\b/.test(t)) return "Polyester";
    if (/multifilament|multi-filament/.test(t)) return "Multifilament";
    if (/natuurdarm|naturel|boyau|darmsnaar/.test(t)) return "Natuurdarm";
    if (/synthetisch|syntheti/.test(t)) return "Synthetische darm";
    if (/kevlar/.test(t)) return "Kevlar";
    return "Onbekend";
  }
  function diktemm(p) { var d = (p.diktes || [])[0]; var m = d && String(d).match(/(\d)[.,](\d+)/); return m ? parseFloat(m[1] + "." + m[2]) : 0; }
  function klem(x) { return Math.max(1, Math.min(5, x)); }
  function verrijk(p) {
    var soort = soortVan(p), b = BASIS[soort], d = diktemm(p), o = p.profiel || {};
    var pr = { controle: b.controle, kracht: b.kracht, comfort: b.comfort, spin: b.spin, duur: b.duur };
    if (d && d < 1.2) { pr.kracht += 1; pr.comfort += 1; pr.duur -= 1; } else if (d >= 1.3) { pr.duur += 1; pr.kracht -= 1; pr.comfort -= 1; }
    ["controle", "kracht", "comfort", "spin"].forEach(function (k) { if (o[k]) pr[k] = +o[k]; }); if (o.duurzaamheid) pr.duur = +o.duurzaamheid;
    DIM.forEach(function (x) { pr[x[0]] = klem(pr[x[0]]); });
    return { u: o.uitleg || b.u, p: p, soort: soort, dikte: d, pr: pr, v: (o.voordelen && o.voordelen.length) ? o.voordelen : b.v, n: (o.nadelen && o.nadelen.length) ? o.nadelen : b.n,
             spoel: p.sub === "Snaren op rol", eigen: !!(o.controle || o.voordelen) };
  }
  window.SnarenProfiel = { DIM: DIM, BASIS: BASIS, verrijk: verrijk, soortVan: soortVan };
})();
