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

默认连接 `127.0.0.1:3783`，已有服务直接复用。没有服务时自动启动，关闭窗口只停止自己启动的服务。本机沿用当前用户的 `.ai-teacher` 或 `TEACHER_HOME`。开发版的浏览器登录目录独立，首次打开需登录。桌面端读取同一私有目录中的部署文件，显式环境优先。如需访问线上站点 `TEACHER_ORIGIN`，请保存内容并退出，再以 `--online` 参数启动。两边账号和订单各自独立，线上使用真实收款。

## Windows x64 安装与免安装版

安装版和免安装版的主程序都是 Tauri。安装版按当前 Windows 用户安装，升级沿用旧版 WebView2 目录与本机档案索引，需先退出旧客户端。免安装 ZIP 请完整解压后打开 `知伴-AI私教.exe`。两种方式都需要 WebView2 运行时，都包含 Python、Node 和本机服务。需要 BOS 时先退出本机服务，再从程序目录运行 `初始化管理后台.cmd`。

生成发行文件时另备 Windows x64 便携运行时目录，含 `python/python.exe`、完整依赖、`node/node.exe` 和许可证。`$output` 必须是仓库外的新目录。构建脚本按 Cargo.lock 编译 Rust 主程序，检查名称、版本和 Node 签名，沿用现有安装、卸载工具及 ZIP。

```powershell
.\teacher\windows\build.ps1 -OutputDir $output -Runtime $runtime
```

此命令仅在本机生成文件。不要将运行过的用户目录、支付桥接密钥、方舟凭证或测试账号放入运行时目录。

## Windows 首次安装

使用 Windows x64、Git、Node.js 24 和 Python 3.13。在干净的源码目录打开 PowerShell，使用空的测试资料目录。构建期间不要注入任何生产环境变量。完整上游可选模块另见下文。以下安装面向知伴学习桌、账号和模型选择流程。Geist 和 Lora 拉丁字体通过锁定的 Fontsource 包随依赖安装，构建时只读本地文件。两个包均按 OFL 1.1 授权，分发构建产物时请保留各包的 LICENSE 和字体署名。

使用短路径，例如在专用工作盘的浅层目录解包。下面用全新临时目录隔离安装缓存。Windows 路径过长导致安装失败时请同时缩短解包路径及这三个变量。

```powershell
$work = Join-Path (Get-Location).Drive.Root ('tmp-' + [guid]::NewGuid().ToString('N').Substring(0,8))
$null = New-Item -ItemType Directory -Path $work -ErrorAction Stop
$env:TEMP = $env:TMP = $env:TMPDIR = $work
```



```powershell
python -I -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements/modules/server.txt -r requirements/modules/providers.txt -r requirements/modules/calendar.txt
.\.venv\Scripts\python.exe -m pip install -e . --no-deps
npm --prefix teacher/backend/saas ci --ignore-scripts
npm --prefix web ci --ignore-scripts
$env:NEXT_TELEMETRY_DISABLED='1'
npm --prefix web run build
node tools/release/smoke.mjs
```

验收脚本创建临时空目录与随机回环端口，启动真实入口两次，先验证禁注册，再验证注册、学习桌、会话、退出再登录和禁止收款。全程不用浏览器、生产凭据或付费服务。脚本可接收一个已存在的仓库外临时目录。临时数据仅用于本次验收。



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
| `TEACHER_ORIGIN` | 公网 HTTPS 站点，无默认部署域名。自建站需设置自己的域名，不带结尾斜线 |
| `TEACHER_PAYMENT_URL` | 无效示例为 `https://pay.invalid/create`。自建站请同时设置 TEACHER_PAYMENT_HOST、TEACHER_OPERATOR、TEACHER_CONTACT。详见根目录配置表 |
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

### 私有配置

已有用户不要覆盖原配置、备份、旧库指针或配套校验文件。全新部署可在仓库之外创建仅部署用户和 SYSTEM 可访问的空目录，并将其作为 `TEACHER_HOME`。不要选择源码目录、打包目录、同步盘或共享目录。在 Windows 可用以下命令创建全新目录，出现错误即停止。已有目录只核对权限，不重新初始化。

```powershell
$ErrorActionPreference = 'Stop'
$env:TEACHER_HOME = Join-Path $HOME '.ai-teacher-local'
if (Test-Path -LiteralPath $env:TEACHER_HOME) { throw '请使用全新目录' }
$null = New-Item -ItemType Directory -Path $env:TEACHER_HOME
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
icacls $env:TEACHER_HOME /inheritance:r /grant:r "*${sid}:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F"
if ($LASTEXITCODE) { throw '权限设置失败' }
icacls $env:TEACHER_HOME
```

