/// Screen-space rectangle in physical pixels (left <= right, top <= bottom).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

impl Rect {
    pub const fn new(left: i32, top: i32, right: i32, bottom: i32) -> Self {
        Self {
            left,
            top,
            right,
            bottom,
        }
    }

    #[allow(dead_code)]
    pub const fn from_xywh(x: i32, y: i32, width: i32, height: i32) -> Self {
        Self {
            left: x,
            top: y,
            right: x + width,
            bottom: y + height,
        }
    }

    pub const fn width(self) -> i32 {
        self.right - self.left
    }

    pub const fn height(self) -> i32 {
        self.bottom - self.top
    }

    pub const fn is_empty(self) -> bool {
        self.right <= self.left || self.bottom <= self.top
    }

    pub fn intersection(self, other: Self) -> Option<Self> {
        let left = self.left.max(other.left);
        let top = self.top.max(other.top);
        let right = self.right.min(other.right);
        let bottom = self.bottom.min(other.bottom);
        let rect = Self {
            left,
            top,
            right,
            bottom,
        };
        if rect.is_empty() {
            None
        } else {
            Some(rect)
        }
    }
}

/// Returns `true` if the union of `windows` completely covers `area`.
///
/// Exact rectangle-subtraction parity with macOS `WindowCoverage.swift`:
/// subtracting each overlapping window from the remaining exposed pieces
/// ensures two side-by-side tiled windows with even a 1px gap between them
/// do NOT falsely pause rendering.
pub fn covers(area: Rect, windows: &[Rect]) -> bool {
    if area.is_empty() {
        return false;
    }

    let mut exposed = vec![area];

    for &window in windows {
        if window.intersection(area).is_none() {
            continue;
        }

        let mut next = Vec::with_capacity(exposed.len() + 4);
        for part in exposed {
            let Some(overlap) = part.intersection(window) else {
                next.push(part);
                continue;
            };

            if part.top < overlap.top {
                next.push(Rect::new(part.left, part.top, part.right, overlap.top));
            }
            if overlap.bottom < part.bottom {
                next.push(Rect::new(part.left, overlap.bottom, part.right, part.bottom));
            }
            if part.left < overlap.left {
                next.push(Rect::new(part.left, overlap.top, overlap.left, overlap.bottom));
            }
            if overlap.right < part.right {
                next.push(Rect::new(overlap.right, overlap.top, part.right, overlap.bottom));
            }
        }

        if next.is_empty() {
            return true;
        }
        exposed = next;
    }

    false
}

/// Checks whether the Windows session is locked (Win+L), on a secure desktop,
/// or running a screensaver so all monitors pause rendering immediately.
#[cfg(windows)]
pub fn is_session_locked_or_screensaver() -> bool {
    use core::ffi::c_void;
    use windows_sys::Win32::Foundation::{BOOL, FALSE};
    use windows_sys::Win32::System::StationsAndDesktops::{
        CloseDesktop, GetUserObjectInformationW, OpenInputDesktop, UOI_NAME,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPI_GETSCREENSAVERRUNNING,
    };

    const DESKTOP_READOBJECTS: u32 = 0x0001;

    unsafe {
        let mut saver_running: BOOL = FALSE;
        if SystemParametersInfoW(
            SPI_GETSCREENSAVERRUNNING,
            0,
            &mut saver_running as *mut BOOL as *mut c_void,
            0,
        ) != 0
            && saver_running != 0
        {
            return true;
        }

        let hdesk = OpenInputDesktop(0, FALSE, DESKTOP_READOBJECTS);
        if hdesk.is_null() {
            // Cannot open input desktop -> Lock screen or UAC secure desktop active.
            return true;
        }

        let mut name_buf = [0u16; 128];
        let mut needed: u32 = 0;
        let ok = GetUserObjectInformationW(
            hdesk,
            UOI_NAME,
            name_buf.as_mut_ptr() as *mut c_void,
            (name_buf.len() * core::mem::size_of::<u16>()) as u32,
            &mut needed,
        );
        CloseDesktop(hdesk);

        if ok == 0 {
            return false;
        }

        let len = name_buf.iter().position(|&c| c == 0).unwrap_or(name_buf.len());
        let desktop_name = String::from_utf16_lossy(&name_buf[..len]);
        !desktop_name.eq_ignore_ascii_case("Default")
    }
}

#[cfg(not(windows))]
pub fn is_session_locked_or_screensaver() -> bool {
    false
}

