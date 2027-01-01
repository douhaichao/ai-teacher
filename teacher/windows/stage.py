"""Stage only the managed app, its schema files, and clean, portable runtimes."""
import argparse
import os
from pathlib import Path
import re
import shutil
import json

source = Path(__file__).resolve().parents[2]
skip = {"private-runtime", ".ai-teacher", ".git", ".idea", ".vscode", "__pycache__", ".pytest_cache", "tests", "test",
        ".bin", "coverage", "logs", "privacy-journal", "ops-mysql", "workspaces"}
private = {"deployment.json", "runtime.bin", "resource.bak", "reference.bak", "bridge", "classroom-ark", "personal-model.key", "bos.json", "users.json",
           "client.json", "import-bindings.json", "legacy.json", "auth_secret",
           "model_catalog.json", "credentials.json", "ssh.json", "verified-80"}
omit = {".bak", ".p12", ".kdbx", ".pyc", ".pyo", ".pdb", ".clixml", ".key", ".pfx", ".dpapi", ".log", ".sqlite", ".sqlite3", ".dump"}


def portable_web(out):
    # Keep the same module identifiers in both Next.js sides of a server reference.
    web = out / "web/.next/standalone"
    build_root = str(source / "web")
    def rewrite(p):
        text = p.read_text(encoding="utf-8")
        clean = text.replace(json.dumps(build_root, ensure_ascii=False)[1:-1], "C:/Zhiban/web")
        clean = clean.replace((source / "web").as_posix(), "C:/Zhiban/web")
        if p.name in {"server.js", "required-server-files.json"}:
            clean = re.sub(r'"allowedDevOrigins":\s*\[[^\]]*\]', '"allowedDevOrigins":[]', clean)
        if text != clean:
            p.write_text(clean, encoding="utf-8", newline="")
    rewrite(web / "server.js")
    for p in (web / ".next").rglob("*"):
        if p.is_file() and p.suffix in (".js", ".json"):
            rewrite(p)


def stage(out, runtime):
    if out.is_relative_to(source) or out.is_relative_to(runtime):
        raise ValueError("Choose an empty destination outside source and runtime")
    out.mkdir(parents=True, exist_ok=False)

    def copy(path, rel):
        if path.is_symlink() or not path.is_file() or not (path.resolve().is_relative_to(source)
                                                          or path.resolve().is_relative_to(runtime)):
            raise ValueError("Unexpected staged path " + str(rel))
        dest = out / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, dest)

    def tree(rel, base=source, excluded=()):
        if not (base / rel).is_dir():
            raise FileNotFoundError(rel)
        for folder, subdirs, files in os.walk(base / rel):
            subdirs[:] = [name for name in subdirs if name not in skip and
                          (Path(folder) / name).relative_to(base).as_posix() not in excluded]
            for name in files:
                p = Path(folder) / name
                if name in private or name.startswith(".env") or p.suffix.lower() in omit:
                    continue
                if name in ("direct_url.json", "RECORD", "INSTALLER", ".DS_Store", "Thumbs.db"):
                    continue
                copy(p, p.relative_to(base))

    # The bundled module registry recognises a source distribution by these two files.
    for rel in ("LICENSE", "THIRD_PARTY_NOTICES.md", "pyproject.toml", "scripts/build_modules.py",
                "teacher/backend/ops_mysql.py",
                "teacher/backend/saas/migration/batch.mjs", "teacher/backend/saas/migration/cloud-check.mjs",
                "teacher/backend/saas/migration/schema.mjs", "teacher/backend/textbooks.mjs",
                "teacher/core.py", "teacher/gateway.mjs", "teacher/models.mjs", "teacher/sql.mjs",
                "teacher/start.py", "teacher/verify_native.py", "teacher/backend/pet/public/welcome.png"):
        copy(source / rel, rel)
    for rel in ("deeptutor", "teacher/backend/saas", "teacher/backend/practice", "teacher/backend/ui",
                "teacher/bos", "teacher/frontend/web", "teacher/account"):
        tree(rel, excluded={"teacher/backend/saas/migration"})
    for p in (source / "docs/script").rglob("*.sql"):
        if re.fullmatch(r"\d\d-[a-z0-9-]+\.sql", p.name):
            copy(p, p.relative_to(source))
    stand = "web/.next/standalone"
    tree(stand, excluded={stand + "/.next/cache", stand + "/.next/server/route-cache"})
    portable_web(out)
    if not (out / stand / "server.js").is_file() or not (out / stand / ".next/static").is_dir():
        raise FileNotFoundError("Build the standalone web app and include its static files first")
    if not (out / "teacher/backend/saas/node_modules/@electric-sql/pglite").is_dir():
        raise FileNotFoundError("Install the teacher backend dependencies first")
    for rel in ("node/node.exe", "node/LICENSE", "python/LICENSE.txt", "python/python.exe"):
        copy(runtime / rel, rel)
    for p in (runtime / "python").glob("*.dll"):
        copy(p, "python/" + p.name)
    for rel in ("python/Lib", "python/DLLs", "python/tcl"):
        tree(rel, runtime)
    for rel in ("使用说明.txt", "初始化管理后台.cmd"):
        p = source / "teacher/windows" / rel
        (out / rel).write_bytes(p.read_text(encoding="utf-8").replace("\n", "\r\n").encode(
            "utf-8-sig" if rel.endswith(".txt") else "ascii"))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("output", type=Path)
    p.add_argument("runtime", type=Path)
    args = p.parse_args()
    stage(args.output.resolve(), args.runtime.resolve())
