import { json } from "../_helpers.js";
import { beheerderSessie } from "../_beheer.js";
import { laadRetouren, bewaarRetouren } from "./retour.js";

// Foto's bij een retour (enkel voor het beheer): genomen bij ontvangst van het pakket, als bewijs van de staat.
const MAX_FOTOS = 8, MAX_TEKENS = 900000;

async function toegang(env, request) {
  const b = await beheerderSessie(env, request);
  return b && b.mag && (b.eigenaar || b.rechten.includes("ret") || b.rechten.includes("best"));
}

export async function onRequestGet({ request, env }) {
  if (!(await toegang(env, request))) return new Response("Geen toegang", { status: 403 });
  const u = new URL(request.url), id = u.searchParams.get("id") || "", f = u.searchParams.get("f") || "";
  if (!/^[A-Za-z0-9]+$/.test(id) || !/^[A-Za-z0-9]+$/.test(f)) return new Response("Niet gevonden", { status: 404 });
  const d = await env.ORDERS.get("retourfoto:" + id + ":" + f);
  const m = d && d.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return new Response("Niet gevonden", { status: 404 });
  const bin = atob(m[2]), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, { headers: { "Content-Type": m[1], "Cache-Control": "private, max-age=3600" } });
}

export async function onRequestPost({ request, env }) {
  try {
    if (!(await toegang(env, request))) return json({ fout: "Geen toegang." }, 403);
    const b = await request.json();
    const lijst = await laadRetouren(env), r = lijst.find((x) => x.id === b.id);
    if (!r) return json({ fout: "Retour niet gevonden." }, 404);
    r.fotos = r.fotos || [];
    if (r.fotos.length >= MAX_FOTOS) return json({ fout: "Maximaal " + MAX_FOTOS + " foto's per retour." }, 400);
    const data = String(b.data || "");
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data) || data.length > MAX_TEKENS) return json({ fout: "Ongeldige of te grote foto." }, 400);
    const fid = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await env.ORDERS.put("retourfoto:" + r.id + ":" + fid, data, { expirationTtl: 60 * 60 * 24 * 800 });
    r.fotos.push({ id: fid, t: Date.now() });
    await bewaarRetouren(env, lijst);
    return json({ ok: true, fotos: r.fotos });
  } catch (e) {
    return json({ fout: "De foto kon niet bewaard worden." }, 400);
  }
}

export async function onRequestDelete({ request, env }) {
  if (!(await toegang(env, request))) return json({ fout: "Geen toegang." }, 403);
  const u = new URL(request.url), lijst = await laadRetouren(env), r = lijst.find((x) => x.id === u.searchParams.get("id"));
  if (!r) return json({ fout: "Retour niet gevonden." }, 404);
  const f = u.searchParams.get("f") || "";
  r.fotos = (r.fotos || []).filter((x) => x.id !== f);
  await env.ORDERS.delete("retourfoto:" + r.id + ":" + f);
  await bewaarRetouren(env, lijst);
  return json({ ok: true, fotos: r.fotos });
}
