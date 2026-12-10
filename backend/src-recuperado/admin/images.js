export async function imageRoute(request, env, path, user) {
  if (path !== "/admin/images/upload" || request.method !== "POST") {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const length = Number(request.headers.get("Content-Length"));

  if (!length || length > 6 * 1024 * 1024) {
    return Response.json({ error: "Invalid size" }, { status: 413 });
  }

  let form;

  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Invalid upload" }, { status: 400 });
  }

  const file = form.get("file");
  const productId = form.get("product_id");

  if (
    !(file instanceof File) ||
    typeof productId !== "string" ||
    file.size < 12 ||
    file.size > 5 * 1024 * 1024
  ) {
    return Response.json({ error: "Invalid image" }, { status: 400 });
  }

  const bytes = new Uint8Array(
    await file.slice(0, 12).arrayBuffer()
  );

  let ext;
  let mime;

  if ([137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v)) {
    ext = "png";
    mime = "image/png";
  } else if (
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255
  ) {
    ext = "jpg";
    mime = "image/jpeg";
  } else if (
    String.fromCharCode(...bytes.slice(0,4)) === "RIFF" &&
    String.fromCharCode(...bytes.slice(8,12)) === "WEBP"
  ) {
    ext = "webp";
    mime = "image/webp";
  } else {
    return Response.json(
      { error: "Unsupported image" },
      { status: 400 }
    );
  }

  const product = await env.DB.prepare(
    "SELECT id FROM products WHERE id=?"
  ).bind(productId).first();

  if (!product) {
    return Response.json(
      { error: "Product not found" },
      { status: 404 }
    );
  }

  const key = `images/${crypto.randomUUID()}.${ext}`;

  await env.STORAGE.put(key, file.stream(), {
    httpMetadata: { contentType: mime }
  });

  const imageUrl = new URL("/" + key, request.url).href;

  try {
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE products SET image_url=? WHERE id=?"
      ).bind(imageUrl, productId),

      env.DB.prepare(`
        INSERT INTO audit_logs (id,user_id,action,details)
        VALUES (?,?,?,?)
      `).bind(
        crypto.randomUUID(),
        user.id,
        "image.upload",
        JSON.stringify({ productId, key })
      )
    ]);
  } catch (error) {
    await env.STORAGE.delete(key);
    throw error;
  }

  return Response.json({
    success: true,
    image_url: imageUrl
  }, { status: 201 });
}

export async function publicImage(request, env, path) {
  if (request.method !== "GET") {
    return new Response("Method not allowed", { status: 405 });
  }

  if (!/^\/images\/[a-f0-9-]{36}\.(png|jpg|webp)$/.test(path)) {
    return new Response("Not found", { status: 404 });
  }

  const object = await env.STORAGE.get(path.slice(1));

  if (!object) {
    return new Response("Not found", { status: 404 });
  }

  return new Response(object.body, {
    headers: {
      "Content-Type": object.httpMetadata.contentType,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=86400"
    }
  });
}