# WebScrcpy 开发约定

- 新建版本开发分支后的首个提交先更新 AndroidManifest.xml 的 versionName、build.sh 的版本码基数及 README 的构建说明，再开始功能改动。
- 同一版本的后续测试包沿用版本号，用 CI 运行序号区分构建。正式发布前保留有效的正式版下载入口。
- 合并 PR 使用普通 merge，禁止 squash merge。
