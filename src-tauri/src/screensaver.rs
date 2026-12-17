#[cfg(windows)]
use crate::manager::WEBVIEW_BROWSER_ARGS;
use crate::manager::{eval_js, js_string_literal, push_synced_state};
use crate::state::{DesktopMessage, DesktopViewMode, Preferences};
use crate::win32_wallpaper::{enumerate_monitors, MonitorDescriptor};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Context, Manager, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry};

pub const SCREENSAVER_PRIMARY_LABEL: &str = "screensaver-primary";
const SCREENSAVER_FILENAME: &str = "orAI.scr";
const DEFAULT_TIMEOUT_SECS: u32 = 300;
const STARTUP_GRACE_MS: u64 = 450;
const INPUT_POLL_MS: u64 = 50;
const MOUSE_MOVE_THRESHOLD_PX: i32 = 8;

/// Hides the mouse cursor cleanly on all monitors and dismisses the screensaver
/// immediately on any key press or pointer click after the brief startup grace period.
const SCREENSAVER_INIT_SCRIPT: &str = r#"
(function () {
  var style = document.createElement('style');
  style.textContent = 'html, body, * { cursor: none !important; user-select: none !important; }';
  (document.head || document.documentElement).appendChild(style);

  var armedAt = Date.now() + 450;
  function dismiss() {
    if (Date.now() < armedAt) return;
    var invoke = window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke;
    if (typeof invoke === 'function') {
      invoke('exit_screensaver').catch(function () {});
    }
  }
  window.addEventListener('keydown', dismiss, true);
  window.addEventListener('mousedown', dismiss, true);
  window.addEventListener('pointerdown', dismiss, true);
  window.addEventListener('wheel', dismiss, true);
})();
"#;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LaunchMode {
    Normal,
    /// `/s` — run fullscreen screensaver across all monitors.
    ScreensaverRun,
    /// `/c` or `/c:<hwnd>` — open interactive configuration (Control Mode).
    ScreensaverConfigure,
    /// `/p <hwnd>` — Windows Screen Saver Settings mini preview (exit cleanly).
    ScreensaverPreview,
}

/// Parses standard Windows `.scr` command-line arguments (`/s`, `/c`, `/c:1234`, `/p 1234`).
pub fn parse_launch_mode<I, S>(args: I) -> LaunchMode
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    for raw in args.into_iter().skip(1) {
        let arg = raw.as_ref().trim().to_ascii_lowercase();
        if arg == "/s" || arg == "-s" {
            return LaunchMode::ScreensaverRun;
        }
        if arg == "/p"
            || arg == "-p"
            || arg.starts_with("/p:")
            || arg.starts_with("-p:")
        {
            return LaunchMode::ScreensaverPreview;
        }
        if arg == "/c"
            || arg == "-c"
            || arg.starts_with("/c:")
            || arg.starts_with("-c:")
        {
            return LaunchMode::ScreensaverConfigure;
        }
    }
    LaunchMode::Normal
}

pub fn scr_target_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_local_data_dir().ok()?;
    Some(dir.join(SCREENSAVER_FILENAME))
}

/// Returns `true` if Windows currently has `orAI.scr` registered and active as the screensaver.
pub fn is_installed_and_active(app: &AppHandle) -> bool {
    let Some(target) = scr_target_path(app) else {
        return false;
    };
    if !target.exists() {
        return false;
    }
    reg::is_orai_screensaver_active(&target)
}

/// Copies the current `orAI` binary to `%LOCALAPPDATA%\org.oraiapp.desktop\orAI.scr`,
/// backs up any previous screensaver setting in `Preferences`, and activates it immediately
/// in Windows 11 (`HKCU\Control Panel\Desktop` + `SystemParametersInfoW`).
pub fn enable_screensaver(app: &AppHandle) -> Result<(), String> {
    let target = scr_target_path(app).ok_or_else(|| "Nepavyko nustatyti duomenų aplanko".to_string())?;
    let current_exe = std::env::current_exe().map_err(|e| e.to_string())?;

    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }

    // Copy executable as `.scr` unless already running from that exact path.
    if !paths_equal_ci(&current_exe, &target) {
        fs::copy(&current_exe, &target).map_err(|e| e.to_string())?;
    }

    // Back up any previous non-orAI screensaver so unchecking restores it cleanly.
    let mut prefs = Preferences::load(app);
    if let Some((prev_exe, prev_active)) = reg::read_current_screensaver() {
        let already_orai = prev_exe
            .as_deref()
            .map(|p| path_looks_like_orai_scr(p, &target))
            .unwrap_or(false);
        if !already_orai {
            prefs.previous_screensaver = prev_exe;
            prefs.previous_screensaver_active = prev_active;
            prefs.save(app);
        }
    }

    reg::activate_orai_screensaver(&target, DEFAULT_TIMEOUT_SECS)
}

