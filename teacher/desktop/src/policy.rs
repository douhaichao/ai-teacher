use crate::service::{PORT, TEST_PORT};
use tauri::Url;

use std::sync::OnceLock;

static ONLINE: OnceLock<String> = OnceLock::new();

// Keep only the destination. Every field is checked, including duplicate names.
struct OriginProfile;
impl<'de> serde::de::Visitor<'de> for OriginProfile {
    type Value = Option<String>;
    fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("deployment settings")
    }
    fn visit_map<A: serde::de::MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
        let allowed = ["TEACHER_ORIGIN",
            "TEACHER_PAYMENT_URL",
            "TEACHER_PAYMENT_HOST",
            "TEACHER_OPERATOR",
            "TEACHER_CONTACT",
            "TEACHER_PAYMENT_SECRET",
            "TEACHER_PROMOTION_FILE",
            "DT_SOLO_KEY",
            "DT_SOLO_USE_CLASSROOM",
            "DT_SOLO_VAULT_KEY",
            "DT_REASON_MYSQL_FILE",
            "DT_REASON_MYSQL_TUNNEL",
            "DT_REASON_MYSQL_TLS",
            "DT_CLOUD_ENV",
            "DT_CLOUD_CONFIG",
            "DT_MYSQL_PUBLIC",
            "DT_MYSQL_PRIVATE",
            "DT_MYSQL_PORT",
            "DT_MYSQL_CA",
            "DT_MYSQL_USER",
            "DT_MYSQL_PASSWORD",
            "DT_MYSQL_DATABASE",
            "DT_OSS_REGION",
            "DT_OSS_PRIVATE_BUCKET",
            "DT_OSS_ID",
            "DT_OSS_SECRET",
            "TEACHER_NATIVE_USERS",
            "TEACHER_REGISTER"];
        let mut seen = std::collections::HashSet::new();
        let mut origin = None;
        while let Some((name, value)) = map.next_entry::<String, String>()? {
            if !allowed.contains(&name.as_str()) || !seen.insert(name.clone()) ||
                value.is_empty() || value.contains('\0') || value.starts_with("INVALID_") {
                return Err(serde::de::Error::custom("invalid deployment settings"));
            }
            if name == "TEACHER_ORIGIN" { origin = Some(value); }
        }
        Ok(origin)
    }
}

fn linked(meta: &std::fs::Metadata) -> bool {
    #[cfg(windows)] {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes() & 0x400 != 0
    }
    #[cfg(not(windows))] { meta.is_symlink() }
}

fn configured_origin() -> Option<String> {
    use std::{env, fs, io::Read};
    let home = match env::var_os("TEACHER_HOME") {
        Some(v) if !v.is_empty() => std::path::PathBuf::from(v),
        Some(_) => return None,
        None => env::home_dir()?.join(".ai-teacher"),
    };
    if fs::symlink_metadata(&home).is_ok_and(|m| linked(&m)) { return None; }
    let path = home.join("deployment.json");
    let mut from_file = None;
    match fs::symlink_metadata(&path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
        Ok(m) if m.is_file() && !linked(&m) && m.len() < 131072 => {
            let file = fs::File::open(&path).ok()?;
            #[cfg(windows)] {
                use std::os::windows::io::AsRawHandle;
                use windows::Win32::{Foundation::HANDLE, Storage::FileSystem::*};
                let mut info = BY_HANDLE_FILE_INFORMATION::default();
                // The file owns the handle throughout this metadata-only call.
                unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info).ok()?; }
                if info.nNumberOfLinks != 1 { return None; }
            }
            #[cfg(unix)] {
                use std::os::unix::fs::MetadataExt;
                if m.nlink() != 1 || m.mode() & 0o077 != 0 { return None; }
            }
            let mut text = String::new();
            file.take(131072).read_to_string(&mut text).ok()?;
            if text.len() >= 131072 { return None; }
            let mut de = serde_json::Deserializer::from_str(text.trim_start_matches('\u{feff}'));
            from_file = serde::Deserializer::deserialize_map(&mut de, OriginProfile).ok()?;
            de.end().ok()?;
        }
        _ => return None,
    }
    match env::var("TEACHER_ORIGIN") {
        Ok(value) => Some(value),
        Err(env::VarError::NotPresent) => from_file,
        _ => None,
    }
}

pub fn configure_online() -> bool {
    let Some(value) = configured_origin() else { return false };
    let Ok(url) = Url::parse(&value) else { return false };
    let Some(host) = url.domain() else { return false };
    if url.scheme() != "https" || url.port().is_some() || !url.username().is_empty()
        || url.password().is_some() || !host.contains('.') || host.ends_with('.')
        || host.split('.').any(|part| part.is_empty() || part.len() > 63 || part.starts_with('-') || part.ends_with('-')
            || !part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
        || host.ends_with(".invalid") || host.ends_with(".localhost")
        || ["example.org","example.net","example.com"].iter().any(|s| host == *s || host.ends_with(&format!(".{s}")))
        || host.ends_with(".test") || host.ends_with(".example")
        || value != format!("https://{host}") {
        return false;
    }
    ONLINE.set(value).is_ok()
}

fn online_origin() -> &'static str {
    #[cfg(test)]
    { "https://study.invalid" }
    #[cfg(not(test))]
    { ONLINE.get().map(String::as_str).unwrap_or("") }
}

