// Windows-specific privacy settings and the native user-gesture check for target=_blank.
use super::{policy::Popup, Session};
use std::sync::Arc;
use tauri::{Manager, Url, WebviewWindow};
use webview2_com::{
    take_pwstr, Microsoft::Web::WebView2::Win32::ICoreWebView2Settings4,
    NewWindowRequestedEventHandler,
};
use windows::core::{Interface, BOOL, HSTRING, PWSTR};

pub fn configure(window: &WebviewWindow, session: Arc<Session>) -> tauri::Result<()> {
    let app = window.app_handle().clone();
    window.with_webview(move |platform| {
        // SAFETY: Tauri calls this on the WebView2 apartment thread. All COM objects remain
        // on it and all output strings are freed by take_pwstr.
        let result = unsafe { apply(platform.controller(), session) };
        if result.is_err() {
            app.exit(5);
        }
    })
}

unsafe fn apply(
    controller: webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller,
    session: Arc<Session>,
) -> windows::core::Result<()> {
    let browser = controller.CoreWebView2()?;
    let settings = browser.Settings()?;
    settings.SetAreHostObjectsAllowed(false)?;
    settings.SetIsWebMessageEnabled(false)?;
    let privacy: ICoreWebView2Settings4 = settings.cast()?;
    privacy.SetIsPasswordAutosaveEnabled(false)?;
    privacy.SetIsGeneralAutofillEnabled(false)?;

    let mut token = 0;
    browser.add_NewWindowRequested(
        &NewWindowRequestedEventHandler::create(Box::new(move |view, args| {
            let (Some(view), Some(args)) = (view, args) else {
                return Ok(());
            };
            args.SetHandled(true)?;
            let mut user = BOOL::default();
            args.IsUserInitiated(&mut user)?;
            if !user.as_bool() || !session.is_ready() {
                return Ok(());
            }
            let mut raw = PWSTR::null();
            view.Source(&mut raw)?;
            let Ok(from) = Url::parse(&take_pwstr(raw)) else {
                return Ok(());
            };
            let mut target = PWSTR::null();
            args.Uri(&mut target)?;
            let Ok(url) = Url::parse(&take_pwstr(target)) else {
                return Ok(());
            };
            match session.site().popup(&from, &url) {
                Popup::SameWindow => view.Navigate(&HSTRING::from(url.as_str()))?,
                Popup::Ark => {
                    let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
                }
                Popup::Block => {}
            }
            Ok(())
        })),
        &mut token,
    )?;
    Ok(())
}
