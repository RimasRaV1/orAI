use crate::coverage::{covers, enumerate_covering_windows, is_session_locked_or_screensaver};
use crate::state::{AtmosphereTelemetry, DesktopMessage, DesktopViewMode, Preferences};
use crate::tray::TrayController;
use crate::win32_wallpaper::{
    attach_as_wallpaper, detach_before_close, detach_to_control_mode, enumerate_monitors,
    is_attached_to_valid_desktop, restore_foreground_window, MonitorDescriptor,
};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

pub const PRIMARY_WINDOW_LABEL: &str = "main";
pub const WEBVIEW_BROWSER_ARGS: &str =
    "--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling";
const OPEN_METEO_URL: &str = "https://open-meteo.com/";
const VISIBILITY_POLL_MS: u64 = 300;

/// Intercepts clicks on the Open-Meteo attribution link so `target="_blank"`
/// opens in the system browser without spawning an extra WebView2 popup.
const LINK_INTERCEPT_INIT_SCRIPT: &str = r#"
(function () {
  document.addEventListener('click', function (event) {
    var link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!link) return;
    if (link.href === 'https://open-meteo.com/') {
      event.preventDefault();
      var invoke = window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke;
      if (typeof invoke === 'function') {
        invoke('open_weather_source').catch(function () {});
      }
    }
  }, true);
})();
"#;

#[derive(Debug, Clone)]
struct DisplayWindowState {
    label: String,
    monitor: MonitorDescriptor,
    hwnd_raw: isize,
    is_ready: bool,
    last_paused: Option<bool>,
    last_secondary_visible: Option<bool>,
}

struct ManagerInner {
    desktop_view: DesktopViewMode,
    show_on_all_screens: bool,
    is_control_mode: bool,
    previous_foreground_hwnd: isize,
    primary: Option<DisplayWindowState>,
    secondaries: HashMap<String, DisplayWindowState>,
    last_synced_snapshot_json: Option<String>,
    last_monitor_signature: Vec<MonitorDescriptor>,
    next_secondary_seq: u64,
}

pub struct DesktopManager {
    inner: Mutex<ManagerInner>,
    shutting_down: AtomicBool,
}

impl DesktopManager {
    pub fn new(prefs: &Preferences) -> Self {
        Self {
            inner: Mutex::new(ManagerInner {
                desktop_view: prefs.desktop_view,
                show_on_all_screens: prefs.show_on_all_screens,
                is_control_mode: false,
                previous_foreground_hwnd: 0,
                primary: None,
                secondaries: HashMap::new(),
                last_synced_snapshot_json: None,
                last_monitor_signature: Vec::new(),
                next_secondary_seq: 0,
            }),
            shutting_down: AtomicBool::new(false),
        }
    }

    pub fn is_shutting_down(&self) -> bool {
        self.shutting_down.load(Ordering::SeqCst)
    }

    /// Initializes the primary wallpaper window, optional secondary display windows,
    /// and starts the 300ms per-monitor visibility & topology monitor thread.
    pub fn start(self: &Arc<Self>, app: &AppHandle) {
        self.reconcile_displays_on_main(app);
        self.update_visibility(app);

        let manager = Arc::clone(self);
        let app_handle = app.clone();
        std::thread::Builder::new()
            .name("orai-visibility".to_string())
            .spawn(move || {
                while !manager.is_shutting_down() {
                    std::thread::sleep(Duration::from_millis(VISIBILITY_POLL_MS));
                    if manager.is_shutting_down() {
                        break;
                    }

                    let needs_reconcile = manager.detect_topology_or_host_change();
                    if needs_reconcile {
                        let mgr_clone = Arc::clone(&manager);
                        let app_clone = app_handle.clone();
                        let _ = app_handle.run_on_main_thread(move || {
                            if !mgr_clone.is_shutting_down() {
                                mgr_clone.reconcile_displays_on_main(&app_clone);
                                mgr_clone.update_visibility(&app_clone);
                            }
                        });
                    } else {
                        manager.update_visibility(&app_handle);
                    }
                }
            })
            .ok();
    }

