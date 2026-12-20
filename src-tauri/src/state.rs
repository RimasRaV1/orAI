use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

pub const PRESET_OPTIONS: &[(&str, &str)] = &[
    ("calm-sun", "Giedra ramybė"),
    ("summer-heat", "Vasaros kaitra"),
    ("morning-fog", "Rūko rytas"),
    ("fine-drizzle", "Smulki dulksna"),
    ("heavy-downpour", "Smarki liūtis"),
    ("freezing-rain", "Lijundra ir šerkšnas"),
    ("hail-squall", "Krušos škvalas"),
    ("arctic-freeze", "Speigas ir snygis"),
    ("geomagnetic-aurora", "Geomagnetinė audra"),
    ("night-storm", "Naktinė audra"),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DesktopViewMode {
    #[serde(rename = "wallpaper-clean")]
    WallpaperClean,
    #[serde(rename = "wallpaper-center")]
    WallpaperCenter,
    #[serde(rename = "wallpaper-hud")]
    WallpaperHud,
}

impl Default for DesktopViewMode {
    fn default() -> Self {
        Self::WallpaperCenter
    }
}

impl DesktopViewMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::WallpaperClean => "wallpaper-clean",
            Self::WallpaperCenter => "wallpaper-center",
            Self::WallpaperHud => "wallpaper-hud",
        }
    }

    pub fn query_value(self) -> &'static str {
        match self {
            Self::WallpaperClean => "clean",
            Self::WallpaperCenter => "center",
            Self::WallpaperHud => "hud",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "clean" | "wallpaper-clean" => Some(Self::WallpaperClean),
            "center" | "wallpaper-center" => Some(Self::WallpaperCenter),
            "hud" | "wallpaper-hud" => Some(Self::WallpaperHud),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preferences {
    #[serde(default)]
    pub desktop_view: DesktopViewMode,
    #[serde(default)]
    pub show_on_all_screens: bool,
    #[serde(default)]
    pub previous_screensaver: Option<String>,
    #[serde(default)]
    pub previous_screensaver_active: Option<String>,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            desktop_view: DesktopViewMode::WallpaperCenter,
            show_on_all_screens: false,
            previous_screensaver: None,
            previous_screensaver_active: None,
        }
    }
}

impl Preferences {
    fn file_path(app: &AppHandle) -> Option<PathBuf> {
        let dir = app.path().app_config_dir().ok()?;
        Some(dir.join("preferences.json"))
    }

    pub fn load(app: &AppHandle) -> Self {
        let Some(path) = Self::file_path(app) else {
            return Self::default();
        };
        let Ok(raw) = fs::read_to_string(path) else {
            return Self::default();
        };
        serde_json::from_str(&raw).unwrap_or_default()
    }

    pub fn save(&self, app: &AppHandle) {
        let Some(path) = Self::file_path(app) else {
            return;
        };
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(serialized) = serde_json::to_string_pretty(self) {
            let tmp = path.with_extension("json.tmp");
            if fs::write(&tmp, serialized).is_ok() {
                let _ = fs::rename(&tmp, &path);
            }
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct AtmosphereTelemetry {
    pub is_playing: bool,
    pub location_name: String,
    pub temperature: Option<f64>,
    pub condition_label: String,
    pub sound_label_lt: String,
    pub source: String,
    pub preset_id: Option<String>,
    #[allow(dead_code)]
    pub desktop_mode: String,
    pub season_label_lt: String,
    pub surface_cover_label_lt: String,
}

impl AtmosphereTelemetry {
    pub fn format_summary(&self) -> String {
        if self.location_name.trim().is_empty() {
            return "Kraunama atmosfera...".to_string();
        }

        let mut parts: Vec<String> = vec![self.location_name.clone()];

        if let Some(temp) = self.temperature {
            if temp.is_finite() {
                let normalized = if temp.abs() < 0.05 { 0.0 } else { temp };
                parts.push(format!("{:.1}°C", normalized));
            }
        }

        let cover = self.surface_cover_label_lt.trim();
        let season = self.season_label_lt.trim();
        if !cover.is_empty() && cover.to_lowercase() != "sausa danga" {
            parts.push(cover.to_string());
        } else if !season.is_empty() {
            parts.push(season.to_string());
        }

        if !self.sound_label_lt.trim().is_empty() {
            parts.push(self.sound_label_lt.trim().to_string());
        } else if !self.condition_label.trim().is_empty() {
            parts.push(self.condition_label.trim().to_string());
        }

        parts.join(" · ")
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type")]
pub enum DesktopMessage {
    #[serde(rename = "ready")]
    Ready,

    #[serde(rename = "state")]
    State {
        #[serde(rename = "isPlaying", default)]
        is_playing: bool,
        #[serde(rename = "locationName", default)]
        location_name: String,
        #[serde(default)]
        temperature: Option<f64>,
        #[serde(rename = "conditionLabel", default)]
        condition_label: String,
        #[serde(rename = "soundLabelLt", default)]
        sound_label_lt: String,
        #[serde(default)]
        source: String,
        #[serde(rename = "presetId", default)]
        preset_id: Option<String>,
        #[serde(rename = "desktopMode", default)]
        desktop_mode: String,
        #[serde(rename = "seasonLabelLt", default)]
        season_label_lt: String,
        #[serde(rename = "surfaceCoverLabelLt", default)]
        surface_cover_label_lt: String,
    },

    #[serde(rename = "exitControl")]
    ExitControl,

    #[serde(rename = "setDesktopView")]
    SetDesktopView { view: String },

    #[serde(rename = "syncSecondary")]
    SyncSecondary { snapshot: serde_json::Value },

    #[serde(rename = "language")]
    Language {
        #[allow(dead_code)]
        #[serde(default)]
        language: String,
    },
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_desktop_view_modes() {
        assert_eq!(DesktopViewMode::parse("clean"), Some(DesktopViewMode::WallpaperClean));
        assert_eq!(DesktopViewMode::parse("wallpaper-center"), Some(DesktopViewMode::WallpaperCenter));
        assert_eq!(DesktopViewMode::parse("HUD"), Some(DesktopViewMode::WallpaperHud));
        assert_eq!(DesktopViewMode::parse("invalid"), None);
    }

    #[test]
    fn formats_status_summary_matching_macos() {
        let mut telemetry = AtmosphereTelemetry::default();
        assert_eq!(telemetry.format_summary(), "Kraunama atmosfera...");

        telemetry.location_name = "Šiauliai".to_string();
        telemetry.temperature = Some(-0.02);
        telemetry.season_label_lt = "Žiema".to_string();
        telemetry.surface_cover_label_lt = "Sausa danga".to_string();
        telemetry.condition_label = "Giedra".to_string();
        assert_eq!(telemetry.format_summary(), "Šiauliai · 0.0°C · Žiema · Giedra");

        telemetry.surface_cover_label_lt = "Sniegas 12 cm".to_string();
        telemetry.sound_label_lt = "Sniego šnaresys".to_string();
        assert_eq!(
            telemetry.format_summary(),
            "Šiauliai · 0.0°C · Sniegas 12 cm · Sniego šnaresys"
        );
    }
}
