import { productOrderAdminRoute } from "./order.js";
import { categoriesAdminRoute } from "./categories.js";
import { updatingAdminRoute } from "./updating.js";
import { galleryAdminRoute } from "./gallery.js";
import { premiumAdminRoute } from "../premium.js";
import { intelligenceRoute } from "./intelligence.js";
import { siteRoute } from "./site.js";
import { imageRoute } from "./images.js";
import { storageRoute } from "./storage.js";
import { productRoute } from "./products.js";
import { stockAdminRoute } from "../stock/admin.js";
import { requireAdmin } from "../middleware/admin.js";

export async function adminRoute(request, env, path) {
  const auth = await requireAdmin(request, env);
  if (auth.error) return auth.error;
  if (path === "/admin/product-order") return await productOrderAdminRoute(request, env, path, auth.user);
  if (path === "/admin/categories" || path.startsWith("/admin/categories/")) return await categoriesAdminRoute(request, env, path, auth.user);
  if (path === "/admin/updating" || path.startsWith("/admin/updating/")) return await updatingAdminRoute(request, env, path, auth.user);
  if (path.startsWith("/admin/gallery/")) return await galleryAdminRoute(request, env, path, auth.user);
  if (path.startsWith("/admin/premium/")) return await premiumAdminRoute(request, env, path, auth.user);
  if (path.startsWith("/admin/intelligence/")) return await intelligenceRoute(request, env, path, auth.user);
  if (path === "/admin/site") return siteRoute(request,env,auth.user);
  if (path.startsWith("/admin/stock/")) return await stockAdminRoute(request, env, path, auth.user);

  if (path.startsWith("/admin/images/")) {
    return await imageRoute(request, env, path, auth.user);
  }

  if (path.startsWith("/admin/storage/")) {
    return await storageRoute(request, env, path, auth.user);
  }

  if (path === "/admin/products" || path.startsWith("/admin/products/")) {
    return await productRoute(request, env, path, auth.user);
  }

  const headers = { "Cache-Control": "no-store" };

  if (path === "/admin/dashboard" && request.method === "GET") {
    const [customers, products, active, orders, revenue] =
      await Promise.all([
        env.DB.prepare(
          "SELECT COUNT(*) AS total FROM users WHERE role='customer'"
        ).first(),
        env.DB.prepare(
          "SELECT COUNT(*) AS total FROM products"
        ).first(),
        env.DB.prepare(
          "SELECT COUNT(*) AS total FROM products WHERE active=1"
        ).first(),
        env.DB.prepare(
          "SELECT COUNT(*) AS total FROM orders"
        ).first(),
        env.DB.prepare(
          "SELECT COALESCE(SUM(total_cents),0) AS total FROM orders WHERE status='paid'"
        ).first()
      ]);

    return Response.json({
      administrator: auth.user.name,
      customers: customers.total,
      products: products.total,
      active_products: active.total,
      orders: orders.total,
      revenue_cents: revenue.total
    }, { headers });
  }

  return Response.json(
    { error: "Not found" },
    { status: 404, headers }
  );
}



