import vue from "@vitejs/plugin-vue";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// The Vue app lives in client/. Two builds come out of it:
//   vite build                                  → dist/client (browser files)
//   vite build --ssr src/entry-server.ts ...    → dist/ssr    (server-side renderer)
export default defineConfig(({ command }) => ({
  root: "client",
  plugins: [vue()],
  // The same @shared/ alias the server uses (see tsconfig.json).
  resolve: {
    alias: { "@shared": fileURLToPath(new URL("./shared", import.meta.url)) },
  },
  build: {
    outDir: "../dist/client",
    emptyOutDir: true,
  },
  // When building, bundle Vue and Vue Router into the server-side renderer
  // too, so the image needs no node_modules folder. In development they load
  // from node_modules as usual.
  ssr: command === "build" ? { noExternal: true } : {},
  // shared/ sits outside client/, and the dev server must be allowed to read it.
  server: { fs: { allow: [".."] } },
}));
