"""Set up a local operator. Run once, while the gateway is stopped."""
from pathlib import Path
import getpass, sys, subprocess, os
home=Path(os.getenv("TEACHER_HOME",Path.home()/".ai-teacher")).resolve()
node=os.environ.get("FAMILY_NODE","node")
file=home/'service/bos.json'
if home.is_relative_to(Path(__file__).resolve().parents[2]):raise SystemExit("请将 TEACHER_HOME 设到仓库之外。")
file.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
if file.exists():raise SystemExit('本机已设置运营权限，未覆盖。')
name=input('运营登录名 ').strip()
pw=getpass.getpass('请输入运营密码 ')
if pw!=getpass.getpass('请再次输入 '):raise SystemExit('两次输入不一致')
permission='export' if '--export' in sys.argv else 'read'
subprocess.run([node,str(Path(__file__).parent/'server/setup.mjs'),str(file),name,permission],input=pw.encode('utf8'),check=True)
