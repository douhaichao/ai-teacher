#![cfg_attr(windows, windows_subsystem = "windows")]

mod policy;
mod service;
#[cfg(windows)]
mod webview2;

use policy::Site;
use service::LocalService;
use std::{
    env,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc,
    },
    thread,
    time::Duration,
};
use tauri::{
    webview::{DownloadEvent, PageLoadEvent},
    Manager, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

const NAME: &str = "知伴-AI私教";
const MAIN: &str = "desk";
const VERSION: &str = env!("CARGO_PKG_VERSION");

struct Session {
    local: LocalService,
    online: bool,
    ready: AtomicBool,
    attempt: AtomicUsize,
    smoke: bool,
}

impl Session {
    fn new(mode: &str) -> Self {
        Self {
            local: LocalService::new(mode == "--smoke-fresh"),
            online: matches!(mode, "--online" | "--smoke-online"),
            ready: AtomicBool::new(false),
            attempt: AtomicUsize::new(0),
            smoke: matches!(mode, "--smoke" | "--smoke-fresh" | "--smoke-online"),
        }
    }
    fn site(&self) -> Site {
        Site::for_mode(self.online, self.local.port)
    }
    fn is_ready(&self) -> bool {
        self.ready.load(Ordering::Acquire)
    }
    fn title(&self) -> String {
        let mode = if self.site() == Site::Online {
            "线上站点 已配置的官方站点 · 真实收款"
        } else {
            "本机 · 收款关闭"
        };
        let build = if cfg!(debug_assertions) {
            "Tauri 开发版"
        } else {
            "Tauri"
        };
        format!("{NAME}   |   {mode}   ·   {build} {VERSION}")
    }

    fn enter(self: &Arc<Self>, window: WebviewWindow) {
        let attempt = self.attempt.fetch_add(1, Ordering::AcqRel) + 1;
        let active = self.clone();
        let site = self.site();
        if site == Site::Online {
            let _ = window.eval("document.querySelector('p').textContent='正在连接 已配置的官方站点…'");
        }
        thread::spawn(move || {
            let connected = site == Site::Online || active.local.connect();
            let ui = window.clone();
            let _=window.run_on_main_thread(move || {
                if active.attempt.load(Ordering::Acquire)!=attempt {return}
                if connected {
                    active.ready.store(true,Ordering::Release);
                    if ui.navigate(site.home()).is_ok(){return}
                    active.ready.store(false,Ordering::Release);
                }
                if active.smoke {ui.app_handle().exit(8);return}
                let _=ui.eval("document.querySelector('main').classList.add('failed'); document.querySelector('h1').textContent='暂时无法连接'; document.querySelector('p').textContent='请检查本机服务、运行环境和 3783 端口后重试。'");
            });
        });
    }
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let session = app.state::<Arc<Session>>().inner().clone();
    let nav = session.clone();
    let load = session.clone();
    let download = session.clone();
    let handle = app.handle().clone();
    let mut builder=WebviewWindowBuilder::new(app,MAIN,WebviewUrl::App("index.html".into()))
        .title(session.title()).inner_size(1240.0,820.0).min_inner_size(780.0,520.0)
        .center().visible(!session.smoke).devtools(false).disable_drag_drop_handler()
        .on_navigation(move |url| {
            if !nav.is_ready() {return policy::splash(url)}
            if !nav.site().allows(url){return false}
            if nav.smoke && url.path()=="/__zhiban_smoke_ok" {
                let finish=handle.clone();
                thread::spawn(move || finish.exit(0));
                return false
            }
            true
        })
        .on_download(move |_, event|match event {
            DownloadEvent::Requested{url,..}=>download.is_ready() && download.site().download(&url),
            _=>true,
        })
        .on_page_load(move |win,event| {
            if event.event()!=PageLoadEvent::Finished {return}
            if !load.is_ready() && policy::splash(event.url()){
                load.enter(win);
            }else if load.smoke && load.site().allows(event.url()){
                #[cfg(all(test, windows))]
                {
                    let _=win.eval(include_str!("../tests/webview.js"));
                }
                #[cfg(not(all(test, windows)))]
                // No privileged JS command. A test-only navigation asserts the app mounted.
                let _=win.eval(r#"(() => {
                    const id = setInterval(() => {
                        if (document.querySelector('form[data-form="login"],.model-switcher,.ft-brand')) {
                            clearInterval(id);
                            location.replace('/__zhiban_smoke_ok');
                        }
                    },150);
                })()"#);
            }
        });

    #[cfg(windows)]
    {
        let profile = if session.smoke {
            "TauriQA"
        } else if cfg!(debug_assertions) {
            "TauriDev"
        } else {
            "Browser"
        };
        let data = app
            .path()
            .local_data_dir()?
            .join("AITeacherPreview")
            .join(profile);
        builder = builder.data_directory(data);
    }
    #[cfg(not(windows))]
    {
        use policy::Popup;
        use tauri::webview::NewWindowResponse;
        let ctx = app.handle().clone();
        let guard = session.clone();
        builder = builder.on_new_window(move |url, _| {
            if let Some(win) = ctx.get_webview_window(MAIN) {
                if let Ok(from) = win.url() {
                    match guard.site().popup(&from, &url) {
                        Popup::SameWindow if guard.is_ready() => {
                            let _ = win.navigate(url);
                        }
                        Popup::Ark if guard.is_ready() => {
                            let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
                        }
                        _ => {}
                    }
                }
            }
            NewWindowResponse::Deny
        });
    }
    #[cfg(all(test, windows))]
    {
        builder = builder.incognito(true);
    }
    let window = builder.build()?;
    #[cfg(windows)]
    webview2::configure(&window, session.clone())?;
    window.on_window_event({
        let app = app.handle().clone();
        move |event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                app.exit(0)
            }
        }
    });
    if session.smoke {
        let timeout = app.handle().clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_secs(105));
            timeout.exit(7);
        });
    }
    Ok(())
}

fn main() {
    let mode = env::args().nth(1).unwrap_or_default();
    if matches!(mode.as_str(), "--online" | "--smoke-online") && !policy::configure_online() {
        eprintln!("Online mode requires a valid HTTPS deployment origin");
        std::process::exit(2);
    }
    let session = Arc::new(Session::new(&mode));
    let mut context = tauri::generate_context!();
    if session.smoke {
        context.config_mut().identifier.push_str(".qa");
    } else if cfg!(debug_assertions) {
        context.config_mut().identifier.push_str(".dev");
    }
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(win) = app.get_webview_window(MAIN) {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .manage(session.clone())
        .setup(setup)
        .build(context)
        .expect("无法启动知伴，请检查系统 WebView 运行环境");
    app.run(move |_, event| {
        if let RunEvent::Exit = event {
            session.attempt.fetch_add(1, Ordering::AcqRel);
            session.local.shutdown();
        }
    });
}

#[cfg(all(test, windows))]
#[test]
#[ignore = "Run via node --test tests/desktop.test.mjs to create the disposable gateway"]
fn webview_flow() {
    assert_eq!(env::var("ZHIBAN_TEST_GATEWAY").as_deref(), Ok("fixture"));
    let session = Arc::new(Session::new("--smoke-fresh"));
    let app = tauri::Builder::default()
        .any_thread()
        .manage(session)
        .setup(setup)
        .build(tauri::generate_context!())
        .expect("WebView2 test window");
    assert!(app.menu().is_none());
    assert_eq!(app.run_return(|_, _| {}), 0);
}
