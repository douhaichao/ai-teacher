"""C0. Read metadata only. Never instantiate an application on a source database."""
import argparse
import collections
import hashlib
import json
import re
import logging
import os
from pathlib import Path
import sqlite3
import stat
import sys
import time

ROOT = Path(__file__).resolve().parents[3]
LOCAL = (
    ("portal", "storage/service/pg", "gateway", "database"),
    ("authoring", "storage/service/bos.json.editorial", "editorial", "database"),
    ("native", "storage/accounts/data", "native", "mixed"),
    ("legacy", "storage/accounts/family", "gateway", "mixed"),
    ("library", "storage/service/library", "publisher", "versions"),
    ("practice", "storage/service/practice-pilot", "publisher", "versions"),
    ("previous", "storage/service/previous-unified-20261225-2155", "none", "archive"),
    ("copies", "storage/service/backups", "none", "archive"),
    ("quota", "storage/service/ops-mysql", "quota", "restricted"),
    ("private", "BeijingStudyPrivate", "publisher", "mixed"),
    ("audio", "FamilyModels/lesson-audio-v1", "speech", "cache"),
)
LIVE = (("state", "state", "public-gateway", "database"),
        ("practice", "practice", "publisher", "versions"),
        ("copies", "backups", "none", "archive"),
        ("ops", "secrets", "ops", "restricted"))
FORMATS = {".pdf",".txt",".md",".json",".jsonl",".sqlite",".db",".sqlite3",".wav",".npy",
           ".png",".jpeg",".jpg",".webp",".docx",".pptx",".xlsx",".csv",".yaml",".yml",
           ".zip",".tar",".gz",".xml",".html",".mp3",".mp4",".webm",".epub",".bin"}
RESTRICTED = {"user-secrets", "user-mcp", "secrets", "auth", "keys", "credentials", ".env"}
def link(s):
    return stat.S_ISLNK(s.st_mode) or bool(getattr(s, "st_file_attributes", 0) & 1024)

def measure(root, item):
    code, relative, writer, kind = item
    base = root / relative
    log = dict(code=code, writer=writer, treatment=kind, files=0, bytes=0, restricted=0,
               anomalies=0, skippedLinks=0, schemaTables=0, sqliteUnread=0, pgRoots=0,
               sqliteWithLog=0, formats=collections.Counter())
    digest = hashlib.sha256()
    try:
        for part in [base, *base.parents]:
            if part == root: break
            if link(part.lstat()): return dict(log, state="blocked-link")
        if not base.is_dir(): return dict(log, state="blocked-type")
    except FileNotFoundError: return dict(log, state="missing")
    except OSError: return dict(log, state="unreadable")
    def problem(_): log["anomalies"] += 1
    for parent, dirs, names in os.walk(base, onerror=problem, followlinks=False):
        p = Path(parent)
        dirs.sort()
        for sub in dirs.copy():
            try:
                if link((p/sub).lstat()):
                    dirs.remove(sub)
                    log["skippedLinks"] += 1
            except OSError:
                dirs.remove(sub)
                log["anomalies"] += 1
        if "PG_VERSION" in names and "global" in dirs:
            log["pgRoots"] += 1
            label = p.name if p.name in {"pg","editorial"} else "unclassified"
            if p.name.endswith(".editorial"): label = "editorial"
            log.setdefault("clusters",collections.Counter())[label] += 1
        for name in sorted(names):
            f = p / name
            try:
                s = f.lstat()
                if link(s) or not stat.S_ISREG(s.st_mode):
                    log["skippedLinks"] += 1
                    continue
                ext = f.suffix.lower()
                restricted = kind == "restricted" or bool(RESTRICTED.intersection(f.relative_to(root).parts)) or ext in {".key",".pem",".pfx",".env"}
                log["files"] += 1
                log["bytes"] += s.st_size
                log["restricted"] += int(restricted)
                typ = "restricted" if restricted else ext if ext in FORMATS else "other"
                log["formats"][typ] += 1
                digest.update(json.dumps([f.relative_to(base).as_posix(),s.st_size,s.st_mtime_ns]).encode())
                if not restricted and ext in {".sqlite",".db",".sqlite3"} and kind == "mixed":
                    if Path(str(f)+"-wal").exists(): log["sqliteWithLog"] += 1
                    try:
                        db = sqlite3.connect(f.as_uri()+"?mode=ro&immutable=1", uri=True)
                        try: log["schemaTables"] += db.execute("SELECT count(*) FROM sqlite_master WHERE type='table'").fetchone()[0]
                        finally: db.close()
                    except sqlite3.Error: log["sqliteUnread"] += 1
            except OSError: log["anomalies"] += 1
    return dict(log, state="metadata-only", metadataFingerprint=digest.hexdigest())

