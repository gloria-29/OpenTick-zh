# OpenTick（简体中文版）

[English](README.md)

OpenTick 是一款本地优先的 TickTick 风格任务管理应用：规划日程、管理项目、跟踪习惯。它可离线使用，无需注册账号、无需订阅，也不需要托管同步服务器。

## 汉化说明

本仓库（[gloria-29/OpenTick-zh](https://github.com/gloria-29/OpenTick-zh)）是上游项目 [JebbyCodes/OpenTick](https://github.com/JebbyCodes/OpenTick) 的 fork，为简体中文汉化版：界面文案译为简体中文，功能与上游保持一致。汉化之外的问题（功能建议、缺陷报告等）请优先到上游仓库反馈；仅与中文文案或本 fork 构建有关的问题在本仓库处理。

## 下载

本 fork 只提供两个平台的安装包：

| 平台 | 文件 |
|---|---|
| Android（手机 / 平板，universal 通用包） | `OpenTick_<version>_android-universal.apk` |
| Windows 64 位（x64） | `OpenTick_<version>_x64-setup.exe`（NSIS 安装包） |

获取方式：在本仓库的 GitHub Actions 页面手动运行 **Build / zh-CN (Android + Windows)** 工作流（`.github/workflows/build-zh-cn.yml`），构建完成后在该次运行页面下载两个 artifact，每个 artifact 内各含一个安装包。

注意 Android 签名：该工作流在每次构建时于 runner 内临时生成签名密钥，**每次构建的签名都不同**。因此用新构建的 APK 覆盖安装旧版时，系统可能因签名不一致拒绝覆盖，需要先卸载旧版再安装新版；卸载前请先在应用内导出 / 备份数据，以免本地数据丢失。

## 构建方式

### GitHub Actions（推荐）

在本仓库 Actions 页面选择 **Build / zh-CN (Android + Windows)**，点击 **Run workflow** 手动触发。它会并行构建安卓 universal APK 与 Windows x64 NSIS 安装包，并分别作为 artifact 上传。无需配置任何签名 secrets。

### 本地构建

本地构建网页版（产物在 `dist/`）：

```sh
npm install
node build-app.mjs
```

`dist/` 为自包含的网页构建，可用任意静态服务器托管（HTTPS 下可作为 PWA 安装）。安卓与 Windows 原生包的构建环境与命令见 `.github/workflows/build-zh-cn.yml`。

## 数据与同步

- **本地优先**：任务与设置默认只保存在本机（浏览器存储，附件使用 IndexedDB），离线可用，不启用同步时数据不离开设备。
- **备份**：可将数据导出为 JSON 备份，也可使用应用内的自动本地快照。
- **同步（可选）**：可通过 WebDAV，或放在其他应用同步文件夹中的 JSON 文件进行同步，另有 Git 与 S3 兼容存储等可选方式。冲突按时间戳解决，请保持各设备时钟大致准确；WebDAV 建议使用 HTTPS。
- **加密（可选）**：可对选定的本地数据、备份与云同步启用 AES-256-GCM 加密，由口令与恢复密钥保护；请妥善保管恢复密钥，丢失后加密数据无法恢复。

## 许可证

本项目采用 [Unlicense](LICENSE) 许可证发布（公共领域）：可自由复制、修改、分发与商用。