/// Deactivates `orAI` as Windows screensaver, restoring the user's previous screensaver if one existed.
pub fn disable_screensaver(app: &AppHandle) -> Result<(), String> {
    let mut prefs = Preferences::load(app);
    let prev_exe = prefs.previous_screensaver.take();
    let prev_active = prefs.previous_screensaver_active.take();
    prefs.save(app);

    reg::restore_or_disable_screensaver(prev_exe.as_deref(), prev_active.as_deref())?;

    if let Some(target) = scr_target_path(app) {
        if let Ok(current_exe) = std::env::current_exe() {
            if !paths_equal_ci(&current_exe, &target) {
                let _ = fs::remove_file(target);
            }
        }
    }

    Ok(())
}

/// Silently keeps `orAI.scr` updated whenever the user installs a newer version of `orAI`.
pub fn sync_installed_binary_if_active(app: &AppHandle) {
    if !is_installed_and_active(app) {
        return;
    }
    let Some(target) = scr_target_path(app) else {
        return;
    };
    let Ok(current_exe) = std::env::current_exe() else {
        return;
    };
    if paths_equal_ci(&current_exe, &target) {
        return;
    }

    let needs_copy = match (fs::metadata(&current_exe), fs::metadata(&target)) {
        (Ok(src), Ok(dst)) => {
            src.len() != dst.len() || src.modified().ok() != dst.modified().ok()
        }
        _ => true,
    };
    if needs_copy {
        let _ = fs::copy(&current_exe, &target);
    }
}

fn paths_equal_ci(a: &Path, b: &Path) -> bool {
    a.to_string_lossy()
        .eq_ignore_ascii_case(&b.to_string_lossy())
}

fn path_looks_like_orai_scr(registered: &str, target: &Path) -> bool {
    let trimmed = registered.trim().trim_matches('"');
    if trimmed.eq_ignore_ascii_case(&target.to_string_lossy()) {
        return true;
    }
    Path::new(trimmed)
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.eq_ignore_ascii_case(SCREENSAVER_FILENAME))
        .unwrap_or(false)
}

// MARK: - Fullscreen Multi-Monitor Screensaver Runtime (`/s`)

struct ScreensaverStateInner {
    desktop_view: DesktopViewMode,
    secondary_labels: Vec<String>,
    ready_secondaries: HashSet<String>,
    last_snapshot_json: Option<String>,
}

pub struct ScreensaverRuntime {
    inner: Mutex<ScreensaverStateInner>,
    exiting: AtomicBool,
}

impl ScreensaverRuntime {
    fn new(desktop_view: DesktopViewMode, secondary_labels: Vec<String>) -> Self {
        Self {
            inner: Mutex::new(ScreensaverStateInner {
                desktop_view,
                secondary_labels,
                ready_secondaries: HashSet::new(),
                last_snapshot_json: None,
            }),
            exiting: AtomicBool::new(false),
        }
    }

    pub fn request_exit(&self, app: &AppHandle) {
        if !self.exiting.swap(true, Ordering::SeqCst) {
            app.exit(0);
        }
    }

    pub fn is_exiting(&self) -> bool {
        self.exiting.load(Ordering::SeqCst)
    }

