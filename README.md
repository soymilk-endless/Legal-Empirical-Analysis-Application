# 法学实证分析

先选择学科、项目大类和细分方向，创建后直接记录研究设计。可按方向建表、下载 Excel 模板、导入已有记录、核对统计结果并导出 Word 或 PDF。基础分析、论文设计与报告导出均可离线使用。

## 下载 v0.1.50

| 平台 | 下载 | 使用方法 |
| --- | --- | --- |
| Windows | [Windows x64 安装包（EXE）](https://github.com/soymilk-endless/Legal-Empirical-Analysis-Application/releases/download/v0.1.50/Legal-Empirical-Analysis-v0.1.50-windows-x64.exe) | 运行安装程序 |
| macOS | [Apple 芯片安装包（DMG）](https://github.com/soymilk-endless/Legal-Empirical-Analysis-Application/releases/download/v0.1.50/Legal-Empirical-Analysis-v0.1.50-macos-arm64.dmg) | 打开镜像，将应用拖入「应用程序」 |
| 浏览器 | [离线单文件（HTML）](https://github.com/soymilk-endless/Legal-Empirical-Analysis-Application/releases/download/v0.1.50/Legal-Empirical-Analysis.html) | 下载文件后用新版 Chrome 或 Edge 打开 |

[最新发行版](https://github.com/soymilk-endless/Legal-Empirical-Analysis-Application/releases/latest) · [全部版本](https://github.com/soymilk-endless/Legal-Empirical-Analysis-Application/releases) · [图文指南](docs/使用指南.md)

Windows 安装包未使用代码签名证书。Mac 版采用临时签名，尚未经过 Apple 公证。请从本仓库下载，并在安装前核对发行页显示的 SHA-256 摘要。

## 从研究问题开始

1. 在首页选择法学、经济学、社会学、公共管理或计算机科学，再选择项目大类和细分方向。25 个方向各有对应的研究步骤和字段。选好方向后填写名称，即可创建。
2. 在「项目概览」中填写研究问题和笔记。法学的人工智能项目会直接打开所选的论文设计页。已有表格时，可在命名时展开「同时导入数据」。
3. 在「分析结构」中核对观察单位，按结构建表或下载空白 Excel 模板。已有表格的列名与模板不同时，点「对应字段」选择实际使用的列。
4. 多张工作表可直接在项目概览切换。各方法会列出已对应的变量和筛选后可用的完整记录数。点方法名称，核对样本与变量后再运行。

![选择学科和查找项目](docs/images/home-list.png)

![刑法研究的设计步骤和变量](docs/images/project-design.png)

![已有记录的列名和分方法统计的完整记录数](docs/images/project-columns.png)

临时查看其他项目后，在同一窗口返回即可继续新建。刷新或关闭窗口会清除未创建的草稿。

旧项目仍能打开。进入「编辑项目资料」即可补选分类或更换研究方向。笔记按研究方向保存，字段对应关系按研究方向和工作表分别保存。按 `⌘ K` 或 `Ctrl K` 可查找项目和功能。

## 从模拟案件开始

1. 选择「体验示例项目 → 创建示例项目」，打开 72 条模拟的买卖合同纠纷记录。
2. 进入「一站式实证分析」，使用项目研究问题，检查数据并确认处理方式。核对分组、样本数和分析计划后执行。
3. 在预览中逐项对照图表及其解释，导出 Word 或 PDF。选择「正式科技报告」可补充署名、摘要和关键词，生成带封面、辑要页与目次的版本。

[模拟案件工作表](docs/examples/模拟数据-买卖合同纠纷.xlsx) · [正式报告 PDF](docs/examples/模拟数据-买卖合同纠纷-科技报告.pdf) · [可编辑的 Word](docs/examples/模拟数据-买卖合同纠纷-科技报告.docx)

![模拟案件交叉表与组内比例](docs/images/cross-tab.png)

## 研究与写作

- 在「数据预处理」中导入工作表、带文字层的 PDF、DOCX、TXT、Markdown 或文书 ZIP，核对提取结果后导入项目。
- 在「AI 辅助」中选择项目数据，或粘贴带表头的表格，说明研究问题和所需的文件格式。可在对话内下载 Word 与 PDF，并查看执行步骤。选「本机工具」可离线处理。
- 在「人工智能研究」中选择法律判决预测、法律信息检索或合同生成，先记录研究问题、拟改进的环节和验证方法。详细设计可按需展开。
- 报告正文与图表编排参考 GB/T 7713.3—2014，另提供 GB/T 7713.2—2022 学术论文排版选项。Word 保留可编辑的三线表和 SVG，PDF 使用内嵌字体与矢量路径。照片标记保留为位图。

## 项目与数据

公开版沿用独立的本地应用存储。桌面版、浏览器及不同浏览器配置的数据各自保存。升级、换设备或清理浏览器数据前，请在「文件 → 备份项目」保存项目副本。公开安装包请通过 [GitHub Releases](https://github.com/soymilk-endless/Legal-Empirical-Analysis-Application/releases/latest) 获取新版。

安装包只附带模拟示例和空白模板。外部模型服务由使用者自行配置。使用模型前可查看发送范围，确认研究问题、字段和样本信息是否适合发送至所选服务。纯本机分析无需密钥。

## 从源代码构建

使用 Node.js 24。桌面版还需稳定版 Rust 和相应平台的 [Tauri 构建环境](https://v2.tauri.app/start/prerequisites/)。

```sh
npm ci
npm run build
npm run build:html
```

开发预览运行 `npm run dev`。单文件版生成在 `release/Legal-Empirical-Analysis.html`。Windows 运行 `npm run tauri -- build --bundles nsis -- --locked`，macOS 运行 `npm run tauri -- build --bundles dmg -- --locked`。

应用代码采用 [Apache-2.0](LICENSE)。报告字体的来源、校验值和许可见 [Report-fonts.txt](public/Report-fonts.txt)。
