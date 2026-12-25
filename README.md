# WebScrcpy 2.0

在已 Root 的 Android 8+ arm64 手机上运行服务，用浏览器通过 TCP 投屏和控制本机。无需电脑中转、ADB 或外部网页资源。2.0 处于真机测试阶段，[1.6 正式版](https://github.com/Cedar17/WebScrcpy/releases)仍可下载。

## 安装

1. 在 [Draft PR #7](https://github.com/Cedar17/WebScrcpy/pull/7) 的 Build APK 运行页下载 WebScrcpy-arm64，解压后安装 APK。
2. 先停止 1.6 的服务。使用仓库 CI 测试签名的 1.6 可以覆盖安装，保留 PIN 和自启开关。2.0 版本号更高，普通安装方式回退到 1.6 需要卸载，会清除应用设置。
3. 允许 Root，设置六位数字 PIN 或留空，点击启动。点击地址可复制，默认端口 8079。浏览器输入 PIN 后选择「开始串流」。视频编码器、编码器选项和新显示器在「设置 → 高级设置」中。服务停止时修改 PIN 会立即保存。未填满六位时，手动启动和开机自启都会停止，留空则允许直接访问。
4. 建议先测试 H.264、4000 kbps 和 30 FPS。默认最大帧率 120、最长边 3840，设为 0 表示不限。H.265 和 Opus 取决于设备及浏览器支持。浏览器设置保存在当前站点，首次使用 2.0 需要重新配置。

**仅限可信内网或安全 VPN。** HTTP/WS 明文传输，空 PIN 允许所有能连接的人控制手机。PIN 重试不限次数，登录有效期两小时，已连接的串流可继续。仓库内测试签名公开，请核实 APK 下载来源。

## 使用与验收

- Android 主页底部显示版本号与 GitHub 链接，开发构建另显示构建序号。点击「运行日志」展开查看，服务或串流启动报错时会自动展开。
- 浏览器支持中英文。解锁页跟随浏览器明暗模式，Android 12 起使用系统动态色。触摸或鼠标点击画面，右键返回，中键回到主页。手机竖屏时右侧工具栏可以上下滑动。
- 手动连接会接管旧会话。自动重连不会抢占其他浏览器。测试双端接管后，请检查旧页面是否停留在手动重连状态。
- 工具栏提供导航、电源长按、音量、旋转、全屏、双向剪贴板及 UHID 键鼠。黑屏使用 scrcpy 的显示电源控制。请验证黑屏触控、主动恢复和断连恢复。虚拟显示器要求 Android 10+，分辨率可填 1080x1920/420。
- 请在真机上验证锁屏、旋转、后台保活、重启自启和系统音频。浏览器若限制自动播放，请触摸画面。音画对齐按两路缓冲延迟调节，不保证逐帧同步。

## 实现

Home 和 Host 管理设置及前台服务。Gateway 在普通应用进程中提供 HTTP 和单个串流 WebSocket。Capture 先监听本机抽象套接字，再经 su 调用 arm64 启动器补充 UHID 组并执行 app_process64。scrcpy 5.0.1 从 APK 的第二个 DEX 加载，降权到 shell 后反向连接。视频、音频及控制各占一个本机套接字，浏览器仅需一个 WebSocket。

登录成功后直接返回设备信息。登录过期后，新连接会在采集启动前关闭并返回解锁页。网页用 JMuxer/MSE 播放 H.264 或 H.265，用 WebM/MSE 播放 Opus。二进制消息首字节区分画面尺寸、视频、音频、剪贴板和音频不可用。媒体包保留 scrcpy 的 64 位时间戳与标志。浏览器直接发送 scrcpy 控制包，服务端校验类型和长度。

## 构建

Linux x86_64，JDK 17、Node.js、Android SDK Platform 35、Build Tools 35.0.0、NDK r27c 或兼容版本，以及 curl、zip、unzip。设置 ANDROID_HOME 和 ANDROID_NDK_HOME，运行 `bash build.sh`。脚本校验第三方依赖、执行 JS 语法检查与 JVM 协议测试、构建并验证 WebScrcpy-2.0.0-arm64.apk。默认本地版本码 2000000，CI 加上运行序号。测试代码不打包。仅从 main 历史打版本标签时发布。

沿用 [huonwe/webscreen](https://github.com/huonwe/webscreen) 与 [youyoudezhuzhu/webscreen](https://github.com/youyoudezhuzhu/webscreen) 项目历史和 [AGPL-3.0](LICENSE)。第三方组件包括 [scrcpy](https://github.com/Genymobile/scrcpy)（[Apache-2.0](vendor/LICENSE)）、[NanoHTTPD](https://github.com/NanoHttpd/nanohttpd) 和 [JMuxer](https://github.com/samirkumardas/jmuxer)（见 [NOTICE](NOTICE)）。
