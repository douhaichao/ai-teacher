"""Build a portable ZIP. Never archive runtime state, cache or setup credentials."""
import hashlib
import os
from pathlib import Path
import sys
import zipfile
from stage import omit, private


def build(base, destination):
    size = 0
    if destination.is_relative_to(base):
        raise ValueError("Archive destination must be outside staging")
    with zipfile.ZipFile(destination, "x", zipfile.ZIP_DEFLATED, compresslevel=3) as archive:
        for directory, dirs, files in os.walk(base):
            dirs.sort()
            folder = Path(directory)
            for name in dirs.copy():
                p = folder / name
                if p.is_symlink() or p.resolve() != p.absolute():
                    raise ValueError("Unexpected directory link")
                if name in {"__pycache__", "route-cache", ".git", ".ai-teacher", "private-runtime"} or (
                        name == "cache" and folder.name == ".next"):
                    dirs.remove(name)
            for name in sorted(files):
                p = folder / name
                rel = p.relative_to(base)
                if (name in private or name == "PG_VERSION" or name.startswith(".env")
                        or p.suffix.lower() in omit or p.is_symlink() or not p.is_file()):
                    raise ValueError("Unexpected private/runtime file")
                archive.write(p, rel.as_posix())
                size += p.stat().st_size
        print("Files:", len(archive.filelist), "Unpacked bytes:", size, flush=True)
    with destination.open("rb") as f:
        print("ZIP SHA256", hashlib.file_digest(f, "sha256").hexdigest())


if __name__ == "__main__":
    build(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