def classify(f,live):
    # Never return filenames from the source, even when ownership is unclear.
    if link(f.lstat()):
        if live and f.name=="current" and f.resolve().is_relative_to(f.parent/"releases"):return "runtime-pointer"
        return "link"
    if live:
        if f.name=="backup" or f.name=="previous": return "archive"
        if f.name in {"release","releases","app","current","node_modules","bin","dist","vendor","node","lib"}: return "runtime"
        if f.name=="logs": return "restricted-log"
        if f.name in {"nginx","conf","config","cert","certs","ssl","scripts","acme","deploy","run","etc","tools","ops","acme.sh"}: return "restricted-ops"
        if f.name in {"tmp","cache","staging","uploads","incoming","packages","download","downloads","build"}: return "review-staging"
        if f.suffix in {".tgz",".gz",".xz",".tar",".zip",".deb"}: return "review-package"
    else:
        if f.name=="logs" or f.name=="pilot.log": return "restricted-log"
        if f.name=="bos.json": return "restricted-ops"
        if f.name.endswith("-retired.pid"): return "retired"
        if f.name in {"kokoro-env","kokoro-multi-lang-v1_1","qwen3-env","bge-small-zh-v1.5",
                      "Qwen3-TTS-12Hz-0.6B-CustomVoice","kokoro-multi-lang-v1_1.tar.bz2"}: return "runtime"
        if f.name=="Qwen3-samples": return "audio-samples"
    return "unknown"

def build_digest(root,live):
    if live:
        paths = ["current/Family/saas/live/server.mjs", "current/Family/saas/app.mjs",
                 "current/Family/saas/schema.sql", "current/Family/saas/study/schema.sql"]
    elif (root / "sql.mjs").is_file():
        scripts = root.parent / "docs/script/postgresql"
        paths = ["gateway.mjs", "backend/saas/app.mjs", "sql.mjs",
                 *sorted(scripts.glob("*.sql")), *sorted((scripts / "study").glob("*.sql"))]
    else:
        paths = ["backend/gateway.mjs", "backend/saas/app.mjs",
                 "backend/saas/schema.sql", "backend/saas/study/schema.sql"]
    sha=hashlib.sha256()
    count=0
    for path in paths:
        f=root/path
        try:
            if live:
                resolved=(root/"current").resolve(strict=True)
                if not (resolved.is_relative_to(root/"releases") or resolved==root/"current"):continue
                f=resolved/f.relative_to(root/"current")
            if not f.is_file() or f.stat().st_size>4000000: continue
            if any(link(p.lstat()) for p in [f,*f.parents] if p!=root): continue
            sha.update(f.read_bytes())
            count+=1
        except OSError: pass
    return dict(checked=count,aggregate=sha.hexdigest() if count else "unverified")

