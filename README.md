# 田字格笔顺（Tianzige Bishun）

一款专为小学生设计的**纯离线、无广告**安卓田字格查字与笔顺学习工具。遇到不会写的汉字，输入即可在超大田字格中查看标准字形、流畅笔顺动画和静态逐笔拆解图。

## 核心特点

- **纯离线查字（9,574 汉字）**：内置来自开源项目 [hanzi-writer-data](https://github.com/chanind/hanzi-writer-data) 的矢量笔顺数据与离线拼音库，平时零网络请求、零广告。
- **单字与多字词语查询**：支持输入单个汉字，也支持输入词语或短句，自动拆分为大字按钮逐个点选查看，并保留“最近查过”历史记录。
- **超大田字格 / 米字格**：支持播放/暂停、慢/中/快三档调速、循环播放、上一笔/下一笔单步演示，以及全屏放大模式。
- **静态逐笔拆解图**：自动生成「第 1 笔 ~ 第 N 笔」小田字格网格，前序笔画深墨色、当前新增笔画朱红色高亮、绿点标示起笔位置，点击任意一格即可同步演示。
- **应用内手动检查更新**：平时完全不联网，仅在手动点击右上角 `vX.X.X · 检查更新` 时查询 GitHub Releases，支持应用内直接下载新版 APK 并调起系统安装。

## 下载安装

前往本仓库右侧的 **[Releases](https://github.com/huntian0727/tianzige-bishun/releases)** 页面下载最新的 `tianzige-bishun-v*.apk` 即可安装使用（支持 Android 5.0 及以上手机/平板）。

## 本地开发与发版

```powershell
# 1. 安装依赖（hanzi-writer、hanzi-writer-data、pinyin-pro）
npm install

# 2. 打包离线分桶字库并同步到 Android assets
node scripts/pack-data.mjs

# 3. 编译离线 APK（需本机配置 JDK 17、Android SDK 34、Gradle 8.7）
powershell -ExecutionPolicy Bypass -File scripts/build-apk.ps1

# 4. 后续一键发布新版本到 GitHub Releases（自动升版本号、构建、推送并上传 APK）
powershell -ExecutionPolicy Bypass -File scripts/publish-release.ps1 -Version "1.0.1" -Notes "更新说明"
```

## 开源致谢

- 笔顺动画渲染：[hanzi-writer](https://github.com/chanind/hanzi-writer)
- 离线矢量笔顺数据：[hanzi-writer-data](https://github.com/chanind/hanzi-writer-data) / [Make Me a Hanzi](https://github.com/skishore/makemeahanzi)
- 离线拼音标注：[pinyin-pro](https://github.com/zh-lx/pinyin-pro)