    pub fn shutdown(&self, app: &AppHandle) {
        self.shutting_down.store(true, Ordering::SeqCst);

        let (primary_window, secondary_windows) = {
            let Ok(mut state) = self.inner.lock() else {
                return;
            };
            let primary = state.primary.take();
            let secondaries: Vec<DisplayWindowState> =
                state.secondaries.drain().map(|(_, v)| v).collect();
            (primary, secondaries)
        };

        for entry in secondary_windows {
            detach_before_close(entry.hwnd_raw);
            if let Some(win) = app.get_webview_window(&entry.label) {
                let _ = win.destroy();
            }
        }

        if let Some(entry) = primary_window {
            detach_before_close(entry.hwnd_raw);
            if let Some(win) = app.get_webview_window(&entry.label) {
                let _ = win.destroy();
            }
        }
    }

    // MARK: - Mode Switching (Ctrl+Shift+O / Esc / Tray)

    pub fn toggle_control_mode(&self, app: &AppHandle) {
        let in_control = self
            .inner
            .lock()
            .map(|s| s.is_control_mode)
            .unwrap_or(false);
        if in_control {
            self.exit_control_mode(app);
        } else {
            self.enter_control_mode(app);
        }
    }

    pub fn enter_control_mode(&self, app: &AppHandle) {
        let (hwnd_raw, monitor) = {
            let Ok(mut state) = self.inner.lock() else {
                return;
            };
            let Some(primary) = state.primary.as_ref() else {
                return;
            };
            let mon = primary.monitor.clone();
            let hwnd = primary.hwnd_raw;
            if !state.is_control_mode {
                let prev = detach_to_control_mode(hwnd, &mon);
                state.previous_foreground_hwnd = prev;
                state.is_control_mode = true;
            } else {
                let _ = detach_to_control_mode(hwnd, &mon);
            }
            (hwnd, mon)
        };

        let _ = hwnd_raw;
        if let Some(window) = app.get_webview_window(PRIMARY_WINDOW_LABEL) {
            let _ = window.show();
            let _ = window.set_focus();

            // Keep top bar flush on Windows 11 (0px when taskbar is at bottom, or taskbar height if at top).
            let top_inset = (monitor.work_rect.top - monitor.monitor_rect.top).max(0);
            eval_js(
                &window,
                &format!(
                    "document.documentElement.style.setProperty('--macos-top-inset', '{top_inset}px');"
                ),
            );
            eval_js(&window, "window.__oraiDesktop?.setDesktopMode('control');");
        }

        if let Some(tray) = app.try_state::<TrayController>() {
            tray.update_control_mode(true);
        }
        self.update_visibility(app);
    }

    pub fn exit_control_mode(&self, app: &AppHandle) {
        let (hwnd_raw, monitor, view, prev_fg) = {
            let Ok(mut state) = self.inner.lock() else {
                return;
            };
            let Some(primary) = state.primary.as_ref() else {
                return;
            };
            let hwnd_raw = primary.hwnd_raw;
            let monitor = primary.monitor.clone();
            state.is_control_mode = false;
            let prev = state.previous_foreground_hwnd;
            state.previous_foreground_hwnd = 0;
            (hwnd_raw, monitor, state.desktop_view, prev)
        };

        if let Some(window) = app.get_webview_window(PRIMARY_WINDOW_LABEL) {
            eval_js(
                &window,
                &format!(
                    "window.__oraiDesktop?.setDesktopMode({});",
                    js_string_literal(view.as_str())
                ),
            );
        }

        let _ = attach_as_wallpaper(hwnd_raw, &monitor);
        restore_foreground_window(prev_fg);

        if let Some(tray) = app.try_state::<TrayController>() {
            tray.update_control_mode(false);
        }
        self.update_visibility(app);
    }

    // MARK: - Settings & Bridge Commands

    pub fn set_desktop_view(&self, app: &AppHandle, view: DesktopViewMode) {
        let (in_control, secondary_labels) = {
            let Ok(mut state) = self.inner.lock() else {
                return;
            };
            state.desktop_view = view;
            let mut prefs = Preferences::load(app);
            prefs.desktop_view = state.desktop_view;
            prefs.show_on_all_screens = state.show_on_all_screens;
            prefs.save(app);

            let labels: Vec<String> = state.secondaries.values().map(|e| e.label.clone()).collect();
            (state.is_control_mode, labels)
        };

        if !in_control {
            if let Some(primary) = app.get_webview_window(PRIMARY_WINDOW_LABEL) {
                eval_js(
                    &primary,
                    &format!(
                        "window.__oraiDesktop?.setDesktopMode({});",
                        js_string_literal(view.as_str())
                    ),
                );
            }
        }

        // Keep secondary displays strictly on clean visual mode (no duplicated center/HUD text).
        for label in secondary_labels {
            if let Some(win) = app.get_webview_window(&label) {
                eval_js(
                    &win,
                    &format!(
                        "window.__oraiDesktop?.setDesktopMode({});",
                        js_string_literal(DesktopViewMode::WallpaperClean.as_str())
                    ),
                );
            }
        }

        if let Some(tray) = app.try_state::<TrayController>() {
            tray.update_desktop_view(view);
        }
    }