配置可留空。需要时，将 [无效模板](deployment.example.json) 复制为该目录下的 `deployment.json`，用本地安全编辑器填写，删除所有未用键，保存 UTF-8，禁止链接。在 POSIX 上目录用 0700，文件用 0600。不要将值放在命令行、构建环境、前端环境、日志、工单或仓库内。JSON 值均为字符串，重复键、未知键、空值和未替换的占位会阻止启动。仅应用启动时读取，显式环境变量优先。凭据只传给需要的后端，浏览器仅能看到面向用户的站点、运营和联系方式。

| 配置键 | 无效占位或默认行为 | 用途与条件 |
| --- | --- | --- |
| `TEACHER_HOME` | 当前用户的 `.ai-teacher` | 仅环境变量。指定仓库外的私有根目录 |
| `TEACHER_REGISTER` | `1` | 设为 `0` 禁止新注册，已有登录不受影响 |
| `TEACHER_ORIGIN` | `https://study.invalid` | 公网必填。要求精确 HTTPS 来源，不含端口、账户、路径、查询或片段。桌面 `--online` 从同一文件读取此值，显式环境优先，不接受通配或子域扩展 |
| `TEACHER_PAYMENT_URL`、`TEACHER_PAYMENT_HOST` | `https://pay.invalid/create`、`pay.invalid` | 公网必填。完整 HTTPS 接口与单独固定的主机必须匹配，不跟随重定向。回调验签和二维码域名限制仍有效 |
| `TEACHER_OPERATOR`、`TEACHER_CONTACT` | `INVALID_OPERATOR`、`help@study.invalid` | 公网协议展示必填。只填已批准公开的主体与支持邮箱，保留既有法律版本和确认记录 |
| `TEACHER_PAYMENT_SECRET` | `INVALID_SECRET` | 公网支付桥接共享密钥，64 位十六进制，或沿用私有服务目录中既有桥接文件 |
| `DT_SOLO_KEY`、`DT_SOLO_USE_CLASSROOM` | `INVALID_MODEL_KEY`、`0` | 公网官方模型必填其一，后者为 `1` 时读取既有专用文件。本机可不配。个人模型通过账号页独立设置 |
| `DT_SOLO_VAULT_KEY`、`TEACHER_NATIVE_USERS` | `INVALID_LOCAL_ONLY` | 可选个人模型保护材料及兼容身份文件，沿用受限配置，不得生成替代值或擅自更换 |
| `DT_REASON_MYSQL_FILE`、`DT_REASON_MYSQL_TUNNEL`、`DT_REASON_MYSQL_TLS` | `INVALID_LOCAL_PATH`、`INVALID_LOCAL_PATH`、`0` | 运营规则库按需三选一。本机命名管道、受限隧道配置或显式 TLS。既有迁移继续使用独立资源和受限备份，勿把备份当作运行输入 |
| `DT_CLOUD_CONFIG`、`DT_CLOUD_ENV` | `INVALID_LOCAL_PATH`、`local` | 云资源配置文件和环境，按启用的后端选填。隧道读取自身指定的资源，不会自动寻找旧项目 |
| `DT_MYSQL_PUBLIC`、`DT_MYSQL_PRIVATE`、`DT_MYSQL_PORT`、`DT_MYSQL_USER`、`DT_MYSQL_DATABASE`、`DT_MYSQL_PASSWORD`、`DT_MYSQL_CA` | `INVALID_DB` | 不用云配置文件时按环境指定主机、端口、用户、库名、口令与可选 CA。不要关闭证书验证 |
| `DT_OSS_PRIVATE_BUCKET`、`DT_OSS_REGION`、`DT_OSS_ID`、`DT_OSS_SECRET` | `INVALID_STORAGE` | 启用私有存储且未用云配置文件时需要 |
| `TEACHER_PROMOTION_FILE` | `INVALID_LOCAL_PATH` | 可选，私有推广统计文件 |

