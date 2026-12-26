# WebScrcpy 开发约定

- 新建版本开发分支后的首个提交先更新 AndroidManifest.xml 的 versionName、build.sh 的版本码基数及 README 的构建说明，再开始功能改动。
- 同一版本的后续测试包沿用版本号，用 CI 运行序号区分构建。正式发布前保留有效的正式版下载入口。
- 合并 PR 使用普通 merge，禁止 squash merge。
- 发布时将普通合并提交的标题写成 `Release v<版本号> (#<PR 编号>)`，版本号须与 AndroidManifest.xml 一致。CI 校验合并来源，创建标签、发布并回读校验 APK，最后仅删除未继续提交的同仓库来源分支。日常合并不使用该标题。