    pub fn handle_message(&self, app: &AppHandle, sender_label: &str, message: DesktopMessage) {
        if sender_label == SCREENSAVER_PRIMARY_LABEL {
            match message {
                DesktopMessage::Ready => {
                    let (view, has_secondaries) = {
                        let Ok(state) = self.inner.lock() else {
                            return;
                        };
                        (state.desktop_view, !state.secondary_labels.is_empty())
                    };
                    if let Some(win) = app.get_webview_window(SCREENSAVER_PRIMARY_LABEL) {
                        eval_js(
                            &win,
                            &format!(
                                "window.__oraiDesktop?.setDesktopMode({});",
                                js_string_literal(view.as_str())
                            ),
                        );
                        eval_js(
                            &win,
                            &format!(
                                "window.__oraiDesktop?.setRenderPaused(false, {has_secondaries});"
                            ),
                        );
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
                        state.last_snapshot_json = Some(json.clone());
                        state.ready_secondaries.iter().cloned().collect()
                    };
                    for label in targets {
                        if let Some(win) = app.get_webview_window(&label) {
                            push_synced_state(&win, &json);
                        }
                    }
                }
                _ => {}
            }
        } else if matches!(message, DesktopMessage::Ready) {
            let snapshot = {
                let Ok(mut state) = self.inner.lock() else {
                    return;
                };
                state.ready_secondaries.insert(sender_label.to_string());
                state.last_snapshot_json.clone()
            };
            if let Some(win) = app.get_webview_window(sender_label) {
                eval_js(
                    &win,
                    &format!(
                        "window.__oraiDesktop?.setDesktopMode({});",
                        js_string_literal(DesktopViewMode::WallpaperClean.as_str())
                    ),
                );
                if let Some(json) = snapshot {
                    push_synced_state(&win, &json);
                }
                eval_js(&win, "window.__oraiDesktop?.setRenderPaused(false, false);");
            }
        }
    }
}

#[tauri::command]
fn desktop_message(
    app: AppHandle,
    window: WebviewWindow,
    runtime: tauri::State<'_, Arc<ScreensaverRuntime>>,
    payload: DesktopMessage,
) {
    runtime.handle_message(&app, window.label(), payload);
}

#[tauri::command]
fn exit_screensaver(app: AppHandle, runtime: tauri::State<'_, Arc<ScreensaverRuntime>>) {
    runtime.request_exit(&app);
}

/// Runs `orAI` in pure Windows Screensaver mode (`/s`): fullscreen topmost across all displays,
/// no tray icon, no single-instance lock against the desktop wallpaper, auto-dismissed on input.
pub fn run_screensaver_app(context: Context<Wry>) {
    let app = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![desktop_message, exit_screensaver])
        .setup(|app| {
            let handle = app.handle();
            let prefs = Preferences::load(handle);
            let monitors = enumerate_monitors();

            let mut secondary_labels = Vec::new();
            for idx in 1..monitors.len() {
                secondary_labels.push(format!("screensaver-secondary-{idx}"));
            }

            let runtime = Arc::new(ScreensaverRuntime::new(
                prefs.desktop_view,
                secondary_labels.clone(),
            ));
            app.manage(Arc::clone(&runtime));

            if let Some(primary_mon) = monitors.first() {
                if let Ok(win) = build_screensaver_window(
                    handle,
                    SCREENSAVER_PRIMARY_LABEL,
                    prefs.desktop_view,
                    false,
                ) {
                    position_screensaver_window(&win, primary_mon, true);
                }
            }

            for (idx, mon) in monitors.iter().skip(1).enumerate() {
                let label = format!("screensaver-secondary-{}", idx + 1);
                if let Ok(win) = build_screensaver_window(
                    handle,
                    &label,
                    DesktopViewMode::WallpaperClean,
                    true,
                ) {
                    position_screensaver_window(&win, mon, false);
                }
            }

            // Spawn native Win32 input watcher so any key press or mouse movement exits immediately.
            let rt_clone = Arc::clone(&runtime);
            let app_clone = handle.clone();
            std::thread::Builder::new()
                .name("orai-screensaver-input".to_string())
                .spawn(move || {
                    watch_user_input_and_exit(rt_clone, app_clone);
                })
                .ok();

            Ok(())
        })
        .build(context)
        .expect("error while building orAI screensaver");

    app.run(|_app_handle, event| {
        if let RunEvent::ExitRequested { .. } = event {}
    });
}

fn build_screensaver_window(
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
        format!("index.html?desktop=1&desktopView={view_query}&secondary=1&screensaver=1")
    } else {
        format!("index.html?desktop=1&desktopView={view_query}&screensaver=1")
    };

    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App(PathBuf::from(url_str)))
        .title("orAI Screensaver")
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .visible(false)
        .focused(!is_secondary)
        .initialization_script(SCREENSAVER_INIT_SCRIPT)
        .on_navigation(|url| {
            let host = url.host_str().unwrap_or("");
            host == "tauri.localhost"
                || (cfg!(debug_assertions) && (host == "localhost" || host == "127.0.0.1"))
        });

    #[cfg(windows)]
    let builder = builder.additional_browser_args(WEBVIEW_BROWSER_ARGS);

    builder.build()
}

