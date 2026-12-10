import { orderedCatalogRoute } from "./admin/order.js";
import { recoveryRoute } from "./auth/recovery.js";
import { updatingPublicRoute } from "./admin/updating.js";
import { accountRoute } from "./account/profile.js";
import { galleriesPublicRoute } from "./admin/gallery.js";
import { premiumRoute } from "./premium.js";
import {factoryRoute} from "./factory.js";
import { siteRead } from "./admin/site.js";
import { libraryRoute } from "./routes/library.js";
import { paymentRoute } from "./payments/routes.js";
import { webhookRoute } from "./payments/webhook.js";
import { publicImage } from "./admin/images.js";
import { catalogRoute } from "./routes/catalog.js";
import { authRoute } from "./auth/routes.js";
import { adminRoute } from "./admin/routes.js";
import { stockRoute } from "./stock/routes.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    try {
      if (url.pathname.startsWith("/premium/")) return await premiumRoute(request,env,url.pathname);
      if(url.pathname.startsWith("/factory/") || url.pathname.startsWith("/index/")) return await factoryRoute(request,env,url.pathname);
      if(url.pathname === "/site/content" && request.method === "GET") return Response.json(await siteRead(env),{headers:{"Cache-Control":"no-store"}});
      if (url.pathname === "/webhooks/tichupay") {
        return await webhookRoute(request, env);
      }

if (url.pathname.startsWith("/library/")) return await libraryRoute(request, env, url.pathname);

if (url.pathname.startsWith("/payments/")) {
  return await paymentRoute(
    request, env, url.pathname
  );
}

if (url.pathname === "/health") {
        await env.DB.prepare("SELECT 1").first();
        await env.STORAGE.list({ limit: 1 });

        return Response.json({
          project: "RABBITAHEAD",
          status: "online",
          database: "connected",
          storage: "connected"
        });
      }

      if (url.pathname === "/auth/forgot" || url.pathname === "/auth/reset") return await recoveryRoute(request, env, url.pathname);
      if (url.pathname.startsWith("/auth/")) {
        return await authRoute(request, env, url.pathname);
      }

      if (url.pathname.startsWith("/images/")) {
        return await publicImage(request, env, url.pathname);
      }

      if (url.pathname.startsWith("/stock/")) {
        return await stockRoute(request, env, url.pathname);
      }

      if (url.pathname === "/catalog/galleries") return await galleriesPublicRoute(request, env);
      if (url.pathname.startsWith("/account/")) return await accountRoute(request, env, url.pathname);
      if (url.pathname === "/catalog/updating") return await updatingPublicRoute(request, env);
      if (url.pathname === "/catalog/products") return await orderedCatalogRoute(request, env, url.pathname);
      if (url.pathname.startsWith("/catalog/")) {
        return await catalogRoute(request, env, url.pathname);
      }

      if (url.pathname.startsWith("/admin/")) {
        return await adminRoute(request, env, url.pathname);
      }

      return Response.json(
        { error: "Not found" },
        { status: 404 }
      );

    } catch (error) {
      console.error(error.name);

      return Response.json(
        { error: "Internal server error" },
        { status: 500 }
      );
    }
  }
};




