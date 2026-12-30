use crate::service::{PORT, TEST_PORT};
use tauri::Url;

pub const ONLINE: &str = "https://s.xiats.com";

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
            Self::Online => ONLINE,
        }
    }
    pub fn home(self) -> Url {
        Url::parse(&format!("{}/?app=1", self.origin())).unwrap()
    }
    pub fn allows(self, url: &Url) -> bool {
        url.username().is_empty()
            && url.password().is_none()
            && matches!(
                (self, url.scheme(), url.host_str(), url.port()),
                (Self::Online, "https", Some("s.xiats.com"), None)
                    | (Self::Local, "http", Some("127.0.0.1"), Some(PORT))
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
                "http://s.xiats.com",
                "https://s.xiats.com:444",
                "https://s.xiats.com.example.com",
                "https://name@s.xiats.com",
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
        assert!(!Site::Local.download(&parse("blob:https://s.xiats.com/123")));
        assert!(Site::Online.download(&parse("https://s.xiats.com/files/document.pdf")));
        assert!(!Site::Online.download(&parse("file:///file.txt")));
    }
}
