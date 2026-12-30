"""Offline evidence bundle. Use only a quiescent, access-controlled export, never a running DB."""
from pathlib import Path, PurePosixPath
import argparse
import hashlib
import json
import os
import re
import shutil
import stat
import sys

def require(test, code):
    if not test: raise ValueError(code)

def digest(p):
    with p.open("rb") as f: return hashlib.file_digest(f, "sha256").hexdigest()

def normal(p):
    for parent in [*reversed(p.parents),p]:
        if not os.path.lexists(parent): continue
        s=parent.lstat()
        require(not stat.S_ISLNK(s.st_mode) and not getattr(s,"st_file_attributes",0)&1024,"link")
    return p.resolve()

def entries(base):
    rows=[]
    def fail(e): raise ValueError("scan") from e
    for parent,ds,files in os.walk(base,followlinks=False,onerror=fail):
        for name in sorted(ds+files):
            p=Path(parent)/name
            r=p.relative_to(base).as_posix()
            normal(p)
            s=p.stat()
            require(stat.S_ISREG(s.st_mode) or stat.S_ISDIR(s.st_mode),"type")
            if p.is_dir(): rows.append([r,"directory",0,None]); continue
            require(s.st_nlink==1,"hardlink")
            require(not (name.lower() in {"postmaster.pid","mysql.pid","mysqld.pid"} or
                         name.endswith(("-wal","-shm","-journal"))),"unclosed")
            rows.append([r,"file",s.st_size,digest(p)])
    return sorted(rows)

def manifest(root,environment,version):
    require(environment in ("local","live","synthetic") and
            re.fullmatch(r"[a-zA-Z0-9._-]{1,80}",version),"scope")
    rows=entries(root)
    require(any(row[1]=="file" for row in rows),"empty")
    return {"format":1,"environment":environment,"version":version,"entries":rows}

def distinct(src,dst):
    # Even an accidental --detached-and-closed must not target a live tree.
    root=Path(__file__).resolve().parents[3]
    for reserved in [root/"storage",root/"config",root/"BeijingStudyPrivate",
                     root/"FamilyModels",root/"docs",root/"storage/native",Path("/data/deeptutor").resolve()]:
        for folder in [src,dst]:
            require(not folder.is_relative_to(reserved) and not reserved.is_relative_to(folder),"live-path")
    require(src.is_dir() and src!=dst and src not in dst.parents and dst not in src.parents,"overlap")
    require(not os.path.lexists(dst) and dst.parent.is_dir(),"destination")

def copy_tree(src,dst,rows):
    dst.mkdir(mode=0o700)
    for r,kind,size,sha in rows:
        a=src/r
        b=dst/r
        require(not PurePosixPath(r).is_absolute() and ".." not in PurePosixPath(r).parts and
                normal(a).is_relative_to(src) and normal(b).is_relative_to(dst),"escape")
        if kind=="directory": b.mkdir(mode=0o700);continue
        with a.open("rb") as original,b.open("xb") as target:
            shutil.copyfileobj(original,target)
            target.flush()
            os.fsync(target.fileno())
        require(b.stat().st_size==size and digest(b)==sha,"copy")
    require(entries(dst)==rows,"tree")

def verify(bundle,receipt,env):
    bundle=normal(bundle)
    meta=bundle/"manifest.json"
    require(normal(meta).is_file() and digest(meta)==receipt,"receipt")
    data=json.loads(meta.read_bytes())
    root=normal(bundle/"objects")
    require(root.is_dir() and data==manifest(root,env,data["version"]),"mismatch")
    return data

def backup(source,bundle,env,version,*,quiescent):
    require(quiescent is True,"writers")
    source,bundle=normal(source),normal(bundle)
    distinct(source,bundle)
    data=manifest(source,env,version)
    bundle.mkdir(mode=0o700)
    copy_tree(source,bundle/"objects",data["entries"])
    require(entries(source)==data["entries"],"changed")
    meta=bundle/"manifest.json"
    with meta.open("xb") as f:
        f.write(json.dumps(data,ensure_ascii=True,sort_keys=True).encode())
        f.flush()
        os.fsync(f.fileno())
    token=digest(meta)
    verify(bundle,token,env)
    return token

def restore(bundle,destination,receipt,env):
    bundle,destination=normal(bundle),normal(destination)
    distinct(bundle,destination)
    data=verify(bundle,receipt,env)
    candidate=destination.with_name(destination.name+".restoring")
    distinct(bundle,candidate)
    copy_tree(bundle/"objects",candidate,data["entries"])
    require(not os.path.lexists(destination),"conflict")
    candidate.rename(destination)
    return len(data["entries"])

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("action",choices=("plan","backup","verify","restore"))
    p.add_argument("source",type=Path)
    p.add_argument("--env",choices=("local","live","synthetic"),required=True)
    p.add_argument("--version")
    p.add_argument("--target",type=Path)
    p.add_argument("--receipt")
    p.add_argument("--detached-and-closed",action="store_true")
    a=p.parse_args()
    try:
        if a.action=="plan":
            m=manifest(normal(a.source),a.env,a.version)
            print(json.dumps({"entries":len(m["entries"]),"bytes":sum(r[2] for r in m["entries"])}))
        if a.action=="backup": print(backup(a.source,a.target,a.env,a.version,quiescent=a.detached_and_closed))
        if a.action=="verify": print(len(verify(a.source,a.receipt,a.env)["entries"]))
        if a.action=="restore": print(restore(a.source,a.target,a.receipt,a.env))
    except Exception:
        print("Bundle refused. Check source freeze, integrity, receipt and empty destination.",file=sys.stderr)
        sys.exit(2)
