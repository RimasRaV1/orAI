mod coverage;
mod manager;
mod screensaver;
mod state;
mod tray;
mod updates;
mod win32_wallpaper;

use crate::manager::DesktopManager;
use crate::screensaver::{
    disable_screensaver, enable_screensaver, is_installed_and_active, parse_launch_mode,
    run_screensaver_app, sync_installed_binary_if_active, LaunchMode,
};
use crate::state::{DesktopMessage, DesktopViewMode, Preferences};
use crate::tray::{
    TrayController, MENU_ALL_SCREENS, MENU_AUTOSTART, MENU_CHECK_UPDATES, MENU_LIVE_WEATHER,
    MENU_OPEN_SOURCE, MENU_PRESET_PREFIX, MENU_QUIT, MENU_SCREENSAVER, MENU_TOGGLE_CONTROL,
    MENU_TOGGLE_PLAY, MENU_VIEW_CENTER, MENU_VIEW_CLEAN, MENU_VIEW_HUD,
};
use crate::updates::{check_for_updates, schedule_startup_check};
use std::sync::Arc;
use tauri::{AppHandle, Manager, RunEvent, WebviewWindow};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt as AutostartManagerExt};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_opener::OpenerExt;

const OPEN_METEO_URL: &str = "https://open-meteo.com/";

#[tauri::command]
fn desktop_message(
    app: AppHandle,
    window: WebviewWindow,
    manager: tauri::State<'_, Arc<DesktopManager>>,
    payload: DesktopMessage,
) {
    manager.handle_desktop_message(&app, window.label(), payload);
}

#[tauri::command]
fn open_weather_source(app: AppHandle) {
    let _ = app.opener().open_url(OPEN_METEO_URL, None::<&str>);
}

fn handle_tray_menu_event(app: &AppHandle, id: &str) {
    let Some(manager) = app.try_state::<Arc<DesktopManager>>() else {
        return;
    };
    let manager = Arc::clone(&*manager);

    match id {
        MENU_OPEN_SOURCE => {
            let _ = app.opener().open_url(OPEN_METEO_URL, None::<&str>);
        }
        MENU_TOGGLE_PLAY => {
            manager.toggle_play(app);
        }
        MENU_TOGGLE_CONTROL => {
            let app_clone = app.clone();
            let _ = app.run_on_main_thread(move || {
                manager.toggle_control_mode(&app_clone);
            });
        }
        MENU_VIEW_CLEAN => {
            manager.set_desktop_view(app, DesktopViewMode::WallpaperClean);
        }
        MENU_VIEW_CENTER => {
            manager.set_desktop_view(app, DesktopViewMode::WallpaperCenter);
        }
        MENU_VIEW_HUD => {
            manager.set_desktop_view(app, DesktopViewMode::WallpaperHud);
        }
        MENU_LIVE_WEATHER => {
            manager.select_live_weather(app);
        }
        MENU_ALL_SCREENS => {
            manager.toggle_all_screens(app);
        }
        MENU_SCREENSAVER => {
            let currently_active = is_installed_and_active(app);
            let result = if currently_active {
                disable_screensaver(app)
            } else {
                enable_screensaver(app)
            };
            let actual_state = if result.is_ok() {
                !currently_active
            } else {
                is_installed_and_active(app)
            };
            if let Some(tray) = app.try_state::<TrayController>() {
                tray.update_screensaver(actual_state);
            }
        }
        MENU_AUTOSTART => {
            let autolaunch = app.autolaunch();
            let currently_enabled = autolaunch.is_enabled().unwrap_or(false);
            let result = if currently_enabled {
                autolaunch.disable()
            } else {
                autolaunch.enable()
            };
            if result.is_ok() {
                if let Some(tray) = app.try_state::<TrayController>() {
                    tray.update_autostart(!currently_enabled);
                }
            }
        }
        MENU_CHECK_UPDATES => {
            check_for_updates(app, true);
        }
        MENU_QUIT => {
            let app_clone = app.clone();
            let _ = app.run_on_main_thread(move || {
                manager.shutdown(&app_clone);
                app_clone.exit(0);
            });
        }
        other => {
            if let Some(preset_id) = other.strip_prefix(MENU_PRESET_PREFIX) {
                manager.select_preset(app, preset_id);
            }
        }
    }
}

pub fn run() {
    let launch_mode = parse_launch_mode(std::env::args());

    if launch_mode == LaunchMode::ScreensaverPreview {
        return;
    }

    let context = tauri::generate_context!();

    if launch_mode == LaunchMode::ScreensaverRun {
        run_screensaver_app(context);
        return;
    }

    let open_control_on_start = launch_mode == LaunchMode::ScreensaverConfigure;
    let shortcut = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyO);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(manager) = app.try_state::<Arc<DesktopManager>>() {
                let manager = Arc::clone(&*manager);
                let app_clone = app.clone();
                let _ = app.run_on_main_thread(move || {
                    manager.enter_control_mode(&app_clone);
                });
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, matched, event| {
                    if matched == &shortcut && event.state() == ShortcutState::Pressed {
                        if let Some(manager) = app.try_state::<Arc<DesktopManager>>() {
                            let manager = Arc::clone(&*manager);
                            let app_clone = app.clone();
                            let _ = app.run_on_main_thread(move || {
                                manager.toggle_control_mode(&app_clone);
                            });
                        }
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![desktop_message, open_weather_source])
        .setup(move |app| {
            let handle = app.handle();
            let prefs = Preferences::load(handle);
            let autostart_enabled = handle.autolaunch().is_enabled().unwrap_or(false);
            sync_installed_binary_if_active(handle);
            let screensaver_enabled = is_installed_and_active(handle);

            let tray = TrayController::create(
                handle,
                prefs.desktop_view,
                prefs.show_on_all_screens,
                screensaver_enabled,
                autostart_enabled,
                handle_tray_menu_event,
            )?;
            app.manage(tray);

            let manager = Arc::new(DesktopManager::new(&prefs));
            app.manage(Arc::clone(&manager));
            manager.start(handle);

            if open_control_on_start {
                manager.enter_control_mode(handle);
            }

            // Register global Ctrl+Shift+O toggle; continue smoothly if another app holds it.
            let _ = handle.global_shortcut().register(shortcut);

            // Silently check GitHub Releases once after startup.
            schedule_startup_check(handle);

            Ok(())
        })
        .build(context)
        .expect("error while building orAI desktop application");

    app.run(|app_handle, event| {
        if let RunEvent::ExitRequested { api, .. } = event {
            let shutting_down = app_handle
                .try_state::<Arc<DesktopManager>>()
                .map(|m| m.is_shutting_down())
                .unwrap_or(true);
            if !shutting_down {
                // Closing secondary wallpaper windows when toggling displays must not terminate orAI.
                api.prevent_exit();
            }
        }
    });
}
