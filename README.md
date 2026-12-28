# WebScrcpy

在已 Root 的 Android 手机上安装 WebScrcpy，就能用电脑、平板或另一部手机的浏览器查看并控制这部手机。画面、声音和操作指令都通过 TCP 传输，无需电脑中转、ADB 或额外的客户端。

## 首次连接

被控手机需要 Android 8.0 或更高版本、arm64 处理器和 Root 权限。控制端需要支持媒体源扩展（MSE）的浏览器。首次使用建议让两台设备连接同一个可信的 Wi-Fi。

1. **在被控手机上**下载并安装 [最新正式版 APK](https://github.com/Cedar17/WebScrcpy/releases/latest)，打开应用并授予 Root 权限。
2. 设置 6 位数字 PIN，点击「启动服务」。记下主页显示的访问地址，点击地址即可复制。
3. **在另一台设备上**打开浏览器，输入手机显示的完整地址，例如 `http://192.168.1.23:8079`。请将示例 IP 换成手机的实际 IP。
4. 输入 PIN 解锁，点击「开始串流」。看到手机画面后，直接点击或滑动即可操作。用完后，在被控手机上点击「停止服务」即可关闭访问。

> **仅在可信内网或安全 VPN 中使用，切勿将端口 8079 暴露到公网。** HTTP 和 WebSocket 使用明文传输，PIN 重试次数不限。PIN 可留空，此时任何能访问该地址的人都可以控制手机。测试签名密钥公开，请从[本仓库的发布页](https://github.com/Cedar17/WebScrcpy/releases)下载 APK。

## 日常使用

- **操作手机**　鼠标右键返回，中键回到主页。右侧工具栏提供音量、旋转、全屏、剪贴板和 UHID 键鼠等功能。长按电源键可模拟手机电源键长按。竖屏时可上下滑动工具栏。
- **调整画质**　在网页点击「设置」。默认使用 H.265，不支持时自动回退到 H.264。已保存的编码选择保持不变。默认码率 4000 kbps，帧率上限 120 FPS，画面长边上限 3840 像素。帧率或最大尺寸设为 0 表示不限。设置保存在当前浏览器的对应站点。
- **串流诊断**　在「设置 → 高级设置」打开后重新串流。每秒显示视频编码、尺寸、净码率、接收与呈现帧率、应用层 RTT、呈现帧间隔 P95、音视频连续缓冲和浏览器区间丢帧率。接收帧不含配置包，呈现按浏览器回调计数。样本不足或指标不可用时显示「–」。静止画面可能没有新帧，RTT 不等于操作到画面显示的延迟。
- **虚拟显示器**　在「设置 → 高级设置」中启用，需要 Android 10 或更高版本。默认横屏 `1920x1080/160`（宽 × 高，密度 160 dpi）。可自定义分辨率和密度，留空沿用主屏尺寸和密度。副屏桌面和可见应用由设备系统决定。
- **切换设备**　同时只能有一个浏览器串流。手动连接会接管当前会话，自动重连不会抢占。登录两小时后过期，已连接的串流可继续。
- **更改 PIN**　先停止服务再修改，输入会自动保存。只填 1 至 5 位时，手动启动和开机自启都会失败。
- **界面语言**　应用主页、提示和通知跟随 Android 系统语言，网页跟随浏览器语言。中文环境显示简体中文，默认显示英文。技术日志保留原文。

## 常见问题

- **打不开网页**　确认手机显示「运行中」，地址包含 `http://` 和端口 `8079`。切换网络后重新打开应用核对 IP，并确认两台设备可以互相访问。
- **没有画面或画面卡顿**　先选 H.264、4000 kbps、30 FPS。若仍无法启动，展开手机主页的「运行日志」查看原因。
- **没有声音**　确认网页设置中已启用「音频」，再点击一次画面以允许浏览器播放。音频需要设备和浏览器支持 Opus。

## 实现

Home 和 Host 管理设置及前台服务。Gateway 在普通应用进程中提供 HTTP 和单个串流 WebSocket。Capture 先监听本机抽象套接字，再经 su 调用 arm64 启动器补充 UHID 组并执行 app_process64。scrcpy 5.0.1 从 APK 的第二个 DEX 加载，降权到 shell 后反向连接。视频、音频及控制各占一个本机套接字，浏览器仅需一个 WebSocket。

登录成功后直接返回设备信息。登录过期后，新连接会在采集启动前关闭并返回解锁页。网页用 JMuxer/MSE 播放 H.264 或 H.265，用 WebM/MSE 播放 Opus。二进制消息首字节区分画面尺寸、视频、音频、剪贴板和音频不可用。媒体包保留 scrcpy 的 64 位时间戳与标志。浏览器直接发送 scrcpy 控制包，服务端校验类型和长度。

触摸发送积压时，仅合并同一指针尚未发送的连续移动。按键、相对鼠标位移及触摸边界事件保持顺序。前台播放期间若持续收包却没有新画面，先尝试追到缓冲尾部，再按原有会话规则重连。静止无视频包或页面隐藏时不触发画面恢复。

## 构建

Linux x86_64，JDK 17、Node.js、Android SDK Platform 35、Build Tools 35.0.0、NDK r27c 或兼容版本，以及 curl、zip、unzip。设置 ANDROID_HOME 和 ANDROID_NDK_HOME，运行 `bash build.sh`。脚本校验第三方依赖、执行 JS 语法检查、播放器与 JVM 协议测试、构建并验证 WebScrcpy-2.1.0-arm64.apk。默认本地版本码 2010000，CI 加上运行序号。安装带 libx264、libx265 和 libopus 的 FFmpeg 后，可运行 `TEST_STREAMS=1 bash build.sh` 额外验证真实码流的封装和解码。完成构建后，安装 Google Chrome 和 Playwright Python 1.51.0，运行 `python3 test/browser.py`。测试使用模拟 WebSocket 回放 640×360 H.264 30 FPS 码流，记录正常和停顿 350 ms 后的呈现间隔。JVM 另用本机 TCP 慢读端验证背压与帧完整性。它们不覆盖 Android 硬件编码、真实弱网或触控到显示的延迟。测试代码不打包。正式发布使用 main 历史中的版本标签。

沿用 [huonwe/webscreen](https://github.com/huonwe/webscreen) 与 [youyoudezhuzhu/webscreen](https://github.com/youyoudezhuzhu/webscreen) 项目历史和 [AGPL-3.0](LICENSE)。第三方组件包括 [scrcpy](https://github.com/Genymobile/scrcpy)（[Apache-2.0](vendor/LICENSE)）、[NanoHTTPD](https://github.com/NanoHttpd/nanohttpd) 和 [JMuxer](https://github.com/samirkumardas/jmuxer)（见 [NOTICE](NOTICE)）。
