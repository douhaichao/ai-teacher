"""Local supervisor for 知伴-AI私教. Run from the source checkout."""
import argparse
import getpass
import hashlib
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
INPUT_HOME = Path(os.getenv("TEACHER_HOME", Path.home() / ".ai-teacher"))
HOME = INPUT_HOME.resolve()
SERVICE = HOME / "service"
NODE = os.getenv("FAMILY_NODE", "node")
FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0)



# Application input only. Build tools do not import deployment values.
def load_deployment(public):
    allowed = {
        "TEACHER_ORIGIN", "TEACHER_PAYMENT_URL", "TEACHER_PAYMENT_HOST", "TEACHER_OPERATOR",
        "TEACHER_CONTACT", "TEACHER_PAYMENT_SECRET", "TEACHER_PROMOTION_FILE",
        "DT_SOLO_KEY", "DT_SOLO_USE_CLASSROOM", "DT_SOLO_VAULT_KEY",
        "DT_REASON_MYSQL_FILE", "DT_REASON_MYSQL_TUNNEL", "DT_REASON_MYSQL_TLS",
        "DT_CLOUD_ENV", "DT_CLOUD_CONFIG", "DT_MYSQL_PUBLIC", "DT_MYSQL_PRIVATE",
        "DT_MYSQL_PORT", "DT_MYSQL_CA", "DT_MYSQL_USER", "DT_MYSQL_PASSWORD",
        "DT_MYSQL_DATABASE", "DT_OSS_REGION", "DT_OSS_PRIVATE_BUCKET",
        "DT_OSS_ID", "DT_OSS_SECRET", "TEACHER_NATIVE_USERS", "TEACHER_REGISTER",
    }
    public_keys = {"TEACHER_ORIGIN", "TEACHER_PAYMENT_URL", "TEACHER_PAYMENT_HOST",
                   "TEACHER_OPERATOR", "TEACHER_CONTACT", "TEACHER_PAYMENT_SECRET",
                   "TEACHER_PROMOTION_FILE"}
    file = HOME / "deployment.json"
    if file.is_symlink() or (hasattr(file, "is_junction") and file.is_junction()):
        raise SystemExit("部署配置不接受链接。")
    if file.exists():
        try:
            if (file.stat().st_size >= 128 * 1024 or not file.is_file() or file.resolve().parent != HOME or file.stat().st_nlink != 1
                    or (os.name != "nt" and file.stat().st_mode & 0o077)):
                raise ValueError()
            def unique(pairs):
                if len(dict(pairs)) != len(pairs):
                    raise ValueError()
                return dict(pairs)
            values = json.loads(file.read_text(encoding="utf-8-sig"), object_pairs_hook=unique)
            if not isinstance(values, dict) or not values.keys() <= allowed:
                raise ValueError()
            for name, value in values.items():
                if not isinstance(value, str) or not value or "\0" in value or value.startswith("INVALID_"):
                    raise ValueError()
                os.environ.setdefault(name, value)
        except (ValueError, OSError, TypeError):
            raise SystemExit("部署配置无效，请核对权限、键名与占位。") from None
    # Explicit environment, then profile, then the protected credential reference.
    official = SERVICE / "secrets/classroom-ark"
    if "DT_SOLO_KEY" not in os.environ and "DT_SOLO_USE_CLASSROOM" not in os.environ:
        if official.is_file():
            os.environ["DT_SOLO_USE_CLASSROOM"] = "1"
    if os.environ.get("DT_SOLO_USE_CLASSROOM", "0") not in {"0", "1"}:
        raise SystemExit("DT_SOLO_USE_CLASSROOM 必须为 0 或 1。")
    if not os.environ.get("DT_SOLO_KEY") and os.environ.get("DT_SOLO_USE_CLASSROOM") == "1":
        if not official.is_file() or not official.stat().st_size:
            raise SystemExit("缺少 DT_SOLO_USE_CLASSROOM 对应凭证。")
    if not public:
        for name in public_keys:
            os.environ.pop(name, None)
    elif not all(os.environ.get(k) for k in public_keys - {"TEACHER_PAYMENT_SECRET", "TEACHER_PROMOTION_FILE"}):
        raise SystemExit("公网部署需要明确的站点、支付地址、支付主机、运营主体和联系邮箱。")


