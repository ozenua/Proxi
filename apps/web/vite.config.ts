import { defineConfig } from "vite";
import vinext from "vinext";
import { cloudflare } from "@cloudflare/vite-plugin";
import { imagesOptimizer } from "@vinext/cloudflare/images/images-optimizer";
import { createHash } from "node:crypto";
import { patchCssModules } from "vite-css-modules";
import path from "node:path";

export default defineConfig(({ command, mode }) => {
  if (command === "build" && mode === "production") {
    const apiOrigin = process.env.API_ORIGIN;
    if (!apiOrigin || !apiOrigin.startsWith("https://") || new URL(apiOrigin).origin !== apiOrigin) {
      throw new Error("Set API_ORIGIN to the HTTPS origin of the Proxi API Worker before building for Cloudflare.");
    }
  }

  return {
    plugins: [
      patchCssModules({ exportMode: "default" }),
      vinext({
        images: { optimizer: imagesOptimizer() },
      }),
      cloudflare({
        viteEnvironment: {
          name: "rsc",
          childEnvironments: ["ssr"],
        },
      }),
    ],
    css: {
      modules: {
        generateScopedName(name: string, filename: string) {
          const relativePath = path.relative(import.meta.dirname, filename.replace(/\?.*$/, "")).replaceAll("\\", "/");
          return `_${name}_${createHash("sha256").update(relativePath).digest("hex").slice(0, 7)}`;
        },
      },
    },
  };
});
