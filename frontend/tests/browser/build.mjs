import { build } from "vite";
import { fileURLToPath } from "node:url";

// Use the real entry point, routes, CSS and API client. This alias exists only
// in the disposable bundle. Never read a project's VITE_API_URL or Clerk key.
const outDir = process.argv[2];
if (!outDir) throw Error("Expected a temporary output directory");
await build({
  envDir: false,
  logLevel: "error",
  define: {
    "import.meta.env.VITE_API_URL": JSON.stringify("/api"),
    "import.meta.env.VITE_CLERK_PUBLISHABLE_KEY": JSON.stringify("local-browser-test"),
  },
  resolve: {
    alias: { "@clerk/clerk-react": fileURLToPath(new URL("./identity.jsx", import.meta.url)) },
  },
  build: { outDir, copyPublicDir: false, minify: false, sourcemap: false },
});
