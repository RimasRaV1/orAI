use crate::coverage::Rect;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MonitorDescriptor {
    /// Stable Windows device identifier (e.g. `\\.\DISPLAY1`).
    pub id: String,
    /// Full display bounds in virtual desktop pixels.
    pub monitor_rect: Rect,
    /// Desktop work area (excluding taskbar) in virtual desktop pixels.
    pub work_rect: Rect,
    /// Whether this is the primary Windows monitor.
    pub is_primary: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WallpaperStrategy {
    /// Classic Windows 10 / Windows 11 (21H2–23H2): sibling top-level WorkerW behind SHELLDLL_DefView.
    ClassicWorkerW,
    /// Windows 11 24H2+ ("Raised Desktop"): child WorkerW inside Progman beneath SHELLDLL_DefView.
    RaisedProgmanWorkerW,
    /// Fallback directly inside Progman positioned right behind SHELLDLL_DefView.
    ProgmanDirect,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DesktopHost {
    pub parent_hwnd: isize,
    pub strategy: WallpaperStrategy,
    pub defview_hwnd: isize,
}

#[cfg(windows)]
mod imp {
    use super::{DesktopHost, MonitorDescriptor, WallpaperStrategy};
    use crate::coverage::Rect;
    use core::ptr;
    use windows_sys::Win32::Foundation::{BOOL, FALSE, HWND, LPARAM, POINT, RECT, TRUE};
    use windows_sys::Win32::Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, ScreenToClient, HDC, HMONITOR, MONITORINFO,
        MONITORINFOEXW,
    };
    use windows_sys::Win32::System::Threading::GetCurrentProcessId;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, FindWindowExW, FindWindowW, GetForegroundWindow, GetParent, GetWindowLongPtrW,
        GetWindowRect, GetWindowThreadProcessId, IsWindow, IsWindowVisible, SendMessageTimeoutW,
        SetForegroundWindow, SetParent, SetWindowLongPtrW, SetWindowPos, ShowWindow, GWL_EXSTYLE,
        GWL_STYLE, HWND_TOP, HWND_TOPMOST, SMTO_NORMAL, SWP_FRAMECHANGED, SWP_NOACTIVATE,
        SWP_SHOWWINDOW, SW_SHOW, WS_CAPTION, WS_CHILD, WS_CLIPCHILDREN, WS_CLIPSIBLINGS,
        WS_EX_APPWINDOW, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
        WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_POPUP, WS_SYSMENU, WS_THICKFRAME, WS_VISIBLE,
    };

    const MONITORINFOF_PRIMARY_FLAG: u32 = 1;
    const MSG_SPAWN_WORKERW: u32 = 0x052C;

    fn wide_null(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(core::iter::once(0)).collect()
    }

    pub fn enumerate_monitors() -> Vec<MonitorDescriptor> {
        unsafe extern "system" fn enum_monitor_proc(
            hmonitor: HMONITOR,
            _hdc: HDC,
            _rect: *mut RECT,
            lparam: LPARAM,
        ) -> BOOL {
            let monitors = &mut *(lparam as *mut Vec<MonitorDescriptor>);
            let mut info: MONITORINFOEXW = core::mem::zeroed();
            info.monitorInfo.cbSize = core::mem::size_of::<MONITORINFOEXW>() as u32;

            if GetMonitorInfoW(hmonitor, &mut info as *mut MONITORINFOEXW as *mut MONITORINFO) != 0
            {
                let mon = info.monitorInfo.rcMonitor;
                let work = info.monitorInfo.rcWork;
                let len = info
                    .szDevice
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(info.szDevice.len());
                let id = String::from_utf16_lossy(&info.szDevice[..len]);
                let is_primary = (info.monitorInfo.dwFlags & MONITORINFOF_PRIMARY_FLAG) != 0;

                monitors.push(MonitorDescriptor {
                    id,
                    monitor_rect: Rect::new(mon.left, mon.top, mon.right, mon.bottom),
                    work_rect: Rect::new(work.left, work.top, work.right, work.bottom),
                    is_primary,
                });
            }

            TRUE
        }

        let mut monitors: Vec<MonitorDescriptor> = Vec::new();
        unsafe {
            EnumDisplayMonitors(
                ptr::null_mut(),
                ptr::null(),
                Some(enum_monitor_proc),
                &mut monitors as *mut Vec<MonitorDescriptor> as LPARAM,
            );
        }

        // Ensure primary monitor is always first, with deterministic ordering for secondaries.
        monitors.sort_by(|a, b| b.is_primary.cmp(&a.is_primary).then_with(|| a.id.cmp(&b.id)));
        monitors
    }

    /// Locates the desktop wallpaper host layer across both:
    /// 1. Classic Windows 10 / Windows 11 (21H2–23H2) top-level sibling `WorkerW` behind `SHELLDLL_DefView`.
    /// 2. Windows 11 24H2+ ("Raised Desktop") child `WorkerW` / `Progman` beneath `SHELLDLL_DefView`.
    pub fn find_desktop_host() -> Option<DesktopHost> {
        let progman_cls = wide_null("Progman");
        let workerw_cls = wide_null("WorkerW");
        let defview_cls = wide_null("SHELLDLL_DefView");

        unsafe {
            let progman = FindWindowW(progman_cls.as_ptr(), ptr::null());
            if progman.is_null() {
                return None;
            }

            // Trigger Explorer to spawn/expose the WorkerW wallpaper layer behind desktop icons.
            let mut result: usize = 0;
            SendMessageTimeoutW(
                progman,
                MSG_SPAWN_WORKERW,
                0x0000_000D,
                0x0000_0001,
                SMTO_NORMAL,
                1000,
                &mut result,
            );
            SendMessageTimeoutW(
                progman,
                MSG_SPAWN_WORKERW,
                0,
                0,
                SMTO_NORMAL,
                1000,
                &mut result,
            );

            // Strategy 1: Classic top-level WorkerW sibling behind the top-level window hosting SHELLDLL_DefView.
            struct ClassicSearch {
                progman: HWND,
                workerw_cls: *const u16,
                defview_cls: *const u16,
                found: Option<DesktopHost>,
            }

            unsafe extern "system" fn enum_classic(top: HWND, lparam: LPARAM) -> BOOL {
                let state = &mut *(lparam as *mut ClassicSearch);
                let defview =
                    FindWindowExW(top, ptr::null_mut(), state.defview_cls, ptr::null());
                if !defview.is_null() && top != state.progman {
                    let worker = FindWindowExW(ptr::null_mut(), top, state.workerw_cls, ptr::null());
                    if !worker.is_null() {
                        state.found = Some(DesktopHost {
                            parent_hwnd: worker as isize,
                            strategy: WallpaperStrategy::ClassicWorkerW,
                            defview_hwnd: defview as isize,
                        });
                        return FALSE;
                    }
                }
                TRUE
            }

            let mut classic = ClassicSearch {
                progman,
                workerw_cls: workerw_cls.as_ptr(),
                defview_cls: defview_cls.as_ptr(),
                found: None,
            };
            EnumWindows(Some(enum_classic), &mut classic as *mut ClassicSearch as LPARAM);
            if let Some(host) = classic.found {
                return Some(host);
            }

            // Strategy 2: Windows 11 24H2+ ("Raised Desktop") — SHELLDLL_DefView & WorkerW are children of Progman.
            let progman_defview =
                FindWindowExW(progman, ptr::null_mut(), defview_cls.as_ptr(), ptr::null());

            let child_worker = if !progman_defview.is_null() {
                let behind_defview =
                    FindWindowExW(progman, progman_defview, workerw_cls.as_ptr(), ptr::null());
                if !behind_defview.is_null() {
                    behind_defview
                } else {
                    FindWindowExW(progman, ptr::null_mut(), workerw_cls.as_ptr(), ptr::null())
                }
            } else {
                FindWindowExW(progman, ptr::null_mut(), workerw_cls.as_ptr(), ptr::null())
            };

            if !child_worker.is_null() {
                let mut wr: RECT = core::mem::zeroed();
                let has_valid_bounds = GetWindowRect(child_worker, &mut wr) != 0
                    && (wr.right - wr.left) > 0
                    && (wr.bottom - wr.top) > 0;

                if has_valid_bounds && IsWindowVisible(child_worker) != 0 {
                    return Some(DesktopHost {
                        parent_hwnd: child_worker as isize,
                        strategy: WallpaperStrategy::RaisedProgmanWorkerW,
                        defview_hwnd: progman_defview as isize,
                    });
                }
            }

            // Strategy 3: Direct child of Progman inserted immediately behind SHELLDLL_DefView.
            Some(DesktopHost {
                parent_hwnd: progman as isize,
                strategy: WallpaperStrategy::ProgmanDirect,
                defview_hwnd: progman_defview as isize,
            })
        }
    }

    pub fn is_attached_to_valid_desktop(hwnd_raw: isize) -> bool {
        if hwnd_raw == 0 {
            return false;
        }
        unsafe {
            let hwnd = hwnd_raw as HWND;
            let parent = GetParent(hwnd);
            !parent.is_null() && IsWindow(parent) != 0
        }
    }

    /// Attaches a borderless WebView2 window behind desktop icons on the specified monitor.
    /// Uses `ScreenToClient` so monitors located to the left or above the primary monitor
    /// align accurately inside the virtual desktop `WorkerW`/`Progman` coordinate space.
    pub fn attach_as_wallpaper(hwnd_raw: isize, monitor: &MonitorDescriptor) -> Option<DesktopHost> {
        if hwnd_raw == 0 {
            return None;
        }
        let host = find_desktop_host()?;
        let hwnd = hwnd_raw as HWND;
        let parent = host.parent_hwnd as HWND;

        unsafe {
            // Strip top-level chrome/popup flags and mark as click-through child window.
            let mut style = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32;
            style &= !(WS_POPUP
                | WS_CAPTION
                | WS_THICKFRAME
                | WS_MINIMIZEBOX
                | WS_MAXIMIZEBOX
                | WS_SYSMENU);
            style |= WS_CHILD | WS_VISIBLE | WS_CLIPSIBLINGS | WS_CLIPCHILDREN;
            SetWindowLongPtrW(hwnd, GWL_STYLE, style as isize);

            let mut ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
            ex_style &= !(WS_EX_APPWINDOW | WS_EX_TOPMOST);
            ex_style |= WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style as isize);

            SetParent(hwnd, parent);

            // Convert monitor virtual coordinates into parent WorkerW/Progman client coordinates.
            let mut origin = POINT {
                x: monitor.monitor_rect.left,
                y: monitor.monitor_rect.top,
            };
            ScreenToClient(parent, &mut origin);

            // For ProgmanDirect fallback, position strictly behind SHELLDLL_DefView so desktop icons stay on top.
            let z_after = match host.strategy {
                WallpaperStrategy::ProgmanDirect if host.defview_hwnd != 0 => {
                    host.defview_hwnd as HWND
                }
                _ => HWND_TOP,
            };

            SetWindowPos(
                hwnd,
                z_after,
                origin.x,
                origin.y,
                monitor.monitor_rect.width(),
                monitor.monitor_rect.height(),
                SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
            );
        }

        Some(host)
    }

    /// Promotes the primary wallpaper window above other windows for interactive control mode (`Ctrl+Shift+O`).
    /// Returns the previously focused external window HWND so focus can be restored on `Esc`.
    pub fn detach_to_control_mode(hwnd_raw: isize, monitor: &MonitorDescriptor) -> isize {
        if hwnd_raw == 0 {
            return 0;
        }
        let hwnd = hwnd_raw as HWND;

        unsafe {
            let prev_fg = GetForegroundWindow();
            let mut prev_external: isize = 0;
            if !prev_fg.is_null() {
                let mut fg_pid: u32 = 0;
                GetWindowThreadProcessId(prev_fg, &mut fg_pid);
                if fg_pid != GetCurrentProcessId() {
                    prev_external = prev_fg as isize;
                }
            }

            SetParent(hwnd, ptr::null_mut());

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
            ex_style &= !(WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_APPWINDOW);
            ex_style |= WS_EX_TOOLWINDOW | WS_EX_TOPMOST;
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style as isize);

            SetWindowPos(
                hwnd,
                HWND_TOPMOST,
                monitor.monitor_rect.left,
                monitor.monitor_rect.top,
                monitor.monitor_rect.width(),
                monitor.monitor_rect.height(),
                SWP_FRAMECHANGED | SWP_SHOWWINDOW,
            );

            ShowWindow(hwnd, SW_SHOW);
            SetForegroundWindow(hwnd);

            prev_external
        }
    }

    pub fn restore_foreground_window(prev_hwnd_raw: isize) {
        if prev_hwnd_raw == 0 {
            return;
        }
        unsafe {
            let prev = prev_hwnd_raw as HWND;
            if IsWindow(prev) != 0 {
                SetForegroundWindow(prev);
            }
        }
    }

    pub fn detach_before_close(hwnd_raw: isize) {
        if hwnd_raw == 0 {
            return;
        }
        unsafe {
            SetParent(hwnd_raw as HWND, ptr::null_mut());
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::{DesktopHost, MonitorDescriptor};
    use crate::coverage::Rect;

    pub fn enumerate_monitors() -> Vec<MonitorDescriptor> {
        vec![MonitorDescriptor {
            id: "DISPLAY1".to_string(),
            monitor_rect: Rect::from_xywh(0, 0, 1920, 1080),
            work_rect: Rect::from_xywh(0, 0, 1920, 1040),
            is_primary: true,
        }]
    }

    pub fn is_attached_to_valid_desktop(_hwnd_raw: isize) -> bool {
        true
    }

    pub fn attach_as_wallpaper(
        _hwnd_raw: isize,
        _monitor: &MonitorDescriptor,
    ) -> Option<DesktopHost> {
        None
    }

    pub fn detach_to_control_mode(_hwnd_raw: isize, _monitor: &MonitorDescriptor) -> isize {
        0
    }

    pub fn restore_foreground_window(_prev_hwnd_raw: isize) {}

    pub fn detach_before_close(_hwnd_raw: isize) {}
}

pub use imp::{
    attach_as_wallpaper, detach_before_close, detach_to_control_mode, enumerate_monitors,
    is_attached_to_valid_desktop, restore_foreground_window,
};