#[cfg(windows)]
fn position_screensaver_window(window: &WebviewWindow, monitor: &MonitorDescriptor, focus: bool) {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetForegroundWindow, SetWindowLongPtrW, SetWindowPos, ShowWindow,
        GWL_EXSTYLE, GWL_STYLE, HWND_TOPMOST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_SHOWWINDOW,
        SW_SHOW, WS_CAPTION, WS_CHILD, WS_CLIPCHILDREN, WS_CLIPSIBLINGS, WS_EX_APPWINDOW,
        WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU,
        WS_THICKFRAME, WS_VISIBLE,
    };

    let Ok(raw_h) = window.hwnd() else {
        return;
    };
    let hwnd = (raw_h.0 as isize) as HWND;
    if hwnd.is_null() {
        return;
    }

    unsafe {
        let mut style = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32;
        style &= !(WS_CHILD
            | WS_CAPTION
            | WS_THICKFRAME
            | WS_MINIMIZEBOX
            | WS_MAXIMIZEBOX
            | WS_SYSMENU);
        style |= WS_POPUP | WS_VISIBLE | WS_CLIPSIBLINGS | WS_CLIPCHILDREN;
        SetWindowLongPtrW(hwnd, GWL_STYLE, style as isize);

        let mut ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        ex_style &= !WS_EX_APPWINDOW;
        ex_style |= WS_EX_TOOLWINDOW | WS_EX_TOPMOST;
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style as isize);

        let flags = if focus {
            SWP_FRAMECHANGED | SWP_SHOWWINDOW
        } else {
            SWP_FRAMECHANGED | SWP_SHOWWINDOW | SWP_NOACTIVATE
        };

        SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            monitor.monitor_rect.left,
            monitor.monitor_rect.top,
            monitor.monitor_rect.width(),
            monitor.monitor_rect.height(),
            flags,
        );

        if focus {
            ShowWindow(hwnd, SW_SHOW);
            SetForegroundWindow(hwnd);
        }
    }
}

#[cfg(not(windows))]
fn position_screensaver_window(_window: &WebviewWindow, _monitor: &MonitorDescriptor, _focus: bool) {}

