use crate::state::{AtmosphereTelemetry, DesktopViewMode, PRESET_OPTIONS};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::image::Image;
use tauri::menu::{
    CheckMenuItem, CheckMenuItemBuilder, MenuBuilder, MenuItem, MenuItemBuilder,
    PredefinedMenuItem, SubmenuBuilder,
};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{AppHandle, Wry};

const TRAY_ICON_IDLE: &[u8] = include_bytes!("../icons/tray-idle.png");
const TRAY_ICON_PLAYING: &[u8] = include_bytes!("../icons/tray-playing.png");

pub const MENU_OPEN_SOURCE: &str = "open_weather_source";
pub const MENU_TOGGLE_PLAY: &str = "toggle_play";
pub const MENU_TOGGLE_CONTROL: &str = "toggle_control";
pub const MENU_VIEW_CLEAN: &str = "view_clean";
pub const MENU_VIEW_CENTER: &str = "view_center";
pub const MENU_VIEW_HUD: &str = "view_hud";
pub const MENU_LIVE_WEATHER: &str = "live_weather";
pub const MENU_ALL_SCREENS: &str = "all_screens";
pub const MENU_SCREENSAVER: &str = "screensaver";
pub const MENU_AUTOSTART: &str = "autostart";
pub const MENU_CHECK_UPDATES: &str = "check_updates";
pub const MENU_QUIT: &str = "quit";
pub const MENU_PRESET_PREFIX: &str = "preset:";

struct TrayHandles {
    tray_icon: TrayIcon<Wry>,
    status_header: MenuItem<Wry>,
    play_toggle: MenuItem<Wry>,
    control_mode: MenuItem<Wry>,
    clean_view: CheckMenuItem<Wry>,
    center_view: CheckMenuItem<Wry>,
    hud_view: CheckMenuItem<Wry>,
    live_weather: CheckMenuItem<Wry>,
    presets: HashMap<String, CheckMenuItem<Wry>>,
    all_screens: CheckMenuItem<Wry>,
    screensaver: CheckMenuItem<Wry>,
    autostart: CheckMenuItem<Wry>,
    check_updates: MenuItem<Wry>,
    last_playing_icon: Option<bool>,
}

pub struct TrayController {
    handles: Mutex<TrayHandles>,
}

impl TrayController {
    pub fn create<F>(
        app: &AppHandle,
        desktop_view: DesktopViewMode,
        show_on_all_screens: bool,
        screensaver_enabled: bool,
        autostart_enabled: bool,
        on_menu_id: F,
    ) -> tauri::Result<Self>
    where
        F: Fn(&AppHandle, &str) + Send + Sync + 'static,
    {
        let status_header = MenuItemBuilder::with_id("status_header", "Kraunama atmosfera...")
            .enabled(false)
            .build(app)?;

        let open_source =
            MenuItemBuilder::with_id(MENU_OPEN_SOURCE, "Orų duomenys · Open-Meteo").build(app)?;

        let play_toggle =
            MenuItemBuilder::with_id(MENU_TOGGLE_PLAY, "Groti atmosferą").build(app)?;

        let control_mode = MenuItemBuilder::with_id(
            MENU_TOGGLE_CONTROL,
            "Atverti reguliavimą (Ctrl+Shift+O)",
        )
        .build(app)?;

        let view_section = MenuItemBuilder::with_id("view_section", "Darbalaukio vaizdas")
            .enabled(false)
            .build(app)?;

        let clean_view =
            CheckMenuItemBuilder::with_id(MENU_VIEW_CLEAN, "Tik švari vizualizacija (Fokusas)")
                .checked(desktop_view == DesktopViewMode::WallpaperClean)
                .build(app)?;

        let center_view =
            CheckMenuItemBuilder::with_id(MENU_VIEW_CENTER, "Centrinis vaizdas (be fono)")
                .checked(desktop_view == DesktopViewMode::WallpaperCenter)
                .build(app)?;

        let hud_view =
            CheckMenuItemBuilder::with_id(MENU_VIEW_HUD, "Kompaktiškas rodiklis kampe")
                .checked(desktop_view == DesktopViewMode::WallpaperHud)
                .build(app)?;

        let live_weather =
            CheckMenuItemBuilder::with_id(MENU_LIVE_WEATHER, "Gyvi orai (reali prognozė)")
                .checked(true)
                .build(app)?;

        let mut scenarios_builder = SubmenuBuilder::with_id(app, "scenarios", "Greiti scenarijai")
            .item(&live_weather)
            .separator();

        let mut presets = HashMap::with_capacity(PRESET_OPTIONS.len());
        for &(id, title) in PRESET_OPTIONS {
            let item = CheckMenuItemBuilder::with_id(format!("{MENU_PRESET_PREFIX}{id}"), title)
                .checked(false)
                .build(app)?;
            scenarios_builder = scenarios_builder.item(&item);
            presets.insert(id.to_string(), item);
        }
        let scenarios_submenu = scenarios_builder.build()?;

        let all_screens =
            CheckMenuItemBuilder::with_id(MENU_ALL_SCREENS, "Rodyti visuose ekranuose")
                .checked(show_on_all_screens)
                .build(app)?;

        let screensaver = CheckMenuItemBuilder::with_id(
            MENU_SCREENSAVER,
            "Veikti ir kaip ekrano užsklanda",
        )
        .checked(screensaver_enabled)
        .build(app)?;

        let autostart = CheckMenuItemBuilder::with_id(MENU_AUTOSTART, "Paleisti kartu su Windows")
            .checked(autostart_enabled)
            .build(app)?;

        let check_updates = MenuItemBuilder::with_id(
            MENU_CHECK_UPDATES,
            format!("Tikrinti atnaujinimus (v{})", crate::updates::CURRENT_VERSION),
        )
        .build(app)?;

        let quit_item = MenuItemBuilder::with_id(MENU_QUIT, "Išeiti iš orAI").build(app)?;

        let sep1 = PredefinedMenuItem::separator(app)?;
        let sep2 = PredefinedMenuItem::separator(app)?;
        let sep3 = PredefinedMenuItem::separator(app)?;

        let menu = MenuBuilder::new(app)
            .item(&status_header)
            .item(&open_source)
            .item(&play_toggle)
            .item(&control_mode)
            .item(&sep1)
            .item(&view_section)
            .item(&clean_view)
            .item(&center_view)
            .item(&hud_view)
            .item(&scenarios_submenu)
            .item(&sep2)
            .item(&all_screens)
            .item(&screensaver)
            .item(&autostart)
            .item(&sep3)
            .item(&check_updates)
            .item(&quit_item)
            .build()?;

        let idle_icon = Image::from_bytes(TRAY_ICON_IDLE)?;

        let tray_icon = TrayIconBuilder::with_id("orai-tray")
            .icon(idle_icon)
            .tooltip("orAI")
            .menu(&menu)
            .show_menu_on_left_click(true)
            .on_menu_event(move |app, event| {
                on_menu_id(app, event.id().as_ref());
            })
            .build(app)?;

        Ok(Self {
            handles: Mutex::new(TrayHandles {
                tray_icon,
                status_header,
                play_toggle,
                control_mode,
                clean_view,
                center_view,
                hud_view,
                live_weather,
                presets,
                all_screens,
                screensaver,
                autostart,
                check_updates,
                last_playing_icon: Some(false),
            }),
        })
    }

