# 知伴-AI私教

## 本地部署与可复核的源码发布

本项目基于 DeepTutor，保留上游署名、许可证、第三方材料说明和原有法律条款。此版本将知伴站点、支付接口、运营方和联系信息移到运行时，增加 Git 检查、隔离启动验收与本地源码归档。下文的示例全部无效。源码归档不包含 Git 历史，不负责轮换凭据、清理公开历史或上传。

### 从新目录开始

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

日常开发使用已有的专属私有目录，或按下文新建一个目录。关闭服务后才改配置。更新依赖或修改 Web 源码后重新执行相应安装、构建和验收命令。启动后本地健康检查为 `/healthz`，账号能力检查为 `/account/status`。停止用 Ctrl+C。

```powershell
$env:TEACHER_HOME = Join-Path $HOME '.ai-teacher'
.\.venv\Scripts\python.exe -B teacher/start.py
```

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

配置可留空。需要时，将 [无效模板](teacher/deployment.example.json) 复制为该目录下的 `deployment.json`，用本地安全编辑器填写，删除所有未用键，保存 UTF-8，禁止链接。在 POSIX 上目录用 0700，文件用 0600。不要将值放在命令行、构建环境、前端环境、日志、工单或仓库内。JSON 值均为字符串，重复键、未知键、空值和未替换的占位会阻止启动。仅应用启动时读取，显式环境变量优先。凭据只传给需要的后端，浏览器仅能看到面向用户的站点、运营和联系方式。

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

公网还要求预先初始化 BOS、模型服务、隐私日志、网关与反向代理，见 [服务说明](teacher/README.md)。本机模式关闭公网支付，忽略公网身份字段。部署前核实条款、主体和支付服务。旧部署应按原值逐项填回，确保原协议快照完全一致。若快照不一致，保留旧库并停止，不能绕过版本校验。修改后重启，在单独测试目录用 `TEACHER_REGISTER` 的切换核实配置重载。不要用真实模型请求或付款作健康检查。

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

---


[中文启动与旧库迁移指南](teacher/README.md) · [知伴 Tauri 桌面端](teacher/desktop/) · [账号、订阅与模型网关](teacher/) · [运营后台](teacher/bos/) · [数据库脚本](docs/script/README.md)