    pub fn set_show_on_all_screens(self: &Arc<Self>, app: &AppHandle, enabled: bool) {
        let changed = {
            let Ok(mut state) = self.inner.lock() else {
                return;
            };
            if state.show_on_all_screens == enabled {
                false
            } else {
                state.show_on_all_screens = enabled;
                let mut prefs = Preferences::load(app);
                prefs.desktop_view = state.desktop_view;
                prefs.show_on_all_screens = state.show_on_all_screens;
                prefs.save(app);
                true
            }
        };

        if let Some(tray) = app.try_state::<TrayController>() {
            tray.update_all_screens(enabled);
        }

        if changed {
            let mgr = Arc::clone(self);
            let app_clone = app.clone();
            let _ = app.run_on_main_thread(move || {
                mgr.reconcile_displays_on_main(&app_clone);
                mgr.update_visibility(&app_clone);
            });
        }
    }

    pub fn toggle_all_screens(self: &Arc<Self>, app: &AppHandle) {
        let next = self
            .inner
            .lock()
            .map(|s| !s.show_on_all_screens)
            .unwrap_or(false);
        self.set_show_on_all_screens(app, next);
    }

    pub fn toggle_play(&self, app: &AppHandle) {
        if let Some(primary) = app.get_webview_window(PRIMARY_WINDOW_LABEL) {
            eval_js(&primary, "window.__oraiDesktop?.togglePlay();");
        }
    }

    pub fn select_live_weather(&self, app: &AppHandle) {
        if let Some(primary) = app.get_webview_window(PRIMARY_WINDOW_LABEL) {
            eval_js(&primary, "window.__oraiDesktop?.selectLiveWeather();");
        }
    }

    pub fn select_preset(&self, app: &AppHandle, preset_id: &str) {
        if let Some(primary) = app.get_webview_window(PRIMARY_WINDOW_LABEL) {
            eval_js(
                &primary,
                &format!(
                    "window.__oraiDesktop?.selectPreset({});",
                    js_string_literal(preset_id)
                ),
            );
        }
    }

    // MARK: - Inbound JS -> Rust IPC Messages

