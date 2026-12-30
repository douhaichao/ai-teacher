"""Read-only compatibility check for a previously linked local student."""
import json
from pathlib import Path
import sys

import bcrypt

data = json.loads(sys.stdin.buffer.read(4096))
user = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8-sig")).get(data["login"])
valid = (
    user and user.get("id") == data["id"] and user.get("role") == "user"
    and not user.get("disabled") and bcrypt.checkpw(data["password"].encode(), user["hash"].encode())
)
raise SystemExit(0 if valid else 1)
