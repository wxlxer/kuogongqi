import { PropsWithChildren } from "react";
import { useLaunch } from "@tarojs/taro";

import { CLOUD_ENV } from "./config";
import "./app.scss";

declare const wx: any;

function App({ children }: PropsWithChildren) {
  useLaunch(() => {
    if (typeof wx === "undefined" || !wx.cloud) {
      console.error("[cloud] wx.cloud 不可用：请用微信开发者工具打开 miniprogram 目录并开通云开发，基础库需 >= 2.2.3");
      return;
    }
    try {
      const options: { traceUser: boolean; env?: string } = { traceUser: true };
      if (CLOUD_ENV) options.env = CLOUD_ENV;
      wx.cloud.init(options);
      console.log("[cloud] init ok, env =", CLOUD_ENV || "(默认环境)");
    } catch (error) {
      console.error("[cloud] wx.cloud.init 失败", error);
    }
  });
  return children;
}

export default App;
