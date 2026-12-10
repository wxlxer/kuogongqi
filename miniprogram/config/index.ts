import path from "node:path";

import { defineConfig } from "@tarojs/cli";

export default defineConfig({
  projectName: "kuogongji-miniprogram",
  date: "2026-12-09",
  designWidth: 750,
  deviceRatio: {
    640: 2.34 / 2,
    750: 1,
    828: 1.81 / 2,
  },
  sourceRoot: "src",
  outputRoot: "dist",
  alias: {
    "@": path.resolve(__dirname, "..", "src"),
  },
  plugins: [],
  defineConstants: {},
  copy: {
    patterns: [{ from: "src/assets/tabbar", to: "dist/assets/tabbar" }],
    options: {},
  },
  framework: "react",
  compiler: {
    type: "webpack5",
    prebundle: { enable: false },
  },
  cache: {
    enable: false,
  },
  mini: {
    postcss: {
      pxtransform: {
        enable: true,
        config: {},
      },
      url: {
        enable: true,
        config: {
          limit: 1024,
        },
      },
      cssModules: {
        enable: false,
      },
    },
  },
  h5: {},
});
