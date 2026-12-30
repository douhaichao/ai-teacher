"""Run with the bundled Python (-I -B), on synthetic workspaces only."""
import asyncio
import hashlib
import os
from pathlib import Path
import sys
import tempfile
import sqlite3
from uuid import uuid4

sys.path.insert(0,str(Path(__file__).resolve().parent))
from snapshot import backup,restore,entries,verify,require

def network_guard(event,args):
    if event=="socket.connect" and args[1][0] not in ("127.0.0.1","::1"): raise PermissionError("offline exercise")

async def main(home):
    from deeptutor.services.session.sqlite_store import SQLiteSessionStore
    from deeptutor.reading.store import ReadingStore
    from deeptutor.knowledge.manager import KnowledgeBaseManager
    from deeptutor.multi_user import grants
    source=home/"source"
    source.mkdir()
    old=Path.cwd()
    os.chdir(source)
    os.environ["DEEPTUTOR_HOME"]=str(source)
    try:
        grants.GRANTS_DIR=source/"grants"
        grants.GRANTS_DIR.mkdir()
        learner="demo_child"
        # Inject only the account lookup. The grant serializer and policy are native.
        grants.get_user_by_id=lambda uid: ("demo",{"role":"user"}) if uid==learner else None
        kb=KnowledgeBaseManager(source/"kb")
        (source/"kb"/"Synthetic").mkdir()
        kb.register_knowledge_base("Synthetic")
        raw=kb.get_raw_path("Synthetic")
        raw.mkdir(exist_ok=True,parents=True)
        (raw/"origin.md").write_text("Only the second page explains shadows.",encoding="utf8")
        grants.save_grant(learner,{"knowledge_bases":[{"name":"Synthetic"}]})
        require(grants.load_grant(learner)["knowledge_bases"],"grant")
        text=["Morning","Read the shadow at noon."]
        material=hashlib.sha256("".join(text).encode()).hexdigest()
        reading=ReadingStore(source/"reading")
        reading.ingest_units(material,filename="example.md",units=text,unit="page",raw_data=b"synthetic source")
        chat=SQLiteSessionStore(source/"messages.sqlite3")
        session_id=str(uuid4())
        await chat.create_session(title="Synthetic",session_id=session_id)
        await chat.add_message(session_id,"user","Compare the shadows.")
        await chat.add_message(session_id,"assistant","Use page two.")
        # This is an explicit file reference index, not a substitute for a vector engine.
        idx=source/"links.sqlite"
        conn=sqlite3.connect(idx)
        conn.execute("create table cited(session,material,page,filename)")
        conn.execute("insert into cited values(?,?,?,?)",(session_id,material,2,(raw/"origin.md").relative_to(source).as_posix()))
        conn.commit()
        conn.close()
        # No active writers. Consolidate logs in the synthetic copy only.
        import gc
        del chat,reading,kb
        gc.collect()
        for db in source.rglob("*"):
            if db.suffix in (".sqlite",".sqlite3",".db"):
                cx=sqlite3.connect(db)
                require(cx.execute("pragma integrity_check").fetchone()[0]=="ok","sqlite")
                cx.execute("pragma wal_checkpoint(truncate)")
                cx.close()
        bundle=home/"backup"
        restored=home/"restored"
        receipt=backup(source,bundle,"synthetic","native-v1",quiescent=True)
        restore(bundle,restored,receipt,"synthetic")
        require(entries(source)==entries(restored),"changed")
        grants.GRANTS_DIR=restored/"grants"
        chat=SQLiteSessionStore(restored/"messages.sqlite3")
        require((await chat.get_session_with_messages(session_id))["messages"][-1]["content"]=="Use page two.","old")
        await chat.add_message(session_id,"user","One more question.")
        require(len(await chat.get_messages(session_id))==3,"append")
        require(len(await SQLiteSessionStore(source/"messages.sqlite3").get_messages(session_id))==2,"isolation")
        link=sqlite3.connect(restored/"links.sqlite")
        ref=link.execute("select material,page,filename from cited where session=?",(session_id,)).fetchone()
        link.close()
        require(ReadingStore(restored/"reading").unit_text(ref[0],ref[1])==text[1],"page")
        require((restored/ref[2]).read_text(encoding="utf8").startswith("Only"),"attachment")
        require("Synthetic" in KnowledgeBaseManager(restored/"kb").list_knowledge_bases(),"kb")
        require(grants.load_grant(learner)["knowledge_bases"],"missing")
        grants.save_grant(learner,{"knowledge_bases":[]})
        require(not grants.load_grant(learner)["knowledge_bases"],"revoke")
        verify(bundle,receipt,"synthetic")
        print("PASS native SQLite conversation resume, reading page, KB file, reference index, grant and revoke")
    finally:
        os.chdir(old)

if __name__=="__main__":
    sys.addaudithook(network_guard)
    sys.path.insert(0,str(Path(sys.executable).resolve().parent.parent/"core"))
    with tempfile.TemporaryDirectory(prefix="dt-native-proof-") as tmp:
        # Do not inherit the machine's provider settings, native account or profile.
        old=Path.cwd()
        try:
            os.chdir(tmp)
            for k in list(os.environ):
                if k.upper() not in {"PATH","SYSTEMROOT","WINDIR","TMP","TEMP","COMSPEC","PATHEXT"}: del os.environ[k]
            os.environ.update(DEEPTUTOR_HOME=tmp,HOME=tmp,APPDATA=tmp,LOCALAPPDATA=tmp,USERPROFILE=tmp)
            asyncio.run(main(Path(tmp)))
        finally: os.chdir(old)
