# 页笺 Folia

<img src="public/folia.png" alt="页笺的书页与书签图标" width="76" align="right">

页笺是面向 Windows 11 的 PDF 与 EPUB 阅读批注工具。可以在教材上做标记、手写、摘录图表，也可以对照两本书阅读，再用自动生成的思维导图复习。无需账号，默认离线，原始文件保持不变。

**[下载 0.4.1 Windows x64 安装包](https://github.com/panzhaohu666/folia-pdf-notes/releases/download/v0.4.1/Folia-Setup-0.4.1.exe)** · [更新日志](docs/releases/0.4.1.md) · [验收记录](docs/acceptance-0.4.1.md)

应用代码和原创图标按 [MIT 协议](LICENSE) 开源。技术栈为 Electron、React、TypeScript、Vite、PDF.js、epub.js 和 pdf-lib。

![并排阅读 PDF 与 EPUB](docs/split.jpg)

## 安装和升级

下载 Release 中的 `Folia-Setup-0.4.1.exe`，选择安装位置并按向导完成安装。安装包未签名，Windows 可能显示「未知发布者」或 SmartScreen 提示。请先确认下载来自本仓库并将 `Get-FileHash -Algorithm SHA256 ".\Folia-Setup-0.4.1.exe"` 的结果与 Release 资产的 SHA-256 摘要核对。一致且信任来源时，可在 SmartScreen 选择「更多信息」→「仍要运行」。若设备策略禁止运行，请联系管理员，无需关闭系统防护。

下载同一 Release 的 [SHA256SUMS.txt](https://github.com/panzhaohu666/folia-pdf-notes/releases/download/v0.4.1/SHA256SUMS.txt)，与安装包放在同一文件夹，在 PowerShell 中核对文件名和摘要。若校验失败，请勿运行。应用没有自动更新功能。

```powershell
$name = 'Folia-Setup-0.4.1.exe'
$hash = (Get-FileHash -Algorithm SHA256 -LiteralPath $name).Hash.ToLowerInvariant()
if ((Get-Content -LiteralPath '.\SHA256SUMS.txt') -cnotcontains "$hash  $name") { throw '安装包校验失败' }
'安装包校验通过'
```

从 0.3.0 或 0.4.0 升级时，建议先退出程序，复制整个用户数据目录并另存整库 JSON。沿用原数据目录即可读取旧笔记、书签、阅读位置、书库和导图布局。旧 JSON 里没有的布局和书库索引需要原设备数据目录。多端同步请先在各设备备份并升级。

## 从一份文档开始

1. 拖入本机 PDF 或 EPUB，或按 `Ctrl+O` 选择文件。直接输入页码并回车可跳页。左侧可浏览文档目录、书签和搜索结果。
2. 在一页或连续多页选中文字，在浮动工具栏选择颜色和标记。支持高亮、下划线、删除线、波浪线与文字批注，共五色。在文字批注窗口可编辑 Markdown，预览后按 `Ctrl+Enter` 保存。
3. 需要摘录图片或表格时，在 PDF 中点击「框选」，拖出矩形，在预览窗口加上说明并保存。图像取自 PDF 页面画布。
4. 在右侧点击批注回到原文，可改色、修改说明或删除。切换到「大纲」可按页或按章节分组，点击分组标题折叠。章节使用文档目录的顶层条目。
5. 从右上角「导出」菜单导出当前文档的 Markdown、Anki TSV、HTML、OPML 或带批注的 PDF，也可以导入和备份全部文档的笔记。
6. 打开加密 PDF 时在中文密码框输入文档密码，输错可重试或取消。无需打开密码的文档直接读取。每次重新打开可能需要再次输入。文档密码只用于当前进程，不写入笔记、日志、备份或导出文件。加密文档的笔记、摘录、封面和识别缓存本身并未加密，请保管好本机数据。

PDF 跨页、EPUB 跨节选区在批注栏按起始页显示一条，点击回到首段。改色、删除和撤销作用于整条，四种文字导出保留起止页。新版沿用数据版本 1，`segments` 是可选分段数组。旧版可按原字段显示首段。

## 书库、并排和思维导图

- **书库**按最近打开时间排序，可搜索书名，查看封面、进度和批注数。点击项目回到阅读位置。原文件移动后，按 `Ctrl+O` 从新位置重新打开。
- **并排**会打开一个空白右栏。把第二份 PDF 或 EPUB 拖到右边，也可以在右栏点击「打开」或「书库」。两栏独立缩放、搜索、标记和撤销。绿色顶边表示当前栏。为避免同时写入同一份笔记，两栏需选择内容不同的文档。关闭右栏会先保存进度，重启时恢复左栏。
- **EPUB**按书脊中的内容文件分节。工具栏数字和导出中的页码表示节序号。连续滚动或用章节末尾按钮翻章。工具栏的「原书样式」默认关闭，按需读取书内 CSS、样式块和行内的常见字体、颜色、对齐与间距属性。批注按节内字符位置保存，字号或栏宽改变后重新定位。
- **导图**按文档、章节、页和批注展开。拖动节点移动分支，拖动空白区域平移，滚轮缩放。点击分支折叠，点击批注回原文。节点位置在本机记忆，可用「重置布局」恢复。

![批注生成的可拖动思维导图](docs/map.jpg)

[查看书库截图](docs/shelf.jpg) · [查看 PDF 批注截图](docs/reader.jpg) · [查看深色大纲截图](docs/outline.jpg)

## 手写与框选识别

在 PDF 工具栏点击「手写」，选择五种颜色和三档笔宽，用鼠标或触控笔书写。每次抬笔保存一条矢量笔迹。点击「完成」或按 `Esc` 退出，点选笔迹后可改色、加说明、删除或撤销。打印标记时，请先另存带批注的 PDF。

![手写状态下的工具栏与笔迹](docs/ink.jpg)

OCR 默认关闭。在右上角「设置」选择识别方式，或在框选编辑器中点「配置 OCR」。

- **Windows 离线 OCR** 使用系统自带 Windows PowerShell 和 Windows.Media.Ocr，可从本机已安装的语言中选择，自动模式优先中文。系统缺少中文识别包时会提示安装位置。图片只经标准输入传给本机识别引擎。框选后点击「本机识别文字」，结果会追加到现有批注。核对后再保存。
- **扫描件全文搜索** 在设置中选择 Windows 离线 OCR，按 `Ctrl+F`，点击「建立离线索引」。程序逐页识别没有内嵌文字的页面。停止或关闭搜索侧栏后保留已完成的页面，可继续索引。搜索结果标有 OCR，点击跳到对应页。侧栏「清除索引」只清除此文档的缓存，切换识别语言后请先清除再重建。识别文本保存在用户数据目录的 `ocr` 子目录，不参与 JSON 备份和 WebDAV 同步。
- **自定义 OCR 接口** 需要填写兼容 OCR.Space 的 HTTPS 地址和 API Key。仅在点击「发送选区识别」时请求该地址。接口接收 `multipart/form-data` 的 `base64Image`、`language=chs`、`isOverlayRequired=false`，通过 `apikey` 请求头认证，读取 `ParsedResults[].ParsedText`。选区可能包含敏感信息，请先确认接收方。

[查看 Windows 离线识别截图](docs/ocr.jpg)

## 可选 WebDAV 同步

应用默认仅在本机读写文档。需要跨设备合并时，在「设置」填写已有的 WebDAV 目录地址、用户名和应用密码，可先点击「检测连接」用只读 PROPFIND 检查目录。点击「立即同步」后显示最近成功同步时间。**同步操作会将整库笔记发送到所填地址**，其中含书名、原文引用、批注、框选图片、笔迹、书签和进度。原书、封面缓存、设备路径和配置不参与同步。

- 使用目录下的 `Folia-notes.json`。首次上传使用条件创建，后续同步需要服务器支持 GET、PUT、强 ETag 和条件写入。条件写入冲突时停止并显示文件名、远端修改时间或本机检测时间，重新同步可再次合并。单份同步文件上限 128 MiB。
- 同一批注保留较新的版本，阅读位置按最近一次进度更新时间合并。已有记录的设备保留自己的缩放比例。删除批注与书签会记录编号和时间并传播到其他设备，未同步过的内容不会被当作删除。撤销删除会生成新的时间。请保持系统时钟准确。旧设备不理解这些可选字段。
- 只接受 HTTPS，开发时允许本机回环 HTTP。不会跟随重定向。无后台轮询。除最近成功同步时间外，OCR 和 WebDAV 的配置与凭据只在当前进程中保留，退出后清空。

## 常用操作和快捷键

| 操作 | 使用方式 |
| --- | --- |
| 连续滚动 | 按各页实际尺寸排版，只渲染视口附近页面 |
| 缩放 | `Ctrl+滚轮`、`Ctrl++`、`Ctrl+-`、`Ctrl+0` 或「适合宽度」 |
| 文字标记 | 选中文字后按 `H` 高亮、`U` 加下划线，其他标记用浮动工具栏 |
| 搜索 | `Ctrl+F`，点击结果定位到匹配词，回车切换下一处 |
| 书签 | 点击工具栏中的书签图标，左侧「书签」跳转或移除 |
| 撤销与删除 | `Ctrl+Z` 撤销当前文档最近的批注或书签操作，`Delete` 删除选中批注 |
| 退出当前操作 | `Esc` 退出框选、关闭菜单或放弃当前编辑 |
| 明暗主题 | 右上角切换，深色模式降低 PDF 纸面亮度，保留图表原色 |

撤销历史保留最近 60 步，切换文档后清空。编辑框内使用系统的文本快捷键。

## 本地存储与迁移

- `shelf.json` 和 `.cover` 文件保存本机书库信息与封面。默认使用 Electron 的用户数据目录，Windows 安装版通常在 `%APPDATA%\页笺`。可用 `PDFNOTES_DATA` 环境变量指定独立目录。`settings.json` 存放主题和上次打开的路径，`notes` 子目录存放笔记。
- 使用原始文档的 SHA-256 指纹命名 `<指纹>.pdfnotes.json`。相同内容的副本共享笔记。文件内容改变会生成新的指纹。仅移动或重命名后，手动重新打开即可匹配原笔记。
- 每条标注包含编号、类型、页码或节号、定位信息、引用、Markdown、颜色及时间。PDF 按用户空间坐标保存矩形或笔迹，缩放后重新投影。框选和手写缩略图保存为 PNG。
- 提交批注和书签后自动写入。阅读位置和缩放会延迟约 650 毫秒保存，正常关闭前再次检查。重启重新打开上次的文档。编辑器中未确认的草稿尚未写入笔记。
- 保存使用临时文件和重命名，保留上一个有效版本 `.bak`。发现主文件损坏时，隔离为 `.damaged-时间戳`，尝试恢复备份。若两者均不可读，应用保留文件并报错。请先复制整个笔记目录，再用可用的整库备份恢复到空目录。
- 整库备份包含笔记、书签、阅读位置、缩放比例、书库索引和导图布局，**不包含原书、封面缓存、文件路径或服务凭据**。新电脑上按 Ctrl+O 重新打开原书，按内容指纹恢复关联和封面。导入前校验格式，再按指纹、批注编号合并，同编号保留较新的版本，书签取并集。已有本地记录时保留本地阅读位置。导入的布局会替换对应文档的当前布局，手动导入可恢复已删除的笔记和书签。
- 本次运行中已打开过的文档会在导入前检查页码。发现越界记录会取消整批导入。若导入时暂时无法确定页数，应用会在下次打开该文档时检查。发现越界时先保留 `.damaged-时间戳` 原件副本，再恢复有效批注和书签。越界的阅读位置会重置到首页。

## 另存带批注的 PDF

打开有批注的 PDF，选择「导出 → 带批注的 PDF」，指定一个新文件名（默认 `原名-批注.pdf`）。不会覆盖任何现有文件。高亮、下划线、删除线、波浪线、框选图像、笔迹和文字说明以透明图层绘制，按每页尺寸、裁切区域与旋转角度定位。文字说明展示 Markdown 源文本，较长时仅在页面显示预览，全文另存为 PDF 文本注释。

遇到 AcroForm 或签名会先请求确认。另存会使副本的数字签名失效，表单可能丢失或无法编辑，请保留原件。导出副本再次打开时不会将叠加层读取为可编辑批注，继续编辑请使用原书和笔记库。

## 导出格式

| 格式 | 内容 |
| --- | --- |
| Markdown | UTF-8 文本，每条带页码、标记类型、原文引用和批注正文，图片使用内嵌 PNG |
| Anki TSV | UTF-8 制表符分隔，依次为正面、背面、页码，含 `#separator:tab` 和 `#html:true` 文件头。正面为原文或框选，背面为说明，未写说明时使用标记类型 |
| HTML | 可离线打开的单文件笔记，带章节导航、原文引用、批注和内嵌图片，保留 Markdown 源文本 |
| OPML | OPML 2.0 层级大纲，供 XMind 等工具导入，保留文字和图片说明，不嵌入二进制图片 |
| JSON | 全库备份，可在「导出 → 导入 JSON 备份」中恢复 |

在 Anki 里选择导入文件，依次映射到正面、背面和自定义页码字段。使用只有两个字段的笔记类型时，第三列可映射为标签或忽略。表格中的 Markdown 保留源文本。不同客户端对内嵌图片的支持有差异。

## 开发和打包

推荐 Windows 11 x64、Node.js 24 LTS 和 npm 11。所有项目依赖都装在项目内。首次安装与打包需要下载 npm 包、Electron 运行库及 NSIS 等工具。本地阅读、批注和导出无需网络。只有用户主动使用外部 OCR 或 WebDAV 时，主进程才会请求指定服务。

```powershell
git clone https://github.com/panzhaohu666/folia-pdf-notes.git
Set-Location .\folia-pdf-notes
npm ci
npm run dev
```

开发模式使用仅监听 `127.0.0.1` 的 Vite 服务，并启动 Electron。关闭应用后执行检查和打包。

```powershell
npm run check
npm test
npm run build
```

`npm run build` 先编译主进程、预加载脚本和界面，再由 electron-builder 创建 `release\Folia-Setup-0.4.1.exe`。安装器支持选择路径和创建「页笺 Folia」桌面快捷方式，无需全局安装 electron-builder。打包后也可直接运行 `release\win-unpacked\Folia.exe`，需保留同目录的配套文件。仅编译应用可使用 `npm run compile`。

### 可选的 Windows 本地自签名测试

仅供隔离的 Windows 测试账户使用。正式构建、CI 发布和 `npm run build` 均不创建或信任证书，也不调用自签名脚本签署安装包。自签名无法为其他用户建立发布者信誉。先运行 `npm run build`，然后在项目根目录打开 Windows PowerShell。

1. 用 `-WhatIf` 预演。需要真实测试时，第二条命令会在当前用户的个人证书库中创建有效期 7 天、私钥不可导出的代码签名证书，并把公钥证书保存到 `.test-data\signing`。

```powershell
.\scripts\self-sign.ps1 -Create -WhatIf
$testCert = .\scripts\self-sign.ps1 -Create
$testCert
```

2. 只有在隔离的测试账户上，确认公钥文件是刚才创建的证书、指纹一致后，才将其加入当前用户的受信任根。此操作影响该账户的证书信任范围，请勿信任来源不明的证书。普通用户安装正式版无需此步骤。

```powershell
$public = [System.Security.Cryptography.X509Certificates.X509Certificate2]::new($testCert.PublicFile)
if ($public.Thumbprint -ne $testCert.Thumbprint) { throw '证书指纹不一致' }
Import-Certificate -FilePath $testCert.PublicFile -CertStoreLocation Cert:\CurrentUser\Root
```

3. 生成带签名的独立 EXE 副本，在 `.test-data\signing` 下检查签名。原安装包保持不变。不要发布测试副本。

```powershell
$signed = .\scripts\self-sign.ps1 -Thumbprint $testCert.Thumbprint -ExePath '.\release\Folia-Setup-0.4.1.exe'
Get-AuthenticodeSignature -LiteralPath $signed.Path
```

4. 测试后用 `certmgr.msc` 按记录的指纹在「受信任的根证书颁发机构」和「个人」两处移除本次创建的 `Folia Local Test Only` 证书，或销毁隔离测试环境。不要将证书、私钥或测试副本提交到仓库。

### 桌面集成测试

在项目根目录运行以下命令。测试依赖只装在仓库内的虚拟环境中，GitHub 的桌面任务使用相同的 Python 3.13 和 pypdf。已经安装并可直接使用 `python` 和对应依赖时，只需运行最后一条。

```powershell
python -m venv .test-data\venv
.\.test-data\venv\Scripts\python.exe -m pip install pypdf==6.14.2
$env:Path = (Resolve-Path '.test-data\venv\Scripts').Path + ';' + $env:Path
npm run test:desktop
```

该命令默认编译应用，生成十页 PDF、带链接和目录的旋转裁切页、AcroForm、加密样例和两节 EPUB。按顺序执行 `reader.mjs`、`password.mjs`、`pdf-export.mjs`、`epub-style.mjs` 和 `segments.mjs`。首次失败会停止并报告对应脚本。无需下载教材或设置文档路径。临时文档和独立数据目录均在已忽略的 `.test-data` 中。设置 `FOLIA_TEST_EXE` 可改测已打包的程序。

要复验自己的样本，可设置 `FOLIA_TEST_PDF`、`FOLIA_TEST_PAGE` 和 `FOLIA_TEST_EPUB`。从起始页开始需连续三页有文字，EPUB 前两节应有正文段落。仅检查阅读器时可继续使用 `npm run test:ui`。

单独运行阅读器脚本前先执行 `npm run compile`。指定一份本机 PDF 和正文测试页，确保页内有连续五字以上的可选文字。测试使用 `.test-data` 下的独立目录，模拟系统文件选择结果，操作真实窗口，检查标记、缩放、导图、五种导出、手写、备份导入及重启恢复。测试目录可能保留原文片段和本机路径，已加入 `.gitignore`。

```powershell
$env:FOLIA_TEST_PDF = 'D:\资料\带文字层的文档.pdf'
$env:FOLIA_TEST_PAGE = '1'
npm run test:ui
```

需要检查搜索、切换文档或打包版时，可按需设置以下变量后再次运行。搜索测试需使用较长文档，并选择首次命中位置离末页较远的词。第二份 PDF 应与第一份内容不同。

```powershell
$env:FOLIA_TEST_QUERY = '计算机网络'
$env:FOLIA_TEST_SECOND_PDF = 'D:\资料\另一份文档.pdf'
$env:FOLIA_TEST_EXE = (Resolve-Path '.\release\win-unpacked\Folia.exe').Path
npm run test:ui
```

以下是单独运行脚本的方式。额外的扫描件、中文 PDF 和封面样例生成器使用 PyMuPDF、Pillow。OCR 索引测试需要 Windows 中文识别包。

```powershell
python tests/samples.py
$env:FOLIA_TEST_EPUB = (Resolve-Path '.test-data\coast.epub').Path
node tests/password.mjs
node tests/segments.mjs
node tests/pdf-export.mjs
node tests/language.mjs
node tests/ocr-index.mjs
node tests/epub-style.mjs
```

`segments.mjs` 要求上面指定的 PDF 测试页及其后两页有文字。将 `FOLIA_OLD_EXE` 设为保留配套目录的 0.3.0 可执行文件路径，运行 `node tests/upgrade.mjs`，可用旧版创建的真实样例库副本验证迁移。

## 发版步骤

1. 在 main 更新 `package.json`、锁文件根版本、README、截图和 `docs/releases/<版本>.md`。检查依赖许可及测试数据排除规则。
2. 运行 `npm ci`、`npm run check`、`npm test`、`npm run build`，完成桌面回归并核对安装包。
3. 提交并推送 main。查看 [Actions](https://github.com/panzhaohu666/folia-pdf-notes/actions) 中的 CI。CI 在 push 和 PR 时使用 windows-latest 检查、测试并构建。独立的 `desktop` 任务使用临时样例，配置为不阻塞主任务。推送时还会在 GitHub 临时 Windows 环境中静默安装并检查目录、快捷方式和卸载。
4. CI 通过后，按本次版本执行 `git tag v0.4.1` 和 `git push origin v0.4.1`。Release 工作流检查标签、构建 NSIS 并发布安装包、`SHA256SUMS.txt` 和更新日志。如果构建生成 `latest.yml` 也会一并上传。
5. 确认标签的 CI、Release 均通过，再运行 `gh release view v0.4.1` 核对标题和附件，下载后重新计算摘要。后续版本替换上述版本号，勿重用已发布的标签。

## 验证记录和已知限制

详细结果见 [0.4.1 验收记录](docs/acceptance-0.4.1.md)。

- 加密 PDF 可阅读、标注、导出笔记和备份。pdf-lib 无法直接写回加密文件，另存带批注的 PDF 需要有权限使用的未加密原件。新 PDF 上密集的文字说明可能相互遮挡。仅导出，不读回 PDF 内部注释。
- 扫描件索引按页定位，不提供逐字选取和高亮。已含部分文字的混合页面不自动识别图片区域。准确度取决于扫描质量和语言包。
- EPUB 支持可重排的本地文字及栅格图像。原书样式只支持排版子集，不执行脚本、不加载外部内容、嵌入字体或动态规则。暂不支持 DRM 和固定版式。框选、OCR 和手写仅用于 PDF。
- 首次打开 PDF 会读取完整文件和各页尺寸。长选区、大图、整书索引和已加载的 EPUB 章节可能增加内存或磁盘占用。Markdown 预览禁用原始 HTML、跳转链接和外部图片。
- 已在 Windows 上操作系统文件对话框、加密样例密码框和安装向导的路径选择页，使用 Edge 核对导出件。资源管理器跨窗口拖放、完整交互安装和卸载、独立 Acrobat、Anki、XMind、物理触控笔、真实签名文件、无中文包实机和第三方 WebDAV / OCR 服务仍未验。发布的安装包未签名。

## 许可证

项目源代码和原创图标采用 [MIT License](LICENSE)。第三方组件保留各自许可证，包括 PDF.js 的 Apache-2.0、epub.js 的 BSD-2-Clause、JSZip、pdf-lib、@pdf-lib/standard-fonts、@pdf-lib/upng 的 MIT、tslib 的 0BSD 和 Lucide 的 ISC 许可。打包时随附依赖许可，详见应用资源内的 `dist/licenses` 以及 PDF.js 资源目录。
