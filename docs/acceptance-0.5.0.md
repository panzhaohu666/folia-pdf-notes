# 页笺 Folia 0.5.0 验收记录

2026-12-31 在 Windows 11 x64（10.0.26300）上验证。环境为 Node.js 24.19.0、npm 11.17.0、Electron 45.8.3、Python 3.13.0 和 pypdf 6.14.2。测试使用隔离的用户数据目录和测试文档。

## 构建和桌面回归

- 在仓库内的独立目录执行 `npm ci`、`npm run check` 和 `npm test`。36 项测试通过，无失败或跳过。
- 使用项目内已有的同版本 Electron 运行库执行 `npm run build`，将输出放在独立目录，避免覆盖使用中的桌面版。确认 `Folia-Setup-0.5.0.exe` 的产品版本和文件版本均为 0.5.0。本机构建的 SHA-256 与本机清单一致。GitHub 下载件请使用同一 Release 附带的清单校验。
- 以下 9 个脚本均在打包版上通过。文件选择和确认框由脚本控制。AI 脚本运行时将启动目标指定为解包后的 Folia.exe。

| 范围 | 实测内容 |
| --- | --- |
| `npm run test:desktop` 的 5 个脚本 | PDF 阅读、缩放、批注及五种导出，密码取消、输错与重试，旋转页和表单 PDF 写回，EPUB 样式，PDF 跨页和 EPUB 跨节标注 |
| `tests/language.mjs`、`tests/ocr-index.mjs` | Windows 英文和简体中文 OCR，模拟缺中文包提示，扫描件索引、重启搜索和清除 |
| `tests/upgrade.mjs` | 0.3.0 测试库副本、旧 JSON 导入、批注、书签、阅读位置、书库和批注导图布局 |
| `tests/ai-map.mjs` | PDF 与 EPUB 生成、交互、请求与存储边界，详见下节 |

## AI 导图

| 项目 | 核对结果 |
| --- | --- |
| 服务与确认 | 使用 DeepSeek 两个预设模型时在发送前取消。仅本机回环 HTTP 接口接收测试请求，未发送批注、书签和图片。重启恢复配置后仍需确认生成 |
| 取消和失败 | 返回阅读、切换导图、Esc、关闭窗口均显示中断提醒。默认继续生成。验证取消、HTTP 错误、重启读取旧图及删除。超时和非法响应由本机接口测试覆盖 |
| 视图 | 滚轮定点缩放、拖动空白处平移、适应窗口、恢复 100%、滚动至末尾、点击跳页或跳节。另用两章测试 EPUB 和本机演示响应[截图](ai-map.jpg)，点击第二章要点跳到第 2 节 |
| 配置与隐私 | 使用随机测试 Key 验证默认退出清空、Windows 加密保存、重启后复用、切换预设模型、变更地址后隔离和忘记 Key。检查配置摘要、测试日志、笔记及 JSON 备份中不含明文 Key。模拟加密不可用及配置损坏 |

## 验证边界

未调用外部 AI、OCR 或 WebDAV 服务，未评估真实服务的响应、费用和生成质量。未重新手动测试系统文件对话框、密码输入和 Edge。完整交互安装及卸载、资源管理器跨窗口拖放、触控笔、独立 Acrobat、Anki、XMind、真实数字签名 PDF、缺中文 OCR 包的实机和 EXE 签名仍未验。旧版记录见 [0.4.1 验收](acceptance-0.4.1.md)。

[Windows CI](https://github.com/panzhaohu666/folia-pdf-notes/actions/workflows/ci.yml?query=branch%3Av0.5.0) · [发布工作流](https://github.com/panzhaohu666/folia-pdf-notes/actions/workflows/release.yml?query=branch%3Av0.5.0) · [更新日志](releases/0.5.0.md)
