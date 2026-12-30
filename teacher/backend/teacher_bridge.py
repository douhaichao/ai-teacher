"""Local-only interface between the authenticated Family service and DeepTutor 1.7.
No route accepts arbitrary workspaces, models, messages from other users or tools.
"""
import contextvars
import hmac
import json
import os
from pathlib import Path
import secrets
import time
from fastapi import Depends, HTTPException, Request
from deeptutor.api.routers.auth import require_auth
from deeptutor.multi_user.context import get_current_user
from deeptutor.multi_user.identity import get_user_by_id
from deeptutor.multi_user.learning_access import current_learning_policy
from deeptutor.services import auth
from deeptutor.services.session import get_session_store
from deeptutor.services.workspace import get_content_workspace_service, WorkspaceError

lesson = contextvars.ContextVar("family_lesson", default=None)


def valid(condition, code=403):
    if not condition:
        raise HTTPException(code, "Family session unavailable")


def account(uid):
    result = get_user_by_id(uid)
    valid(result, 401)
    name, record = result
    valid(record["role"] == "user" and not record.get("disabled") and
          record.get("preset") == "learner" and record.get("hash"), 401)
    return name, record


def proof(uid, grant, until):
    name, record = account(uid)
    valid(0 < until - time.time()*1000 <= 30*86400000 + 5000, 401)
    raw = json.dumps(["family-device-v1", name, uid, grant, until, record["hash"]])
    return hmac.digest(auth.AUTH_SECRET.encode(), raw.encode(), "sha256").hex()


def session_info(t):
    return {"turn": t["id"], "chat": t["session_id"], "status": t["status"],
            "message": t.get("assistant_message_id")}


def install(app):
    if auth.POCKETBASE_ENABLED or not auth.AUTH_ENABLED or not auth.AUTH_SECRET:
        return
    # A process key never leaves the two local services. Short-lived API proofs
    # are independent of the rotating opaque browser credential.
    key = secrets.token_urlsafe(48)
    folder = Path(os.environ["DEEPTUTOR_HOME"]) / "family"
    folder.mkdir(exist_ok=True)
    path = folder / "teacher-bridge.key"
    tmp = path.with_suffix(".tmp-" + secrets.token_hex(8))
    with tmp.open("x", encoding="ascii") as fh:
        fh.write(key)
    os.replace(tmp, path)

    async def internal(request: Request):
        valid(request.client and request.client.host == "127.0.0.1"
              and not request.headers.get("origin")
              and secrets.compare_digest(request.headers.get("x-family-bridge", ""), key))

    # Per-task overlay on the workspace prompt. No global student data and
    # no writes to the native workspace settings or chat transcript.
    service = get_content_workspace_service()
    original = service.workspace_instructions

    def instructions(workspace_id=None):
        base = original(workspace_id)
        scope = lesson.get()
        if scope and scope[:2] == (get_current_user().id, workspace_id):
            return (base + "\n" + scope[2]).strip()
        return base
    service.workspace_instructions = instructions

    @app.post("/_family_agent/renew", include_in_schema=False, dependencies=[Depends(internal)])
    async def renew(body: dict):
        uid = body["uid"]
        valid(hmac.compare_digest(proof(uid, body["device"], body["until"]), body["proof"]), 401)
        name, _ = account(uid)
        token = auth.create_token(name, "user", uid)
        valid(auth.decode_token(token), 401)
        return {"uid": uid, "login": name, "token": token}

    @app.post("/_family_agent/native", include_in_schema=False, dependencies=[Depends(internal)])
    async def native(body: dict, request: Request, user=Depends(require_auth)):
        uid = body["uid"]
        valid(user and user.user_id == uid and user.role == "user", 401)
        name, _ = account(uid)
        valid(user.username == name == body["login"], 401)
        policy = current_learning_policy()
        valid(policy and "chat" in policy["allowed_capabilities"]
              and "chat" in policy.get("allowed_surfaces", ["chat"]))
        action = body["action"]
        if action == "bind":
            return {"proof": proof(uid, body["device"], body["until"])}
        if action == "check":
            if body.get("device"):
                valid(hmac.compare_digest(body["proof"], proof(uid,body["device"],body["until"])),401)
            return {"uid": uid}
        store = get_session_store()
        turns = request.app.state.application_container.turns
        chat = body.get("chat", "")
        try:
            if action == "list":
                rows = await store.list_sessions(limit=100, offset=0)
                return {"history": [{"id": r["id"], "title": (r.get("title") or "新对话")[:90]}
                                    for r in rows if not r.get("archived")]}
            if action == "open":
                row = await store.get_session_with_messages(chat)
                valid(row, 404)
                return {"chat": chat, "messages": [
                    {"id": m["id"], "role": m["role"], "text": str(m.get("content") or "")}
                    for m in row["messages"] if m["role"] in ("user","assistant")],
                    "active": [session_info(t) for t in row["active_turns"]]}
            if action == "send":
                existing = await store.submission_turn(body["submission"])
                if existing:
                    valid(not chat or existing["session_id"] == chat)
                    return session_info(existing)
                binding = service.general_binding()
                service.validate_chat_binding(binding.workspace_id)
                if chat:
                    prior = await store.get_session(chat)
                    valid(prior, 404)
                    prefs = prior.get("preferences") or {}
                    valid(not prefs.get("workspace_id") and not prefs.get("workspace_mode")
                          and not prefs.get("partner_id") and not prefs.get("create_target"), 409)
                if not chat:
                    chat = (await store.ensure_session(None))["id"]
                    title = " ".join(body["text"].split())[:32]
                    await store.update_session_title(chat, title)
                tag = lesson.set((uid, binding.workspace_id, body["guide"]))
                try:
                    _, result = await turns.start_turn(dict(
                        session_id=chat or None, content=body["text"],
                        client_submission_id=body["submission"], capability="chat",
                        auto_route=False, language="zh", tools=[], knowledge_bases=[],
                        create_target=None, workspace_mode="", subagent_consult_budget=0))
                finally:
                    lesson.reset(tag)
                return session_info(result)
            valid(action in ("status","cancel"))
            turn = await store.get_turn(body["turn"])
            valid(turn and turn["session_id"] == chat, 404)
            if action == "cancel":
                if turn["status"] == "running":
                    await turns.cancel_turn_and_wait(turn["id"],command_id=body["command"])
                return session_info(await store.get_turn(turn["id"]))
            events = await store.get_turn_events(turn["id"], after_seq=body.get("seq",0))
            return {**session_info(turn),
                    "seq": events[-1]["seq"] if events else body.get("seq",0),
                    "delta": "".join(e["content"] for e in events
                                     if e["type"] in ("content","text","answer","token","text_delta"))}
        except (RuntimeError, WorkspaceError, PermissionError) as error:
            msg = str(error).lower()
            if isinstance(error, WorkspaceError) or "workspace" in msg or "folder" in msg:
                raise HTTPException(409, "workspace") from None
            raise HTTPException(422, "turn") from None
