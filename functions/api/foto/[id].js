// Openbaar: een door de eigenaar geüploade artikelfoto (bewaard in KV).
export async function onRequestGet({ params, env }) {
  const id = String(params.id || "");
  if (!/^[a-f0-9]{16}$/.test(id) || !env.ORDERS) return new Response("Niet gevonden", { status: 404 });
  const r = await env.ORDERS.getWithMetadata("foto:" + id, "arrayBuffer");
  if (!r || !r.value) return new Response("Niet gevonden", { status: 404 });
  const type = (r.metadata && r.metadata.type) || "image/jpeg";
  return new Response(r.value, { headers: { "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" } });
}
