# 法学实证分析

法学研究工作台支持本地整理数据、设计研究、核对统计结果和导出 Word、PDF 报告。新建项目时只选一次大类，填写名称即可开始。

## 下载 v0.1.53

| 平台 | 下载 | 使用方法 |
| --- | --- | --- |
| Windows | [Windows x64 安装包（EXE）](https://github.com/soymilk-endless/Legal-Empirical-Analysis-Application/releases/download/v0.1.53/Legal-Empirical-Analysis-v0.1.53-windows-x64.exe) | 运行安装程序 |
| macOS | [Apple 芯片安装包（DMG）](https://github.com/soymilk-endless/Legal-Empirical-Analysis-Application/releases/download/v0.1.53/Legal-Empirical-Analysis-v0.1.53-macos-arm64.dmg) | 打开镜像，将应用拖入「应用程序」 |
| 浏览器 | [离线单文件（HTML）](https://github.com/soymilk-endless/Legal-Empirical-Analysis-Application/releases/download/v0.1.53/Legal-Empirical-Analysis.html) | 下载文件后用新版 Chrome 或 Edge 打开 |

[最新发行版](https://github.com/soymilk-endless/Legal-Empirical-Analysis-Application/releases/latest) · [全部版本](https://github.com/soymilk-endless/Legal-Empirical-Analysis-Application/releases) · [图文指南](docs/使用指南.md)

Windows 安装包未使用代码签名证书。Mac 版采用临时签名，尚未经过 Apple 公证。请从本仓库下载，并在安装前核对发行页显示的 SHA-256 摘要。

## 从研究问题开始

学科固定为法学。新建时选择「法学实证」「法经济学」或「法律人工智能」，填写项目名称即可开始。已有表格时可展开「同时导入数据」。

在「项目概览 → 研究沙盘」添加第一个节点。可以从研究中的任意环节开始，接入技术或模型，安排分支和合流。点连线上的加号，勾选「保留原路线作对照」再插入技术。也可展开「调整路线」移动节点或增加对照路线。

![研究沙盘与并行路线](docs/images/study-full.png)

在「设计」中写下技术怎样产生作用，分别填写预期效果和验证办法。「计划」按连线排列各项工作。「实施」中可记录观察和对照数值，比较预期与实际结果。导出 SVG 可保留矢量线条和文字。

![技术与原路线对照](docs/images/study-insert.png)

![分别核查各项预期效果](docs/images/study-compare.png)

项目列表中点绿色图标回到上次编辑的位置。原有四栏笔记在「项目概览 → 笔记」。需要数据时可在「笔记 → 研究设计」中手工建表、导入或下载模板。切换大类会保留工作表、研究问题和统计结果，各大类拥有各自的流程和实施记录。

法学实证和法经济学项目提供「一站式实证分析」。法律人工智能项目提供「人工智能研究」，可按需使用判决预测、检索、合同试验、语料标注和配对验证。各类项目都能使用「AI 辅助」。

![新建与查找项目](docs/images/home-list.png)

![选择项目大类并填写名称](docs/images/project-directions.png)

![原有四栏笔记](docs/images/project-design.png)

![查看与复制研究笔记](docs/images/study-summary.png)

在「笔记 → 分析与验证」中选择工作表，点「对应字段」关联实际列。项目会保存对应关系，原表内容保持不变。运行统计前可核对所用变量和完整记录数。

![核对工作表字段](docs/images/project-field-settings.png)

![查看每项分析的完整记录数](docs/images/project-columns.png)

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
