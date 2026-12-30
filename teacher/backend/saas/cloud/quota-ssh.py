"""One stdio connection to the configured public RDS endpoint from the pinned ECS. No listening sockets."""
import ipaddress
import json
import logging
import os
from pathlib import Path
import re
import sys
import threading

def forward(config_file, destination, port):
    import paramiko
    conf=json.loads(config_file.read_text(encoding='utf-8'))
    raw=Path(conf['settings']).read_bytes()
    try:
        text=raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        text=raw.decode('gb18030')
    user,secret,host=[v.strip() for v in text.splitlines()[1:4]]
    if (host!=conf['host'] or not user or not secret or
        not re.fullmatch(r'[a-zA-Z0-9-]+\.mysql\.rds\.aliyuncs\.com',destination) or
        re.findall(r'^外网地址[\s:：]+(\S+)',text,re.M)!=[destination] or
        re.findall(r'^外网端口[\s:：]*(\d+)',text,re.M)!=[str(port)] or not 1<=port<=65535):
        raise ValueError()
    client=paramiko.SSHClient()
    client.load_host_keys(str(config_file.with_name('verified-80')))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    try:
        client.connect(host,22,user,secret,look_for_keys=False,allow_agent=False,
            timeout=4,banner_timeout=4,auth_timeout=4)
        # Resolve on the pinned ECS. Forward the verified IP, not a second DNS lookup.
        _,out,_=client.exec_command('getent ahostsv4 '+destination,timeout=3)
        addresses=[ipaddress.IPv4Address(line.split()[0].decode()) for line in out.read(4096).splitlines()]
        if not addresses or any(not ip.is_global or ip.is_multicast for ip in addresses):
            raise ValueError()
        channel=client.get_transport().open_channel('direct-tcpip',(str(addresses[0]),port),
            ('127.0.0.1',0),timeout=5)
        channel.settimeout(12)
        def upload():
            try:
                while data:=os.read(0,65536):
                    channel.sendall(data)
            except Exception:
                pass
            finally:
                channel.close()
        threading.Thread(target=upload,daemon=True).start()
        while data:=channel.recv(65536):
            sys.stdout.buffer.write(data)
            sys.stdout.buffer.flush()
    finally:
        client.close()

if __name__=='__main__':
    logging.disable(logging.CRITICAL)
    try:
        if os.name=='nt':
            import msvcrt
            for fd in (0,1):msvcrt.setmode(fd,os.O_BINARY)
        forward(Path(sys.argv[1]),sys.argv[2],int(sys.argv[3]))
    except Exception:
        sys.exit(1)