#[cfg(windows)]
fn watch_user_input_and_exit(runtime: Arc<ScreensaverRuntime>, app: AppHandle) {
    use windows_sys::Win32::Foundation::POINT;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;

    fn read_last_input_tick() -> Option<u32> {
        let mut info = LASTINPUTINFO {
            cbSize: core::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        if unsafe { GetLastInputInfo(&mut info) } != 0 {
            Some(info.dwTime)
        } else {
            None
        }
    }

    fn read_cursor() -> Option<POINT> {
        let mut pt = POINT { x: 0, y: 0 };
        if unsafe { GetCursorPos(&mut pt) } != 0 {
            Some(pt)
        } else {
            None
        }
    }

    std::thread::sleep(Duration::from_millis(STARTUP_GRACE_MS));
    if runtime.is_exiting() {
        return;
    }

    let mut baseline_tick = read_last_input_tick().unwrap_or(0);
    let baseline_cursor = read_cursor().unwrap_or(POINT { x: 0, y: 0 });

    while !runtime.is_exiting() {
        std::thread::sleep(Duration::from_millis(INPUT_POLL_MS));
        if runtime.is_exiting() {
            break;
        }

        let current_cursor = read_cursor().unwrap_or(baseline_cursor);
        let dx = (current_cursor.x - baseline_cursor.x).abs();
        let dy = (current_cursor.y - baseline_cursor.y).abs();
        if dx >= MOUSE_MOVE_THRESHOLD_PX || dy >= MOUSE_MOVE_THRESHOLD_PX {
            runtime.request_exit(&app);
            break;
        }

        if let Some(tick) = read_last_input_tick() {
            if tick != baseline_tick {
                // If cursor didn't move beyond tiny optical jitter, only exit on non-jitter input
                // (e.g. keyboard press, mouse click, scroll wheel).
                if dx == 0 && dy == 0 {
                    runtime.request_exit(&app);
                    break;
                }
                baseline_tick = tick;
            }
        }
    }
}

#[cfg(not(windows))]
fn watch_user_input_and_exit(_runtime: Arc<ScreensaverRuntime>, _app: AppHandle) {}

// MARK: - Windows Registry & SystemParametersInfoW Integration

#[cfg(windows)]
mod reg {
    use super::path_looks_like_orai_scr;
    use core::ptr;
    use std::path::Path;
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::Storage::FileSystem::GetShortPathNameW;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW, HKEY,
        HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE, REG_SZ,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_SETSCREENSAVEACTIVE,
        SPI_SETSCREENSAVETIMEOUT,
    };

    const DESKTOP_KEY: &str = "Control Panel\\Desktop";
    const VAL_SCRNSAVE: &str = "SCRNSAVE.EXE";
    const VAL_ACTIVE: &str = "ScreenSaveActive";
    const VAL_TIMEOUT: &str = "ScreenSaveTimeOut";

    fn wide_null(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(core::iter::once(0)).collect()
    }

    /// Converts a path containing spaces to a Windows 8.3 short path when supported by NTFS,
    /// avoiding legacy Control Panel quirks with spaces in `SCRNSAVE.EXE`.
    fn to_registry_safe_path(path: &Path) -> String {
        let full = path.to_string_lossy().to_string();
        if !full.contains(' ') {
            return full;
        }
        let wide = wide_null(&full);
        let needed = unsafe { GetShortPathNameW(wide.as_ptr(), ptr::null_mut(), 0) };
        if needed > 0 {
            let mut buf = vec![0u16; needed as usize];
            let written =
                unsafe { GetShortPathNameW(wide.as_ptr(), buf.as_mut_ptr(), buf.len() as u32) };
            if written > 0 && (written as usize) < buf.len() {
                return String::from_utf16_lossy(&buf[..written as usize]);
            }
        }
        full
    }

    fn read_reg_sz(hkey: HKEY, name: &str) -> Option<String> {
        let wname = wide_null(name);
        let mut value_type: u32 = 0;
        let mut byte_len: u32 = 0;
        let status = unsafe {
            RegQueryValueExW(
                hkey,
                wname.as_ptr(),
                ptr::null_mut(),
                &mut value_type,
                ptr::null_mut(),
                &mut byte_len,
            )
        };
        if status != ERROR_SUCCESS || byte_len == 0 {
            return None;
        }

        let mut buf = vec![0u16; (byte_len as usize + 1) / 2];
        let mut actual_len = (buf.len() * 2) as u32;
        let status = unsafe {
            RegQueryValueExW(
                hkey,
                wname.as_ptr(),
                ptr::null_mut(),
                &mut value_type,
                buf.as_mut_ptr() as *mut u8,
                &mut actual_len,
            )
        };
        if status != ERROR_SUCCESS {
            return None;
        }
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        Some(String::from_utf16_lossy(&buf[..len]))
    }

    fn write_reg_sz(hkey: HKEY, name: &str, value: &str) -> Result<(), String> {
        let wname = wide_null(name);
        let wval = wide_null(value);
        let status = unsafe {
            RegSetValueExW(
                hkey,
                wname.as_ptr(),
                0,
                REG_SZ,
                wval.as_ptr() as *const u8,
                (wval.len() * 2) as u32,
            )
        };
        if status == ERROR_SUCCESS {
            Ok(())
        } else {
            Err(format!("RegSetValueExW({name}) failed: {status}"))
        }
    }

    fn open_desktop_key(writable: bool) -> Result<HKEY, String> {
        let subkey = wide_null(DESKTOP_KEY);
        let access = if writable {
            KEY_QUERY_VALUE | KEY_SET_VALUE
        } else {
            KEY_QUERY_VALUE
        };
        let mut hkey: HKEY = ptr::null_mut();
        let status =
            unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, access, &mut hkey) };
        if status == ERROR_SUCCESS && !hkey.is_null() {
            Ok(hkey)
        } else {
            Err(format!("RegOpenKeyExW failed: {status}"))
        }
    }

    pub fn read_current_screensaver() -> Option<(Option<String>, Option<String>)> {
        let hkey = open_desktop_key(false).ok()?;
        let exe = read_reg_sz(hkey, VAL_SCRNSAVE);
        let active = read_reg_sz(hkey, VAL_ACTIVE);
        unsafe {
            RegCloseKey(hkey);
        }
        Some((exe, active))
    }

    pub fn is_orai_screensaver_active(target: &Path) -> bool {
        let Some((exe, active)) = read_current_screensaver() else {
            return false;
        };
        let active_on = active.as_deref().map(|v| v.trim() == "1").unwrap_or(false);
        let matches_exe = exe
            .as_deref()
            .map(|p| path_looks_like_orai_scr(p, target))
            .unwrap_or(false);
        active_on && matches_exe
    }

    pub fn activate_orai_screensaver(target: &Path, default_timeout: u32) -> Result<(), String> {
        let hkey = open_desktop_key(true)?;
        let safe_path = to_registry_safe_path(target);

        let existing_timeout: u32 = read_reg_sz(hkey, VAL_TIMEOUT)
            .and_then(|s| s.trim().parse::<u32>().ok())
            .filter(|&v| v >= 60)
            .unwrap_or(default_timeout);

        let write_result = (|| -> Result<(), String> {
            write_reg_sz(hkey, VAL_SCRNSAVE, &safe_path)?;
            write_reg_sz(hkey, VAL_ACTIVE, "1")?;
            write_reg_sz(hkey, VAL_TIMEOUT, &existing_timeout.to_string())?;
            Ok(())
        })();

        unsafe {
            RegCloseKey(hkey);
        }
        write_result?;

        unsafe {
            SystemParametersInfoW(
                SPI_SETSCREENSAVETIMEOUT,
                existing_timeout,
                ptr::null_mut(),
                SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
            );
            SystemParametersInfoW(
                SPI_SETSCREENSAVEACTIVE,
                1,
                ptr::null_mut(),
                SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
            );
        }

        Ok(())
    }

    pub fn restore_or_disable_screensaver(
        prev_exe: Option<&str>,
        prev_active: Option<&str>,
    ) -> Result<(), String> {
        let hkey = open_desktop_key(true)?;

        let result = (|| -> Result<(), String> {
            if let Some(prev) = prev_exe.filter(|s| !s.trim().is_empty()) {
                write_reg_sz(hkey, VAL_SCRNSAVE, prev)?;
                let active_str = prev_active.unwrap_or("1");
                write_reg_sz(hkey, VAL_ACTIVE, active_str)?;
            } else {
                let wname = wide_null(VAL_SCRNSAVE);
                unsafe {
                    RegDeleteValueW(hkey, wname.as_ptr());
                }
                write_reg_sz(hkey, VAL_ACTIVE, "0")?;
            }
            Ok(())
        })();

        unsafe {
            RegCloseKey(hkey);
        }
        result?;

        let enable_flag: u32 = match (prev_exe, prev_active) {
            (Some(p), Some(a)) if !p.trim().is_empty() && a.trim() == "1" => 1,
            (Some(p), None) if !p.trim().is_empty() => 1,
            _ => 0,
        };
        unsafe {
            SystemParametersInfoW(
                SPI_SETSCREENSAVEACTIVE,
                enable_flag,
                ptr::null_mut(),
                SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
            );
        }

        Ok(())
    }
}