知伴是基于 [DeepTutor](https://github.com/HKUDS/DeepTutor) 二次开发的学习助手。下面以一道题为例，看看知伴怎样配合学生的学习节奏。

> **学生**　长方形长 13 厘米、宽 8 厘米，周长是多少？
>
> **知伴**　先想一想，长方形的四条边里，有几条长、几条宽？
>
> **学生**　现在直接告诉我答案。
>
> **知伴**　两条长加上两条宽，周长为 (13 + 8) × 2 = 42 厘米。

这是交互示例。默认先给提示，明确要求答案时会给出完整解法。实际回复由所选模型生成。

| 想做什么 | 从这里开始 |
| --- | --- |
| 用自己的模型学习 | 在学习桌选择个人 API Key，可接入豆包、千问、DeepSeek 或 OpenAI。也可按下方上游说明自托管模型。 |
| 扫题、练习和复习 | 在学习桌完成学习资料设置，使用拍题、随堂测验和错题复测。 |
| 自己部署服务 | 按[运行指南](teacher/README.md)安装依赖，通过 `teacher/start.py` 启动账号、模型和订阅服务。 |
| 管理学习账号 | 用独立的 BOS 运营账号查看登录统计、管理用户及订阅权益。 |
| 开发桌面版 | 查看 [Tauri 2 项目](teacher/desktop/)。目前提供 Windows x64 构建与 WebView2 流程测试。 |

源码沿用 [Apache-2.0](LICENSE) 许可。部署者自行配置模型与支付服务，第三方接口用量按各服务商的规则结算。仓库提供数据库结构和迁移工具，不包含运营数据库、商户凭证或平台密钥。请将自己的凭证和运行数据保存在仓库外，部署时替换站点、运营主体和服务条款。

## DeepTutor 上游项目说明

---

<div align="center">

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/figs/logo/banner-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="assets/figs/logo/banner-light.png" />
    <img src="assets/figs/logo/banner-light.png" alt="DeepTutor: Lifelong Personalized Tutoring" width="900" />
  </picture>
</p>

<p align="center">
<a href="https://www.star-history.com/hkuds/deeptutor"><picture><source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/badge?repo=HKUDS/DeepTutor&amp;type=trending&amp;theme=dark" /><source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/badge?repo=HKUDS/DeepTutor&amp;type=trending" /><img alt="GitHub Trending Repository of the Day" src="https://api.star-history.com/badge?repo=HKUDS/DeepTutor&amp;type=trending" height="55" /></picture></a>&#32;<a href="https://trendshift.io/repositories/17099"><img src="https://trendshift.io/api/badge/trendshift/repositories/17099/daily" alt="HKUDS/DeepTutor | Trendshift" width="250" height="55"></a>&#32;<a href="https://www.star-history.com/hkuds/deeptutor"><picture><source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/badge?repo=HKUDS/DeepTutor&amp;theme=dark"><source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/badge?repo=HKUDS/DeepTutor"><img alt="Star History Rank" src="https://api.star-history.com/badge?repo=HKUDS/DeepTutor" width="185" height="55"></picture></a>
</p>

<p align="center">
  <a href="https://github.com/HKUDS/DeepTutor/releases/latest"><img alt="Download the desktop app" src="assets/figs/badges/download-desktop.svg" height="32"></a>&nbsp;
  <a href="https://deeptutor.info" target="_blank"><img alt="Docs — deeptutor.info" src="assets/figs/badges/docs.svg" height="32"></a>
  <img alt="" src="assets/figs/badges/divider.svg" height="32">
  <img alt="Follow" src="assets/figs/badges/label-follow.svg" height="32">
  <a href="https://x.com/itsdeeptutor"><img alt="X" title="X" src="assets/figs/badges/social-x.svg" height="32"></a>
  <a href="https://www.xiaohongshu.com/search_result?keyword=itsdeeptutor"><img alt="Rednote" title="Rednote" src="assets/figs/badges/social-rednote.svg" height="32"></a>
  <a href="https://www.instagram.com/itsdeeptutor/"><img alt="Instagram" title="Instagram" src="assets/figs/badges/social-instagram.png" height="32"></a>
  <img alt="" src="assets/figs/badges/divider.svg" height="32">
  <img alt="Join" src="assets/figs/badges/label-join.svg" height="32">
  <a href="https://discord.gg/eRsjPgMU4t"><img alt="Discord" title="Discord" src="assets/figs/badges/social-discord.svg" height="32"></a>
  <a href="assets/figs/community/feishu-group.png"><img alt="Feishu" title="Feishu" src="assets/figs/badges/social-feishu.png" height="32"></a>
  <a href="https://ucn26x8r4a7l.feishu.cn/wiki/DmEJwWEowimznCkcdeycLGhunCg?from=from_copylink"><img alt="WeChat" title="WeChat" src="assets/figs/badges/social-wechat.png" height="32"></a>
</p>

<p align="center">
  <a href="https://deeptutor.studio"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/figs/badges/studio-banner-dark.svg"><img alt="We are also actively testing our first product. Try it out at deeptutor.studio" src="assets/figs/badges/studio-banner-light.svg" height="42"></picture></a>
</p>

---

<p align="center">
  <a href="README.md"><img alt="English" width="61" src="https://img.shields.io/badge/English-BCDCF7"></a>
  <a href="assets/README/README_CN.md"><img alt="简体中文" width="69" src="https://img.shields.io/badge/简体中文-CDCFD4"></a>
  <a href="assets/README/README_TW.md"><img alt="繁體中文" width="69" src="https://img.shields.io/badge/繁體中文-CDCFD4"></a>
  <a href="assets/README/README_JA.md"><img alt="日本語" width="54" src="https://img.shields.io/badge/日本語-CDCFD4"></a>
  <a href="assets/README/README_ES.md"><img alt="Español" width="66" src="https://img.shields.io/badge/Español-CDCFD4"></a>
  <a href="assets/README/README_FR.md"><img alt="Français" width="69" src="https://img.shields.io/badge/Français-CDCFD4"></a>
  <a href="assets/README/README_AR.md"><img alt="Arabic" width="56" src="https://img.shields.io/badge/Arabic-CDCFD4"></a>
  <a href="assets/README/README_RU.md"><img alt="Русский" width="69" src="https://img.shields.io/badge/Русский-CDCFD4"></a>
  <a href="assets/README/README_HI.md"><img alt="Hindi" width="49" src="https://img.shields.io/badge/Hindi-CDCFD4"></a>
  <a href="assets/README/README_PT.md"><img alt="Português" width="81" src="https://img.shields.io/badge/Português-CDCFD4"></a>
  <a href="assets/README/README_TH.md"><img alt="Thai" width="41" src="https://img.shields.io/badge/Thai-CDCFD4"></a>
  <a href="assets/README/README_PL.md"><img alt="Polski" width="51" src="https://img.shields.io/badge/Polski-CDCFD4"></a>
</p>

[Get Started](#-get-started-with-multiple-choices) · [Explore](#-explore-deeptutor) · [Ecosystem](#-ecosystem--eduhub--the-skills-community) · [Community](#-community)

</div>

DeepTutor is an **agent-native learning workspace** where tutoring, research, and practice share one context. Your knowledge, memory, and personal Partners stay with you, while the workspace itself stays open to the broader ecosystem.

<div align="center">
<img src="assets/figs/web-dev/overview.png" alt="DeepTutor Home and workspace navigation" width="900">
</div>

### Sponsors & Partners

<p align="center">
<a href="https://modelgo.ai/?utm_source=deeptutor&amp;utm_medium=sponsorship&amp;utm_content=readme&amp;campaign_id=deeptutor&amp;ad_group_id=readme"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/figs/partners/card-modelgo-dark.png"><img src="assets/figs/partners/card-modelgo-light.png" alt="Sponsor: ModelGo, unified AI API access to Claude, GPT, Gemini, and DeepSeek" width="100%"></picture></a><br>
<a href="https://modelscope.cn/"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/figs/partners/card-modelscope-dark.png"><img src="assets/figs/partners/card-modelscope-light.png" alt="Partner: ModelScope" width="50%"></picture></a><a href="https://www.siliconflow.cn/"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/figs/partners/card-siliconflow-dark.png"><img src="assets/figs/partners/card-siliconflow-light.png" alt="Partner: SiliconFlow" width="50%"></picture></a>
</p>

<p align="center">
  <a href="#policies-of-sponsors--partners">Why am I seeing this?</a> ·
  <a href="https://ecn8ggxk4baq.feishu.cn/share/base/shrcnjQBVB2jPSbJgfX1yrhiN9e">Become our sponsor</a> ·
  <a href="https://ecn8ggxk4baq.feishu.cn/share/base/shrcn6Lh0U5KTYssrKYU4xrlPlg">Become our partner</a>
</p>

### 📦 Releases

- **2026-12-29** [v1.8.0](https://github.com/HKUDS/DeepTutor/releases/tag/v1.8.0) — Focused layout with top tabs, rebuilt Quick setup & Model configuration, more image/video/voice/search providers, context limits & compaction, interactive HTML pages & EduHub in chat, MCP & Zotero KBs, Question Bank & Mastery upgrades, Spanish & Russian UI, and Windows tray support.

<details>
<summary><b>Past releases (more than 1 week ago)</b></summary>

- **2026-12-12** [v1.7.7](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.7) — Queue follow-ups, preview cited PDFs, and import Markdown or PDF text into notebooks.
- **2026-12-10** [v1.7.6](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.6) — View knowledge-base figures in chat, edit Mastery Path sources, contribute EduHub skills by pull request, and use new speech, media, search, and parsing providers.

- **2026-12-03** [v1.7.5](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.5) — Linux x64 desktop builds, ModelGo & LiteLLM providers, quick model setup, provider failover, floating Settings card, Traditional Chinese UI, workspace file manager, and reliability upgrades.
- **2026-11-20** [v1.7.4](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.4) — Desktop security update for macOS and Windows. Install the new app to trust the replacement runtime signing key.
- **2026-11-16** [v1.7.3](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.3) — Flexible reading and book editing, richer search and agent connections, clearer learning records, and more reliable model streams and desktop upgrades.
- **2026-11-06** [v1.7.2](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.2) — Complete desktop downloads, selected-text speech, easier model setup, Korean interface preview, NVIDIA NIM embeddings, and more reliable mastery, retrieval, and updates.
- **2026-11-01** [v1.7.1](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.1) — Desktop previews, broader localization, password changes, checked video lessons, Anki and calendar exports, more providers, and wide reliability improvements.
- **2026-10-28** [v1.7.0](https://github.com/HKUDS/DeepTutor/releases/tag/v1.7.0) — Modular installation, a refreshed learning workspace, block notebooks with Dito, narrated video lessons, resumable embedding checkpoints, and more reliable tutoring.
- **2026-10-19** [v1.6.15](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.15) — Reviewed learning-path changes, grouped assessments, bounded tutoring memory, reliable chat recovery, sturdier parsing, retrieval comparisons, and native Gemini speech.
- **2026-10-08** [v1.6.14](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.14) — Original-source visual practice, recoverable indexing, unified video Reading, scientific research tools, managed plugins, a learning journal, and provider setup improvements.
- **2026-10-04** [v1.6.13](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.13) — Reading and listening improvements, question-bank practice, resilient document parsing, configurable speech, workspace-visible attachments, Polish, and new providers.
- **2026-09-27** [v1.6.12](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.12) — Workspace KB moves, Kiwix archives, source figures, Task Board, German UI, and chat recovery.
- **2026-09-24** [v1.6.11](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.11) — French and Ukrainian interfaces, reading folders with in-chat selection actions, figures sent to vision models, paged Office previews, and self-syncing knowledge bases.
- **2026-09-22** [v1.6.10](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.10) — Native LightRAG role models, a published index that records and enforces what built it, PDF attachments that follow your parsing engine, visible truncation, and unfiltered provider choices.
- **2026-09-21** [v1.6.9](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.9) — Folder-based learning workspaces, daily practice, redesigned Settings, clearer streaming conversations, persistent usage accounting, and recoverable archives with explicit permanent deletion.
- **2026-09-14** [v1.6.8](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.8) — A recycle bin for deleted chats, search across your whole conversation history, a tool that looks past your knowledge base, and a sweep of fixes for quiet failures.
- **2026-09-11** [v1.6.7](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.7) — A fix release: books that arrived as one empty chapter, quizzes that produced nothing, the model's scratchpad in the text, formulas printed raw, and cards you could not submit.
- **2026-09-08** [v1.6.6](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.6) — A fix release: answers that could not submit, a copy button that lied, connected knowledge bases for partners, Codex sign-in inside Docker, and a 100 KB lighter home route.
- **2026-09-06** [v1.6.5](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.5) — A content workspace you point at any folder, one `exec` tool for every language, Mastery Path modes that gate its tools, and Settings that grades readiness.
- **2026-09-03** [v1.6.4](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.4) — Faster isolated runtimes, controllable Book generation, source-complete Mastery paths and Chat hand-offs, durable Reading, unified activity UI, recoverable sessions, and explicit per-model API capabilities.
- **2026-09-02** [v1.6.3](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.3) — Breaking front/back-end refactor, strict canonical routes and recoverable streams, plus learner/guardian accounts, grounded Reading, WeKnora, broader parsing, Python 3.14, and DashScope media.
- **2026-08-31** [v1.6.2](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.2) — Immersive YouTube learning, a plugin-driven Visualize catalog, three new agent harnesses, safer reading citations, multi-format MinerU, live Partner channel status, and guided updates.
- **2026-08-30** [v1.6.1](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.1) — One vendor key linked to every service it serves, a task model for background work, Settings as a searchable navigator, a sidebar you arrange, and first-party **LightRAG**.
- **2026-08-27** [v1.6.0](https://github.com/HKUDS/DeepTutor/releases/tag/v1.6.0) — Faithful EPUB reading and annotations, Courses with Little Tutor and Ask Questions, bounded web-source sync, shared Books with private learning state, and Serply/native search.
- **2026-08-25** [v1.5.17](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.17) — Partners each member owns with private conversations and linkable chat accounts, GitHub repos as a knowledge source, **Antigravity CLI**, browser WeChat QR login, and `deeptutor doctor`.
- **2026-08-22** [v1.5.16](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.16) — **MarginNote 4** libraries you connect and its add-on fills, Book pages that turn again, and tool-call ids, embeddings and temperature limits that stop breaking behind a gateway.
- **2026-08-20** [v1.5.15](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.15) — **PageIndex OSS** you host yourself with reasoning retrieval, a question bank you can finally file into, third-party tool/capability plugins, and **Apache Tika** parsing.
- **2026-08-19** [v1.5.14](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.14) — **Immersive Reading**: a document open beside the thread, cited page by page; DeepTutor configures itself from chat; IMA libraries you browse and write to; a notebook console.
- **2026-08-17** [v1.5.13](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.13) — Books stream while they compile, track your progress, and export to Markdown; a cost estimate before you approve a spine; and home starter suggestions drawn from memory.
- **2026-08-13** [v1.5.12](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.12) — Web search rebuilt with six new providers (**Doubao**, **Bocha**, **Zhipu**, **Firecrawl**, **Qianfan**, **Aliyun IQS**), a **LiteParse** parsing engine, MCP servers that reconnect on credential change, and **CodeBuddy** + **OrcaRouter**.
- **2026-08-10** [v1.5.11](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.11) — Prose around a DSML tool call stops vanishing, a truncated reply continues instead of ending, live memory usage in Settings, and LightRAG indexing off the event loop.
- **2026-08-07** [v1.5.10](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.10) — Every account signs in to its own **Codex**, model output language becomes its own setting, empty tool calls are rejected instead of retried, and uploads stop blocking the loop.
- **2026-08-04** [v1.5.9](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.9) — Gemini **Embedding 2** on its native endpoint, a per-model **reasoning effort** control, a **Novita AI** gateway, retrieval roles for queries, and Compose deployments that keep all of `data/`.
- **2026-08-02** [v1.5.8](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.8) — Memory: a real heap ceiling for the dev server, source installs serve a production build, bounded LLM client and index caches, and a keep-alive fix for stray 500s.
- **2026-07-31** [v1.5.7](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.7) — A per-account **MCP Services** store, 101 **CLI Apps** the tutor can run, credentials moved out of the sandbox's reach, and a mobile layout.
- **2026-07-29** [v1.5.6](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.6) — Remote **Codex** sign-in completes behind an SSH tunnel, generated files get their own card in Activity, non-English languages stop collapsing to Chinese, and book creation no longer times out.
- **2026-07-26** [v1.5.5](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.5) — Sign in with your ChatGPT plan via **OpenAI Codex** OAuth, an **Eden AI** provider, knowledge bases that report what they hold, traceable `rag` citations, and GraphRAG indexing without a workaround.
- **2026-07-24** [v1.5.4](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.4) — Maintenance sweep: the post-answer "generating" stall is gone, IM partners render Markdown tables faithfully, LLM JSON parsing is sturdier, plus quiz, create-KB form, and Math Animator fixes.
- **2026-07-24** [v1.5.3](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.3) — Themeable code blocks, four more coding CLIs in My Agents (Gemini, Kimi, opencode, MiMo), an Atlas Cloud LLM provider, and a broad chat, memory, embedding, and parsing reliability sweep.
- **2026-07-19** [v1.5.2](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.2) — Configurable chat attachment limits, PageIndex retrieval that reasons across your documents via agentic tool calls, broader Anthropic/OpenAI model support, and steadier Book, Knowledge Base, and chat UI.
- **2026-07-09** [v1.5.1](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.1) — Remove a single failed document from a knowledge base — even one stuck in an **error** state — instead of deleting and rebuilding the whole base.
- **2026-07-04** [v1.5.0](https://github.com/HKUDS/DeepTutor/releases/tag/v1.5.0) — LlamaIndex ingestion now honors your **Document Parsing** engine with multimodal image extraction, Partner & Soul ids stay URL-safe for non-Latin names, and optional RAG extras install cleanly on Python 3.14+.
- **2026-06-30** [v1.4.15](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.15) — A native **Mattermost** channel for Partners, plus fixes so Guided Learning multiple-choice questions grade correctly and a configured zero chunk overlap is honored.
- **2026-06-29** [v1.4.14](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.14) — Click an assigned partner to chat in one step, Deep Research flags partial reports, LightRAG indexes without MinerU, FAISS handles non-ASCII paths, and PocketBase sessions are isolated per user.
- **2026-06-27** [v1.4.13](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.13) — Partners support non-Latin names and become assignable to users, logos render after login (#599), tiny knowledge bases retrieve reliably, and containers start cleanly under rootless Podman.
- **2026-06-24** [v1.4.12](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.12) — A new **LightRAG Server** retrieval engine, a lightweight **PyMuPDF4LLM** parsing engine, and a FAISS vector backend that makes large knowledge-base retrieval dramatically faster.
- **2026-06-23** [v1.4.11](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.11) — Native tool calling on every cloud OpenAI-compatible provider, a redesigned admin Users page, LaTeX in quiz options, an honest session-loading spinner, and configurable container host binding.
- **2026-06-21** [v1.4.10](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.10) — A self-service **Profile** page with avatars, a rootless-ready container guide with a single-port request-time proxy, and deny-by-default MCP tools for non-admin users.
- **2026-06-19** [v1.4.9](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.9) — Settings polish: Search shows only the fields your provider needs, connection profiles can be renamed and auto-named by provider, and graded Mastery Path questions flow into your Question Bank.
- **2026-06-18** [v1.4.8](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.8) — Connect your own **Partners** under **My Agents** and consult them live in chat — answering through their own persona, library and skills — each with its own private memory.
- **2026-06-18** [v1.4.7](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.7) — Connect your local **Claude Code / Codex** and consult it live mid-turn, **My Agents** graduates to a top-level `/agents`, and Partner conversations gain branch / resume / delete with a replayable trace.
- **2026-06-17** [v1.4.6](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.6) — Four-surface consolidation: a Space learning dashboard with importable **My Agents** and top-level Memory, a **Knowledge Center** with GraphRAG / PageIndex / LightRAG / linked-KB / Obsidian, opened-up Settings, and per-model capability gating.
- **2026-06-14** [v1.4.5](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.5) — Guided Learning rebuilt on the chat agent loop with a hard per-type mastery gate and a `/learning` dashboard, a new loop-plugin framework, plus Markdown export / save-to-notebook for Partner conversations.
- **2026-06-13** [v1.4.4](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.4) — Install community skills from [ClawHub](https://clawhub.ai/) with `deeptutor skill install` behind a security gate, plus real in-browser DOCX/XLSX previews for knowledge-base files.
- **2026-06-12** [v1.4.3](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.3) — TutorBot becomes **Partners** on a production-grade IM pipeline (15 channels, live streaming), Chat moves to a single agent loop, real per-user isolation, and a rebuilt Visualize.
- **2026-05-28** [v1.4.2](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.2) — Stability + polish: Gemini 2.5+ unblocked across Visualize and Chat, auth-routing fix (#485), smooth-streaming chat UX, a Recents sidebar, and Lemonade local-provider support.
- **2026-05-27** [v1.4.1](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.1) — Security + stability: TutorBot tool sandbox locked down, per-user resource isolation, multimodal image fallback, an HTTP/SSE API for TutorBots, and a v1.4.0 chat regression fix.
- **2026-05-22** [v1.4.0](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.0) — GA cut of v1.4: Auto Mode, three-layer Memory, agentic Deep Research / Solve / Question, LlamaIndex RAG refactor, Visualize/Animator merge, and restart-safe turn runtime.
- **2026-05-21** [v1.4.0-beta](https://github.com/HKUDS/DeepTutor/releases/tag/v1.4.0-beta) — Three-layer Memory workbench (L1/L2/L3), every chat capability rebuilt on a single agentic engine, LlamaIndex-only RAG, and a unified Settings + Capabilities surface.
- **2026-05-10** [v1.3.10](https://github.com/HKUDS/DeepTutor/releases/tag/v1.3.10) — Remote Docker CORS recovery, `DISABLE_SSL_VERIFY` across SDK providers, safer code-block citations, and optional Matrix E2EE add-on.
- **2026-05-09** [v1.3.9](https://github.com/HKUDS/DeepTutor/releases/tag/v1.3.9) — TutorBot Zulip and NVIDIA NIM support, safer thinking-model routing, `deeptutor start`, sidebar tooltips, and session-store parity.
- **2026-05-08** [v1.3.8](https://github.com/HKUDS/DeepTutor/releases/tag/v1.3.8) — Optional multi-user deployments with isolated user workspaces, admin grants, auth routes, and scoped runtime access.
- **2026-05-04** [v1.3.7](https://github.com/HKUDS/DeepTutor/releases/tag/v1.3.7) — Thinking-model/provider fixes, visible Knowledge index history, and safer Co-Writer clear/template editing.
- **2026-05-03** [v1.3.6](https://github.com/HKUDS/DeepTutor/releases/tag/v1.3.6) — Catalog-based model selection for chat and TutorBot, safer RAG re-indexing, OpenAI Responses token-limit fixes, and Skills editor validation.
- **2026-05-02** [v1.3.5](https://github.com/HKUDS/DeepTutor/releases/tag/v1.3.5) — Smoother local launch settings, safer RAG queries, cleaner local embedding auth, and Settings dark-mode polish.
- **2026-05-01** [v1.3.4](https://github.com/HKUDS/DeepTutor/releases/tag/v1.3.4) — Book page chat persistence and rebuild flows, chat-to-book references, stronger language/reasoning handling, RAG document extraction hardening.
- **2026-04-30** [v1.3.3](https://github.com/HKUDS/DeepTutor/releases/tag/v1.3.3) — NVIDIA NIM + Gemini embedding support, unified Space context for chat history/skills/memory, session snapshots, RAG re-index resilience.
- **2026-04-29** [v1.3.2](https://github.com/HKUDS/DeepTutor/releases/tag/v1.3.2) — Transparent embedding endpoint URLs, RAG re-index resilience for invalid persisted vectors, memory cleanup for thinking-model output, Deep Solve runtime fix.
- **2026-04-28** [v1.3.1](https://github.com/HKUDS/DeepTutor/releases/tag/v1.3.1) — Stability: safer RAG routing & embedding validation, Docker persistence, IME-safe input, Windows/GBK robustness.
- **2026-04-27** [v1.3.0](https://github.com/HKUDS/DeepTutor/releases/tag/v1.3.0) — Versioned KB indexes with re-index workflow, rebuilt Knowledge workspace, embedding auto-discovery with new adapters, Space hub.
- **2026-04-25** [v1.2.5](https://github.com/HKUDS/DeepTutor/releases/tag/v1.2.5) — Persistent chat attachments with file-preview drawer, attachment-aware capability pipelines, TutorBot Markdown export.
- **2026-04-25** [v1.2.4](https://github.com/HKUDS/DeepTutor/releases/tag/v1.2.4) — Text/code/SVG attachments, one-command Setup Tour, Markdown chat export, compact KB management UI.
- **2026-04-24** [v1.2.3](https://github.com/HKUDS/DeepTutor/releases/tag/v1.2.3) — Document attachments (PDF/DOCX/XLSX/PPTX), reasoning thinking-block display, Soul template editor, Co-Writer save-to-notebook.
- **2026-04-22** [v1.2.2](https://github.com/HKUDS/DeepTutor/releases/tag/v1.2.2) — User-authored Skills system, chat input performance overhaul, TutorBot auto-start, Book Library UI, visualization fullscreen.
- **2026-04-21** [v1.2.1](https://github.com/HKUDS/DeepTutor/releases/tag/v1.2.1) — Per-stage token limits, Regenerate response across all entry points, RAG & Gemma compatibility fixes.
- **2026-04-20** [v1.2.0](https://github.com/HKUDS/DeepTutor/releases/tag/v1.2.0) — Book Engine "living book" compiler, multi-document Co-Writer, interactive HTML visualizations, Question Bank @-mention.
- **2026-04-18** [v1.1.2](https://github.com/HKUDS/DeepTutor/releases/tag/v1.1.2) — Schema-driven Channels tab, RAG single-pipeline consolidation, externalized chat prompts.
- **2026-04-17** [v1.1.1](https://github.com/HKUDS/DeepTutor/releases/tag/v1.1.1) — Universal "Answer now", Co-Writer scroll sync, unified settings panel, streaming Stop button.
- **2026-04-15** [v1.1.0](https://github.com/HKUDS/DeepTutor/releases/tag/v1.1.0) — LaTeX block math overhaul, LLM diagnostic probe, Docker + local LLM guidance.
- **2026-04-14** [v1.1.0-beta](https://github.com/HKUDS/DeepTutor/releases/tag/v1.1.0-beta) — Bookmarkable sessions, Snow theme, WebSocket heartbeat & auto-reconnect, embedding registry overhaul.
- **2026-04-13** [v1.0.3](https://github.com/HKUDS/DeepTutor/releases/tag/v1.0.3) — Question Notebook with bookmarks & categories, Mermaid in Visualize, embedding mismatch detection, Qwen/vLLM compatibility, LM Studio & llama.cpp support, and Glass theme.
- **2026-04-11** [v1.0.2](https://github.com/HKUDS/DeepTutor/releases/tag/v1.0.2) — Search consolidation with SearXNG fallback, provider switch fix, and frontend resource leak fixes.
- **2026-04-10** [v1.0.1](https://github.com/HKUDS/DeepTutor/releases/tag/v1.0.1) — Visualize capability (Chart.js/SVG), quiz duplicate prevention, and o4-mini model support.
- **2026-04-10** [v1.0.0-beta.4](https://github.com/HKUDS/DeepTutor/releases/tag/v1.0.0-beta.4) — Embedding progress tracking with rate-limit retry, cross-platform dependency fixes, and MIME validation fix.
- **2026-04-08** [v1.0.0-beta.3](https://github.com/HKUDS/DeepTutor/releases/tag/v1.0.0-beta.3) — Native OpenAI/Anthropic SDK (drop litellm), Windows Math Animator support, robust JSON parsing, and full Chinese i18n.
- **2026-04-07** [v1.0.0-beta.2](https://github.com/HKUDS/DeepTutor/releases/tag/v1.0.0-beta.2) — Hot settings reload, MinerU nested output, WebSocket fix, and Python 3.11+ minimum.
- **2026-04-04** [v1.0.0-beta.1](https://github.com/HKUDS/DeepTutor/releases/tag/v1.0.0-beta.1) — Agent-native architecture rewrite (~200k lines): Tools + Capabilities plugin model, CLI & SDK, TutorBot, Co-Writer, Guided Learning, and persistent memory.
- **2026-01-23** [v0.6.0](https://github.com/HKUDS/DeepTutor/releases/tag/v0.6.0) — Session persistence, incremental document upload, flexible RAG pipeline import, and full Chinese localization.
- **2026-01-18** [v0.5.2](https://github.com/HKUDS/DeepTutor/releases/tag/v0.5.2) — Docling support for RAG-Anything, logging system optimization, and bug fixes.
- **2026-01-15** [v0.5.0](https://github.com/HKUDS/DeepTutor/releases/tag/v0.5.0) — Unified service configuration, RAG pipeline selection per knowledge base, question generation overhaul, and sidebar customization.
- **2026-01-09** [v0.4.0](https://github.com/HKUDS/DeepTutor/releases/tag/v0.4.0) — Multi-provider LLM & embedding support, new home page, RAG module decoupling, and environment variable refactor.
- **2026-01-05** [v0.3.0](https://github.com/HKUDS/DeepTutor/releases/tag/v0.3.0) — Unified PromptManager architecture, GitHub Actions CI/CD, and pre-built Docker images on GHCR.
- **2026-01-02** [v0.2.0](https://github.com/HKUDS/DeepTutor/releases/tag/v0.2.0) — Docker deployment, Next.js 16 & React 19 upgrade, WebSocket security hardening, and critical vulnerability fixes.

</details>

### 📰 News

- **2026-12-29** 🎂 **One year of DeepTutor**, and we're just getting started.
- **2026-05-22** 🌐 Official docs site live at [**deeptutor.info**](https://deeptutor.info/) — guides, references, and capability tours in one place.
- **2026-04-10** 📄 Our paper is live on arXiv — read the [preprint](https://arxiv.org/abs/2604.26962) for the design and ideas behind DeepTutor.
- **2025-12-29** 🎓 DeepTutor is officially released!

## 🚀 Get Started with Multiple Choices

### 🛠️ Let DeepTutor be YOUR DeepTutor

DeepTutor ships a [`SKILL.md`](SKILL.md) that teaches a coding agent how to work with it. Give this prompt to Claude Code, Codex, OpenCode, or any agent with terminal access:

```text
Read the DeepTutor skill first (SKILL.md in a local DeepTutor checkout, or
https://raw.githubusercontent.com/HKUDS/DeepTutor/dev/SKILL.md), then help me
install, debug, use, or customize DeepTutor. For code changes, also read
docs-for-dev/README.md. Reuse my existing environment and data, never ask me to
paste API keys into chat, and verify the result before you finish.
```

<details>
<summary><b>Desktop — macOS, Windows, and Linux (Preview)</b></summary>

**Open DeepTutor** bundles Python, Node.js, and the full learning workspace. Download it from the [latest release](https://github.com/HKUDS/DeepTutor/releases/latest) and pick `macos-arm64` (Apple Silicon), `macos-x64` (Intel Mac), `windows-x64`, or `linux-x64`. Windows preview builds are unsigned and may show a SmartScreen warning.

[Desktop guide](https://deeptutor.info/docs/get-started/desktop/)

</details>

<details>
<summary><b>Docker — Fastest Full-App Trial</b></summary>

```bash
docker run --rm --name deeptutor \
  -p 127.0.0.1:3782:3782 \
  -v deeptutor-data:/app/data \
  ghcr.io/hkuds/deeptutor:latest
```

Open [http://127.0.0.1:3782](http://127.0.0.1:3782). For Codex sign-in inside a local container, use the [temporary OAuth bridge](docs-for-dev/CONTAINERIZATION.md#temporary-local-codex-oauth-bridge).

[Docker guide](https://deeptutor.info/docs/self-hosting/docker/)

</details>

<details>
<summary><b>PyPI — Full Web App and CLI</b></summary>

Requires **Python 3.11–3.14** and **Node.js 20.9+**.

```bash
mkdir -p my-deeptutor && cd my-deeptutor
python -m pip install -U "deeptutor[full]"
deeptutor init     # ports + LLM provider + optional embedding/search
deeptutor start    # starts backend + frontend
```

[PyPI guide and upgrading from 1.6.x](https://deeptutor.info/docs/self-hosting/pypi/)

</details>

<details>
<summary><b>Source — Current Dev and Contributors</b></summary>

Requires **Python 3.11–3.14** and **Node.js 22 LTS**.

```bash
git clone --branch dev https://github.com/HKUDS/DeepTutor.git
cd DeepTutor
python3 -m venv .venv && source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements/full.txt
python -m pip install -e . --no-deps
( cd web && npm ci )
deeptutor init
deeptutor start --dev
```

[Source guide](https://deeptutor.info/docs/self-hosting/source/)

</details>

<details>
<summary><b>CLI — Terminal and Agent Use</b></summary>

The core package needs no Node.js or Web frontend:

```bash
mkdir -p my-deeptutor && cd my-deeptutor
python -m pip install -U deeptutor
deeptutor init --cli
deeptutor chat
```

| Command | What it does |
| --- | --- |
| `deeptutor run <capability> "..."` | One-shot turn; add `--format json` for NDJSON that agents can read |
| `deeptutor provider login <provider>` | Provider auth (`openai-codex` OAuth login; `github-copilot` GitHub device login; `codebuddy` validates CodeBuddy SDK auth and starts login when needed) |
| `deeptutor module list` | Show installed, enabled, and ready feature modules |

[CLI-only guide](https://deeptutor.info/docs/self-hosting/cli-only/) · [Command reference](https://deeptutor.info/docs/developers/reference/cli/)

</details>

## 📖 Explore DeepTutor

Everything is covered in the [documentation](https://deeptutor.info/docs/).

| Docs | What you will find |
| --- | --- |
| [**Get started**](https://deeptutor.info/docs/get-started/) | Install, choose models and providers |
| [**Learning workspace**](https://deeptutor.info/docs/learning-workspace/) | Chat, Mastery Path, Books, Reading, Knowledge, Memory |
| [**Partners**](https://deeptutor.info/docs/channels/) | Persistent companions in your IM apps |
| [**Customize**](https://deeptutor.info/docs/customize/) | Personas, HTML pages, Skills, MCP, CLI Apps, Subagents, RAG |
| [**Multimodal studio**](https://deeptutor.info/docs/multimodal-studio/) | Visualizations, math animations, video lessons |
| [**Self-hosting**](https://deeptutor.info/docs/self-hosting/) | Configuration, multi-user, troubleshooting |
| [**Developers**](https://deeptutor.info/docs/developers/architecture/) | Architecture, CLI, Python SDK, HTTP API, contributing |

## 🧩 Ecosystem — EduHub & the Skills Community

DeepTutor skills use the open **Agent-Skills** format — a folder with a `SKILL.md` playbook (YAML frontmatter + Markdown) and optional reference files. Nothing about it is DeepTutor-specific, so any registry that speaks the format becomes a source for your library. DeepTutor ships with **[EduHub](https://deeptutor.info/eduhub/)** — our own education-focused skill registry — wired in as the default hub.

<details>
<summary><b>EduHub — DeepTutor's skill ecosystem</b></summary>

[**EduHub**](https://deeptutor.info/eduhub/) is the community hub DeepTutor launched for sharing teaching-oriented agent skills and interactive HTML lessons — Socratic tutors, flashcard builders, essay feedback, exam blueprints, concept explainers, and simulations. It is built into DeepTutor, so there's nothing to configure: chat can search and present EduHub resources directly as inline cards, and a bare slug or `eduhub:` prefix resolves to it.

**Find and install** — in the browser, open **Account Menu → Apps and extensions → Skills → Import from EduHub** to browse the catalog and download a skill straight into your library. From the terminal:

```bash
deeptutor skill search "socratic tutor"               # search EduHub (the default hub)
deeptutor skill install socratic-tutor                # fetch → verify → register
deeptutor skill install eduhub:socratic-tutor@1.0.1   # pin a hub and a version
deeptutor skill list                                  # local skills with their hub provenance
```

**Publish your own** — open a pull request that adds your skill folder; [Contribute](https://deeptutor.info/contribute/) walks you (or your coding agent) through it:

```text
eduhub/skills/<github-username>/<skill-name>/
├── SKILL.md        # the skill (Agent Skills format; name = folder name)
└── eduhub.json     # catalog card: owner, category, version, license
```

Every EduHub download unpacks into a standard Agent Skills folder, so agents that aren't DeepTutor (Claude Code, Codex, …) can use it as-is — and a skill written for them can be submitted unchanged.

</details>

<details>
<summary><b>The import safety gate</b></summary>

Whatever the source, every import passes the **same safety gate** before anything touches your workspace:

- the registry's **security verdict** is checked first — flagged packages are refused unless you pass `--allow-unverified`;
- archives are extracted defensively with path-traversal, entry-count, size, compression-ratio, suffix, and symlink checks; executable bits are stripped, while extensionless files remain allowed;
- frontmatter is normalized to the [Agent Skills](https://agentskills.io/specification) format and the always-on flag is **stripped**, so a downloaded skill can never force itself into every system prompt;
- provenance — hub, version, verdict, and install time — is written to `.hub-lock.json` for audits and updates.

In multi-user deployments, browser imports land in the authenticated caller's skill layer, while CLI and admin-console installs target the owner/admin workspace; admin skills stay hidden and read-only for ordinary users until granted.

</details>

<details>
<summary><b>Also compatible with ClawHub</b></summary>

Because DeepTutor speaks the open Agent-Skills format, **[ClawHub](https://clawhub.ai/)** works as a first-class source too — it's built in alongside EduHub. Pick it with the hub prefix:

```bash
deeptutor skill search "git release notes" --hub clawhub
deeptutor skill install clawhub:git-release-notes@1.0.1
deeptutor skill install clawhub:udiedrichsen/stock-analysis
```

When several publishers share the same slug, search shows each publisher and a
fully scoped install ref (`clawhub:<ownerHandle>/<slug>`).

Add more registries in `data/user/settings/skill_hubs.json`: a `type: "clawhub"` entry points at any compatible HTTP API (EduHub and ClawHub both speak it), `type: "command"` wraps whatever fetch CLI a registry ships, and `"default"` chooses the hub used for bare slugs. All of them feed the same import gate.

</details>

## 🌐 Community

### 🌱 Contribute to DeepTutor

Check the [roadmap](https://github.com/HKUDS/DeepTutor/issues/498), then hand one of these prompts to your AI coding agent to plan the work with you and prepare a pull request.

**Contribute code** — fix a bug, build a feature, or add an integration ([read the skill](.github/skills/code-contributor/SKILL.md))

```text
I want to contribute code to the DeepTutor open-source project. First read this contribution guide in full:
https://raw.githubusercontent.com/HKUDS/DeepTutor/dev/.github/skills/code-contributor/SKILL.md

Then, following the guide, discuss the change with me: what problem it solves, whether a related issue or PR exists, how big it should be, and how we will verify it. Start coding only after we agree, and check the PR against every rule in the guide before submitting it. Ask me before pushing a branch or opening a pull request.
```

**Contribute docs, Cookbook, EduHub & Projects** — improve the docs, write a Cookbook guide, share an EduHub skill, or recommend a [project](projects/README.md) ([read the skill](.github/skills/content-contributor/SKILL.md))

```text
I want to contribute content to DeepTutor. Please read this guide first:
https://raw.githubusercontent.com/HKUDS/DeepTutor/dev/.github/skills/content-contributor/SKILL.md

Use my idea or materials to decide where the contribution fits. If I haven’t described it yet, ask what I’d like to share. Check for duplicates and show me a draft. Once I confirm, write the files, run the checks and prepare a PR. Ask me before pushing a branch or opening a pull request.
```

### 📮 Contact

DeepTutor is an open-source project led by [Bingxi Zhao](https://github.com/pancacake) within the [HKUDS](https://github.com/HKUDS) Group, and it iterates in a **fully open-source form**, built together with the community. So far, we **DO NOT** have paid online products of any form. Feel free to reach out at **bingxizhao39@gmail.com** for discussions, ideas, or collaboration.

### 🔗 Maintainers

<p align="center">
<a href="https://github.com/pancacake"><img src="assets/figs/team/pancacake.png" alt="Bingxi Zhao, Project Lead" width="16.66%"></a><a href="https://github.com/ZQR1101"><img src="assets/figs/team/ZQR1101.png" alt="ZQR1101, Maintainer" width="16.66%"></a><a href="https://github.com/zszz3"><img src="assets/figs/team/zszz3.png" alt="zszz3, Maintainer" width="16.66%"></a><a href="https://github.com/AleFlyX"><img src="assets/figs/team/AleFlyX.png" alt="AleFlyX, Maintainer" width="16.66%"></a><a href="https://github.com/Qiuner"><img src="assets/figs/team/Qiuner.png" alt="Qiuner, Maintainer" width="16.66%"></a><a href="https://github.com/OrdoAbChao7"><img src="assets/figs/team/OrdoAbChao7.png" alt="OrdoAbChao7, Maintainer" width="16.66%"></a><br>
<a href="https://github.com/JinhangHE126"><img src="assets/figs/team/JinhangHE126.png" alt="JinhangHE126, Maintainer" width="16.66%"></a><a href="https://github.com/TyrionH-is-coding"><img src="assets/figs/team/TyrionH-is-coding.png" alt="Xingyu Hou, Community Ops" width="16.66%"></a><a href="https://github.com/panghufattiger996-maker"><img src="assets/figs/team/panghufattiger996-maker.png" alt="panghufattiger996-maker, Contributor" width="16.66%"></a><a href="https://github.com/LIziak112"><img src="assets/figs/team/LIziak112.png" alt="LIziak112, Contributor" width="16.66%"></a><a href="https://github.com/Frant1cc"><img src="assets/figs/team/Frant1cc.png" alt="Frant1cc, Contributor" width="16.66%"></a><a href="https://github.com/evan188199-tech"><img src="assets/figs/team/evan188199-tech.png" alt="evan188199-tech, Contributor" width="16.66%"></a><br>
<a href="https://github.com/Antonio-Faure"><img src="assets/figs/team/Antonio-Faure.png" alt="Antonio-Faure, Contributor" width="16.66%"></a><a href="https://github.com/rudycelekli"><img src="assets/figs/team/rudycelekli.png" alt="rudycelekli, Contributor" width="16.66%"></a><a href="https://github.com/stefanielizeth73-art"><img src="assets/figs/team/stefanielizeth73-art.png" alt="stefanielizeth73-art, Contributor" width="16.66%"></a><a href="https://github.com/lytanjie"><img src="assets/figs/team/lytanjie.png" alt="lytanjie, Contributor" width="16.66%"></a><a href="https://github.com/MohammadHijjawi97"><img src="assets/figs/team/MohammadHijjawi97.png" alt="MohammadHijjawi97, Contributor" width="16.66%"></a>
</p>

### 🙏 Appreciation

Heartfelt thanks to [**Chao Huang**](https://sites.google.com/view/chaoh), director of the Data Intelligence Lab @ HKU, and to our HKUDS labmates for their warm support — especially [**Jiahao Zhang**](https://github.com/zzhtx258), [**Zirui Guo**](https://github.com/LarFii), and [**Xubin Ren**](https://github.com/Re-bin). We're also deeply grateful to the **open-source community**: your stars, issues, pull requests, and discussions shape DeepTutor every single day.

DeepTutor also stands on the shoulders of outstanding open-source projects that gave us both tools and inspiration:

| Project | Role / Inspiration |
|:---|:---|
| [**nanobot**](https://github.com/HKUDS/nanobot) | Ultra-lightweight agent engine that powered the original TutorBot *(HKUDS)* |
| [**LightRAG**](https://github.com/HKUDS/LightRAG) | Simple & fast RAG *(HKUDS)* |
| [**OpenClaw**](https://github.com/openclaw/openclaw) | Open agent gateway and skill ecosystem behind ClawHub |
| [**Codex**](https://github.com/openai/codex) | Agent-native coding CLI that inspired our CLI workflow |
| [**Claude Code**](https://github.com/anthropics/claude-code) | Agentic coding CLI that inspired the DeepTutor agent loop |

## Policies of Sponsors & Partners
**Sponsors.** We want DeepTutor to keep evolving independently, freely, and efficiently, and our sponsors make that possible. We welcome sponsorship in any form and offer sponsors whatever visibility or support we can.

**Partners.** Through collaboration and discussion with the open-source community, we hope to keep finding valuable directions for iteration and to build a valuable ecosystem together.

**Content from sponsors or partners will always be clearly labeled.**

<p align="center">
<a href="https://github.com/HKUDS/DeepTutor/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=HKUDS/DeepTutor&max=999" alt="Contributors" />
</a>
</p>

<div align="center">

We hope DeepTutor becomes a gift for the community. 🎁

Licensed under the [Apache License 2.0](LICENSE).

<p>
  <img src="https://visitor-badge.laobi.icu/badge?page_id=HKUDS.DeepTutor&style=for-the-badge&color=00d4ff" alt="Views">
</p>

</div>
