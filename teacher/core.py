"""Run the checkout's API on loopback, accepting only the managed gateway."""
import os
import secrets
import sys
from pathlib import Path
from uuid import UUID

# A turn creates several nested UUID directories. Use the Windows extended
# path form for deep installations without changing any system-wide setting.
if sys.platform == "win32" and os.getenv("DEEPTUTOR_HOME"):
    root = str(Path(os.environ["DEEPTUTOR_HOME"]).resolve())
    if len(root) > 56 and not root.startswith("\\\\?\\"):
        os.environ["DEEPTUTOR_HOME"] = (
            "\\\\?\\UNC\\" + root[2:] if root.startswith("\\\\") else "\\\\?\\" + root
        )

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from deeptutor.runtime.mode import RunMode, set_mode

set_mode(RunMode.SERVER)
from deeptutor.services import auth
from deeptutor.services.config import get_ws_max_size
from deeptutor.multi_user import identity
from deeptutor.multi_user.personal_models import workspace_provider
from deeptutor.api.main import app
import uvicorn

bridge = os.environ.pop("TEACHER_BRIDGE").encode()
model_port = int(os.environ["TEACHER_MODEL_PORT"])
if not auth.AUTH_ENABLED or auth.POCKETBASE_ENABLED or not bridge:
    raise RuntimeError("Managed mode requires local authentication")

# The upstream identity store promotes its first record. Reserve that record
# for the system with a non-password hash, never for a student.
if not identity.load_users():
    identity.save_user("teacher_system", "!", role="admin")


def principal(actor):
    # A name change in the portal must not create or reassign a workspace.
    name = "at_" + UUID(actor).hex
    record = identity.get_user(name) or identity.save_user(name, "!", role="user")
    if record.get("disabled") or record["role"] != "user" or record["hash"] != "!":
        raise PermissionError
    return name, record["id"]


def profile(ticket, provider, model):
    label = "官方豆包" if provider == "official" else "个人 · " + model
    return {
        "id": "teacher-session", "name": label, "binding": "openai",
        "api_format": "openai_chat", "wire_api": "chat_completions",
        "base_url": f"http://127.0.0.1:{model_port}/v1", "api_key": ticket,
        "models": [{"id": "teacher-model", "model": "ai-teacher", "name": label,
                    "context_window": 32768, "capabilities": {"vision": False, "reasoning": False}}],
    }


async def managed(scope, receive, send):
    if scope["type"] == "lifespan":
        return await app(scope, receive, send)
    headers = dict(scope["headers"])
    try:
        if not secrets.compare_digest(headers.get(b"x-teacher-bridge", b""), bridge):
            raise PermissionError
        name, uid = principal(headers[b"x-teacher-actor"].decode())
        ticket = headers.get(b"x-teacher-ticket", b"").decode()
        selected = profile(ticket, headers[b"x-teacher-provider"].decode(),
                           headers[b"x-teacher-model"].decode()) if ticket else None
    except (KeyError, ValueError, PermissionError):
        if scope["type"] == "websocket":
            await send({"type": "websocket.close", "code": 4401})
        else:
            await send({"type": "http.response.start", "status": 403, "headers": []})
            await send({"type": "http.response.body", "body": b""})
        return
    headers = [(k, v) for k, v in scope["headers"] if not k.startswith(b"x-teacher-")
               and k not in (b"cookie", b"authorization")]
    headers.append((b"cookie", b"dt_token=" + auth.create_token(name, "user", uid).encode()))
    state = workspace_provider.set((uid, selected) if selected else None)
    try:
        await app({**scope, "headers": headers}, receive, send)
    finally:
        workspace_provider.reset(state)


if __name__ == "__main__":
    uvicorn.run(managed, host="127.0.0.1", port=int(os.environ["BACKEND_PORT"]),
                access_log=False, proxy_headers=False, ws_max_size=get_ws_max_size())
