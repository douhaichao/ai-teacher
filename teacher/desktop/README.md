# 知伴-AI私教 · Tauri 2

桌面端只管理本机服务和系统 WebView。学习桌、账号、BOS、服务设置、微信支付及工作台沿用 [知伴服务](../README.md)，没有第二套业务接口。启动页嵌入程序，来自本机与官网的页面不获得原生命令权限。

## 开发

先完成 [依赖与 Web 构建](../README.md#windows-首次安装)。从此目录运行 `cargo run --locked`，或在 Windows 双击 `dev.cmd`。默认连接本机，可用 `cargo run --locked -- --online` 打开线上站点。切换前先保存编辑内容并退出已打开的客户端。Windows 开发版使用 `%LOCALAPPDATA%\AITeacherPreview\TauriDev`，发行版沿用 `Browser`，冒烟测试使用 `TauriQA`。同一模式重复启动会聚焦已有窗口。

- `src/main.rs` 管理启动页、窗口及单实例。界面使用系统 WebView，Windows 使用 WebView2，macOS 使用 WKWebView。macOS 仍需在对应系统准备服务环境并验证，当前发行脚本只面向 Windows x64。
- `src/service.rs` 只连接回环地址。开发环境优先使用 `FAMILY_PYTHON`、项目 `.venv`、本机数据目录下的便携 Python，最后尝试系统 Python。可用 `FAMILY_NODE` 指定 Node。发行环境只使用主程序同目录下的运行时。Rust 通过标准输入管道管理 `teacher/start.py --desktop` 的生命周期。
- `src/policy.rs` 检查当前站点的协议、主机和端口，限制下载和新窗口。仅允许从学习桌与模型设置页打开指定的火山方舟帮助链接。`src/webview2.rs` 在 Windows 上额外检查用户手势，关闭密码保存和表单自动填充。
- [Windows 构建脚本](../windows/build.ps1) 负责将主程序同 Web 和本机运行时一起交给安装工具。更新版本时同步 `Cargo.toml`、`Cargo.lock`、`windows/Version.cs` 与安装工具的 `app.manifest`。

## 检查

```powershell
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --locked
```

Windows 端到端测试在本目录运行 `node --test tests/desktop.test.mjs`。先安装 `teacher/backend/saas` 的依赖，确保本机 49373 端口空闲。测试使用真实的 Tauri 窗口、WebView2 隐私模式和一次性数据库，覆盖账号、学习档案、个人 Key、订阅开通、到账后的继续付款和 BOS 用户管理。测试服务只绑定回环地址，模型回复、商户回调和二维码由本机生成。它不会访问线上商户、提交真实 Key 或修改已有账号。测试脚本仅编入 Rust 测试程序。

Windows 可在未运行其他冒烟测试时执行下列两项检查。启动隐藏窗口，等待真实登录表单挂载后自动退出。第二项使用不存在的独立目录和 49373–49376 端口，结束后保留该测试目录供检查。命令不连接真实商户。

```powershell
$env:AI_TEACHER_TEST_HOME = Join-Path $env:TEMP ("zhiban-qa-" + [guid]::NewGuid())
foreach ($mode in "--smoke", "--smoke-fresh") {
    $p = Start-Process -WindowStyle Hidden -FilePath .\target\debug\zhiban-desktop.exe -ArgumentList $mode -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw "$mode failed ($($p.ExitCode))" }
}
```
