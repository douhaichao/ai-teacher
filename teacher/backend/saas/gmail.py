"""Local Windows Gmail relay. Credentials, message data and codes never enter argv or logs."""
import ctypes
from ctypes import wintypes as wt
from email.message import EmailMessage
from email.utils import formatdate,make_msgid
import http.client
import json
import os
from pathlib import Path
import re
import smtplib
import ssl
import sys
import tempfile
import winreg

HOST='smtp.gmail.com'
class Blob(ctypes.Structure):
    _fields_=[('cbData',wt.DWORD),('pbData',ctypes.c_void_p)]

def protect(data,decrypt=False):
    raw=ctypes.create_string_buffer(data)
    src=Blob(len(data),ctypes.addressof(raw))
    dest=Blob()
    crypt=ctypes.WinDLL('crypt32',use_last_error=True)
    fn=crypt.CryptUnprotectData if decrypt else crypt.CryptProtectData
    # CRYPTPROTECT_UI_FORBIDDEN. Only the current Windows user can unseal this file.
    if not fn(ctypes.byref(src),None,None,None,None,1,ctypes.byref(dest)):
        raise ctypes.WinError(ctypes.get_last_error())
    try:
        return ctypes.string_at(dest.pbData,dest.cbData)
    finally:
        ctypes.WinDLL('kernel32').LocalFree(ctypes.c_void_p(dest.pbData))

def store(path,config):
    encrypted=protect(json.dumps(config).encode())
    if json.loads(protect(encrypted,True))!=config:
        raise ValueError('credential store check failed')
    fd,temp=tempfile.mkstemp(dir=path.parent,suffix='.dpapi')
    try:
        with os.fdopen(fd,'wb') as f:
            f.write(encrypted)
            f.flush()
            os.fsync(f.fileno())
        os.replace(temp,path)
    finally:
        Path(temp).unlink(missing_ok=True)

def loopback_proxy():
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,r'Software\Microsoft\Windows\CurrentVersion\Internet Settings') as k:
            if winreg.QueryValueEx(k,'ProxyEnable')[0]:
                value=winreg.QueryValueEx(k,'ProxyServer')[0]
                if re.fullmatch(r'127\.0\.0\.1:\d{1,5}',value):return value
    except OSError:
        pass
    return None

def connect():
    tls=ssl.create_default_context()
    proxy=loopback_proxy()
    if not proxy:
        return smtplib.SMTP_SSL(HOST,465,timeout=9,context=tls,local_hostname='[127.0.0.1]')
    # CONNECT only to Gmail. TLS validates smtp.gmail.com inside the tunnel.
    tunnel=http.client.HTTPSConnection(proxy,context=tls,timeout=9)
    tunnel.set_tunnel(HOST,465)
    tunnel.connect()
    smtp=smtplib.SMTP(timeout=9,local_hostname='[127.0.0.1]')
    smtp.sock=tunnel.sock
    if smtp.getreply()[0]!=220:
        smtp.close()
        raise ConnectionError('SMTP greeting failed')
    return smtp

def relay(path,command):
    setup=command['action']=='setup'
    if setup:
        config={'sender':command['sender'],'password':command['password']}
    else:
        if command['action']!='send' or not re.fullmatch(r'\d{6}',command['code']):return 4
        config=json.loads(protect(path.read_bytes(),True))
    sender=config['sender']
    try:
        with connect() as smtp:
            smtp.login(sender,config['password'])
            if not setup:
                msg=EmailMessage()
                msg['Subject']='知伴-AI私教 星芽岛 · 家长注册验证码'
                msg['From']=sender
                msg['To']=command['recipient']
                msg['Date']=formatdate(localtime=True)
                msg['Message-ID']=make_msgid(domain=sender.split('@')[-1])
                msg.set_content('您好！\n\n本次注册的验证码为 '+command['code']+'，10 分钟内有效，仅可使用一次。\n'
                                '请在家长注册页面输入，切勿转发给他人。如果您没有发起注册，请忽略此邮件。\n\n知伴-AI私教 · 星芽岛')
                smtp.send_message(msg)
    except smtplib.SMTPAuthenticationError:
        return 2
    except (OSError,http.client.HTTPException):
        return 3
    if setup:store(path,config)
    return 0

if __name__=='__main__':
    try:
        result=relay(Path(sys.argv[1]),json.loads(sys.stdin.buffer.read()))
    except Exception:
        result=4
    sys.exit(result)
