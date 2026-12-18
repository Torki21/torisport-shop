/* Team en activiteit in het beheer: medewerkers toevoegen met rechten per onderdeel, en een log van wie wat deed. */
(function () {
  var RECHTEN = [["best", "Bestellingen"], ["klant", "Klanten"], ["art", "Artikelen"], ["ret", "Retouren"], ["aanv", "Partneraanvragen"], ["kort", "Kortingen en marge"], ["bon", "Cadeaubonnen en codes"], ["pnt", "Spaarpunten"], ["teg", "Tegoeden"], ["grp", "Klantgroepen"], ["stat", "Statistieken"], ["mkt", "Terugwin en bonus"], ["win", "Website-instellingen"]];
  var T = { team: [], log: [], email: "", zoek: "", limiet: 100, totaal: 0 };
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }
  function e$(i) { return document.getElementById(i); }
  function api(q) { return fetch("/api/beheer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ team: q }) }).then(function (r) { return r.json(); }); }
  function dt(t) { var d = new Date(t); return d.toLocaleDateString("nl-BE", { day: "2-digit", month: "2-digit", year: "numeric" }) + " " + d.toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" }); }
  function naamVan(email) { var m = T.team.filter(function (x) { return x.email === email; })[0]; return m && m.naam ? m.naam : email; }

  function tekenTeam() {
    var root = e$("tm-inhoud"); root.textContent = ""; root.appendChild(el("p", "zacht", "Laden…"));
    api({ actie: "log", limiet: T.limiet, email: T.email, zoek: T.zoek }).then(function (j) {
      if (!j.ok) { root.textContent = j.fout || "Laden is niet gelukt."; return; }
      T.team = j.team || []; T.log = j.log || []; T.totaal = j.totaal || 0; root.textContent = ""; ledenKaart(root); logKaart(root);
    }).catch(function () { root.textContent = "Laden is niet gelukt."; });
  }
  function ledenKaart(root) {
    var k = el("div", "kaart"); k.appendChild(el("strong", "", "Medewerkers"));
    var u = el("div", "zacht", "De eigenaars (Cloudflare-variabele BEHEER_EMAILS) kunnen altijd alles en staan hier niet bij. Alleen eigenaars zien deze pagina."); k.appendChild(u);
    var lijst = el("div"); k.appendChild(lijst);
    function teken() {
      lijst.textContent = "";
      if (!T.team.length) { var p = el("p", "zacht", "Nog geen medewerkers. Klik op “+ Medewerker toevoegen”."); p.style.margin = "12px 0"; lijst.appendChild(p); }
      T.team.forEach(function (m, i) {
        var box = el("div"); box.style.cssText = "border:1px solid #e2e0d8;border-radius:14px;padding:12px;margin:12px 0" + (m.actief === false ? ";opacity:.6" : "");
        var r = el("div", "rij");
        var a = el("div"); a.appendChild(el("label", "", "Naam")); var n = el("input"); n.type = "text"; n.value = m.naam || ""; n.oninput = function () { m.naam = n.value; }; a.appendChild(n);
        var b = el("div"); b.appendChild(el("label", "", "E-mailadres (waarmee hij of zij aanmeldt)")); var e = el("input"); e.type = "email"; e.value = m.email || ""; e.oninput = function () { m.email = e.value.trim().toLowerCase(); }; b.appendChild(e);
        r.appendChild(a); r.appendChild(b); box.appendChild(r);
        var h = el("div", "zacht", "Mag aan:"); h.style.margin = "10px 0 2px"; box.appendChild(h);
        var g = el("div"); g.style.cssText = "display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:0 14px";
        RECHTEN.forEach(function (x) {
          var l = el("label", "vink"); l.style.margin = "5px 0"; var c = el("input"); c.type = "checkbox"; c.checked = (m.rechten || []).indexOf(x[0]) > -1;
          c.onchange = function () { m.rechten = (m.rechten || []).filter(function (y) { return y !== x[0]; }); if (c.checked) m.rechten.push(x[0]); }; l.appendChild(c); l.appendChild(el("span", "", x[1])); g.appendChild(l);
        });
        box.appendChild(g);
        var kn = el("div"); kn.style.cssText = "display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px";
        var snel = el("select"); snel.style.maxWidth = "260px"; var o0 = el("option", "", "Snel kiezen…"); o0.value = ""; snel.appendChild(o0);
        [["Winkelmedewerker (bestellingen, klanten, retouren)", ["best", "klant", "ret"]], ["Webshopbeheer (alles behalve statistieken en instellingen)", ["best", "klant", "art", "ret", "aanv", "kort", "bon", "pnt", "teg", "grp"]], ["Alles aan", RECHTEN.map(function (x) { return x[0]; })], ["Alles uit", []]].forEach(function (x, ix) { var o = el("option", "", x[0]); o.value = String(ix); snel.appendChild(o); });
        var SN = [["best", "klant", "ret"], ["best", "klant", "art", "ret", "aanv", "kort", "bon", "pnt", "teg", "grp"], RECHTEN.map(function (x) { return x[0]; }), []];
        snel.onchange = function () { if (snel.value === "") return; m.rechten = SN[+snel.value].slice(); teken(); };
        kn.appendChild(snel);
        var v = el("label", "vink"); v.style.margin = "0 0 0 8px"; var vc = el("input"); vc.type = "checkbox"; vc.checked = m.actief !== false; vc.onchange = function () { m.actief = vc.checked; teken(); }; v.appendChild(vc); v.appendChild(el("span", "", "Account actief")); kn.appendChild(v);
        var d = el("button", "knop rand", "Verwijderen"); d.type = "button"; d.style.marginLeft = "auto"; d.onclick = function () { if (window.confirm("Deze medewerker verwijderen? Het log blijft bewaard.")) { T.team.splice(i, 1); teken(); } }; kn.appendChild(d);
        box.appendChild(kn); lijst.appendChild(box);
      });
    }
    teken();
    var rij = el("div"); rij.style.cssText = "display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:6px";
    var nw = el("button", "knop rand", "+ Medewerker toevoegen"); nw.type = "button"; nw.onclick = function () { T.team.push({ naam: "", email: "", actief: true, rechten: ["best", "klant", "ret"] }); teken(); };
    var bw = el("button", "knop", "Bewaren"); bw.type = "button"; var m = el("span", "zacht", "");
    bw.onclick = function () {
      var mails = T.team.map(function (x) { return (x.email || "").trim().toLowerCase(); });
      if (mails.some(function (x) { return !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x); })) { m.textContent = "Vul bij elke medewerker een geldig e-mailadres in."; m.style.color = "#a33a22"; return; }
      bw.disabled = true; api({ actie: "bewaar", team: T.team }).then(function (j) { bw.disabled = false; if (!j.ok) { m.textContent = j.fout || "Bewaren is niet gelukt."; m.style.color = "#a33a22"; return; } T.team = j.team; m.style.color = "#1f7a4d"; m.textContent = "Bewaard. De rechten gelden meteen."; teken(); })
        .catch(function () { bw.disabled = false; m.textContent = "Bewaren is niet gelukt."; m.style.color = "#a33a22"; });
    };
    rij.appendChild(nw); rij.appendChild(bw); rij.appendChild(m); k.appendChild(rij); root.appendChild(k);
  }
  function logKaart(root) {
    var k = el("div", "kaart"); k.appendChild(el("strong", "", "Activiteit: wie deed wat")); k.appendChild(el("div", "zacht", "Elke wijziging in het beheer (bestellingen verwerken, prijzen, kortingen, retouren, …) en elke aanmelding. Alleen bekijken wordt niet bewaard. De laatste 3000 acties blijven bewaard."));
    var r = el("div", "rij"); r.style.margin = "10px 0";
    var a = el("div"); a.appendChild(el("label", "", "Persoon")); var s = el("select"); var o0 = el("option", "", "Iedereen"); o0.value = ""; s.appendChild(o0);
    var mails = {}; T.team.forEach(function (x) { mails[x.email] = x.naam || x.email; }); T.log.forEach(function (x) { if (!mails[x.email]) mails[x.email] = x.email; });
    Object.keys(mails).forEach(function (e) { var o = el("option", "", mails[e] + (mails[e] !== e ? " (" + e + ")" : "")); o.value = e; s.appendChild(o); }); s.value = T.email; a.appendChild(s);
    var b = el("div"); b.appendChild(el("label", "", "Zoeken")); var z = el("input"); z.type = "text"; z.placeholder = "bv. retour, TS-2026, kortingen"; z.value = T.zoek; b.appendChild(z);
    r.appendChild(a); r.appendChild(b); k.appendChild(r);
    s.onchange = function () { T.email = s.value; T.limiet = 100; tekenTeam(); };
    z.onkeydown = function (e) { if (e.key === "Enter") { T.zoek = z.value; T.limiet = 100; tekenTeam(); } };
    var w = el("div"); w.style.overflowX = "auto"; var t = el("table", "tg"), h = el("tr"); ["Wanneer", "Wie", "Wat", "Details"].forEach(function (x) { h.appendChild(el("th", "", x)); }); t.appendChild(h);
    if (!T.log.length) { var tr0 = el("tr"), td0 = el("td", "zacht", "Nog geen activiteit gevonden."); td0.colSpan = 4; tr0.appendChild(td0); t.appendChild(tr0); }
    T.log.forEach(function (x) { var tr = el("tr"); tr.appendChild(el("td", "", dt(x.t))); tr.appendChild(el("td", "", x.naam || naamVan(x.email))); tr.appendChild(el("td", "", x.wat)); tr.appendChild(el("td", "", x.detail || "")); t.appendChild(tr); });
    w.appendChild(t); k.appendChild(w);
    if (T.totaal > T.log.length) { var mr = el("button", "knop rand", "Meer tonen (" + T.log.length + " van " + T.totaal + ")"); mr.type = "button"; mr.style.marginTop = "10px"; mr.onclick = function () { T.limiet += 200; tekenTeam(); }; k.appendChild(mr); }
    root.appendChild(k);
  }
  window.tekenTeam = tekenTeam;
})();
