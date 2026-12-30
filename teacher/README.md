# 知伴-AI私教 账号、模型和订阅

这个目录放置原学习服务、BOS 和新版工作台的适配代码。以下命令从仓库根目录运行。

[数据库脚本与安装顺序](../docs/script/README.md) 随服务一起发布。部署时保留仓库中的 `docs/script/` 目录结构。服务从该目录读取脚本，启动时按版本和功能自动初始化业务库。

| 使用场景 | 启动入口 | 数据与模型 |
| --- | --- | --- |
| 个人自托管、接自己的模型或本地服务 | [上游安装说明](../README.md) 中的 `deeptutor start` | 上游配置页管理服务商、API Key 或本地模型地址。无需配置平台凭证 |
| 管理账号、使用个人 Key、运营和订阅 | `python teacher/start.py` | 统一网关登录，由服务器检查用户身份和每次模型请求的授权 |

上游 Docker 镜像与桌面包保持独立。仓库不包含模型权重。个人自托管可通过上游模型设置接入已运行的 Ollama 等本地服务。

## 知伴桌面端 · Tauri 2

[桌面端源码与测试说明](desktop/) 在 `teacher/desktop`。Rust 管理窗口、单实例和本机服务，业务页面通过原有网关加载。知伴的运行与构建都不依赖上游 `apps/desktop`。Windows 使用系统 WebView2，Python 和 Node 继续运行本机学习服务。

开发时先按下文准备服务依赖与 Web。Windows 需要 Rust MSVC 工具链、Visual Studio C++ 生成工具和 WebView2 运行时。双击 `teacher\desktop\dev.cmd`，或从仓库根目录运行以下命令。

```powershell
cargo run --locked --manifest-path teacher/desktop/Cargo.toml
```

默认连接 `127.0.0.1:3783`，已有服务直接复用。没有服务时自动启动，关闭窗口只停止自己启动的服务。本机沿用当前用户的 `.ai-teacher` 或 `TEACHER_HOME`。开发版的浏览器登录目录独立，首次打开需登录。如需访问线上站点 `s.xiats.com`，请保存内容并退出，再以 `--online` 参数启动。两边账号和订单各自独立，线上使用真实收款。

## Windows x64 安装与免安装版

安装版和免安装版的主程序都是 Tauri。安装版按当前 Windows 用户安装，升级沿用旧版 WebView2 目录与本机档案索引，需先退出旧客户端。免安装 ZIP 请完整解压后打开 `知伴-AI私教.exe`。两种方式都需要 WebView2 运行时，都包含 Python、Node 和本机服务。需要 BOS 时先退出本机服务，再从程序目录运行 `初始化管理后台.cmd`。

生成发行文件时另备 Windows x64 便携运行时目录，含 `python/python.exe`、完整依赖、`node/node.exe` 和许可证。`$output` 必须是仓库外的新目录。构建脚本按 Cargo.lock 编译 Rust 主程序，检查名称、版本和 Node 签名，沿用现有安装、卸载工具及 ZIP。

```powershell
.\teacher\windows\build.ps1 -OutputDir $output -Runtime $runtime
```

此命令仅在本机生成文件。不要将运行过的用户目录、支付桥接密钥、方舟凭证或测试账号放入运行时目录。

## Windows 首次安装