def port_in_use(port):
    with socket.socket() as sock:
        sock.settimeout(0.5)
        return sock.connect_ex(("127.0.0.1", port)) == 0


def import_offline(source, old_port):
    source = (source.resolve() / "storage" / "service").resolve()
    if port_in_use(old_port):
        raise SystemExit("旧网关仍在运行，请先停服，不能热复制 PGlite。")
    if SERVICE.exists() and any(SERVICE.iterdir()):
        raise SystemExit("目标 service 已存在，请选择空的 TEACHER_HOME，不会覆盖已有数据。")
    if (source / "pg/postmaster.pid").exists():
        raise SystemExit("旧库存在运行标记，无法确认已正常停服，未复制。")
    if not (source / "pg/PG_VERSION").is_file():
        raise SystemExit("没有找到旧版 storage/service/pg。")
    staging = HOME / ("import-" + secrets.token_hex(6))
    staging.mkdir(mode=0o700)
    def inventory():
        paths = list((source / "pg").rglob("*"))
        journal = source / "privacy-journal"
        if journal.is_symlink() or journal.is_dir():
            paths += [journal, *journal.rglob("*")]
        return paths

    files = inventory()
    files += [source / name for name in ("bos.json", "secrets/personal-model.key")]
    snapshots = {}
    for f in files:
        if f.is_symlink() or not f.resolve().is_relative_to(source):
            raise SystemExit("拒绝导入外部链接。")
        out = staging / f.relative_to(source)
        if f.is_dir():
            # PostgreSQL requires the empty transaction and replication directories too.
            out.mkdir(mode=0o700, parents=True, exist_ok=True)
            continue
        if not f.is_file():
            continue
        out.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        snapshots[f] = (f.stat().st_size, f.stat().st_mtime_ns)
        shutil.copyfile(f, out)
        out.chmod(0o600)
        with f.open("rb") as original, out.open("rb") as duplicate:
            same = hashlib.file_digest(original, "sha256").digest() == hashlib.file_digest(duplicate, "sha256").digest()
        if not same:
            raise SystemExit("副本不完整，请保留原库并重试。")
    if set(inventory()) != set(files[:-2]):
        raise SystemExit(f"旧库文件列表改变，未启用副本。请检查 {staging}")
    if port_in_use(old_port) or any((p.stat().st_size, p.stat().st_mtime_ns) != state
                                     for p, state in snapshots.items()):
        raise SystemExit(f"旧库发生变化，未启用副本。请检查 {staging}")
    # Reference legacy private settings in place. Never copy server passwords or model catalogs.
    (staging / "legacy.json").write_text(json.dumps({"service": str(source)}), encoding="utf8")
    if SERVICE.exists():
        SERVICE.rmdir()  # Empty setup directory only. Refuse if another process populated it.
    staging.rename(SERVICE)
    print("已导入账号、订单、权益和运营配置到", SERVICE)


def setup_bos():
    file = SERVICE / "bos.json"
    if file.exists():
        raise SystemExit("已有 BOS 授权文件，未覆盖。")
    password = getpass.getpass("设置 BOS 管理员 admin 的密码（至少 8 位） ")
    if len(password) < 8 or password != getpass.getpass("再次输入密码 "):
        raise SystemExit("密码不一致或过短。")
    subprocess.run([NODE, str(HERE / "bos/server/setup.mjs"), str(file), "admin", "export"],
                   input=password.encode(), check=True, creationflags=FLAGS)


def wait_ready(proc, port, path, status, host=None):
    for _ in range(360):
        if proc.poll() is not None:
            break
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=1)
        try:
            conn.request("GET", path, headers={"Host": host} if host else {})
            if conn.getresponse().status == status:
                return
        except (OSError, http.client.HTTPException):
            pass
        finally:
            conn.close()
        time.sleep(0.25)
    raise RuntimeError(f"端口 {port} 未就绪，请检查上方服务日志。")