/// Enumerates opaque, visible, non-cloaked top-level application windows on
/// the current Windows 11 virtual desktop. Ignores desktop shell layers,
/// translucent overlays, minimized windows, and orAI's own windows.
///
/// Only queries window geometry locally — no screen capture or content reading.
#[cfg(windows)]
pub fn enumerate_covering_windows() -> Vec<Rect> {
    use core::ffi::c_void;
    use core::ptr;
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM, RECT, TRUE};
    use windows_sys::Win32::Graphics::Dwm::{
        DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
    };
    use windows_sys::Win32::System::Threading::GetCurrentProcessId;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetLayeredWindowAttributes, GetWindowLongPtrW, GetWindowRect,
        GetWindowThreadProcessId, IsIconic, IsWindowVisible, GWL_EXSTYLE, LWA_ALPHA,
        WS_EX_LAYERED, WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
    };

    struct CollectCtx {
        own_pid: u32,
        rects: Vec<Rect>,
    }

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam as *mut CollectCtx);

        if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
            return TRUE;
        }

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == ctx.own_pid {
            return TRUE;
        }

        // Ignore cloaked windows (other Windows 11 Virtual Desktops, suspended UWP shells).
        let mut cloaked: u32 = 0;
        let hr_cloak = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED as u32,
            &mut cloaked as *mut u32 as *mut c_void,
            core::mem::size_of::<u32>() as u32,
        );
        if hr_cloak >= 0 && cloaked != 0 {
            return TRUE;
        }

        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        if (ex_style & WS_EX_TRANSPARENT) != 0 || (ex_style & WS_EX_TOOLWINDOW) != 0 {
            return TRUE;
        }

        // Ignore translucent windows (desktop remains visible behind them).
        if (ex_style & WS_EX_LAYERED) != 0 {
            let mut alpha: u8 = 255;
            let mut flags: u32 = 0;
            if GetLayeredWindowAttributes(hwnd, ptr::null_mut(), &mut alpha, &mut flags) != 0
                && (flags & LWA_ALPHA) != 0
                && alpha < 255
            {
                return TRUE;
            }
        }

        // Ignore Explorer desktop host and taskbar windows.
        let mut class_buf = [0u16; 128];
        let class_len = GetClassNameW(hwnd, class_buf.as_mut_ptr(), class_buf.len() as i32);
        if class_len > 0 {
            let class_name = String::from_utf16_lossy(&class_buf[..class_len as usize]);
            if matches!(
                class_name.as_str(),
                "Progman"
                    | "WorkerW"
                    | "Shell_TrayWnd"
                    | "Shell_SecondaryTrayWnd"
                    | "Windows.UI.Core.CoreWindow"
                    | "EdgeUiInputTopWndClass"
                    | "NativeHWNDHost"
            ) {
                return TRUE;
            }
        }

        // Prefer DWM extended frame bounds to exclude invisible Windows 11 resize shadows.
        let mut raw_rect = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        let hr_bounds = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS as u32,
            &mut raw_rect as *mut RECT as *mut c_void,
            core::mem::size_of::<RECT>() as u32,
        );
        if hr_bounds < 0 && GetWindowRect(hwnd, &mut raw_rect) == 0 {
            return TRUE;
        }

        let rect = Rect::new(raw_rect.left, raw_rect.top, raw_rect.right, raw_rect.bottom);
        if !rect.is_empty() {
            ctx.rects.push(rect);
        }

        TRUE
    }

    let mut ctx = CollectCtx {
        own_pid: unsafe { GetCurrentProcessId() },
        rects: Vec::with_capacity(32),
    };

    unsafe {
        EnumWindows(Some(enum_proc), &mut ctx as *mut CollectCtx as LPARAM);
    }

    ctx.rects
}

#[cfg(not(windows))]
pub fn enumerate_covering_windows() -> Vec<Rect> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coverage_matches_macos_window_coverage_suite() {
        let area = Rect::from_xywh(0, 39, 1800, 1094);
        let left = Rect::from_xywh(-10, 0, 910, 1200);
        let right = Rect::from_xywh(900, 0, 900, 1200);
        let top = Rect::from_xywh(0, 0, 1800, 700);
        let bottom = Rect::from_xywh(0, 665, 1800, 535);

        assert!(!covers(area, &[]));
        assert!(covers(area, &[area]));
        assert!(!covers(area, &[right, right]));
        assert!(covers(area, &[left, right]));

        let right_gap = Rect::from_xywh(901, 0, 900, 1200);
        assert!(!covers(area, &[left, right_gap]));

        assert!(!covers(area, &[left, top]));
        assert!(covers(area, &[top, bottom]));

        let bottom_right = bottom.intersection(right).unwrap();
        assert!(covers(area, &[left, top, bottom_right]));

        // Multi-monitor negative coordinate display (secondary above/left of primary)
        let upper = Rect::from_xywh(-781, -1410, 3440, 1410);
        let half_left = Rect::from_xywh(-781, -1410, 1720, 1410);
        let half_right = Rect::from_xywh(-781 + 1720, -1410, 1720, 1410);
        assert!(covers(upper, &[half_left, half_right]));
        assert!(!covers(area, &[upper]));
    }
}