使用 Python 3.11–3.14 和 Node.js 22.14 以上。命令使用 PowerShell。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements/full.txt
.\.venv\Scripts\python.exe -m pip install -e . --no-deps
npm --prefix teacher/backend/saas ci --ignore-scripts
npm --prefix web ci
npm --prefix web run build
```

`teacher\start.cmd` 优先使用 `FAMILY_PYTHON`，其次使用仓库内的虚拟环境，再查找系统 Python。若已有兼容的旧版嵌入式 Python，可以在当前终端设置 `$env:FAMILY_PYTHON` 指向它。其他系统使用 `python teacher/start.py`，参数相同。

### 选择数据目录

默认保存在用户主目录下的 `.ai-teacher`。也可以在启动前设置 `TEACHER_HOME` 为仓库外的私有目录。每个目录只启动一个实例。临时试用时建议单设 `TEACHER_HOME`，给正式导入留一个空目录。

**全新安装**先创建独立的 BOS 超管 `admin`。密码通过终端隐藏输入，已存在的配置不会被覆盖。首个普通注册账号没有管理员权限。

```powershell
.\teacher\start.cmd --setup-bos
.\teacher\start.cmd
```

**迁移旧库**时先正常停止旧网关并备份旧数据。在未初始化的目标目录中执行以下两条命令。若原端口与默认 3782 不同，导入时一并传入 `--old-port`。示例假设两个项目目录同级。

```powershell
.\teacher\start.cmd --import-from ..\DeepTutor
.\teacher\start.cmd
```

导入只读取旧目录，复制 `storage/service/pg`、已有 `privacy-journal`、`bos.json` 和旧密钥保险库的保护文件，保留空数据库目录并核对每个文件的 SHA-256。源端口被占用、存在运行标记、文件发生变化或目标非空时拒绝启用副本。导入失败时原库不变，检查目标下的 `import-*` 后再试。不要对运行中的数据库直接复制或移除锁文件。

副本设在 `TEACHER_HOME/service`。新工作台文件在 `TEACHER_HOME/workspaces`。旧浏览器本地资料不会自动跨端口迁移，旧工作台和部署凭证也不会自动复制。导入的 `legacy.json` 仅记录原服务目录位置，供原生学生账号只读校验和旧 MySQL 配置使用。请保留原目录。旧版独立学习号沿用原身份、套餐和订单。原生共享学生首次确认后创建独立空间，共享空间和历史账单仍按原归属保留。首次确认前，BOS 可查看和停用这些学生账号，赠送需等个人空间建立后再操作。本机与公网模式都可用旧密码登录。若需单独指定私有校验文件，设置 `TEACHER_NATIVE_USERS`。用户在个人中心验证旧密码并改密后，该账号以后仅使用新密码登录 知伴-AI私教，旧项目文件保持原样。

## 日常使用

- 在 [知伴-AI私教首页](http://127.0.0.1:3783/) 试做示例题、注册或登录。家庭教师、个人中心和工作台账号菜单均可进入 [模型与订阅](http://127.0.0.1:3783/account)。设置 `TEACHER_REGISTER=0` 后重启可关闭注册。
- 先完善年级和地区信息，再选择官方订阅或个人模型。工作台未选模型时会展示两种方式，已开通的账号可以直接启用官方豆包。对话框的模型菜单可以随时切换。
- 个人 Key 默认选火山方舟，也支持千问、DeepSeek 和 OpenAI。按服务商填写已开通的模型 ID。密钥仅在本次登录期间保存在网关内存中，最长 12 小时，退出、手动清除或重启后需重新输入。点击“验证并使用个人模型”会向选定服务商发出一次简短验证请求，可能消耗该服务商额度。验证失败会保留上一次选择，不会改扣官方额度。
- 选择官方豆包需要有效的已验签付款或 BOS 发放的权益。默认月卡 9.90 元，30 天。年卡 99 元，365 天，分 12 期。不会自动续费。历史模拟订单保留供查阅，不计入当前权益、续费或赠送起点。新库默认关闭试用，导入的库保留 BOS 已保存的定价和上下架状态，调整前请先核对。工作台的自动标题、摘要等附加模型请求也会使用所选服务的额度。
- 在 [BOS 用户管理](http://127.0.0.1:3783/bos/users) 查询账号、最近登录、累计登录和到期时间。注册成功建会话计一次登录。旧库没有的登录记录不回填。超管可停用、恢复账号，停用会撤销会话。配置官方模型后可赠送权益。[套餐与额度](http://127.0.0.1:3783/bos/reviews#pricing) 管理报价、上下架和用量限制。原收款、推广、学习报表及 CSV 保留原权限和统计口径。
- [学习桌](http://127.0.0.1:3783/) 保留原拍题、练习和设备本地资料逻辑，兼容原来的 `/?app=1`。学习桌和工作台共用当次登录的模型选择。旧设备中保存的 Key 不会自动启用。工作台首次进入默认使用中文，已有语言偏好继续生效。[AI 工作台](http://127.0.0.1:3783/chat) 使用服务器独立工作区，当前网关支持文本和工具调用，先结算再回传完整结果，不逐字转发。若要使用其他多模态服务，可按上游自托管方式配置。
- 使用 Ctrl+C 正常停服。修改 Next 页面后重新构建。端口可通过 `--port`、`--api-port`、`--web-port` 和 `--model-port` 配置。

## 私有配置与收款

服务设置提供「官方订阅」和「自带 API Key」两种方式。前者选择月卡或年卡后确认支付，后者可在弹窗内验证，也可跳过并前往个人模型设置。切换面板本身不会更换当前模型。

本机模式关闭在线下单和模拟付款。付款弹窗只展示含说明文字的预览二维码，预览完成页不会生成订单或发放权益。正式站点按订单生成微信付款码，以服务端确认开通为准。可单独配置官方豆包，供已有权益或 BOS 赠送的用户使用。官方模型沿用 `doubao-seed-2-0-mini-260428` 和原计价逻辑。密钥通过运行环境或仓库外的私有文件注入，禁止写入前端、Git、聊天内容、构建参数或请求日志。

| 配置 | 用途 |
| --- | --- |
| `DT_SOLO_KEY` | 官方火山方舟 API Key，只由 Node 网关使用。也可设置 `DT_SOLO_USE_CLASSROOM=1`，从 `service/secrets/classroom-ark` 读取 |
| `TEACHER_PAYMENT_SECRET` | 支付桥接双方已有的 64 位十六进制共享密钥，或从 `service/secrets/bridge` 读取 |
| `TEACHER_ORIGIN` | 公网 HTTPS 站点，沿用原部署域名。自建站需设置自己的域名，不带结尾斜线 |
| `TEACHER_PAYMENT_URL` | 原默认接口为 `https://www.xiats.com/api/pay/deeptutor/create`。自建站请配置自己的兼容支付服务 |
| `TEACHER_PROMOTION_FILE` | 可选，运营推广完成下载日志的绝对路径 |
| `DT_REASON_MYSQL_FILE`、`DT_REASON_MYSQL_TUNNEL`、`DT_REASON_MYSQL_TLS` | 旧版运营规则库的本机命名管道、SSH 隧道或 TLS 连接，三选一。隧道解释器需有 paramiko |
| `DT_CLOUD_CONFIG` | 原私有云配置路径。也可按 [cloud/settings.mjs](backend/saas/cloud/settings.mjs) 使用 RDS 和 OSS 环境变量 |