公网还要求预先初始化 BOS、模型服务、隐私日志、网关与反向代理，见[私有配置与收款](#私有配置与收款)。本机模式关闭公网支付，忽略公网身份字段。部署前核实条款、主体和支付服务。旧部署应按原值逐项填回，确保原协议快照完全一致。若快照不一致，保留旧库并停止，不能绕过版本校验。修改后重启，在单独测试目录用 `TEACHER_REGISTER` 的切换核实配置重载。不要用真实模型请求或付款作健康检查。

### 既有部署的可撤销配置

应用启动时先取显式环境，再取仓外私有目录中的 `deployment.json`。没有指定官方密钥和使用开关时，直启与桌面本机模式都探测专用凭据文件，存在则使用，显式 `0` 可关闭自动选择。公网启动还检查管理员、支付桥接和官方模型条件。本机忽略公网七项。桌面在线模式只取校验后的站点，不授予本机收款权限。配置更新后彻底退出旧客户端并重启。

Windows 升级前保留原私有目录、密钥文件、旧服务指针、额度配置和原始权限。先核实正在维护的旧工作区是可信且与本项目公开基线完全匹配的检出。只在确认五项展示信息仍经批准且私有目录尚无该文件时迁入。下面的变量需指向已有、专用、非链接的目录。

```powershell
node tools/release/migrate.mjs inspect $trustedCheckout
node tools/release/migrate.mjs from-local $trustedCheckout
.\.venv\Scripts\python.exe -B teacher/start.py --check-config
.\.venv\Scripts\python.exe -B teacher/start.py --public --check-config
```

只读当前受信检出的站点、支付入口、主机、主体和邮箱，拒绝历史版本或来源不符，绝不读取凭据内容。另一种方式为 `node tools/release/migrate.mjs from-profile $approvedFile`，该受限文件只能包含五个已批准的展示字段。迁移使用显式的绝对路径 `TEACHER_HOME`，专属恢复目录仅当前用户和 SYSTEM 可访问。未改变的重复迁移不会写入。冲突时保留现状。要撤销首次创建，停服后运行 `node tools/release/migrate.mjs rollback`，仅原样未修改的文件可以移入受限恢复目录，原来已有的文件不能自动撤销。恢复目录不要放入分发包。离线配置检查只核对结构及本地前提，不验证真实凭证、业务库、网络或权益。只用隔离目录和假配置复评。

桌面使用中性应用标识。Windows 原有 WebView2 存储目录、用户服务锁、安装名和配置路径保持不变，测试与开发标识独立。跨版本单实例锁无法互认，升级前务必先退出旧版，切勿并行启动。安装版和免安装版均应复核登录与原学习目录后再切换。

### 日常提交与本地发布

Windows 一次性复评可在完整克隆里运行以下命令。先准备路径短且可写的全新空目录，把绝对路径传入变量 $scratch。需要 Git、Python 3.13 和标准 Node.js 24 安装（含 npm 自带的 tar 模块）。安装时默认使用公开包源，也可预先备齐隔离缓存。只在可信环境中运行，脚本不会读取既有应用目录。保留两份源码归档和全新安装供比对，不能将整个复评目录作为发布包。

守卫对单行配置和 YAML 块标量使用相同的凭据字段判定。示例只填一个完整的 `REPLACE_ME` 或 `INVALID_REPLACE_OR_REMOVE`，不要在占位符后追加其他值。只有受管模板的 28 项会自动替换，其他敏感内容均阻止提交和导出。

会话服务及单测、历史页、掌握与阅读会话页、知识库上传接口、会话和工作区组件共八个已有目录可新增对应的 Python 或 TypeScript 源文件。内容仍接受检查，数据文件、伪装后缀和任意子目录没有豁免。

完整克隆运行 `node tools/release/verify.mjs` 会在临时本地仓库检查这些边界，并核对拒绝推送后的引用与对象。需要离线安装时，将 `REHEARSAL_CACHE` 指向包含 `wheels` 和 `npm_config_cache` 的独立缓存目录，设置 `REHEARSAL_OFFLINE=1` 后运行下方验收命令。依赖缺失时安装会停止。升级守卫保留旧快照以便回退，只有当前项目配置所选的一份生效。

```powershell
node tools/release/verify.mjs
node tools/release/rehearse.mjs $scratch
```

第一条测试临时仓库及本机裸仓。第二条检查索引与当前提交，生成 A、B 两份归档，逐项核验后在全新目录中安装、构建、校验配置并运行服务回归及两次真实启动。默认不提供独立 MySQL 实验程序，该项跳过。可选 REHEARSAL_CACHE 仅允许专为此测试准备的公开依赖缓存，REHEARSAL_PROXY 仅接受无凭据的本机 HTTP 代理。两者仅传给依赖安装进程。不要使用生产缓存或带密钥的配置。


**首次启用及回退**

先审阅源码，在录入任何私密内容之前启用。只有 `teacher/deployment.example.json` 这一个路径受必需的 Git clean 过滤器管理。它仅解析 Git 送来的待暂存内容，28 个键须完整、不重复且值为非空字符串，写入索引前全部变成统一无效占位。工作区原文与其他文件的未暂存编辑不被回填或改写。仅改私有值不会产生可提交差异。过滤器缺失或失败将拒绝添加，其他文件或含混内容按风险规则阻断。普通检出、切分支和覆盖文件等 Git 操作仍可能替换工作区内容，长期值仅放仓外。已在安装前暂存或提交的内容不会自动清除。不要在公开模板内存放实际凭据。

安装时拒绝接管显式禁用的钩子目录和同名过滤器，原有钩子拒绝时本次操作终止。重复安装同一版本无变化。运行 `node tools/release/release.mjs uninstall` 恢复原项目 Git 配置，若安装后配置另有修改则保留现状并拒绝覆盖，旧快照不再生效。仅对尚未引入模板的旧检出可从可信绝对路径调用 `install-legacy`，只容许原路径原字节的既有基线，仍拒绝未完成脱敏的推送。旧检出无模板属性时没有自动替换。钩子和过滤器均为本地机制，可被改配置、移除属性或直接写入对象绕过。提交和推送前还需复核作者、提交者和实际增量历史。

Windows 安装依赖后，运行 `node tools/release/runtime.mjs` 仅用新建的假配置检查启动优先级、ACL、拒绝覆盖、回退及公网门禁。运行 `npm --prefix teacher/backend/saas run test:teacher` 检查本机和公网首页、学习、后台及模拟支付。完整 Git 克隆才可运行守卫回归，源码归档不含 Git 对象。


在完整 Git 克隆根目录运行。回归脚本在全新临时克隆中运行，只允许本机文件传输，用随机假配置验证加载、两轮导出、失败恢复和前置钩子。安装器在 Git 私有目录保存检查器快照，用单次本地 include 启用，保留原钩子文件及原有设置。已配置的同名钩子先运行，拒绝则立即停止。推送检查与旧钩子使用同一份完整标准输入。每次更新检查器、切换到新的克隆或工作树后，重新核实并安装。不要把不受信任的仓库代码装为钩子。

```powershell
node tools/release/release.mjs install
git config --show-origin --get core.hooksPath
git add -- README.md
node tools/release/release.mjs stage
git commit
node tools/release/release.mjs check
node tools/release/verify.mjs
```

每次发版选择一个已经存在且不在仓库中的输出目录。以下命令只在本地导出当前已提交的 HEAD。未暂存、已暂存未提交、忽略文件、本机数据及钩子都不进入归档。检查不通过时修复源头，重新提交并验证。发布命令不会推送、开 PR 或上传。

```powershell
$out = Join-Path $HOME 'teacher-releases'
$null = New-Item -ItemType Directory -Force -Path $out
node tools/release/release.mjs check
node tools/release/release.mjs export $out
```

**自动脱敏的范围**

发布按提交内的键序生成副本，工作区受管模板只提供待遮盖的值。优先使用显式传入的仓库外文件（在输出目录参数后追加 `--profile <私有配置文件绝对路径>`），其次读取已显式设置的 TEACHER_HOME 下的 deployment.json。没有本机文件也可发布。上表除 TEACHER_HOME 本身外的 28 个配置键统一覆盖为 `INVALID_REPLACE_OR_REMOVE`，包括显式环境覆盖。未用键也生成相同占位，防止泄露启用情况。经过脱敏的副本写入归档中的 teacher/deployment.example.json，必须与已检模板逐字节相等，真实配置不写回仓库。未知键、重复键、非字符串值、未替换占位、文件链接、仓内文件及模板漂移会阻断。业务库、学习数据、签名、密钥文件及任意源文件中的可疑值不做猜测替换，直接阻断。自定义 Git 环境及钩子不得接触私有配置，发布优先在清洁环境中运行。

归档文件名包含完整提交号。检查器对照提交树逐项验证 tar 后，在同一目录用硬链接原子创建最终文件。已有同内容文件会复核复用，名称冲突则拒绝。请使用支持硬链接的本机文件系统。解包请使用支持长路径和 UTF-8 的 tar 工具，解包后从全新目录重新安装并运行上面的离线验收。进程被强制终止可能留下未启用的钩子快照或隐藏暂存文件，检查归属后再处理，不用它们发布。

公开分叉基线为 `9a4b9579140276f76765e53c91ebd00338149698`。归档仅含当前版本，不改变既有历史。检查覆盖基线之后每个可达提交的完整路径、变更内容、提交说明和标签说明，不信任对端声明的旧值。禁止直接推送基线、无关历史、非提交目标、未合并索引、链接、私密路径和未经审核的二进制。原路径上未变的上游署名、许可证、教材及公开依赖保持不动。已审公开文本并不代表所有历史都安全。

本地检查是启发式防线，不能识别所有编码、图片、拼接、加密、伪装或语义敏感信息。Git 身份与签名、合法公共素材及上游二进制仍需人工复核。浅克隆和缺失对象会阻断。未安装、覆盖钩子目录或 `--no-verify` 都可能绕过本地保护。仍需独立评审、平台秘密扫描和服务端保护。发现真实泄露时停止发布，由授权维护者处置凭据与历史。PR 仅由用户本人合并。