    pub fn handle_desktop_message(
        self: &Arc<Self>,
        app: &AppHandle,
        sender_label: &str,
        message: DesktopMessage,
    ) {
        let is_primary = sender_label == PRIMARY_WINDOW_LABEL;

        if !is_primary {
            if matches!(message, DesktopMessage::Ready) {
                self.mark_secondary_ready(app, sender_label);
            }
            return;
        }

        match message {
            DesktopMessage::Ready => {
                let (mode_str, top_inset) = {
                    let Ok(mut state) = self.inner.lock() else {
                        return;
                    };
                    if let Some(primary) = state.primary.as_mut() {
                        primary.is_ready = true;
                        primary.last_paused = None;
                        primary.last_secondary_visible = None;
                    }
                    let inset = state
                        .primary
                        .as_ref()
                        .map(|p| (p.monitor.work_rect.top - p.monitor.monitor_rect.top).max(0))
                        .unwrap_or(0);
                    let mode = if state.is_control_mode {
                        "control"
                    } else {
                        state.desktop_view.as_str()
                    };
                    (mode.to_string(), inset)
                };

                if let Some(primary) = app.get_webview_window(PRIMARY_WINDOW_LABEL) {
                    eval_js(
                        &primary,
                        &format!(
                            "document.documentElement.style.setProperty('--macos-top-inset', '{top_inset}px');"
                        ),
                    );
                    eval_js(
                        &primary,
                        &format!(
                            "window.__oraiDesktop?.setDesktopMode({});",
                            js_string_literal(&mode_str)
                        ),
                    );
                }

                self.update_visibility(app);
            }

            DesktopMessage::State {
                is_playing,
                location_name,
                temperature,
                condition_label,
                sound_label_lt,
                source,
                preset_id,
                desktop_mode,
                season_label_lt,
                surface_cover_label_lt,
            } => {
                let telemetry = AtmosphereTelemetry {
                    is_playing,
                    location_name,
                    temperature,
                    condition_label,
                    sound_label_lt,
                    source: if source.is_empty() {
                        "live".to_string()
                    } else {
                        source
                    },
                    preset_id: preset_id.filter(|s| !s.is_empty()),
                    desktop_mode,
                    season_label_lt,
                    surface_cover_label_lt,
                };
                if let Some(tray) = app.try_state::<TrayController>() {
                    tray.update_telemetry(&telemetry);
                }
            }

            DesktopMessage::ExitControl => {
                let mgr = Arc::clone(self);
                let app_clone = app.clone();
                let _ = app.run_on_main_thread(move || {
                    let in_control = mgr
                        .inner
                        .lock()
                        .map(|s| s.is_control_mode)
                        .unwrap_or(false);
                    if in_control {
                        mgr.exit_control_mode(&app_clone);
                    }
                });
            }

            DesktopMessage::SetDesktopView { view } => {
                if let Some(parsed) = DesktopViewMode::parse(&view) {
                    self.set_desktop_view(app, parsed);
                }
            }

            DesktopMessage::SyncSecondary { mut snapshot } => {
                if let Some(obj) = snapshot.as_object_mut() {
                    obj.insert(
                        "desktopView".to_string(),
                        serde_json::Value::String(
                            DesktopViewMode::WallpaperClean.as_str().to_string(),
                        ),
                    );
                }
                let Ok(json) = serde_json::to_string(&snapshot) else {
                    return;
                };

                let targets: Vec<String> = {
                    let Ok(mut state) = self.inner.lock() else {
                        return;
                    };
                    state.last_synced_snapshot_json = Some(json.clone());
                    state
                        .secondaries
                        .values()
                        .filter(|e| e.is_ready && e.last_paused == Some(false))
                        .map(|e| e.label.clone())
                        .collect()
                };

                for label in targets {
                    if let Some(win) = app.get_webview_window(&label) {
                        push_synced_state(&win, &json);
                    }
                }
            }

            DesktopMessage::Language { .. } => {
                // Bilingual web UI preference synced cleanly.
            }
        }
    }

    fn mark_secondary_ready(&self, app: &AppHandle, label: &str) {
        let snapshot_to_push = {
            let Ok(mut state) = self.inner.lock() else {
                return;
            };
            let mut found = false;
            for entry in state.secondaries.values_mut() {
                if entry.label == label {
                    entry.is_ready = true;
                    entry.last_paused = None;
                    found = true;
                    break;
                }
            }
            if !found {
                return;
            }
            state.last_synced_snapshot_json.clone()
        };

        if let Some(win) = app.get_webview_window(label) {
            eval_js(
                &win,
                &format!(
                    "window.__oraiDesktop?.setDesktopMode({});",
                    js_string_literal(DesktopViewMode::WallpaperClean.as_str())
                ),
            );
            if let Some(json) = snapshot_to_push {
                push_synced_state(&win, &json);
            }
        }

        self.update_visibility(app);
    }

    // MARK: - Display Topology & Wallpaper Window Lifecycle

    fn detect_topology_or_host_change(&self) -> bool {
        let monitors = enumerate_monitors();
        let Ok(state) = self.inner.lock() else {
            return false;
        };

        if monitors != state.last_monitor_signature {
            return true;
        }

        // Detect Explorer restart (WorkerW/Progman parent destroyed) while in wallpaper mode.
        if !state.is_control_mode {
            if let Some(primary) = state.primary.as_ref() {
                if !is_attached_to_valid_desktop(primary.hwnd_raw) {
                    return true;
                }
            }
        }
        for entry in state.secondaries.values() {
            if !is_attached_to_valid_desktop(entry.hwnd_raw) {
                return true;
            }
        }

        false
    }

