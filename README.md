# 法学实证分析

用于整理裁判文书、编辑工作表和开展统计分析。项目文件、导入备份与分析结果默认保存在使用者的设备上。

## 下载

| 平台 | 公开首版 v0.1.0 |
| --- | --- |
| Windows x64 | [EXE 安装包](../../releases/download/v0.1.0/Legal-Empirical-Analysis-v0.1.0-windows-x64.exe) |
| macOS（Apple 芯片） | [DMG 安装包](../../releases/download/v0.1.0/Legal-Empirical-Analysis-v0.1.0-macos-arm64.dmg) |
| 浏览器 | [单文件 HTML](../../releases/download/v0.1.0/Legal-Empirical-Analysis.html) · [在线版](https://soymilk-endless.github.io/Legal-Empirical-Analysis-Application/) |

[发行说明与全部下载](../../releases)

## 使用

1. 新建项目，导入自己的 Excel、CSV、JSON 或 JSONL 工作表。
2. 在「数据预处理」拖入支持的裁判文书。摘取结果可以下载 CSV、JSONL，或作为新工作表导入项目。
3. 在项目中执行统计分析及绘图，也可以在「AI 辅助」中选择项目数据，审阅分析计划后在本机执行。

公开安装包使用独立的本地应用存储。AI 是可选功能，模型请求发送至用户自行配置的服务。公开版不包含项目数据、裁判文书、样本或 API 密钥。

## 构建

需要 Node.js 24。桌面构建另需 Rust 和相应平台的 Tauri 编译环境。

```sh
npm ci
npm run dev
npm run build
npm run build:html
```

桌面构建：Windows 上运行 `npm run tauri -- build --bundles nsis -- --locked`，macOS 上运行 `npm run tauri -- build --bundles dmg -- --locked`。
