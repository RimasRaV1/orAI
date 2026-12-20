use crate::tray::TrayController;
use serde::Deserialize;
use std::cmp::Ordering;
use std::sync::atomic::{AtomicBool, Ordering as AtomicOrdering};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

pub const REPO_SLUG: &str = "RimasRaV1/orAI";
pub const RELEASES_PAGE_URL: &str = "https://github.com/RimasRaV1/orAI/releases";
pub const RELEASES_API_URL: &str = "https://api.github.com/repos/RimasRaV1/orAI/releases?per_page=10";
pub const CURRENT_VERSION: &str = "1.0.0-beta.5";

static CHECK_IN_PROGRESS: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedVersion {
    pub major: u32,
    pub minor: u32,
    pub patch: u32,
    /// `None` means stable release (higher than any `Some(beta)` of the same major.minor.patch).
    pub beta: Option<u32>,
}

impl ParsedVersion {
    pub fn parse(raw: &str) -> Option<Self> {
        let trimmed = raw.trim();
        let stripped = trimmed
            .strip_prefix("v")
            .or_else(|| trimmed.strip_prefix("V"))
            .unwrap_or(trimmed);
        let (core, pre) = match stripped.split_once('-') {
            Some((c, p)) => (c, Some(p)),
            None => (stripped, None),
        };
        let mut parts = core.split('.');
        let major = parts.next()?.parse::<u32>().ok()?;
        let minor = parts.next()?.parse::<u32>().ok()?;
        let patch = parts.next()?.parse::<u32>().ok()?;
        if parts.next().is_some() {
            return None;
        }
        let beta = match pre {
            None => None,
            Some(p) => {
                let digits = p
                    .strip_prefix("beta.")
                    .or_else(|| p.strip_prefix("Beta."))
                    .or_else(|| p.strip_prefix("rc."))
                    .unwrap_or(p);
                let num = digits
                    .chars()
                    .take_while(|c| c.is_ascii_digit())
                    .collect::<String>()
                    .parse::<u32>()
                    .ok()?;
                Some(num)
            }
        };
        Some(Self {
            major,
            minor,
            patch,
            beta,
        })
    }
}

impl Ord for ParsedVersion {
    fn cmp(&self, other: &Self) -> Ordering {
        (self.major, self.minor, self.patch)
            .cmp(&(other.major, other.minor, other.patch))
            .then_with(|| match (self.beta, other.beta) {
                (None, None) => Ordering::Equal,
                (None, Some(_)) => Ordering::Greater,
                (Some(_), None) => Ordering::Less,
                (Some(a), Some(b)) => a.cmp(&b),
            })
    }
}