#[cfg(not(windows))]
mod reg {
    use std::path::Path;

    pub fn read_current_screensaver() -> Option<(Option<String>, Option<String>)> {
        None
    }

    pub fn is_orai_screensaver_active(_target: &Path) -> bool {
        false
    }

    pub fn activate_orai_screensaver(_target: &Path, _default_timeout: u32) -> Result<(), String> {
        Ok(())
    }

    pub fn restore_or_disable_screensaver(
        _prev_exe: Option<&str>,
        _prev_active: Option<&str>,
    ) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_windows_screensaver_cli_flags() {
        assert_eq!(parse_launch_mode(["orAI.exe"]), LaunchMode::Normal);
        assert_eq!(parse_launch_mode(["orAI.scr", "/s"]), LaunchMode::ScreensaverRun);
        assert_eq!(parse_launch_mode(["orAI.scr", "/S"]), LaunchMode::ScreensaverRun);
        assert_eq!(parse_launch_mode(["orAI.scr", "-s"]), LaunchMode::ScreensaverRun);
        assert_eq!(parse_launch_mode(["orAI.scr", "/p", "12345"]), LaunchMode::ScreensaverPreview);
        assert_eq!(parse_launch_mode(["orAI.scr", "/P:12345"]), LaunchMode::ScreensaverPreview);
        assert_eq!(parse_launch_mode(["orAI.scr", "/c"]), LaunchMode::ScreensaverConfigure);
        assert_eq!(parse_launch_mode(["orAI.scr", "/c:67890"]), LaunchMode::ScreensaverConfigure);
    }
}
