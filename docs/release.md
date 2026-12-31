# 发版步骤

1. 在 main 更新 `package.json`、锁文件根版本、README、截图和 `docs/releases/<版本>.md`。检查依赖许可及测试数据排除规则。
2. 运行 `npm ci`、`npm run check`、`npm test`、`npm run build`，完成桌面回归并核对安装包。
3. 提交并推送 main。查看 [Actions](https://github.com/panzhaohu666/folia-pdf-notes/actions) 中的 CI。CI 在 push 和 PR 时使用 windows-latest 检查、测试并构建。独立的 `desktop` 任务使用临时样例，配置为不阻塞主任务。推送时还会在 GitHub 临时 Windows 环境中静默安装并检查目录、快捷方式和卸载。
4. CI 通过后，按本次版本执行 `git tag v0.5.0` 和 `git push origin v0.5.0`。Release 工作流检查标签、构建 NSIS 并发布安装包、`SHA256SUMS.txt` 和更新日志。如果构建生成 `latest.yml` 也会一并上传。
5. 确认标签的 CI、Release 均通过，再运行 `gh release view v0.5.0` 核对标题和附件，下载后重新计算摘要。后续版本替换上述版本号，勿重用已发布的标签。

[返回 README](../README.md) · [开发和打包](development.md)
