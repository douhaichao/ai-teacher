use std::{
    env, fs,
    io::{self, Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    thread,
    time::{Duration, Instant},
};

pub const PORT: u16 = 3783;
pub const TEST_PORT: u16 = 49373;

fn healthy(port: u16) -> bool {
    fn check(port: u16) -> io::Result<bool> {
        let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
        let timeout = Duration::from_millis(900);
        let mut stream = TcpStream::connect_timeout(&addr, timeout)?;
        stream.set_read_timeout(Some(timeout))?;
        stream.set_write_timeout(Some(timeout))?;
        // No proxy, redirects, cookies or access to arbitrary network hosts.
        write!(
            stream,
            "GET /healthz HTTP/1.0\r\nHost: {addr}\r\nConnection: close\r\n\r\n"
        )?;
        let mut data = String::new();
        stream.take(4096).read_to_string(&mut data)?;
        Ok(data.split_once("\r\n\r\n").is_some_and(|(headers, body)| {
            headers.lines().next().is_some_and(|line| {
                line.starts_with("HTTP/1.1 200 ") || line.starts_with("HTTP/1.0 200 ")
            }) && body == r#"{"ok":true,"service":"ai-teacher"}"#
        }))
    }
    check(port).unwrap_or(false)
}

fn var_path(name: &str) -> Option<PathBuf> {
    env::var_os(name)
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
}

#[cfg(debug_assertions)]
fn runtime(default_home: &Path) -> io::Result<(PathBuf, PathBuf, PathBuf)> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(2)
        .unwrap()
        .to_owned();
    let python = var_path("FAMILY_PYTHON")
        .or_else(|| {
            [
                root.join(".venv/Scripts/python.exe"),
                root.join(".venv/bin/python"),
                default_home.join("python/python.exe"),
            ]
            .into_iter()
            .find(|p| p.is_file())
        })
        .unwrap_or_else(|| if cfg!(windows) { "python" } else { "python3" }.into());
    let node = var_path("FAMILY_NODE").unwrap_or_else(|| PathBuf::from("node"));
    Ok((root, python, node))
}

// Portable builds only execute the approved executables adjacent to the client.
#[cfg(not(debug_assertions))]
fn runtime(_: &Path) -> io::Result<(PathBuf, PathBuf, PathBuf)> {
    let root = env::current_exe()?
        .parent()
        .ok_or(io::ErrorKind::NotFound)?
        .to_owned();
    let python = root.join(if cfg!(windows) {
        "python/python.exe"
    } else {
        "python/bin/python3"
    });
    let node = root.join(if cfg!(windows) {
        "node/node.exe"
    } else {
        "node/bin/node"
    });
    if !python.is_file() || !node.is_file() {
        return Err(io::ErrorKind::NotFound.into());
    }
    Ok((root, python, node))
}