#[derive(Copy, Clone, Debug, PartialEq, Eq)]
pub enum Site {
    Local,
    Test,
    Online,
}

impl Site {
    pub fn for_mode(online: bool, port: u16) -> Self {
        if online {
            Self::Online
        } else if port == TEST_PORT {
            Self::Test
        } else {
            Self::Local
        }
    }
    pub fn origin(self) -> &'static str {
        match self {
            Self::Local => "http://127.0.0.1:3783",
            Self::Test => "http://127.0.0.1:49373",
            Self::Online => online_origin(),
        }
    }
    pub fn home(self) -> Url {
        Url::parse(&format!("{}/?app=1", self.origin())).unwrap()
    }
    pub fn allows(self, url: &Url) -> bool {
        if self == Self::Online {
            return !online_origin().is_empty()
                && url.username().is_empty() && url.password().is_none()
                && url.scheme() == "https" && url.port().is_none()
                && url.host_str() == online_origin().strip_prefix("https://");
        }
        url.username().is_empty()
            && url.password().is_none()
            && matches!(
                (self, url.scheme(), url.host_str(), url.port()),
                (Self::Local, "http", Some("127.0.0.1"), Some(PORT))
                    | (Self::Test, "http", Some("127.0.0.1"), Some(TEST_PORT))
            )
    }
    pub fn download(self, url: &Url) -> bool {
        self.allows(url)
            || (url.scheme() == "blob"
                && url
                    .path()
                    .strip_prefix(self.origin())
                    .is_some_and(|p| p.starts_with('/')))
    }

    pub fn popup(self, from: &Url, url: &Url) -> Popup {
        if !self.allows(from) {
            return Popup::Block;
        }
        if self.allows(url) {
            return Popup::SameWindow;
        }
        if matches!(from.path(), "/" | "/account")
            && matches!(
                url.as_str(),
                "https://console.volcengine.com/auth/signup"
                    | "https://ark.volcengine.com/region:cn-beijing/overview"
                    | "https://ark.volcengine.com/region:cn-beijing/openManagement"
                    | "https://ark.volcengine.com/region:cn-beijing/apiKey"
            )
        {
            return Popup::Ark;
        }
        Popup::Block
    }
}

#[derive(PartialEq, Eq, Debug)]
pub enum Popup {
    SameWindow,
    Ark,
    Block,
}

pub fn splash(url: &Url) -> bool {
    matches!(
        url.as_str(),
        "http://tauri.localhost/index.html"
            | "tauri://localhost/index.html"
            | "http://tauri.localhost/"
            | "tauri://localhost/"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    fn parse(url: &str) -> Url {
        Url::parse(url).unwrap()
    }

    #[test]
    fn only_selected_site_is_navigable() {
        for site in [Site::Local, Site::Test, Site::Online] {
            assert!(site.allows(&site.home()));
            for other in [Site::Local, Site::Test, Site::Online] {
                assert_eq!(site.allows(&other.home()), site == other);
            }
            for address in [
                "http://localhost:3783",
                "http://127.0.0.1:18814",
                "http://study.invalid",
                "https://study.invalid:444",
                "https://study.invalid.example.com",
                "https://name@study.invalid",
                "file:///test",
                "data:text/plain,test",
                "javascript:void(0)",
            ] {
                assert!(!site.allows(&parse(address)));
            }
        }
    }

    #[test]
    fn allow_only_exact_guide_links_from_settings() {
        let site = Site::Local;
        let guide = parse("https://ark.volcengine.com/region:cn-beijing/apiKey");
        assert_eq!(site.popup(&site.home(), &guide), Popup::Ark);
        assert_eq!(
            site.popup(&site.home().join("account#personal").unwrap(), &guide),
            Popup::Ark
        );
        assert_eq!(
            site.popup(&site.home().join("chat").unwrap(), &guide),
            Popup::Block
        );
        assert_eq!(
            site.popup(&site.home(), &guide.join("?other").unwrap()),
            Popup::Block
        );
        assert_eq!(site.popup(&Site::Online.home(), &guide), Popup::Block);
        assert_eq!(
            site.popup(&site.home(), &site.home().join("chat").unwrap()),
            Popup::SameWindow
        );
    }

    #[test]
    fn downloads_cannot_cross_sites() {
        assert!(Site::Local.download(&parse("blob:http://127.0.0.1:3783/123")));
        assert!(!Site::Local.download(&parse("blob:http://127.0.0.1:37830/123")));
        assert!(!Site::Local.download(&parse("blob:https://study.invalid/123")));
        assert!(Site::Online.download(&parse("https://study.invalid/files/document.pdf")));
        assert!(!Site::Online.download(&parse("file:///file.txt")));
    }
}
