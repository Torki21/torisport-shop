/* Statistieken in het beheer: omzet, bestellingen, artikelen, klanten, retouren. Rekent in de browser op het register van betaalde bestellingen. */
(function () {
  var ST = { code: (function () { try { return sessionStorage.getItem("ts-statcode") || ""; } catch (e) { return ""; } })(), ingesteld: false, data: null, per: "30", van: null, tot: null, sort: "omzet", zoekA: "", zoekK: "", groep: "", klant: "", meerA: 25, meerK: 25 };
  var DAG = 864e5, NL_DAG = ["zo", "ma", "di", "wo", "do", "vr", "za"];
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function e$(i) { return document.getElementById(i); }
  function pct(a, b) { return b ? Math.round(a / b * 100) : 0; }
  function eur(c) { return "€ " + (c / 100).toLocaleString("nl-BE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function eur0(c) { return "€ " + (c / 100).toLocaleString("nl-BE", { minimumFractionDigits: 0, maximumFractionDigits: 0 }); }
  function dat(t) { return new Date(t).toLocaleDateString("nl-BE"); }
  function dagStart(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function inputDatum(t) { var d = new Date(t); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }

  function groepLijst() { return typeof window.beheerGroepen === "function" ? window.beheerGroepen() : []; }
  function grVan(mail) {
    var e = String(mail || "").toLowerCase(), dom = e.split("@")[1] || "";
    return groepLijst().filter(function (g) { return (g.emails || []).some(function (x) { return String(x).toLowerCase() === e; }) || (g.domeinen || []).some(function (d) { d = String(d).toLowerCase().replace(/^@/, ""); return d && (dom === d || dom.slice(-d.length - 1) === "." + d); }); }).map(function (g) { return g.naam; });
  }
  function gefilterd(orders) {
    var q = ST.klant.toLowerCase();
    return orders.filter(function (o) {
      if (q && ((o.mail || "") + " " + (o.naam || "")).toLowerCase().indexOf(q) < 0) return false;
      if (ST.groep) { var g = grVan(o.mail); if (ST.groep === "__geen") return !g.length; return g.indexOf(ST.groep) > -1; }
      return true;
    });
  }
  function artikelenVan(orders) {
    var m = {}; orders.forEach(function (o) { o.r.forEach(function (r) { if (r.b) return; var k = r.s || r.t, a = m[k] || (m[k] = { t: r.t, v: r.v, a: 0, p: 0 }); a.a += r.a; a.p += r.p; }); });
    return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b.a - a.a; });
  }

  function periode() {
    var nu = Date.now(), eind = dagStart(nu) + DAG - 1, van, tot = eind, y = new Date().getFullYear();
    if (ST.per === "7") van = dagStart(nu) - 6 * DAG;
    else if (ST.per === "30") van = dagStart(nu) - 29 * DAG;
    else if (ST.per === "90") van = dagStart(nu) - 89 * DAG;
    else if (ST.per === "365") van = dagStart(nu) - 364 * DAG;
    else if (ST.per === "jaar") van = new Date(y, 0, 1).getTime();
    else if (ST.per === "vorig") { van = new Date(y - 1, 0, 1).getTime(); tot = new Date(y, 0, 1).getTime() - 1; }
    else if (ST.per === "eigen" && ST.van) { van = ST.van; tot = ST.tot || eind; }
    else { van = ST.data && ST.data.orders.length ? dagStart(Math.min.apply(null, ST.data.orders.map(function (o) { return o.t; }))) : dagStart(nu) - 29 * DAG; }
    var vorigeTot = van - 1, vorigeVan = van - (tot - van + 1), heeftVorige = ST.per !== "alles";
    return { van: van, tot: tot, vVan: vorigeVan, vTot: vorigeTot, vorige: heeftVorige };
  }

  function agg(orders, retouren, van, tot, alleOrders) {
    var A = { n: 0, incl: 0, ex: 0, btw: 0, verz: 0, kort: 0, ck: 0, pk: 0, bonnen: 0, stuks: 0, art: {}, kl: {}, cat: {}, merk: {}, kt: {}, land: {}, meth: {}, dag: {}, wd: [0, 0, 0, 0, 0, 0, 0], uur: [], afh: 0, verzonden: 0, gebruiktBon: 0, gebruiktTeg: 0, codes: {}, lijst: [], zend: 0, zB: 0, zBc: 0, zG: 0, toe: 0, zLand: {}, retN: 0, retBedrag: 0, retRedenen: {}, retItems: {}, nieuw: 0, terug: 0, verlegd: 0 };
    for (var u = 0; u < 24; u++) A.uur.push(0);
    A.sub = {}; A.catN = {}; A.mt = {}; A.mol = 0; A.molN = 0; A.retCat = {}; A.artP = 0;
    var eerste = {}; (alleOrders || orders).forEach(function (o) { if (o.mail && (!eerste[o.mail] || o.t < eerste[o.mail])) eerste[o.mail] = o.t; });
    orders.forEach(function (o) {
      if (o.t < van || o.t > tot) return;
      A.n++; A.incl += o.tot; A.ex += o.tot - o.btw; A.btw += o.btw; A.verz += o.verz; A.ck += o.ck; A.pk += o.pk; A.kort += o.ck + o.pk; A.gebruiktBon += o.bon; A.gebruiktTeg += o.teg;
      if (o.afh) A.afh++; else A.verzonden++;
      if (!o.afh && o.r.some(function (x) { return !x.b; })) { A.zend++; if (o.verz > 0) { A.zB++; A.zBc += o.verz; } else A.zG++; A.toe += o.toe || 0; var zl = o.land || "onbekend"; A.zLand[zl] = (A.zLand[zl] || 0) + 1; } if (o.verl) A.verlegd++;
      var viaMollie = o.mol > 0 && !/^(cadeaubon|tegoed)/i.test(o.m || ""), mn = o.m || "onbekend";
      var mm = A.mt[mn] = A.mt[mn] || { n: 0, c: 0, mol: 0, mollie: viaMollie }; mm.n++; mm.c += o.tot; if (viaMollie) { mm.mol += o.mol; A.mol += o.mol; A.molN++; }
      var catSeen = {};
      o.r.forEach(function (r) { if (r.b) return; var c0 = r.c || "Overig"; if (!catSeen[c0]) { catSeen[c0] = 1; A.catN[c0] = (A.catN[c0] || 0) + 1; } var u0 = r.u || "Overig", sc = A.sub[c0] = A.sub[c0] || {}, su = sc[u0] = sc[u0] || { a: 0, p: 0 }; su.a += r.a; su.p += r.p; A.artP += r.p; });
      var d = new Date(o.t); A.wd[d.getDay()]++; A.uur[d.getHours()]++;
      var dk = dagStart(o.t); A.dag[dk] = (A.dag[dk] || 0) + o.tot;
      var kt = o.kt || "onbekend"; A.kt[kt] = A.kt[kt] || { n: 0, c: 0 }; A.kt[kt].n++; A.kt[kt].c += o.tot;
      var ld = o.land || "onbekend"; A.land[ld] = A.land[ld] || { n: 0, c: 0 }; A.land[ld].n++; A.land[ld].c += o.tot;
      var mt = o.m || "onbekend"; A.meth[mt] = A.meth[mt] || { n: 0, c: 0 }; A.meth[mt].n++; A.meth[mt].c += o.tot;
      if (o.code) { A.codes[o.code] = A.codes[o.code] || { n: 0, c: 0 }; A.codes[o.code].n++; A.codes[o.code].c += o.ck; }
      var key = o.mail || o.ref, k = A.kl[key] || (A.kl[key] = { mail: o.mail, naam: o.naam, kt: o.kt, n: 0, c: 0, laatste: 0, orders: [], nieuw: eerste[o.mail] >= van && eerste[o.mail] <= tot });
      k.n++; k.c += o.tot; if (o.t > k.laatste) k.laatste = o.t; k.orders.push(o);
      var seen = {};
      o.r.forEach(function (r) {
        if (r.b) { A.bonnen += r.p; return; }
        A.stuks += r.a;
        var ak = r.s || r.t, a = A.art[ak] || (A.art[ak] = { s: r.s, t: r.t, m: r.m, c: r.c, a: 0, p: 0, o: 0, ret: 0 });
        a.a += r.a; a.p += r.p; if (!seen[ak]) { a.o++; seen[ak] = 1; }
        var c = r.c || "Overig"; A.cat[c] = A.cat[c] || { a: 0, p: 0 }; A.cat[c].a += r.a; A.cat[c].p += r.p;
        var m = r.m || "Onbekend"; A.merk[m] = A.merk[m] || { a: 0, p: 0 }; A.merk[m].a += r.a; A.merk[m].p += r.p;
      });
      A.lijst.push(o);
    });
    A.nieuw = 0; A.terug = 0; Object.keys(A.kl).forEach(function (k) { if (A.kl[k].nieuw) A.nieuw++; else A.terug++; });
    retouren.forEach(function (r) {
      var t = r.afgehandeld || r.t; if (r.status === "afgewezen" || t < van || t > tot) return;
      A.retN++; A.retBedrag += (r.status === "terugbetaald" || r.status === "tegoed") ? r.bedrag_cent : 0;
      var rd = r.reden || "Niet opgegeven"; A.retRedenen[rd] = (A.retRedenen[rd] || 0) + 1;
      r.items.forEach(function (i) { var k = i.s || i.t; A.retItems[k] = (A.retItems[k] || 0) + i.a; if (A.art[k]) { A.art[k].ret += i.a; var rc = A.art[k].c || "Overig"; A.retCat[rc] = (A.retCat[rc] || 0) + i.a; } });
    });
    return A;
  }
  function verschil(a, b) { if (!b) return null; return Math.round((a - b) / b * 100); }
  function pijl(v, omgekeerd) { if (v == null) return ""; var goed = omgekeerd ? v <= 0 : v >= 0; var s = el("span", "", (v > 0 ? "▲ +" : v < 0 ? "▼ " : "= ") + v + "% vs vorige periode"); s.style.color = v === 0 ? "#4b5a54" : goed ? "#1f7a4d" : "#a33a22"; s.style.fontSize = "12px"; s.style.fontWeight = "700"; return s; }

  function tegel(titel, waarde, sub, hoofd) { var d = el("div", "tg-tegel" + (hoofd ? " hoofd" : "")); d.appendChild(el("span", "", titel)); d.appendChild(el("b", "", waarde)); if (sub != null) { if (typeof sub === "string") d.appendChild(el("span", "", sub)); else d.appendChild(sub); } return d; }
  function kaart(titel, uitleg) { var k = el("div", "kaart"); k.appendChild(el("strong", "", titel)); if (uitleg) k.appendChild(el("div", "zacht", uitleg)); return k; }

  function balken(rijen, fmt, maxN) {
    var w = el("div"); w.style.marginTop = "8px";
    var tot = rijen.reduce(function (a, r) { return a + r.w; }, 0), max = rijen.length ? rijen[0].w : 1; rijen = rijen.slice(0, maxN || 8);
    if (!rijen.length) { w.appendChild(el("p", "zacht", "Geen gegevens in deze periode.")); return w; }
    rijen.forEach(function (r) {
      var d = el("div"); d.style.cssText = "display:grid;grid-template-columns:minmax(90px,38%) 1fr auto;gap:8px;align-items:center;font-size:13px;margin:5px 0";
      var n = el("span", "", r.n); n.style.cssText = "overflow:hidden;text-overflow:ellipsis;white-space:nowrap"; n.title = r.n; d.appendChild(n);
      var b = el("div"); b.style.cssText = "background:#ecebe4;border-radius:99px;height:10px;overflow:hidden"; var i = el("i"); i.style.cssText = "display:block;height:100%;background:#134E3E;border-radius:99px;width:" + Math.max(2, Math.round(r.w / max * 100)) + "%"; b.appendChild(i); d.appendChild(b);
      d.appendChild(el("span", "", fmt(r) + " · " + pct(r.w, tot) + "%")); w.appendChild(d);
    });
    return w;
  }
  function lijstVan(obj, sleutelWaarde) { return Object.keys(obj).map(function (k) { return { n: k, w: sleutelWaarde(obj[k]), o: obj[k] }; }).sort(function (a, b) { return b.w - a.w; }); }

  function grafiek(A, p) {
    var dagen = Math.round((p.tot - p.van) / DAG) + 1, stap = dagen <= 62 ? "dag" : dagen <= 400 ? "week" : "maand", buckets = [], map = {};
    function sleutel(t) { var d = new Date(t); if (stap === "dag") return dagStart(t); if (stap === "week") { var x = new Date(dagStart(t)); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.getTime(); } return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); }
    var t = sleutel(p.van), eind = p.tot;
    while (t <= eind && buckets.length < 400) { buckets.push(t); map[t] = 0; var d = new Date(t); if (stap === "dag") d.setDate(d.getDate() + 1); else if (stap === "week") d.setDate(d.getDate() + 7); else d.setMonth(d.getMonth() + 1); t = d.getTime(); }
    Object.keys(A.dag).forEach(function (k) { var s = sleutel(+k); if (map[s] != null) map[s] += A.dag[k]; });
    var max = Math.max.apply(null, buckets.map(function (b) { return map[b]; }).concat([1])), w = el("div", "tg-gr"); w.style.height = "190px";
    buckets.forEach(function (b, i) {
      var c = el("div", "tg-m"); c.style.flex = "1 0 " + (buckets.length > 40 ? "10px" : "26px"); var st = el("div", "tg-st"); st.style.height = "150px"; var a = el("i", "a"); a.style.height = Math.round(map[b] / max * 150) + "px"; a.style.width = buckets.length > 40 ? "8px" : "16px";
      var d = new Date(b); a.title = (stap === "maand" ? d.toLocaleDateString("nl-BE", { month: "long", year: "numeric" }) : (stap === "week" ? "Week van " : "") + dat(b)) + ": " + eur(map[b]); st.appendChild(a); c.appendChild(st);
      var lab = stap === "maand" ? ("0" + (d.getMonth() + 1)).slice(-2) + "/" + String(d.getFullYear()).slice(2) : d.getDate() + "/" + (d.getMonth() + 1);
      if (buckets.length <= 31 || i % Math.ceil(buckets.length / 14) === 0) c.appendChild(el("span", "", lab)); else c.appendChild(el("span", "", " ")); w.appendChild(c);
    });
    var k = kaart("Omzet per " + stap, "Bedragen incl. BTW. Beweeg over een balk voor het exacte bedrag."); k.appendChild(w); return k;
  }

  function samenvatting(A, B, p) {
    var k = kaart("Samenvatting"), ul = el("ul"); ul.style.cssText = "margin:8px 0 0;padding-left:20px;line-height:1.6";
    function li(t) { ul.appendChild(el("li", "", t)); }
    if (!A.n) { k.appendChild(el("p", "zacht", "In deze periode zijn er geen betaalde bestellingen.")); return k; }
    var v = B ? verschil(A.incl, B.incl) : null;
    li("Van " + dat(p.van) + " tot " + dat(Math.min(p.tot, Date.now())) + " waren er " + A.n + " betaalde bestelling" + (A.n === 1 ? "" : "en") + " voor " + eur(A.incl) + " incl. BTW (" + eur(A.ex) + " excl. BTW)" + (v == null ? "." : v === 0 ? ", even veel als in de vorige periode." : ", dat is " + Math.abs(v) + "% " + (v > 0 ? "meer" : "minder") + " dan in de vorige periode (" + eur(B.incl) + ")."));
    li("Gemiddeld bedraagt een bestelling " + eur(A.incl / A.n) + " en bevat ze " + (A.stuks / A.n).toFixed(1).replace(".", ",") + " artikelen.");
    var cats = lijstVan(A.cat, function (x) { return x.p; }), arts = Object.keys(A.art).map(function (k) { return A.art[k]; }).sort(function (a, b) { return b.a - a.a; });
    if (cats.length) li("De best verkopende categorie is " + cats[0].n + " (" + pct(cats[0].w, cats.reduce(function (a, c) { return a + c.w; }, 0)) + "% van de artikelomzet)." + (cats[1] ? " Daarna komt " + cats[1].n + "." : ""));
    if (arts.length) li("Best verkocht artikel: " + arts[0].t + " (" + arts[0].a + " stuk" + (arts[0].a === 1 ? "" : "s") + ").");
    var kl = Object.keys(A.kl).map(function (k) { return A.kl[k]; }).sort(function (a, b) { return b.c - a.c; });
    li(kl.length + " klant" + (kl.length === 1 ? "" : "en") + " kochten: " + A.nieuw + " nieuw en " + A.terug + " terugkerend." + (kl[0] ? " De grootste klant was " + (kl[0].naam || kl[0].mail) + " met " + eur(kl[0].c) + "." : ""));
    var kts = lijstVan(A.kt, function (x) { return x.c; }); if (kts.length > 1) li("Per klanttype: " + kts.map(function (x) { return x.n + " " + pct(x.w, A.incl) + "%"; }).join(", ") + " van de omzet.");
    var bd = 0; A.wd.forEach(function (n, i) { if (n > A.wd[bd]) bd = i; }); var bu = 0; A.uur.forEach(function (n, i) { if (n > A.uur[bu]) bu = i; });
    li("De meeste bestellingen komen op " + ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"][bd] + " en rond " + bu + " uur.");
    if (A.kort) li("Er werd voor " + eur(A.kort) + " korting gegeven (" + eur(A.ck) + " via kortingscodes, " + eur(A.pk) + " via spaarpunten).");
    if (A.retN) li(A.retN + " retour" + (A.retN === 1 ? "" : "en") + " (" + pct(A.retN, A.n) + "% van de bestellingen), " + eur(A.retBedrag) + " terugbetaald of als tegoed.");
    else li("Er waren geen retouren in deze periode.");
    if (A.bonnen) li("Er werden cadeaubonnen verkocht voor " + eur(A.bonnen) + " (niet meegerekend in de artikelstatistieken).");
    k.appendChild(ul); return k;
  }

  function tabel(kolommen, rijen) {
    var w = el("div"); w.style.overflowX = "auto"; var t = el("table", "tg"), h = el("tr");
    kolommen.forEach(function (c) { h.appendChild(el("th", c.r ? "r" : "", c.t)); }); t.appendChild(h);
    rijen.forEach(function (r) { t.appendChild(r); }); w.appendChild(t); return w;
  }
  function tr(cellen, klas) { var r = el("tr", klas || ""); cellen.forEach(function (c, i) { var td = el("td", c.r ? "r" : "", c.v != null ? c.v : c); if (c.b) td.style.fontWeight = "800"; r.appendChild(td); }); return r; }


  function transport(A) {
    var k = kaart("Transport en verzendkosten", "Wat klanten aan verzending betaalden, hoeveel zendingen gratis waren en wat dat jou kost. Vul je eigen kost in om het resultaat te zien."), g = el("div", "tg-tegels");
    g.appendChild(tegel("Zendingen", String(A.zend), A.afh + " afhalingen in de winkel", 1)); g.appendChild(tegel("Betaalde verzending", String(A.zB), eur(A.verz) + " aangerekend (incl. toeslagen)"));
    g.appendChild(tegel("Gratis verzending", String(A.zG), A.zend ? pct(A.zG, A.zend) + "% van de zendingen" : "-")); g.appendChild(tegel("Gemiddeld aangerekend", eur(A.zB ? A.verz / A.zB : 0), "per betaalde zending"));
    if (A.toe) g.appendChild(tegel("Toeslagen zware artikelen", eur(A.toe), "inbegrepen in verzending")); k.appendChild(g);
    var inv = el("div", "rij"), l1 = el("div"), a1 = el("label", "", "Jouw kost per zending (euro, gemiddeld)"), i1 = el("input"); i1.type = "number"; i1.min = "0"; i1.step = "0.01"; i1.placeholder = "bv. 6,50"; var bew = ""; try { bew = localStorage.getItem("ts-zendkost") || ""; } catch (e) {} i1.value = bew; l1.appendChild(a1); l1.appendChild(i1); inv.appendChild(l1); k.appendChild(inv);
    var uit = el("div"); uit.style.cssText = "margin-top:10px;line-height:1.6"; k.appendChild(uit);
    function bereken() {
      var c = Math.round(parseFloat(String(i1.value).replace(",", ".")) * 100); try { localStorage.setItem("ts-zendkost", i1.value); } catch (e) {} uit.textContent = "";
      if (!(c > 0)) { uit.appendChild(el("span", "zacht", "Vul je gemiddelde kost per zending in om te zien of de verzending winst of verlies geeft.")); return; }
      var kost = c * A.zend, saldo = A.verz - kost, gratisKost = c * A.zG;
      [["Totale transportkost (" + A.zend + " × " + eur(c) + ")", eur(kost)], ["Aangerekend aan klanten", eur(A.verz)], ["Resultaat verzending", (saldo >= 0 ? "+ " : "− ") + eur(Math.abs(saldo))], ["Waarvan kost van gratis zendingen", eur(gratisKost)]].forEach(function (x, i) { var d = el("div"); d.appendChild(el("span", "", x[0] + ": ")); var b = el("b", "", x[1]); if (i === 2) b.style.color = saldo >= 0 ? "#1f7a4d" : "#a33a22"; d.appendChild(b); uit.appendChild(d); });
    }
    i1.oninput = bereken; bereken();
    var lb = lijstVan(A.zLand, function (x) { return x; }); if (lb.length > 1) { var h = el("div", "zacht", "Zendingen per land"); h.style.marginTop = "12px"; k.appendChild(h); k.appendChild(balken(lb, function (r) { return r.w + "×"; }, 6)); }
    return k;
  }

  // ---------- financieel overzicht, betalingen (Mollie) en categorieën in detail ----------
  var TARIEF_STD = { "iDEAL": [0.32, 0], "Bancontact": [0.39, 0], "Creditcard": [0.25, 1.8], "Apple Pay": [0.25, 1.8], "PayPal": [0.35, 0], "Overschrijving": [0.35, 0] };
  function tarieven() { var t = {}; try { t = JSON.parse(localStorage.getItem("ts-mollie-tarief") || "{}") || {}; } catch (e) {} return t; }
  function tariefVan(m, t) { var x = t[m] || TARIEF_STD[m] || [0.35, 0]; return { vast: Number(x[0]) || 0, pct: Number(x[1]) || 0 }; }
  function mollieKost(A) { var t = tarieven(), tot = 0, per = {}; Object.keys(A.mt).forEach(function (m) { var x = A.mt[m]; if (!x.mollie) return; var r = tariefVan(m, t), k = Math.round(x.n * r.vast * 100 + x.mol * r.pct / 100); per[m] = k; tot += k; }); return { tot: tot, per: per }; }
  function zendKost(A) { var c = 0; try { c = Math.round(parseFloat(String(localStorage.getItem("ts-zendkost") || "").replace(",", ".")) * 100) || 0; } catch (e) {} return c * (A.zend || 0); }
  function stapel(delen, titel) {
    var w = el("div"); w.style.margin = "10px 0 4px"; var tot = delen.reduce(function (a, d) { return a + Math.max(0, d.w); }, 0) || 1;
    var bar = el("div"); bar.style.cssText = "display:flex;height:26px;border-radius:8px;overflow:hidden;background:#ecebe4"; bar.setAttribute("role", "img"); bar.setAttribute("aria-label", titel);
    delen.forEach(function (d) { if (d.w <= 0) return; var s = el("i"); s.style.cssText = "display:block;height:100%;background:" + d.k + ";width:" + (d.w / tot * 100) + "%"; s.title = d.n + ": " + eur(d.w) + " (" + pct(d.w, tot) + "%)"; bar.appendChild(s); });
    w.appendChild(bar);
    var lg = el("div"); lg.style.cssText = "display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:8px;font-size:13px";
    delen.forEach(function (d) { if (d.w <= 0) return; var x = el("span"); var p = el("i"); p.style.cssText = "display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:6px;vertical-align:-1px;background:" + d.k; x.appendChild(p); x.appendChild(document.createTextNode(d.n + " " + eur(d.w) + " (" + pct(d.w, tot) + "%)")); lg.appendChild(x); });
    w.appendChild(lg); return w;
  }
  function financieel(A) {
    var k = kaart("Financieel overzicht", "Van het bedrag dat klanten betaalden tot wat er overblijft. Mollie-kosten zijn een schatting met de tarieven hieronder; transportkost komt uit je invoer bij Transport."), mk = mollieKost(A), zk = zendKost(A);
    var artikelen = A.artP, kort = A.kort, verz = A.verz, bon = A.bonnen, rest = A.ex - artikelen + kort - verz - bon;
    k.appendChild(stapel([{ n: "Artikelen (excl. BTW)", w: artikelen - kort, k: "#134E3E" }, { n: "Verzending (excl. BTW)", w: verz, k: "#c6d90a" }, { n: "Cadeaubonnen", w: bon, k: "#6aa38f" }, { n: "BTW", w: A.btw, k: "#c9c5b4" }], "Waaruit het totaal bestaat"));
    var rijen = [
      tr([{ v: "Totaal betaald door klanten (incl. BTW)", b: 1 }, { v: eur(A.incl), r: 1, b: 1 }, { v: "alle " + A.n + " betaalde bestellingen", r: 1 }], "tr-totaal"),
      tr(["   BTW", { v: "− " + eur(A.btw), r: 1 }, { v: "wordt doorgestort", r: 1 }]),
      tr([{ v: "Omzet excl. BTW", b: 1 }, { v: eur(A.ex), r: 1, b: 1 }, { v: "", r: 1 }]),
      tr(["   Artikelen vóór korting", { v: eur(artikelen), r: 1 }, { v: A.stuks + " stuks", r: 1 }]),
      tr(["   Kortingen (codes en spaarpunten)", { v: "− " + eur(kort), r: 1 }, { v: eur(A.ck) + " codes · " + eur(A.pk) + " punten", r: 1 }]),
      tr(["   Verzending aangerekend", { v: "+ " + eur(verz), r: 1 }, { v: A.zB + " betaalde · " + A.zG + " gratis zendingen", r: 1 }]),
      tr(["   Cadeaubonnen verkocht", { v: "+ " + eur(bon), r: 1 }, { v: "geen echte omzet: je moet de bon nog leveren", r: 1 }])
    ];
    if (Math.abs(rest) > 5) rijen.push(tr(["   Afrondingen en overige", { v: (rest >= 0 ? "+ " : "− ") + eur(Math.abs(rest)), r: 1 }, { v: "", r: 1 }]));
    rijen.push(tr([{ v: "Via Mollie ontvangen (incl. BTW)", b: 1 }, { v: eur(A.mol), r: 1, b: 1 }, { v: A.molN + " betalingen", r: 1 }], "tr-totaal"));
    rijen.push(tr(["   Betaald met cadeaubon", { v: eur(A.gebruiktBon), r: 1 }, { v: "geen Mollie-kost", r: 1 }]));
    rijen.push(tr(["   Betaald met tegoed", { v: eur(A.gebruiktTeg), r: 1 }, { v: "geen Mollie-kost", r: 1 }]));
    rijen.push(tr(["   Geschatte Mollie-kosten", { v: "− " + eur(mk.tot), r: 1 }, { v: A.mol ? (mk.tot / A.mol * 100).toFixed(2).replace(".", ",") + "% van wat via Mollie binnenkwam" : "", r: 1 }]));
    rijen.push(tr([{ v: "Netto via Mollie (schatting)", b: 1 }, { v: eur(A.mol - mk.tot), r: 1, b: 1 }, { v: "wat op je rekening komt, vóór terugbetalingen", r: 1 }], "tr-totaal"));
    rijen.push(tr(["   Transportkost (jouw invoer)", { v: zk ? "− " + eur(zk) : "niet ingevuld", r: 1 }, { v: zk ? A.zend + " zendingen" : "vul de kost per zending in bij Transport", r: 1 }]));
    rijen.push(tr(["   Terugbetaald voor retouren", { v: "− " + eur(A.retBedrag), r: 1 }, { v: A.retN + " retouren", r: 1 }]));
    k.appendChild(tabel([{ t: "" }, { t: "Bedrag", r: 1 }, { t: "Toelichting", r: 1 }], rijen));
    var n = el("p", "zacht", "Inkoopprijzen staan niet in de webshop, dus de marge op de artikelen is hier niet berekend. Het uiteindelijke resultaat is dus de omzet excl. BTW min je inkoop, Mollie-kosten en transport."); n.style.marginTop = "10px"; k.appendChild(n);
    return k;
  }
  function betalingen(A) {
    var k = kaart("Betalingen en Mollie", "Alle bestellingen van de webshop zijn vooraf online betaald: via Mollie, of (deels) met cadeaubon of tegoed. Alleen het Mollie-deel kost transactiekosten. Afhalingen in de winkel zijn dus ook eerst online betaald."), t = tarieven(), mk = mollieKost(A);
    k.appendChild(stapel([{ n: "Via Mollie", w: A.mol, k: "#134E3E" }, { n: "Cadeaubon", w: A.gebruiktBon, k: "#c6d90a" }, { n: "Tegoed", w: A.gebruiktTeg, k: "#6aa38f" }], "Hoe er betaald werd"));
    var namen = Object.keys(A.mt).sort(function (a, b) { return A.mt[b].c - A.mt[a].c; }), rijen = [];
    namen.forEach(function (m) {
      var x = A.mt[m], kost = mk.per[m] || 0;
      rijen.push(tr([{ v: m, b: 1 }, { v: x.n, r: 1 }, { v: eur(x.c), r: 1 }, { v: pct(x.n, A.n) + "%", r: 1 }, { v: x.mollie ? eur(x.mol) : "-", r: 1 }, { v: x.mollie ? eur(kost) : "geen kost", r: 1 }, { v: x.mollie && x.n ? eur(kost / x.n) : "-", r: 1 }]));
    });
    rijen.push(tr([{ v: "Totaal", b: 1 }, { v: A.n, r: 1, b: 1 }, { v: eur(A.incl), r: 1, b: 1 }, { v: "100%", r: 1 }, { v: eur(A.mol), r: 1, b: 1 }, { v: eur(mk.tot), r: 1, b: 1 }, { v: A.molN ? eur(mk.tot / A.molN) : "-", r: 1 }], "tr-totaal"));
    k.appendChild(tabel([{ t: "Methode" }, { t: "Aantal", r: 1 }, { t: "Totaal bestelling", r: 1 }, { t: "Aandeel", r: 1 }, { t: "Via Mollie", r: 1 }, { t: "Kost (schatting)", r: 1 }, { t: "Per betaling", r: 1 }], rijen));
    var h = el("div", "zacht", "Tarieven per betaalmethode (pas aan volgens je Mollie-contract, zie Mollie > Instellingen > Tarieven)"); h.style.margin = "14px 0 6px"; k.appendChild(h);
    var g = el("div"); g.style.cssText = "display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:8px";
    Object.keys(A.mt).filter(function (m) { return A.mt[m].mollie; }).forEach(function (m) {
      var r = tariefVan(m, t), box = el("div"); box.style.cssText = "border:1px solid #e2e0d8;border-radius:12px;padding:8px 10px;font-size:13px";
      box.appendChild(el("b", "", m)); var l = el("div"); l.style.cssText = "display:flex;gap:6px;align-items:center;margin-top:4px";
      var a = el("input"), b = el("input"); [a, b].forEach(function (i) { i.type = "text"; i.setAttribute("inputmode", "decimal"); i.style.cssText = "width:78px;padding:6px 8px;min-width:0"; });
      a.value = String(r.vast).replace(".", ","); b.value = String(r.pct).replace(".", ",");
      function bewaar() { var o = tarieven(); o[m] = [parseFloat(String(a.value).replace(",", ".")) || 0, parseFloat(String(b.value).replace(",", ".")) || 0]; try { localStorage.setItem("ts-mollie-tarief", JSON.stringify(o)); } catch (e) {} teken(); }
      a.onchange = bewaar; b.onchange = bewaar;
      l.appendChild(document.createTextNode("€")); l.appendChild(a); l.appendChild(document.createTextNode("+")); l.appendChild(b); l.appendChild(document.createTextNode("%")); box.appendChild(l); g.appendChild(box);
    });
    k.appendChild(g);
    var n = el("p", "zacht", "Startwaarden zijn voorbeeldtarieven. De echte kost kan afwijken (bv. verschillende kaarttypes, Bancontact en bank-apps, terugbetalingen). Het exacte bedrag per uitbetaling vind je in je Mollie-dashboard onder Afrekeningen."); n.style.marginTop = "10px"; k.appendChild(n);
    var bo = el("button", "knop rand", "Betalingen exporteren (CSV)"); bo.type = "button"; bo.style.marginTop = "8px";
    bo.onclick = function () { var rows = [["Methode", "Aantal", "Totaal incl BTW", "Via Mollie", "Geschatte kost"]]; namen.forEach(function (m) { var x = A.mt[m]; rows.push([m, x.n, (x.c / 100).toFixed(2), (x.mol / 100).toFixed(2), ((mk.per[m] || 0) / 100).toFixed(2)]); }); csv("betalingen.csv", rows); }; k.appendChild(bo);
    return k;
  }
  function categorieDetail(A, B) {
    var k = kaart("Categorieën in detail", "Omzet excl. BTW van de artikelen, per categorie en subcategorie. Klik op een categorie om de subcategorieën te zien."), cats = lijstVan(A.cat, function (x) { return x.p; }), tot = cats.reduce(function (a, c) { return a + c.w; }, 0), rijen = [], totA = 0, totR = 0;
    cats.forEach(function (c) {
      var vorig = B && B.cat[c.n] ? B.cat[c.n].p : 0, dv = B ? (vorig ? verschil(c.w, vorig) : null) : null, ret = A.retCat[c.n] || 0; totA += c.o.a; totR += ret;
      var hoofd = tr([{ v: "▸ " + c.n, b: 1 }, { v: eur(c.w), r: 1, b: 1 }, { v: pct(c.w, tot) + "%", r: 1 }, { v: c.o.a, r: 1 }, { v: A.catN[c.n] || 0, r: 1 }, { v: eur(c.o.a ? c.w / c.o.a : 0), r: 1 }, { v: ret ? ret + " (" + pct(ret, c.o.a) + "%)" : "-", r: 1 }, { v: dv == null ? (B ? "nieuw" : "") : (dv > 0 ? "▲ +" : dv < 0 ? "▼ " : "= ") + dv + "%", r: 1 }], "tr-cat");
      hoofd.style.cursor = "pointer"; rijen.push(hoofd);
      var subs = A.sub[c.n] || {}, lijst = Object.keys(subs).map(function (u) { return { n: u, o: subs[u] }; }).sort(function (a, b) { return b.o.p - a.o.p; }), kind = [];
      lijst.forEach(function (u) { var r = tr([{ v: "     " + u.n }, { v: eur(u.o.p), r: 1 }, { v: pct(u.o.p, c.w) + "% van " + c.n, r: 1 }, { v: u.o.a, r: 1 }, { v: "", r: 1 }, { v: eur(u.o.a ? u.o.p / u.o.a : 0), r: 1 }, { v: "", r: 1 }, { v: "", r: 1 }], "tr-sub"); r.style.display = "none"; r.style.background = "#faf9f5"; kind.push(r); rijen.push(r); });
      hoofd.onclick = function () { var open = kind.length && kind[0].style.display === "none"; kind.forEach(function (r) { r.style.display = open ? "" : "none"; }); hoofd.firstChild.textContent = (open ? "▾ " : "▸ ") + c.n; };
    });
    rijen.push(tr([{ v: "Totaal", b: 1 }, { v: eur(tot), r: 1, b: 1 }, { v: "100%", r: 1 }, { v: totA, r: 1, b: 1 }, { v: A.n, r: 1 }, { v: eur(totA ? tot / totA : 0), r: 1 }, { v: totR ? totR + " (" + pct(totR, totA) + "%)" : "-", r: 1 }, { v: "", r: 1 }], "tr-totaal"));
    k.appendChild(balken(cats, function (r) { return eur0(r.w); }, 12));
    k.appendChild(tabel([{ t: "Categorie" }, { t: "Omzet excl. BTW", r: 1 }, { t: "Aandeel", r: 1 }, { t: "Stuks", r: 1 }, { t: "Bestellingen", r: 1 }, { t: "Gem. per stuk", r: 1 }, { t: "Retour (stuks)", r: 1 }, { t: "vs vorige periode", r: 1 }], rijen));
    var bo = el("button", "knop rand", "Categorieën exporteren (CSV)"); bo.type = "button"; bo.style.marginTop = "8px";
    bo.onclick = function () { var rows = [["Categorie", "Subcategorie", "Omzet excl BTW", "Stuks"]]; cats.forEach(function (c) { rows.push([c.n, "", (c.w / 100).toFixed(2), c.o.a]); var s = A.sub[c.n] || {}; Object.keys(s).forEach(function (u) { rows.push([c.n, u, (s[u].p / 100).toFixed(2), s[u].a]); }); }); csv("categorieen.csv", rows); }; k.appendChild(bo);
    return k;
  }
  function artikelen(A) {
    var k = kaart("Artikelen", "Verkochte artikelen, zonder cadeaubonnen. Omzet is excl. BTW en voor kortingen op de bestelling."), lijst = Object.keys(A.art).map(function (x) { return A.art[x]; });
    var rij = el("div", "rij"); var z = el("input"); z.type = "search"; z.placeholder = "Zoek artikel, merk of categorie"; z.value = ST.zoekA; z.oninput = function () { ST.zoekA = z.value; ST.meerA = 25; teken(true); }; rij.appendChild(z);
    var s = el("select"); [["omzet", "Sorteer op omzet"], ["aantal", "Sorteer op aantal"], ["ret", "Sorteer op retouren"]].forEach(function (o) { var op = el("option", "", o[1]); op.value = o[0]; if (ST.sort === o[0]) op.selected = true; s.appendChild(op); }); s.onchange = function () { ST.sort = s.value; teken(true); }; rij.appendChild(s);
    var ex = el("button", "knop rand", "Exporteren (CSV)"); ex.type = "button"; ex.onclick = function () { csv("artikelen.csv", [["Artikel", "Artikelnummer", "Merk", "Categorie", "Aantal", "Omzet excl. BTW", "Bestellingen", "Retour (stuks)"]].concat(lijst.map(function (a) { return [a.t, a.s, a.m, a.c, a.a, (a.p / 100).toFixed(2), a.o, a.ret]; }))); }; rij.appendChild(ex); k.appendChild(rij);
    var q = ST.zoekA.toLowerCase(); lijst = lijst.filter(function (a) { return !q || (a.t + " " + a.m + " " + a.c + " " + a.s).toLowerCase().indexOf(q) > -1; });
    lijst.sort(function (a, b) { return ST.sort === "aantal" ? b.a - a.a : ST.sort === "ret" ? b.ret - a.ret : b.p - a.p; });
    var rijen = lijst.slice(0, ST.meerA).map(function (a) { return tr([a.t, a.m, a.c, { v: a.a, r: 1 }, { v: eur(a.p), r: 1 }, { v: a.o, r: 1 }, { v: a.ret ? a.ret + " (" + pct(a.ret, a.a) + "%)" : "-", r: 1 }]); });
    k.appendChild(rijen.length ? tabel([{ t: "Artikel" }, { t: "Merk" }, { t: "Categorie" }, { t: "Aantal", r: 1 }, { t: "Omzet excl. BTW", r: 1 }, { t: "Bestellingen", r: 1 }, { t: "Retour", r: 1 }], rijen) : el("p", "zacht", "Geen artikelen gevonden."));
    if (lijst.length > ST.meerA) { var m = el("button", "knop rand", "Toon meer (" + (lijst.length - ST.meerA) + " resterend)"); m.type = "button"; m.style.marginTop = "10px"; m.onclick = function () { ST.meerA += 50; teken(true); }; k.appendChild(m); }
    return k;
  }

  function groepenKaart(A) {
    var k = kaart("Per klantgroep", "Omzet incl. BTW per groep in deze periode. Klik op een groep om alle statistieken (ook de artikelen) van die groep te zien."), per = {};
    function bak(n) { return per[n] || (per[n] = { n: 0, c: 0, mails: {}, art: {} }); }
    A.lijst.forEach(function (o) {
      var gr = grVan(o.mail); if (!gr.length) gr = ["__geen"];
      gr.forEach(function (g) { var b = bak(g); b.n++; b.c += o.tot; b.mails[o.mail || o.ref] = 1; o.r.forEach(function (r) { if (r.b) return; var key = r.s || r.t, a = b.art[key] || (b.art[key] = { t: r.t, a: 0 }); a.a += r.a; }); });
    });
    var namen = groepLijst().map(function (g) { return g.naam; }).concat(["__geen"]), rijen = [];
    namen.forEach(function (g) {
      var b = per[g]; if (!b && g === "__geen") return; b = b || { n: 0, c: 0, mails: {}, art: {} };
      var top = Object.keys(b.art).map(function (x) { return b.art[x]; }).sort(function (x, y) { return y.a - x.a; })[0];
      var r = tr([g === "__geen" ? "Geen groep" : g, { v: Object.keys(b.mails).length, r: 1 }, { v: b.n, r: 1 }, { v: eur(b.c), r: 1 }, { v: pct(b.c, A.incl) + "%", r: 1 }, { v: b.n ? eur(b.c / b.n) : "-", r: 1 }, top ? top.t + " (" + top.a + "×)" : "-"], "k");
      r.title = "Klik om deze groep te bekijken"; r.onclick = function () { ST.groep = g; ST.klant = ""; syncBediening(); teken(); window.scrollTo({ top: 0, behavior: "smooth" }); }; rijen.push(r);
    });
    if (!groepLijst().length) { k.appendChild(el("p", "zacht", "Er zijn nog geen klantgroepen. Maak ze aan onder Klantgroepen en koppel klanten via hun klantfiche.")); return k; }
    k.appendChild(tabel([{ t: "Groep" }, { t: "Klanten", r: 1 }, { t: "Bestellingen", r: 1 }, { t: "Omzet incl. BTW", r: 1 }, { t: "Aandeel", r: 1 }, { t: "Gemiddeld", r: 1 }, { t: "Best verkocht artikel" }], rijen));
    return k;
  }

  function klanten(A) {
    var k = kaart("Klanten", "Klik op een klant om de bestellingen te zien."), lijst = Object.keys(A.kl).map(function (x) { return A.kl[x]; }).sort(function (a, b) { return b.c - a.c; });
    var rij = el("div", "rij"); var z = el("input"); z.type = "search"; z.placeholder = "Zoek klant of e-mailadres"; z.value = ST.zoekK; z.oninput = function () { ST.zoekK = z.value; ST.meerK = 25; teken(true); }; rij.appendChild(z);
    var ex = el("button", "knop rand", "Exporteren (CSV)"); ex.type = "button"; ex.onclick = function () { csv("klanten.csv", [["Klant", "E-mail", "Type", "Groepen", "Bestellingen", "Omzet incl. BTW", "Gemiddeld", "Laatste bestelling", "Nieuw in periode"]].concat(lijst.map(function (c) { return [c.naam, c.mail, c.kt, grVan(c.mail).join(" + "), c.n, (c.c / 100).toFixed(2), (c.c / c.n / 100).toFixed(2), inputDatum(c.laatste), c.nieuw ? "ja" : "nee"]; }))); }; rij.appendChild(ex); k.appendChild(rij);
    var q = ST.zoekK.toLowerCase(); lijst = lijst.filter(function (c) { return !q || ((c.naam || "") + " " + (c.mail || "")).toLowerCase().indexOf(q) > -1; });
    var h = el("tr"); ["Klant", "Type", "Groepen", "Bestellingen", "Omzet", "Gemiddeld", "Laatste"].forEach(function (c, i) { h.appendChild(el("th", i > 2 && i < 6 ? "r" : "", c)); });
    var t = el("table", "tg"); t.appendChild(h);
    lijst.slice(0, ST.meerK).forEach(function (c) {
      var r = el("tr", "k"); [(c.naam || c.mail) + (c.nieuw ? "  (nieuw)" : ""), c.kt || "-", grVan(c.mail).join(", ") || "-", c.n, eur(c.c), eur(c.c / c.n), dat(c.laatste)].forEach(function (x, i) { r.appendChild(el("td", i > 2 && i < 6 ? "r" : "", x)); });
      var open = false, det; r.onclick = function () { if (open) { det.remove(); open = false; return; } det = el("tr", "d"); var td = el("td"); td.colSpan = 7; td.appendChild(el("div", "", c.mail || ""));
        var fl = el("button", "knop rand", "Alle statistieken van deze klant"); fl.type = "button"; fl.style.margin = "8px 0"; fl.onclick = function (ev) { ev.stopPropagation(); ST.klant = c.mail || c.naam || ""; ST.groep = ""; ST.per = "alles"; syncBediening(); teken(); window.scrollTo({ top: 0, behavior: "smooth" }); }; td.appendChild(fl);
        var ak = artikelenVan(c.orders); if (ak.length) { var hh = el("div", "zacht", "Gekochte artikelen in deze periode"); hh.style.marginTop = "6px"; td.appendChild(hh); ak.slice(0, 15).forEach(function (a) { td.appendChild(el("div", "", a.a + "× " + a.t + (a.v ? " (" + a.v + ")" : "") + " · " + eur(a.p))); }); var hb = el("div", "zacht", "Bestellingen"); hb.style.marginTop = "8px"; td.appendChild(hb); }
        c.orders.slice().sort(function (a, b) { return b.t - a.t; }).forEach(function (o) { td.appendChild(el("div", "", dat(o.t) + " · " + o.ref + " · " + eur(o.tot) + " · " + o.r.filter(function (x) { return !x.b; }).map(function (x) { return x.a + "× " + x.t; }).join(", "))); }); det.appendChild(td); r.after(det); open = true; };
      r.title = "Klik voor details";
      t.appendChild(r);
    });
    var w = el("div"); w.style.overflowX = "auto"; w.appendChild(t); k.appendChild(lijst.length ? w : el("p", "zacht", "Geen klanten gevonden."));
    if (lijst.length > ST.meerK) { var m = el("button", "knop rand", "Toon meer (" + (lijst.length - ST.meerK) + " resterend)"); m.type = "button"; m.style.marginTop = "10px"; m.onclick = function () { ST.meerK += 50; teken(true); }; k.appendChild(m); }
    return k;
  }

  function csv(naam, rows) {
    var tekst = rows.map(function (r) { return r.map(function (x) { x = String(x == null ? "" : x); return /[;"\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; }).join(";"); }).join("\n");
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + tekst], { type: "text/csv" })); a.download = naam; a.click();
  }

  function teken(enkelLijsten) {
    var D = ST.data, root = e$("st-inhoud"); root.textContent = "";
    if (!D) return;
    if (!D.orders.length) {
      var k0 = kaart("Nog geen gegevens", "Nieuwe betaalde bestellingen komen automatisch in de statistieken. Wil je ook de bestellingen van het afgelopen jaar toevoegen? Klik hieronder, dat duurt even.");
      var b = el("button", "knop", "Bestaande bestellingen toevoegen"); b.type = "button"; b.style.marginTop = "10px"; b.onclick = herbouw; k0.appendChild(b); root.appendChild(k0); root.appendChild(codeKaart()); return;
    }
    var alle = gefilterd(D.orders), refs = {}; alle.forEach(function (o) { refs[o.ref] = 1; });
    var ret = (ST.groep || ST.klant) ? D.retouren.filter(function (r) { return refs[r.ref]; }) : D.retouren;
    if (ST.groep || ST.klant) {
      var ban = el("div", "kaart"); ban.style.cssText = "background:#eef5f1;border-color:#cfe1d6;display:flex;gap:12px;align-items:center;flex-wrap:wrap";
      var tx = (ST.groep ? "Groep: " + (ST.groep === "__geen" ? "klanten zonder groep" : ST.groep) : "") + (ST.groep && ST.klant ? " · " : "") + (ST.klant ? "Klant: " + ST.klant : "");
      var bt = el("strong", "", "Gefilterd op " + tx); ban.appendChild(bt); var wis = el("button", "knop rand", "Filter wissen"); wis.type = "button"; wis.onclick = function () { ST.groep = ""; ST.klant = ""; syncBediening(); teken(); }; ban.appendChild(wis); root.appendChild(ban);
    }
    var p = periode(), A = agg(alle, ret, p.van, p.tot, alle), B = p.vorige ? agg(alle, ret, p.vVan, p.vTot, alle) : null;
    root.appendChild(samenvatting(A, B, p));
    var tg = el("div", "tg-tegels");
    function v(a, b) { return B ? pijl(verschil(a, b)) : null; }
    tg.appendChild(tegel("Omzet incl. BTW", eur(A.incl), v(A.incl, B && B.incl), 1)); tg.appendChild(tegel("Omzet excl. BTW", eur(A.ex), v(A.ex, B && B.ex)));
    tg.appendChild(tegel("Bestellingen", String(A.n), v(A.n, B && B.n))); tg.appendChild(tegel("Gemiddelde bestelling", eur(A.n ? A.incl / A.n : 0), v(A.n ? A.incl / A.n : 0, B && B.n ? B.incl / B.n : 0)));
    tg.appendChild(tegel("Artikelen verkocht", String(A.stuks), v(A.stuks, B && B.stuks))); tg.appendChild(tegel("Klanten", String(Object.keys(A.kl).length), A.nieuw + " nieuw · " + A.terug + " terugkerend"));
    tg.appendChild(tegel("Verzendkosten aangerekend", eur(A.verz), A.afh + " afhaling · " + A.verzonden + " verzending")); tg.appendChild(tegel("Kortingen gegeven", eur(A.kort), eur(A.ck) + " codes · " + eur(A.pk) + " punten"));
    tg.appendChild(tegel("Retouren", String(A.retN), A.n ? pct(A.retN, A.n) + "% van de bestellingen · " + eur(A.retBedrag) : "-", 0)); tg.appendChild(tegel("Cadeaubonnen verkocht", eur(A.bonnen), "tegoed/bon gebruikt: " + eur(A.gebruiktBon + A.gebruiktTeg)));
    root.appendChild(tg); root.appendChild(grafiek(A, p)); root.appendChild(financieel(A)); root.appendChild(betalingen(A)); root.appendChild(categorieDetail(A, B)); root.appendChild(transport(A));
    var g = el("div"); g.style.cssText = "display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px";
    var k1 = kaart("Per categorie", "Artikelomzet excl. BTW"); k1.appendChild(balken(lijstVan(A.cat, function (x) { return x.p; }), function (r) { return eur0(r.w); }, 10)); g.appendChild(k1);
    var k2 = kaart("Top merken", "Artikelomzet excl. BTW"); k2.appendChild(balken(lijstVan(A.merk, function (x) { return x.p; }), function (r) { return eur0(r.w); }, 10)); g.appendChild(k2);
    var k3 = kaart("Per klanttype", "Omzet incl. BTW"); k3.appendChild(balken(lijstVan(A.kt, function (x) { return x.c; }), function (r) { return eur0(r.w) + " (" + r.o.n + ")"; }, 6)); g.appendChild(k3);
    var k4 = kaart("Per land", "Omzet incl. BTW"); k4.appendChild(balken(lijstVan(A.land, function (x) { return x.c; }), function (r) { return eur0(r.w) + " (" + r.o.n + ")"; }, 6)); g.appendChild(k4);
    var k5 = kaart("Betaalmethode", "Aantal bestellingen"); k5.appendChild(balken(lijstVan(A.meth, function (x) { return x.n; }), function (r) { return r.w + "×"; }, 6)); g.appendChild(k5);
    var k6 = kaart("Kortingscodes", "Hoeveel keer gebruikt en totale korting"); k6.appendChild(balken(lijstVan(A.codes, function (x) { return x.n; }), function (r) { return r.w + "× · " + eur0(r.o.c); }, 6)); g.appendChild(k6);
    var k7 = kaart("Per weekdag", "Aantal bestellingen"); k7.appendChild(balken(A.wd.map(function (n, i) { return { n: ["zondag", "maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag"][i], w: n }; }).sort(function (a, b) { return b.w - a.w; }), function (r) { return r.w + "×"; }, 7)); g.appendChild(k7);
    var k8 = kaart("Per uur van de dag", "Aantal bestellingen, drukste uren"); k8.appendChild(balken(A.uur.map(function (n, i) { return { n: i + " u", w: n }; }).filter(function (x) { return x.w > 0; }).sort(function (a, b) { return b.w - a.w; }), function (r) { return r.w + "×"; }, 8)); g.appendChild(k8);
    var k9 = kaart("Retouren: redenen", "Opgegeven door de klant"); k9.appendChild(balken(lijstVan(A.retRedenen, function (x) { return x; }), function (r) { return r.w + "×"; }, 6)); g.appendChild(k9);
    var retArt = Object.keys(A.retItems).map(function (k) { var a = A.art[k]; return { n: a ? a.t : k, w: A.retItems[k] }; }).sort(function (a, b) { return b.w - a.w; });
    var k10 = kaart("Meest geretourneerde artikelen", "Aantal stuks"); k10.appendChild(balken(retArt, function (r) { return r.w + " st."; }, 6)); g.appendChild(k10);
    root.appendChild(g); root.appendChild(artikelen(A)); if (!ST.groep) root.appendChild(groepenKaart(A)); root.appendChild(klanten(A));
    var ex = el("div", "kaart"); var bo = el("button", "knop rand", "Alle bestellingen in deze periode exporteren (CSV)"); bo.type = "button"; bo.onclick = function () { csv("bestellingen.csv", [["Datum", "Bestelling", "Klant", "E-mail", "Type", "Land", "Totaal incl. BTW", "BTW", "Verzending", "Korting code", "Korting punten", "Betaalmethode", "Afhalen", "Artikelen"]].concat(A.lijst.map(function (o) { return [inputDatum(o.t), o.ref, o.naam, o.mail, o.kt, o.land, (o.tot / 100).toFixed(2), (o.btw / 100).toFixed(2), (o.verz / 100).toFixed(2), (o.ck / 100).toFixed(2), (o.pk / 100).toFixed(2), o.m, o.afh ? "ja" : "nee", o.r.map(function (x) { return x.a + "× " + x.t; }).join(" | ")]; })));
    }; ex.appendChild(bo); root.appendChild(ex);
    root.appendChild(codeKaart());
    var vet = el("p", "zacht", "De statistieken bevatten alle betaalde bestellingen sinds ze in dit register staan (" + D.orders.length + " in totaal, de oudste van " + dat(Math.min.apply(null, D.orders.map(function (o) { return o.t; }))) + "). Een onbetaalde of afgebroken bestelling telt niet mee."); root.appendChild(vet);
  }

  function api(q) { q = Object.assign({ code: ST.code || "" }, q); return fetch("/api/beheer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ statistiek: q }) }).then(function (r) { return r.json(); }); }
  function herbouw() {
    var s = e$("st-status"); s.textContent = "Bestellingen toevoegen… even geduld."; var teller = 0;
    function stap(cursor) { return api({ actie: "herbouw", cursor: cursor }).then(function (j) { if (!j.ok) { s.textContent = j.fout || "Dat is niet gelukt."; return; } teller += j.verwerkt; s.textContent = "Bezig… " + teller + " bestellingen toegevoegd."; if (!j.klaar) return stap(j.cursor); s.textContent = "Klaar: " + j.totaal + " bestellingen in de statistieken."; return laad(); }); }
    stap("").catch(function () { s.textContent = "Dat is niet gelukt. Probeer het opnieuw."; });
  }

  // ---------- toegangscode ----------
  function toonBediening(aan) {
    ["st-per", "st-filters", "st-eigen"].forEach(function (id) { var x = e$(id); if (x) x.style.display = aan ? "" : "none"; });
    var b = e$("st-vernieuw"); if (b && b.parentNode) b.parentNode.style.display = aan ? "" : "none";
    if (aan) syncBediening();
  }
  function bewaarCode(c) { ST.code = c; try { if (c) sessionStorage.setItem("ts-statcode", c); else sessionStorage.removeItem("ts-statcode"); } catch (e) {} }
  function vergrendel(fout) {
    ST.data = null; toonBediening(false); e$("st-status").textContent = ""; var root = e$("st-inhoud"); root.textContent = "";
    var k = kaart("Statistieken zijn beveiligd", "Geef de toegangscode in om de statistieken te zien."); k.style.maxWidth = "420px";
    var i = el("input"); i.type = "password"; i.autocomplete = "off"; i.placeholder = "Toegangscode"; i.style.marginTop = "10px";
    var m = el("p", "zacht", fout || ""); m.style.color = "#a33a22"; m.style.minHeight = "1.2em";
    var b = el("button", "knop", "Openen"); b.type = "button";
    function ga() { bewaarCode(i.value); b.disabled = true; laad().then(function () { b.disabled = false; }); }
    b.onclick = ga; i.onkeydown = function (e) { if (e.key === "Enter") ga(); };
    k.appendChild(i); k.appendChild(m); k.appendChild(b); root.appendChild(k); bewaarCode(""); setTimeout(function () { i.focus(); }, 50);
  }
  function codeKaart() {
    var k = kaart("Toegangscode", ST.ingesteld ? "De statistieken zijn beveiligd met een code. Je kan ze wijzigen of de beveiliging weghalen." : "Beveilig de statistieken met een code. Zonder de code kan niemand ze openen, ook niet als iemand anders in het beheer zit."), g = el("div", "rij"); g.style.marginTop = "8px";
    var d = el("div"); d.appendChild(el("label", "", ST.ingesteld ? "Nieuwe code (leeg laten om de beveiliging weg te halen)" : "Kies een code (minstens 4 tekens)")); var n = el("input"); n.type = "password"; n.autocomplete = "new-password"; d.appendChild(n); g.appendChild(d);
    var m = el("p", "zacht", ""); var b = el("button", "knop rand", ST.ingesteld ? "Code opslaan" : "Code instellen"); b.type = "button"; b.style.marginTop = "8px";
    b.onclick = function () {
      var nieuw = n.value.trim(); if (ST.ingesteld && !nieuw && !window.confirm("Beveiliging weghalen?")) return;
      b.disabled = true; api({ actie: "instellen", nieuw: nieuw }).then(function (j) {
        b.disabled = false; if (!j.ok) { m.textContent = j.fout || "Dat is niet gelukt."; m.style.color = "#a33a22"; return; }
        bewaarCode(nieuw); ST.ingesteld = !!j.ingesteld; m.style.color = "#1f7a4d"; m.textContent = j.ingesteld ? "De code is ingesteld." : "De beveiliging is weggehaald."; n.value = ""; b.textContent = ST.ingesteld ? "Code opslaan" : "Code instellen";
      }).catch(function () { b.disabled = false; m.textContent = "Dat is niet gelukt."; });
    };
    k.appendChild(g); k.appendChild(b); k.appendChild(m);
    if (ST.ingesteld) { var v = el("button", "knop rand", "Statistieken nu vergrendelen"); v.type = "button"; v.style.cssText = "margin-top:8px;margin-left:8px"; v.onclick = function () { bewaarCode(""); vergrendel(""); }; k.appendChild(v); }
    return k;
  }
  function laad() { e$("st-status").textContent = ST.data ? "" : "Laden…"; return api({}).then(function (j) { if (j.vergrendeld) { vergrendel(j.fout); return; } toonBediening(true); ST.ingesteld = !!j.ingesteld; if (!j.ok) { e$("st-status").textContent = j.fout || "Laden is niet gelukt."; return; } ST.data = j; if (e$("st-status").textContent === "Laden…") e$("st-status").textContent = ""; teken(); }).catch(function () { e$("st-status").textContent = "Laden is niet gelukt."; }); }

  function syncBediening() {
    var s = e$("st-groep"), z = e$("st-klantzoek"); if (s) { vulGroepen(); s.value = ST.groep; } if (z) z.value = ST.klant;
    Array.prototype.forEach.call(document.querySelectorAll("#st-per button"), function (b) { b.setAttribute("aria-pressed", String(ST.per === b.dataset.p)); });
    var eg = e$("st-eigen"); if (eg) eg.hidden = ST.per !== "eigen";
  }
  function vulGroepen() {
    var s = e$("st-groep"); if (!s) return; var huidig = s.value; s.innerHTML = "";
    [["", "Alle klanten"]].concat(groepLijst().map(function (g) { return [g.naam, "Groep: " + g.naam]; })).concat([["__geen", "Klanten zonder groep"]]).forEach(function (x) { var o = el("option", "", x[1]); o.value = x[0]; s.appendChild(o); });
    s.value = ST.groep || huidig || "";
  }
  window.statFilter = function (o) { ST.groep = (o && o.groep) || ""; ST.klant = (o && o.klant) || ""; if (o && o.per) ST.per = o.per; };

  window.tekenStatistiek = function () {
    if (!e$("st-bouw")) return;
    if (!e$("st-bouw").dataset.klaar) {
      e$("st-bouw").dataset.klaar = "1";
      var bar = e$("st-per"); [["7", "7 dagen"], ["30", "30 dagen"], ["90", "90 dagen"], ["jaar", "Dit jaar"], ["vorig", "Vorig jaar"], ["365", "12 maanden"], ["alles", "Alles"], ["eigen", "Eigen periode"]].forEach(function (x) {
        var b = el("button", "", x[1]); b.type = "button"; b.dataset.p = x[0]; b.setAttribute("aria-pressed", String(ST.per === x[0])); b.onclick = function () { ST.per = x[0]; ST.meerA = ST.meerK = 25; Array.prototype.forEach.call(bar.children, function (c) { c.setAttribute("aria-pressed", String(c.dataset.p === ST.per)); }); e$("st-eigen").hidden = ST.per !== "eigen"; teken(); }; bar.appendChild(b); });
      function eigen() { var a = e$("st-van").value, b = e$("st-tot").value; if (a) { ST.van = new Date(a + "T00:00:00").getTime(); ST.tot = b ? new Date(b + "T23:59:59").getTime() : null; teken(); } }
      var fb = el("div", "rij"); fb.id = "st-filters"; fb.style.margin = "4px 0 12px";
      var l1 = el("div"); l1.appendChild(el("label", "", "Toon statistieken voor")); var sg = el("select"); sg.id = "st-groep"; sg.onchange = function () { ST.groep = sg.value; teken(); }; l1.appendChild(sg); fb.appendChild(l1);
      var l2 = el("div"); l2.appendChild(el("label", "", "Of voor één klant")); var kz = el("input"); kz.type = "search"; kz.id = "st-klantzoek"; kz.placeholder = "Naam of e-mailadres van de klant"; var tm; kz.oninput = function () { clearTimeout(tm); tm = setTimeout(function () { ST.klant = kz.value.trim(); teken(); }, 350); }; l2.appendChild(kz); fb.appendChild(l2);
      e$("st-inhoud").parentNode.insertBefore(fb, e$("st-inhoud"));
      e$("st-van").onchange = eigen; e$("st-tot").onchange = eigen; e$("st-herbouw").onclick = herbouw; e$("st-vernieuw").onclick = laad;
    }
    syncBediening(); laad();
  };
})();