PGlite 仍保存账号、运营、订单、回执和额度，MySQL 与 OSS 用于原有运营规则、内容与存储适配。切换规则库不会自动搬迁订单。设置 SSH 时保留原主机校验文件。若单独运行旧版迁移工具的远程只读检查，需通过私有环境变量 `TEACHER_SURVEY_HOST` 指定预期主机，缺少或不匹配时拒绝连接。导入后若原目录仍在使用，指向同一远端规则库的管理操作会影响该库。

公网模式须配置运营授权、官方模型、支付桥接和 HTTPS 反向代理，再运行 `python teacher/start.py --public`。四个进程端口只绑定回环地址，仅将统一网关反代到外网，保留 Host、Origin、WebSocket 升级与请求体，覆盖客户端自带的 X-Real-IP。仅允许受信支付桥接访问 `POST /internal/deeptutor/paid`。原商户下单与通知服务由另一套系统提供，本仓库保留请求签名、二维码验签、金额校验、幂等入账和发放逻辑。模拟支付接口在统一网关中禁用。原有公网库还必须携带配套的 `privacy-journal`。新库和从未安装公网隐私或学习档案表的本机导入库，首次使用公网模式时会初始化该目录。已有公网记录的库若缺日志会拒绝启动，请从同一备份恢复配套目录。

公开前复核站点域名、运营主体、隐私说明、支付网关和素材授权。旧版网站协议及推广脚本含原站点信息。自建站应使用自己的条款和版本号，保留旧版确认记录。不要把 `TEACHER_HOME`、旧项目内部文档、运行时、数据库、账号或发布资料打包提交。

## 维护入口

| 文件 | 职责 |
| --- | --- |
| [start.py](start.py)、[core.py](core.py) | 进程管理、导入、工作区身份适配 |
| [gateway.mjs](gateway.mjs)、[models.mjs](models.mjs) | 统一入口、登录会话、WebSocket、模型转发、价格和额度检查 |
| [account](account/) | 登录、个人模型和订阅页面 |
| [backend/saas](backend/saas/) | 原登录、支付、云存储、数据库、学习服务和回归测试 |
| [bos](bos/) | 运营鉴权、用户、报表、权益和定价 |
| [frontend/web](frontend/web/) | 旧版学习桌兼容页面 |

`backend/gateway.mjs` 与 `backend/backend.py` 供旧版适配与测试，日常使用统一启动器。上游 Python 改动集中在 [personal_models.py](../deeptutor/multi_user/personal_models.py) 的请求级模型接入点。Web 改动包括账号菜单、工作台模型引导、模型选择及推广入口。

```powershell
python -B teacher/test/test_import.py
npm --prefix teacher/backend/saas run test:teacher
npm --prefix web run test:unit -- tests/teacher-account-link.spec.tsx
```

可设置 `TEACHER_MYSQL_LAB_HOME` 指向含 `bin/mysqld.exe` 的 MySQL 8 安装目录，以运行独立临时库测试。测试自行创建临时数据和命名管道，不读取已有业务库。