impl PartialOrd for ParsedVersion {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

pub fn is_newer_version(remote: &str, current: &str) -> bool {
    match (ParsedVersion::parse(remote), ParsedVersion::parse(current)) {
        (Some(r), Some(c)) => r > c,
        _ => false,
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpdateRelease {
    pub version: String,
    pub release_url: String,
    pub download_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    html_url: String,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
}

fn is_allowed_repo_url(url: &str) -> bool {
    url.starts_with("https://github.com/RimasRaV1/orAI/")
}

pub fn select_windows_update(json_body: &str, current_version: &str) -> Result<Option<UpdateRelease>, String> {
    let releases: Vec<GitHubRelease> =
        serde_json::from_str(json_body).map_err(|e| format!("JSON klaida: {e}"))?;

    let mut best: Option<(ParsedVersion, UpdateRelease)> = None;

    for rel in releases {
        if rel.draft {
            continue;
        }
        let tag_lower = rel.tag_name.to_ascii_lowercase();
        if tag_lower.starts_with("android-") {
            continue;
        }
        let Some(parsed) = ParsedVersion::parse(&rel.tag_name) else {
            continue;
        };

        // Check if this release has a Windows installer asset (.msi or .exe)
        let msi = rel
            .assets
            .iter()
            .find(|a| a.name.to_ascii_lowercase().ends_with(".msi"));
        let exe = rel
            .assets
            .iter()
            .find(|a| a.name.to_ascii_lowercase().ends_with(".exe"));
        let has_only_non_windows_assets = !rel.assets.is_empty()
            && msi.is_none()
            && exe.is_none()
            && rel
                .assets
                .iter()
                .all(|a| a.name.to_ascii_lowercase().ends_with(".apk") || a.name.to_ascii_lowercase().ends_with(".txt"));
        if has_only_non_windows_assets {
            continue;
        }

        if !is_newer_version(&rel.tag_name, current_version) {
            continue;
        }

        let download_url = msi
            .or(exe)
            .map(|a| a.browser_download_url.clone())
            .filter(|u| is_allowed_repo_url(u));

        let release_url = if is_allowed_repo_url(&rel.html_url) {
            rel.html_url.clone()
        } else {
            RELEASES_PAGE_URL.to_string()
        };

        let candidate = UpdateRelease {
            version: rel.tag_name.trim_start_matches(['v', 'V']).to_string(),
            release_url,
            download_url,
        };

        if best.as_ref().map(|(v, _)| parsed > *v).unwrap_or(true) {
            best = Some((parsed, candidate));
        }
    }

    Ok(best.map(|(_, r)| r))
}

fn fetch_releases_json() -> Result<String, String> {
    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(8))
        .timeout_read(Duration::from_secs(12))
        .build();

    let response = agent
        .get(RELEASES_API_URL)
        .set("User-Agent", &format!("orAI-Windows/{CURRENT_VERSION}"))
        .set("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| format!("{e}"))?;

    response.into_string().map_err(|e| format!("{e}"))
}

pub fn check_for_updates(app: &AppHandle, interactive: bool) {
    if CHECK_IN_PROGRESS
        .compare_exchange(false, true, AtomicOrdering::SeqCst, AtomicOrdering::SeqCst)
        .is_err()
    {
        return;
    }

    if interactive {
        if let Some(tray) = app.try_state::<TrayController>() {
            tray.update_check_label("Tikrinami atnaujinimai...", false);
        }
    }

    let app_handle = app.clone();
    std::thread::Builder::new()
        .name("orai-updates".to_string())
        .spawn(move || {
            let outcome = fetch_releases_json().and_then(|body| select_windows_update(&body, CURRENT_VERSION));
            CHECK_IN_PROGRESS.store(false, AtomicOrdering::SeqCst);

            match outcome {
                Ok(Some(update)) => {
                    if let Some(tray) = app_handle.try_state::<TrayController>() {
                        tray.update_check_label(
                            &format!("Yra nauja versija · v{}", update.version),
                            true,
                        );
                    }
                    if interactive {
                        let msg = format!(
                            "Rasta nauja orAI versija: v{} (dabartinė: {}).\n\nAr norite atverti atsisiuntimo puslapį ({})?",
                            update.version, CURRENT_VERSION, REPO_SLUG
                        );
                        if ask_yes_no("orAI atnaujinimas", &msg, false) {
                            let url = update.download_url.as_deref().unwrap_or(&update.release_url);
                            let _ = app_handle.opener().open_url(url, None::<&str>);
                        }
                    }
                }
                Ok(None) => {
                    if let Some(tray) = app_handle.try_state::<TrayController>() {
                        tray.update_check_label(
                            &format!("Tikrinti atnaujinimus (v{CURRENT_VERSION})"),
                            true,
                        );
                    }
                    if interactive {
                        let msg = format!(
                            "Naudojate naujausią orAI versiją (v{}).\n\nRepozitorija: {}",
                            CURRENT_VERSION, RELEASES_PAGE_URL
                        );
                        show_info("orAI atnaujinimai", &msg);
                    }
                }
                Err(_) => {
                    if let Some(tray) = app_handle.try_state::<TrayController>() {
                        tray.update_check_label(
                            &format!("Tikrinti atnaujinimus (v{CURRENT_VERSION})"),
                            true,
                        );
                    }
                    if interactive {
                        let msg = format!(
                            "Nepavyko patikrinti atnaujinimų. Patikrinkite interneto ryšį.\n\nAr norite atverti {} naršyklėje?",
                            RELEASES_PAGE_URL
                        );
                        if ask_yes_no("orAI atnaujinimai", &msg, true) {
                            let _ = app_handle.opener().open_url(RELEASES_PAGE_URL, None::<&str>);
                        }
                    }
                }
            }
        })
        .ok();
}

pub fn schedule_startup_check(app: &AppHandle) {
    let app_handle = app.clone();
    std::thread::Builder::new()
        .name("orai-startup-update-check".to_string())
        .spawn(move || {
            std::thread::sleep(Duration::from_secs(12));
            check_for_updates(&app_handle, false);
        })
        .ok();
}

#[cfg(windows)]
fn to_wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn show_info(title: &str, message: &str) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, MB_ICONINFORMATION, MB_OK, MB_SETFOREGROUND,
    };
    let w_title = to_wide(title);
    let w_msg = to_wide(message);
    unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            w_msg.as_ptr(),
            w_title.as_ptr(),
            MB_OK | MB_ICONINFORMATION | MB_SETFOREGROUND,
        );
    }
}