def check_configuration(args):
    load_deployment(args.public)
    if args.public:
        # Reject an unsafe destination before launching any service.
        gate = subprocess.run([NODE, str(HERE / "backend/saas/live/deployment.mjs")],
                              cwd=HERE, env={**os.environ, "TEACHER_PUBLIC": "1"},
                              stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL, creationflags=FLAGS)
        if gate.returncode:
            raise SystemExit("公网配置校验失败，请核对站点、收款主机和主体信息。")
        if not (SERVICE / "bos.json").exists():
            raise SystemExit("公网模式请先创建 BOS 管理员。")
        if not os.environ.get("DT_SOLO_KEY") and os.environ.get("DT_SOLO_USE_CLASSROOM") != "1":
            raise SystemExit("公网模式缺少官方豆包凭证 DT_SOLO_KEY。")
        if not os.environ.get("TEACHER_PAYMENT_SECRET") and not (SERVICE / "secrets/bridge").exists():
            raise SystemExit("公网模式缺少支付桥接密钥。")


def run(args):
    from urllib.parse import urlsplit

    check_configuration(args)
    api, front, model = args.api_port, args.web_port, args.model_port
    ports = {api, front, model, args.port}
    if len(ports) != 4 or any(not 0 < p < 65536 or port_in_use(p) for p in ports):
        raise SystemExit("端口无效或被占用，未启动新服务。")
    web = ROOT / "web/.next/standalone/server.js"
    if not web.is_file() or not (HERE / "backend/saas/node_modules/@electric-sql/pglite").is_dir():
        raise SystemExit("请先按 teacher/README.md 安装依赖并构建 web。")
    if not (SERVICE / "bos.json").exists():
        print("尚未设置 BOS，请在停服后运行 python teacher/start.py --setup-bos。", flush=True)
    # Only the gateway inherits the deployment's payment, database and model settings.
    base = {k: v for k, v in os.environ.items() if k.upper() in {
        "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "PATH", "TEMP", "TMP", "HOME",
        "USERPROFILE", "LOCALAPPDATA", "APPDATA", "LANG", "LC_ALL", "VIRTUAL_ENV",
        "PROGRAMFILES", "PROGRAMDATA", "HOMEDRIVE", "HOMEPATH", "SSL_CERT_FILE"}}
    base.update(PYTHONUTF8="1", NO_PROXY="127.0.0.1,localhost,::1", NEXT_TELEMETRY_DISABLED="1")
    bridge = secrets.token_hex(32)
    origin = os.environ["TEACHER_ORIGIN"] if args.public else f"http://127.0.0.1:{args.port}"
    home = HOME / "workspaces"
    home.mkdir(mode=0o700, exist_ok=True)
    shared = dict(BACKEND_PORT=str(api), FRONTEND_PORT=str(front), TEACHER_MODEL_PORT=str(model),
                  TEACHER_BRIDGE=bridge)
    core_env = dict(base, **shared, AUTH_ENABLED="true", NEXT_PUBLIC_AUTH_ENABLED="true",
                    DEEPTUTOR_HOME=str(home), CORS_ORIGINS=origin)
    # The gateway authenticates page requests. No API credential is passed to Next.
    web_env = dict(base, HOSTNAME="127.0.0.1", PORT=str(front), NODE_ENV="production",
                   DEEPTUTOR_AUTH_ENABLED="false", DEEPTUTOR_API_BASE_URL=f"http://127.0.0.1:{api}")
    gateway_env = {**os.environ, **shared, "TEACHER_SERVICE": str(SERVICE),
                   "TEACHER_PUBLIC": "1" if args.public else "0", "TEACHER_PORT": str(args.port)}
    pointer = SERVICE / "legacy.json"
    legacy = Path(json.loads(pointer.read_text(encoding="utf8"))["service"]) if pointer.is_file() else SERVICE
    if pointer.is_file() or gateway_env.get("TEACHER_NATIVE_USERS"):
        gateway_env["FAMILY_PYTHON"] = sys.executable
        gateway_env.setdefault("TEACHER_NATIVE_USERS", str(legacy.parent / "accounts/data/system/auth/users.json"))
    if not args.public:
        from ops_mysql import configure
        configure(HOME, gateway_env, service=legacy)
    children = []

    def launch(command, env, cwd):
        proc = subprocess.Popen(command, cwd=cwd, env=env, stdin=subprocess.PIPE, creationflags=FLAGS)
        children.append(proc)
        return proc

    try:
        core = launch([sys.executable, "-B", "-I", HERE / "core.py"], core_env, home)
        wait_ready(core, api, "/api/auth/status", 403)
        ui = launch([NODE, web], web_env, web.parent)
        wait_ready(ui, front, "/login", 200)
        gateway = launch([NODE, HERE / "gateway.mjs"], gateway_env, HERE)
        wait_ready(gateway, args.port, "/healthz", 200, urlsplit(origin).netloc)
        print(f"学习桌 {origin}/   工作台 {origin}/chat   模型与订阅 {origin}/account   运营 {origin}/bos", flush=True)
        if args.desktop:
            # Only a supervisor spawned by the Tauri client receives this pipe.
            # Closing the client also closes the pipe, even after an unexpected exit.
            import threading
            stopped = threading.Event()

            def watch_client():
                try:
                    sys.stdin.buffer.read(1)
                finally:
                    stopped.set()

            threading.Thread(target=watch_client, daemon=True).start()
            while all(p.poll() is None for p in children):
                if stopped.wait(0.5):
                    return
        else:
            while all(p.poll() is None for p in children):
                time.sleep(0.5)
        raise SystemExit("子进程已停止。")
    except KeyboardInterrupt:
        pass
    finally:
        for p in reversed(children):
            if p.poll() is None:
                p.stdin.close()
                if p is children[-1] and len(children) == 3:
                    try:
                        p.wait(12)
                        continue
                    except subprocess.TimeoutExpired:
                        pass
                p.terminate()
                p.wait(10)