def survey(root, live=False):
    start=time.time_ns()
    entries = LIVE if live else LOCAL
    result = [measure(root,x) for x in entries]
    # Unrecognized top-level artifacts remain counted and require manual classification.
    if live:
        for label, sub, owner, kind in (("previous-live","previous","none","archive"),
                                       ("archive-live","backup","none","archive")):
            if (root/sub).is_dir():
                result.append(measure(root,(label,sub,owner,kind)))
    unknown = {}
    extras = {}
    for rel in (["."] if live else ["storage/accounts","storage/service","FamilyModels"]):
        folder = root / rel
        declared = {Path(x[1]).name for x in entries if (root/x[1]).parent==folder}
        try:
            if link(folder.lstat()): raise OSError()
            extras[rel] = counts = collections.Counter(classify(f,live) for f in folder.iterdir() if f.name not in declared)
            unknown[rel] = counts["unknown"]+counts["link"]+counts["review-package"]+counts["review-staging"]
        except OSError: unknown[rel] = None
    return dict(environment="live" if live else "local", sources=result, unclassifiedTopLevel=unknown,
                extras=extras,app=build_digest(root,live),startedNs=str(start),finishedNs=str(time.time_ns()),
                snapshotWatermark=None,fullScanRequired=True, readyToSwitch=False)

def pinned_survey():
    import paramiko
    ops = ROOT/"storage/service"/"ops-mysql"
    conf = json.loads((ops/"ssh.json").read_text("utf8"))
    raw = Path(conf["settings"]).read_bytes()
    try: text = raw.decode("utf-8-sig")
    except UnicodeDecodeError: text = raw.decode("gb18030")
    user, password, host = [x.strip() for x in text.splitlines()[1:4]]
    # Keep an independent destination pin outside of the source tree.
    expected = os.environ.get("TEACHER_SURVEY_HOST")
    if not expected or host != conf["host"] or host != expected: raise ValueError()
    client = paramiko.SSHClient()
    client.load_host_keys(str(ops/"verified-80"))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    try:
        client.connect(host,22,user,password,look_for_keys=False,allow_agent=False,
                       timeout=5,banner_timeout=6,auth_timeout=5)
        code = Path(__file__).read_text("utf8").split("def pinned_survey(")[0]
        code = code.replace("ROOT = Path(__file__).resolve().parents[3]", "ROOT = Path('/data/deeptutor')")
        code += """
d=survey(ROOT,True)
print(json.dumps(d))
"""
        stdin,out,_ = client.exec_command("python3 -I -B -",timeout=25)
        stdin.write(code.encode("utf8"))
        stdin.flush()
        stdin.channel.shutdown_write()
        data = json.loads(out.read(65536))
        if data.get("environment")!="live" or data.get("readyToSwitch") is not False: raise ValueError()
        _,status,_ = client.exec_command("systemctl is-active deeptutor.service",timeout=5)
        data["serviceActive"] = status.read(100).strip()==b"active"
        return data
    finally: client.close()

def status():
    import urllib.request
    no_proxy = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with no_proxy.open("http://127.0.0.1:3782/family/health", timeout=3) as response:
            v=json.loads(response.read(16384))
        result = {"active":v.get("service")=="family-local"}
        result["modules"]={k:v["continuity"].get(k) for k in ("lessons","observation","reasoning","quota") if
                           re.fullmatch(r"[a-z0-9-]{2,32}",str(v.get("continuity",{}).get(k,"")))}
        result["library"]={k:v["library"][k] for k in ("packs","books","papers","questions") if
                           type(v.get("library",{}).get(k)) is int}
        return result
    except Exception: return {"active":"unknown"}

if __name__=="__main__":
    logging.disable(logging.CRITICAL)
    parser=argparse.ArgumentParser()
    parser.add_argument("--live-readonly",action="store_true")
    args=parser.parse_args()
    if args.live_readonly:
        try: report=pinned_survey()
        except Exception:
            print(json.dumps({"environment":"live","state":"unverified","readyToSwitch":False}))
            sys.exit(2)
    else:
        report=survey(ROOT)
        report["runtime"]=status()
    print(json.dumps(report,ensure_ascii=True))
