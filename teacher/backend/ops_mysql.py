"""Optional local MySQL for operations rules. Named pipe only. No Windows service."""
import ctypes
import json
from pathlib import Path
import re
import subprocess
import time

def running(pipe):
    # The wait never opens a DB session or changes database state.
    name='\\\\.\\pipe\\'+pipe
    test=ctypes.WinDLL('kernel32',use_last_error=True).WaitNamedPipeW
    test.argtypes=[ctypes.c_wchar_p,ctypes.c_uint32]
    return bool(test(name,80)) or ctypes.get_last_error()==121

def command(home,pipe):
    base=home/'mysql'
    return [str(base/'bin/mysqld.exe'),'--no-defaults','--basedir='+str(base),'--datadir='+str(home/'data'),
        '--skip-networking','--enable-named-pipe','--socket='+pipe,'--mysqlx=OFF','--local-infile=OFF',
        '--secure-file-priv=NULL','--skip-log-bin','--skip-name-resolve','--max-connections=20',
        '--innodb-buffer-pool-size=32M','--innodb-redo-log-capacity=32M','--performance-schema=OFF',
        '--key-buffer-size=1M','--table-open-cache=64','--pid-file='+str(home/'mysql.pid'),
        '--log-error='+str(home/'mysql.log')]

def start(home,initialize=None):
    pipe=json.loads((home/'client.json').read_text(encoding='utf-8'))['pipe']
    if not re.fullmatch(r'DeepTutorQuota_[a-f0-9]{16}',pipe):
        raise RuntimeError('Invalid operations pipe')
    if running(pipe):
        if initialize:raise RuntimeError('Pipe in use')
        return
    args=command(home,pipe)
    if initialize:args.append('--init-file='+str(initialize))
    proc=subprocess.Popen(args,cwd=home,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW)
    for _ in range(100):
        if proc.poll() is not None:break
        if running(pipe):return
        time.sleep(.12)
    raise RuntimeError('Operations MySQL unavailable')

def configure(root,env,service=None):
    home=(service or root/'storage/service')/'ops-mysql'
    if env.get('DT_REASON_MYSQL_FILE') or env.get('DT_REASON_MYSQL_TUNNEL') or env.get('DT_REASON_MYSQL_TLS')=='1':return
    if (home/'use-ssh').is_file():
        env['DT_REASON_MYSQL_TUNNEL']=str(home/'ssh.json')
        return
    if not (home/'client.json').is_file():return
    env['DT_REASON_MYSQL_FILE']=str(home/'client.json')
    try:start(home)
    except (OSError,ValueError,KeyError,RuntimeError):
        # The gate will refuse billable dialogue while MySQL is offline.
        import sys
        if sys.stderr:print('运营规则库未启动，请检查本机 ops-mysql 日志。',file=sys.stderr)
