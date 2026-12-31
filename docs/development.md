# 开发和打包

推荐 Windows 11 x64、Node.js 24 LTS 和 npm 11。所有项目依赖都装在项目内。首次安装与打包需要下载 npm 包、Electron 运行库及 NSIS 等工具。本地阅读、批注和导出无需网络。只有用户确认生成 AI 导图，或主动使用外部 OCR、WebDAV 时，主进程才会请求指定服务。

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

## 可选的 Windows 本地自签名测试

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

## 桌面集成测试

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

### AI 导图的本地测试

`npm test` 包含章节分块、响应校验、独立存储和本地 HTTP 假接口测试。运行桌面集成测试的 Python 依赖准备好后，在项目根目录执行 `npm run compile`，再执行 `node tests/ai-map.mjs`。脚本使用隔离目录、自制 PDF 和 EPUB、随机测试 Key 和本机回环接口，自动选择确认框按钮，在 Windows 上验证可选的加密保存、重启复用、换接口隔离、忘记 Key、请求边界、滚轮定点缩放、拖动平移、适应窗口、跳页、取消、失败保留旧图、重启、删除与备份隔离。无需真实服务凭据。

[返回 README](../README.md) · [发版步骤](release.md)