fn launch(fresh: bool) -> io::Result<Child> {
    let default_home = env::home_dir()
        .ok_or(io::ErrorKind::NotFound)?
        .join(".ai-teacher");
    let (root, python, node) = runtime(&default_home)?;
    let script = root.join("teacher/start.py");
    if !script.is_file() {
        return Err(io::ErrorKind::NotFound.into());
    }
    let home = if fresh {
        let path = var_path("AI_TEACHER_TEST_HOME").ok_or(io::ErrorKind::InvalidInput)?;
        if !path.is_absolute() {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        fs::create_dir(&path)?;
        path
    } else {
        std::path::absolute(var_path("TEACHER_HOME").unwrap_or(default_home))?
    };
    let mut cmd = Command::new(&python);
    cmd.current_dir(&root)
        .args(["-I", "-B", "-X", "utf8"])
        .arg(script)
        .arg("--desktop")
        .env("TEACHER_HOME", &home)
        .env("FAMILY_NODE", &node)
        .env("PYTHONUTF8", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    for name in [
        "NODE_OPTIONS",
        "NODE_PATH",
        "TEACHER_PAYMENT_SECRET",
        "TEACHER_PAYMENT_URL",
        "TEACHER_PUBLIC",
    ] {
        cmd.env_remove(name);
    }
    if fresh {
        cmd.args([
            "--port",
            "49373",
            "--api-port",
            "49374",
            "--web-port",
            "49375",
            "--model-port",
            "49376",
        ]);
        for name in [
            "DT_SOLO_KEY",
            "DT_SOLO_USE_CLASSROOM",
            "TEACHER_NATIVE_USERS",
            "DT_REASON_MYSQL_FILE",
            "DT_REASON_MYSQL_TUNNEL",
            "DT_REASON_MYSQL_TLS",
        ] {
            cmd.env_remove(name);
        }
    } else if home.join("service/secrets/classroom-ark").is_file() {
        cmd.env("DT_SOLO_USE_CLASSROOM", "1");
    }
    let old = env::var_os("PATH").unwrap_or_default();
    let dirs = [&node, &python]
        .into_iter()
        .filter(|p| p.is_absolute())
        .filter_map(|p| p.parent().map(Path::to_owned));
    cmd.env(
        "PATH",
        env::join_paths(dirs.chain(env::split_paths(&old))).map_err(io::Error::other)?,
    );
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    cmd.spawn()
}

pub struct LocalService {
    pub port: u16,
    child: Mutex<Option<Child>>,
    stopping: AtomicBool,
}

impl LocalService {
    pub fn new(fresh: bool) -> Self {
        Self {
            port: if fresh { TEST_PORT } else { PORT },
            child: Mutex::new(None),
            stopping: AtomicBool::new(false),
        }
    }
    pub fn connect(&self) -> bool {
        let fresh = self.port == TEST_PORT;
        let ready = healthy(self.port);
        // The WebView integration test attaches only to its isolated loopback gateway.
        #[cfg(all(test, windows))]
        if fresh {
            return ready;
        }
        {
            let Ok(mut slot) = self.child.lock() else {
                return false;
            };
            if self.stopping.load(Ordering::Acquire) {
                return false;
            }
            if slot
                .as_mut()
                .is_some_and(|p| matches!(p.try_wait(), Ok(Some(_))))
            {
                slot.take();
            }
            if ready {
                return !fresh || slot.is_some();
            }
            if slot.is_none() {
                let Ok(child) = launch(fresh) else {
                    return false;
                };
                *slot = Some(child);
            }
        }
        let deadline = Instant::now() + Duration::from_secs(75);
        while Instant::now() < deadline && !self.stopping.load(Ordering::Acquire) {
            thread::sleep(Duration::from_millis(300));
            if healthy(self.port) {
                return true;
            }
            if !self.child.lock().is_ok_and(|mut slot| {
                slot.as_mut()
                    .is_some_and(|p| matches!(p.try_wait(), Ok(None)))
            }) {
                break;
            }
        }
        false
    }

    pub fn shutdown(&self) {
        self.stopping.store(true, Ordering::Release);
        if let Ok(mut slot) = self.child.lock() {
            if let Some(mut child) = slot.take() {
                // Only the supervisor we spawned receives EOF. It drains the database before exiting.
                drop(child.stdin.take());
                let deadline = Instant::now() + Duration::from_secs(18);
                while Instant::now() < deadline && matches!(child.try_wait(), Ok(None)) {
                    thread::sleep(Duration::from_millis(100));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    fn probe(response: &'static str) -> bool {
        let socket = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = socket.local_addr().unwrap().port();
        let server = thread::spawn(move || {
            let (mut stream, _) = socket.accept().unwrap();
            let mut request = Vec::new();
            while !request.ends_with(b"\r\n\r\n") && request.len() < 1024 {
                let mut byte = [0];
                stream.read_exact(&mut byte).unwrap();
                request.push(byte[0]);
            }
            assert!(request.starts_with(b"GET /healthz HTTP/1.0"));
            stream.write_all(response.as_bytes()).unwrap();
        });
        let actual = healthy(port);
        server.join().unwrap();
        actual
    }
    #[test]
    fn service_health_must_match() {
        assert!(probe(
            "HTTP/1.1 200 OK\r\n\r\n{\"ok\":true,\"service\":\"ai-teacher\"}"
        ));
        assert!(!probe("HTTP/1.1 200 OK\r\n\r\n{\"ok\":true}"));
        assert!(!probe(
            "HTTP/1.1 302 Found\r\n\r\n{\"ok\":true,\"service\":\"ai-teacher\"}"
        ));
    }
}