    fn reconcile_displays_on_main(&self, app: &AppHandle) {
        let monitors = enumerate_monitors();
        let Some(primary_mon) = monitors.first().cloned() else {
            return;
        };

        let (
            desktop_view,
            show_all,
            in_control,
            existing_primary,
            stale_secondaries,
            to_reattach_secondaries,
            to_create_secondaries,
        ) = {
            let Ok(mut state) = self.inner.lock() else {
                return;
            };
            state.last_monitor_signature = monitors.clone();

            let desktop_view = state.desktop_view;
            let show_all = state.show_on_all_screens;
            let in_control = state.is_control_mode;

            let existing_primary = state.primary.as_mut().map(|p| {
                p.monitor = primary_mon.clone();
                p.hwnd_raw
            });

            let mut stale = Vec::new();
            let mut reattach = Vec::new();
            let mut create = Vec::new();

            if !show_all {
                for (_, entry) in state.secondaries.drain() {
                    stale.push(entry);
                }
            } else {
                let mut active_ids = HashSet::new();
                for mon in monitors.iter().skip(1) {
                    active_ids.insert(mon.id.clone());
                    if let Some(existing) = state.secondaries.get_mut(&mon.id) {
                        existing.monitor = mon.clone();
                        reattach.push((existing.hwnd_raw, mon.clone()));
                    } else {
                        state.next_secondary_seq += 1;
                        let label = format!("secondary-{}", state.next_secondary_seq);
                        create.push((label, mon.clone()));
                    }
                }

                let stale_keys: Vec<String> = state
                    .secondaries
                    .keys()
                    .filter(|id| !active_ids.contains(*id))
                    .cloned()
                    .collect();
                for key in stale_keys {
                    if let Some(entry) = state.secondaries.remove(&key) {
                        stale.push(entry);
                    }
                }
            }

            (
                desktop_view,
                show_all,
                in_control,
                existing_primary,
                stale,
                reattach,
                create,
            )
        };

        // 1. Primary window setup or re-attachment.
        if let Some(hwnd_raw) = existing_primary {
            if in_control {
                let _ = detach_to_control_mode(hwnd_raw, &primary_mon);
            } else {
                let _ = attach_as_wallpaper(hwnd_raw, &primary_mon);
            }
        } else if let Ok(window) =
            build_wallpaper_window(app, PRIMARY_WINDOW_LABEL, desktop_view, false)
        {
            let hwnd_raw = raw_hwnd(&window);
            let _ = attach_as_wallpaper(hwnd_raw, &primary_mon);

            if let Ok(mut state) = self.inner.lock() {
                state.primary = Some(DisplayWindowState {
                    label: PRIMARY_WINDOW_LABEL.to_string(),
                    monitor: primary_mon,
                    hwnd_raw,
                    is_ready: false,
                    last_paused: None,
                    last_secondary_visible: None,
                });
            }
        }

        // 2. Teardown removed/disabled secondary windows.
        for entry in stale_secondaries {
            detach_before_close(entry.hwnd_raw);
            if let Some(win) = app.get_webview_window(&entry.label) {
                let _ = win.destroy();
            }
        }

        // 3. Re-position existing secondary windows.
        for (hwnd_raw, mon) in to_reattach_secondaries {
            let _ = attach_as_wallpaper(hwnd_raw, &mon);
        }

        // 4. Spawn newly connected secondary display windows (strictly clean visual mode).
        if show_all {
            for (label, mon) in to_create_secondaries {
                if let Ok(window) =
                    build_wallpaper_window(app, &label, DesktopViewMode::WallpaperClean, true)
                {
                    let hwnd_raw = raw_hwnd(&window);
                    let _ = attach_as_wallpaper(hwnd_raw, &mon);

                    if let Ok(mut state) = self.inner.lock() {
                        state.secondaries.insert(
                            mon.id.clone(),
                            DisplayWindowState {
                                label,
                                monitor: mon,
                                hwnd_raw,
                                is_ready: false,
                                last_paused: None,
                                last_secondary_visible: None,
                            },
                        );
                    }
                }
            }
        }
    }

    // MARK: - Per-Monitor Automatic Render Pause

