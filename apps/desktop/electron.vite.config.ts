import { defineConfig } from "electron-vite";

export default defineConfig({
  main: {
    build: {
      externalizeDeps: {
        exclude: ["@workspace/bridge", "@workspace/protocol"],
      },
    },
  },
  preload: {},
});
