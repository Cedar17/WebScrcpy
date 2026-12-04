# WebScrcpy Android 使用说明

仅支持已 Root 的 Android 本机作为受控端。无需 PC、NAS、ADB 或 Termux，控制端仅需兼容 MSE 的浏览器。

## 安装与使用

1. 安装 arm64-v8a APK（Android 8+），开发版从 Actions 的 Build APK 下载 `WebScrcpy-debug-android-arm64`。
2. 在 Magisk / KernelSU / APatch 中授予 Root 权限；静默拒绝时手动授权。
3. 按需设置 6 位 PIN 和开机自启动，点击启动。留空 PIN 也可以启动。
4. 浏览器访问显示的 HTTP 地址（默认 8079）。如果设置了 PIN，先输入 PIN 解锁，再点击开始串流。

首次建议 H.264、30 FPS、4000 kbps（4 Mbps）。音频、H.265、黑屏兼容性以设备及浏览器为准。同一时刻仅允许一个投屏会话，手动新连接接管旧连接，旧客户端需手动重连。

## 架构与测试

内嵌 scrcpy-server 5.0.1 经 app_process 在本机启动，通过抽象 Unix socket 与 Go 服务通信。浏览器通过同源 /screen/ws WebSocket 交换视频、音频和控制消息，采用 JMuxer 2.1.4/MSE（含本地队列修复）与 WebM/Opus。音画延迟对齐选项控制缓冲延迟，不是逐帧时间戳同步。保留原有低延迟策略及 UHID 键盘、鼠标和音量键；不再支持游戏手柄。

HTTP/WS 不加密。PIN 留空时，能访问服务的设备均可投屏并操控手机。设置 PIN 后，浏览器需要先解锁，重试次数和频率不限。请在可信私网或安全 VPN 中使用。网页资源均由 APK 内置服务提供，无需访问 CDN。网页仅保留中英文，统一使用 Android 服务启动时解析的系统动态色（Android 12+），修改壁纸取色后重启服务即可更新。

构建见 [README](../README.md)。应用包名为 `io.github.cedar17.webscrcpy`。更新前先停止服务。使用同一 CI 签名的 1.5 可直接覆盖安装 1.6，保留原有设置。从 1.4 升级需先卸载旧版。公开固定 CI 签名仅供测试；正式分发须使用私有签名，迁移签名需卸载旧包。

保留原作者署名、AGPL-3.0 及第三方许可证。