def lock_service(handle):
    # PGlite requires exclusive access even if a second launcher uses other ports.
    try:
        if os.name == "nt":
            import msvcrt
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError as exc:
        raise SystemExit("数据目录正在使用，请先停止已有实例。") from exc


def main():
    if HOME.is_relative_to(ROOT):
        raise SystemExit("请将 TEACHER_HOME 设到仓库之外。")
    if INPUT_HOME.is_symlink() or getattr(INPUT_HOME, "is_junction", lambda: False)():
        raise SystemExit("不接受链接目录。")
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_mutually_exclusive_group()
    actions.add_argument("--import-from", type=Path, help="旧项目根目录，仅在旧网关停服后导入")
    actions.add_argument("--setup-bos", action="store_true")
    actions.add_argument("--public", action="store_true")
    actions.add_argument("--desktop", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--old-port", type=int, default=3782)
    parser.add_argument("--port", type=int, default=3783)
    parser.add_argument("--api-port", type=int, default=18814)
    parser.add_argument("--web-port", type=int, default=18815)
    parser.add_argument("--model-port", type=int, default=18816)
    parser.add_argument("--check-config", action="store_true", help="离线检查配置，不启动服务")
    args = parser.parse_args()
    if args.check_config:
        if args.setup_bos or args.import_from:
            parser.error("不能同时导入或初始化")
        check_configuration(args)
        kind = "explicit" if os.environ.get("DT_SOLO_KEY") else (
            "file" if os.environ.get("DT_SOLO_USE_CLASSROOM") == "1" else "none")
        print("configuration valid", kind)
        return
    HOME.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (HOME / "service.lock").open("a+b") as handle:
        lock_service(handle)
        if args.import_from:
            return import_offline(args.import_from, args.old_port)
        SERVICE.mkdir(mode=0o700, exist_ok=True)
        if args.setup_bos:
            return setup_bos()
        sys.path.insert(0, str(HERE / "backend"))
        run(args)


if __name__ == "__main__":
    main()
