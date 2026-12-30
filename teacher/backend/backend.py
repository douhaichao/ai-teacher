"""Loopback-only DeepTutor server. Reuse the installed runtime unmodified."""
import os,sys
from pathlib import Path
core=Path(os.environ['FAMILY_CORE']).resolve()
sys.path.insert(0,str(core))
# Worker processes launch a fresh interpreter with python -m.
os.environ.update(PYTHONPATH=str(core), PYTHONSAFEPATH='1', PYTHONNOUSERSITE='1')
os.chdir(os.environ['DEEPTUTOR_HOME'])
from deeptutor.runtime.mode import RunMode,set_mode
set_mode(RunMode.SERVER)
from deeptutor.logging import configure_logging
configure_logging()
from deeptutor.services.config import get_ws_max_size
from deeptutor.services.auth import AUTH_ENABLED
if not AUTH_ENABLED: raise SystemExit('Local login must be enabled.')
import uvicorn
from deeptutor.api.main import app
if os.environ.get("FAMILY_PORTAL_DIR") and os.environ.get("FAMILY_AGENT") != "0":
    import runpy
    runpy.run_path(str(Path(__file__).with_name("teacher_bridge.py")))["install"](app)
uvicorn.run(app,host='127.0.0.1',port=int(os.environ['BACKEND_PORT']),access_log=False,proxy_headers=False,ws_max_size=get_ws_max_size(),log_level='warning')