    fn update_visibility(&self, app: &AppHandle) {
        let locked = is_session_locked_or_screensaver();
        let covering_windows = if locked {
            Vec::new()
        } else {
            enumerate_covering_windows()
        };

        let mut secondary_updates: Vec<(String, bool, Option<String>)> = Vec::new();
        let mut primary_update: Option<(bool, bool)> = None;

        {
            let Ok(mut state) = self.inner.lock() else {
                return;
            };

            let snapshot = state.last_synced_snapshot_json.clone();
            let mut any_secondary_visible = false;

            for entry in state.secondaries.values_mut() {
                if !entry.is_ready {
                    continue;
                }
                let visible = !locked && !covers(entry.monitor.work_rect, &covering_windows);
                any_secondary_visible = any_secondary_visible || visible;

                let paused = !visible;
                let push_snapshot = if visible && entry.last_paused != Some(false) {
                    snapshot.clone()
                } else {
                    None
                };

                if entry.last_paused != Some(paused) || push_snapshot.is_some() {
                    entry.last_paused = Some(paused);
                    secondary_updates.push((entry.label.clone(), paused, push_snapshot));
                }
            }

            let in_control = state.is_control_mode;
            if let Some(primary) = state.primary.as_mut() {
                if primary.is_ready {
                    let visible = !locked
                        && (in_control || !covers(primary.monitor.work_rect, &covering_windows));
                    let paused = !visible;

                    if primary.last_paused != Some(paused)
                        || primary.last_secondary_visible != Some(any_secondary_visible)
                    {
                        primary.last_paused = Some(paused);
                        primary.last_secondary_visible = Some(any_secondary_visible);
                        primary_update = Some((paused, any_secondary_visible));
                    }
                }
            }
        }

        for (label, paused, snapshot_opt) in secondary_updates {
            if let Some(win) = app.get_webview_window(&label) {
                if let Some(json) = snapshot_opt {
                    push_synced_state(&win, &json);
                }
                eval_js(
                    &win,
                    &format!("window.__oraiDesktop?.setRenderPaused({paused}, false);"),
                );
            }
        }

        if let Some((paused, secondary_visible)) = primary_update {
            if let Some(win) = app.get_webview_window(PRIMARY_WINDOW_LABEL) {
                eval_js(
                    &win,
                    &format!(
                        "window.__oraiDesktop?.setRenderPaused({paused}, {secondary_visible});"
                    ),
                );
            }
        }
    }
}

fn build_wallpaper_window(
    app: &AppHandle,
    label: &str,
    desktop_view: DesktopViewMode,
    is_secondary: bool,
) -> tauri::Result<WebviewWindow> {
    let view_query = if is_secondary {
        DesktopViewMode::WallpaperClean.query_value()
    } else {
        desktop_view.query_value()
    };

    let url_str = if is_secondary {
        format!("index.html?desktop=1&desktopView={view_query}&secondary=1")
    } else {
        format!("index.html?desktop=1&desktopView={view_query}")
    };

    let nav_app = app.clone();
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App(PathBuf::from(url_str)))
        .title("orAI")
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        .initialization_script(LINK_INTERCEPT_INIT_SCRIPT)
        .on_navigation(move |url| {
            let host = url.host_str().unwrap_or("");
            let is_local_origin = host == "tauri.localhost"
                || (cfg!(debug_assertions) && (host == "localhost" || host == "127.0.0.1"));
            if is_local_origin {
                return true;
            }
            if url.as_str() == OPEN_METEO_URL {
                let _ = nav_app.opener().open_url(OPEN_METEO_URL, None::<&str>);
            }
            false
        });

    #[cfg(windows)]
    let builder = builder.additional_browser_args(WEBVIEW_BROWSER_ARGS);

    builder.build()
}

#[cfg(windows)]
fn raw_hwnd(window: &WebviewWindow) -> isize {
    window.hwnd().map(|h| h.0 as isize).unwrap_or(0)
}

#[cfg(not(windows))]
fn raw_hwnd(_window: &WebviewWindow) -> isize {
    0
}

pub(crate) fn eval_js(window: &WebviewWindow, script: &str) {
    let _ = window.eval(script);
}

pub(crate) fn push_synced_state(window: &WebviewWindow, json: &str) {
    eval_js(
        window,
        &format!(
            "window.__oraiDesktop?.applySyncedState({});",
            js_string_literal(json)
        ),
    );
}

pub(crate) fn js_string_literal(value: &str) -> String {
    match serde_json::to_string(value) {
        Ok(encoded) => encoded
            .replace('\u{2028}', "\\u2028")
            .replace('\u{2029}', "\\u2029"),
        Err(_) => "\"\"".to_string(),
    }
}