#[cfg(windows)]
fn ask_yes_no(title: &str, message: &str, warning: bool) -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        MessageBoxW, IDYES, MB_ICONINFORMATION, MB_ICONWARNING, MB_SETFOREGROUND, MB_YESNO,
    };
    let w_title = to_wide(title);
    let w_msg = to_wide(message);
    let icon = if warning {
        MB_ICONWARNING
    } else {
        MB_ICONINFORMATION
    };
    let res = unsafe {
        MessageBoxW(
            std::ptr::null_mut(),
            w_msg.as_ptr(),
            w_title.as_ptr(),
            MB_YESNO | icon | MB_SETFOREGROUND,
        )
    };
    res == IDYES
}

#[cfg(not(windows))]
fn show_info(_title: &str, _message: &str) {}

#[cfg(not(windows))]
fn ask_yes_no(_title: &str, _message: &str, _warning: bool) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_and_beta_versions() {
        assert!(is_newer_version("v1.0.0-beta.6", "1.0.0-beta.5"));
        assert!(is_newer_version("v1.0.0", "1.0.0-beta.5"));
        assert!(is_newer_version("1.0.1", "1.0.0"));
        assert!(!is_newer_version("v1.0.0-beta.5", "1.0.0-beta.5"));
        assert!(!is_newer_version("v1.0.0-beta.4", "1.0.0-beta.5"));
        assert!(!is_newer_version("v1.0.0-beta.9", "1.0.0"));
    }

    #[test]
    fn selects_newest_windows_release_and_ignores_android_tags() {
        let json = r#"[
            {
                "tag_name": "android-v0.1.0-beta.9",
                "draft": false,
                "html_url": "https://github.com/RimasRaV1/orAI/releases/tag/android-v0.1.0-beta.9",
                "assets": [
                    { "name": "orAI-Live-Wallpaper.apk", "browser_download_url": "https://github.com/RimasRaV1/orAI/releases/download/android-v0.1.0-beta.9/orAI-Live-Wallpaper.apk" }
                ]
            },
            {
                "tag_name": "v1.0.0-beta.6",
                "draft": false,
                "html_url": "https://github.com/RimasRaV1/orAI/releases/tag/v1.0.0-beta.6",
                "assets": [
                    { "name": "orAI_1.0.0_x64_en-US.msi", "browser_download_url": "https://github.com/RimasRaV1/orAI/releases/download/v1.0.0-beta.6/orAI_1.0.0_x64_en-US.msi" }
                ]
            }
        ]"#;

        let found = select_windows_update(json, "1.0.0-beta.5")
            .expect("valid json")
            .expect("should detect beta.6");
        assert_eq!(found.version, "1.0.0-beta.6");
        assert!(found
            .download_url
            .as_deref()
            .unwrap()
            .ends_with(".msi"));

        let empty = select_windows_update("[]", "1.0.0-beta.5").expect("empty list ok");
        assert!(empty.is_none());
    }
}
