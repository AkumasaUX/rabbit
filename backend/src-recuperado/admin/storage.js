import { inspectZip } from "../premium-zip.js";
import { checkPremiumSchema } from "../premium-review.js";

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

export async function storageRoute(request, env, path, user) {
  if (path !== "/admin/storage/upload" || request.method !== "POST") {
    return json({ error: "Not found" }, 404);
  }

  const length = Number(request.headers.get("Content-Length"));

  if (!length || length > 25 * 1024 * 1024) {
    return json({ error: "Invalid file size" }, 413);
  }

  let form;

  try {
    form = await request.formData();
  } catch {
    return json({ error: "Invalid upload" }, 400);
  }

  const file = form.get("file");
  const productId = form.get("product_id");
  const version = form.get("version");
  const convertHosted = form.get("convert_hosted") === "1";

  if (!(file instanceof File)) {
    return json({ error: "File required" }, 400);
  }

  if (typeof productId !== "string" ||
      typeof version !== "string" ||
      !/^[a-zA-Z0-9.-]{1,40}$/.test(version)) {
    return json({ error: "Invalid metadata" }, 400);
  }

  if (file.size < 4 || file.size > 20 * 1024 * 1024 ||
      !file.name.toLowerCase().endsWith(".zip")) {
    return json({ error: "Invalid ZIP file" }, 400);
  }

  const signature = new Uint8Array(
    await file.slice(0, 4).arrayBuffer()
  );

  if (signature[0] !== 80 || signature[1] !== 75 ||
      signature[2] !== 3 || signature[3] !== 4) {
    return json({ error: "Invalid ZIP signature" }, 400);
  }

  const product = await env.DB.prepare(
    "SELECT id FROM products WHERE id=?"
  ).bind(productId).first();

  if (!product) {
    return json({ error: "Product not found" }, 404);
  }

  // Explicit opt-in for ordinary, authorized ZIP products only. Keep old snapshots/templates.
  let schema = null;
  if (convertHosted) {
    if (form.get("authorized_zip") !== "1") return json({ error: "Confirme que o ZIP e proprio ou autorizado" }, 400);
    schema = await checkPremiumSchema(env);
    if (schema === "partial") return json({ error: "Esquema de entrega incompleto" }, 409);
    if (schema === "premium") {
      const protectedProduct = await env.DB.prepare("SELECT 1 AS x FROM delivery_profiles WHERE product_id=? AND delivery_type='premium_zip' UNION SELECT 1 AS x FROM premium_entitlements WHERE product_id=?").bind(productId, productId).first();
      if (protectedProduct) return json({ error: "Produto premium: preserve o fluxo de revisao" }, 409);
    }
    try { if (inspectZip(await file.arrayBuffer()).files < 1) throw new Error("Empty ZIP"); } catch { return json({ error: "Estrutura do ZIP invalida" }, 400); }
    const hosted = await env.DB.prepare("SELECT template_id FROM factory_active WHERE product_id=?").bind(productId).first();
    if (!hosted) return json({ error: "Este produto nao usa o Studio. Envie o ZIP normalmente, sem marcar conversao." }, 409);
  }

  const id = crypto.randomUUID();
  const key = `deliverables/${productId}/${id}.zip`;

  await env.STORAGE.put(key, file.stream(), {
    httpMetadata: {
      contentType: "application/zip"
    }
  });

  try {
    const statements = [
      env.DB.prepare(`
        INSERT INTO product_versions
        (id, product_id, version, storage_key)
        VALUES (?, ?, ?, ?)
      `).bind(id, productId, version, key),

      env.DB.prepare(`
        INSERT INTO audit_logs
        (id, user_id, action, details)
        VALUES (?, ?, ?, ?)
      `).bind(
        crypto.randomUUID(),
        user.id,
        "deliverable.upload",
        JSON.stringify({ productId, version, id })
      )
    ];
    if (convertHosted) {
      // Only the active pointer is removed; prior purchase snapshots and instances stay intact.
      if (schema === "premium") statements.push(env.DB.prepare("UPDATE delivery_profiles SET delivery_type='standard',updated_at=CURRENT_TIMESTAMP WHERE product_id=? AND delivery_type='hosted'").bind(productId));
      statements.push(env.DB.prepare("DELETE FROM factory_active WHERE product_id=?").bind(productId));
      statements.push(env.DB.prepare("INSERT INTO audit_logs (id,user_id,action,details) VALUES (?,?,?,?)").bind(crypto.randomUUID(),user.id,"deliverable.convert_hosted",JSON.stringify({productId,id})));
    }
    await env.DB.batch(statements);
  } catch (error) {
    await env.STORAGE.delete(key);
    throw error;
  }

  return json({
    success: true,
    id,
    product_id: productId,
    version,
    converted_hosted: convertHosted,
    size: file.size
  }, 201);
}
