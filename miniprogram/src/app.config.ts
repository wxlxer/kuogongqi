export default defineAppConfig({
  pages: [
    "pages/index/index",
    "pages/records/index",
    "pages/checkups/index",
    "pages/my/index",
    "pages/setup/index",
    "pages/adjustment/index",
    "pages/checkup/index",
    "pages/invite/index",
  ],
  window: {
    backgroundTextStyle: "light",
    navigationBarBackgroundColor: "#f6f4ef",
    navigationBarTitleText: "扩弓记",
    navigationBarTextStyle: "black",
    backgroundColor: "#f6f4ef",
  },
  tabBar: {
    color: "#8a857d",
    selectedColor: "#2f6f5e",
    backgroundColor: "#fffdf9",
    borderStyle: "white",
    list: [
      { pagePath: "pages/index/index", text: "进度", iconPath: "assets/tabbar/progress.png", selectedIconPath: "assets/tabbar/progress-active.png" },
      { pagePath: "pages/records/index", text: "记录", iconPath: "assets/tabbar/records.png", selectedIconPath: "assets/tabbar/records-active.png" },
      { pagePath: "pages/checkups/index", text: "检查", iconPath: "assets/tabbar/checkups.png", selectedIconPath: "assets/tabbar/checkups-active.png" },
      { pagePath: "pages/my/index", text: "我的", iconPath: "assets/tabbar/my.png", selectedIconPath: "assets/tabbar/my-active.png" },
    ],
  },
});
