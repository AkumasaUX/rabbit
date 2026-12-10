import app from "./app.js";
import { withCors } from "./middleware/cors.js";

export default {
  async fetch(request, env, ctx) {
    return withCors(request, () =>
      app.fetch(request, env, ctx)
    );
  }
};