    pub fn update_telemetry(&self, telemetry: &AtmosphereTelemetry) {
        let Ok(mut h) = self.handles.lock() else {
            return;
        };

        let summary = telemetry.format_summary();
        let _ = h.status_header.set_text(&summary);

        let tooltip = if telemetry.location_name.trim().is_empty() {
            "orAI".to_string()
        } else {
            format!("orAI - {summary}")
        };
        let _ = h.tray_icon.set_tooltip(Some(&tooltip));

        let play_label = if telemetry.is_playing {
            "Pristabdyti garsą"
        } else {
            "Groti atmosferą"
        };
        let _ = h.play_toggle.set_text(play_label);

        if h.last_playing_icon != Some(telemetry.is_playing) {
            let bytes = if telemetry.is_playing {
                TRAY_ICON_PLAYING
            } else {
                TRAY_ICON_IDLE
            };
            if let Ok(img) = Image::from_bytes(bytes) {
                let _ = h.tray_icon.set_icon(Some(img));
                h.last_playing_icon = Some(telemetry.is_playing);
            }
        }

        let is_simulation = telemetry.source == "simulation";
        let _ = h.live_weather.set_checked(!is_simulation);
        for (preset_id, item) in &h.presets {
            let active = is_simulation && telemetry.preset_id.as_deref() == Some(preset_id.as_str());
            let _ = item.set_checked(active);
        }
    }

    pub fn update_control_mode(&self, in_control: bool) {
        let Ok(h) = self.handles.lock() else {
            return;
        };
        let label = if in_control {
            "Grįžti į darbalaukį (Esc)"
        } else {
            "Atverti reguliavimą (Ctrl+Shift+O)"
        };
        let _ = h.control_mode.set_text(label);
    }

    pub fn update_desktop_view(&self, view: DesktopViewMode) {
        let Ok(h) = self.handles.lock() else {
            return;
        };
        let _ = h.clean_view.set_checked(view == DesktopViewMode::WallpaperClean);
        let _ = h.center_view.set_checked(view == DesktopViewMode::WallpaperCenter);
        let _ = h.hud_view.set_checked(view == DesktopViewMode::WallpaperHud);
    }

    pub fn update_all_screens(&self, enabled: bool) {
        let Ok(h) = self.handles.lock() else {
            return;
        };
        let _ = h.all_screens.set_checked(enabled);
    }

    pub fn update_screensaver(&self, enabled: bool) {
        let Ok(h) = self.handles.lock() else {
            return;
        };
        let _ = h.screensaver.set_checked(enabled);
    }

    pub fn update_autostart(&self, enabled: bool) {
        let Ok(h) = self.handles.lock() else {
            return;
        };
        let _ = h.autostart.set_checked(enabled);
    }

    pub fn update_check_label(&self, label: &str, enabled: bool) {
        let Ok(h) = self.handles.lock() else {
            return;
        };
        let _ = h.check_updates.set_text(label);
        let _ = h.check_updates.set_enabled(enabled);
    }
}
