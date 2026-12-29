use tauri::AppHandle;

const UNDELIVERED: &str = "系统通知未送达，请检查通知权限。";

#[cfg(target_os = "macos")]
pub fn show(app: &AppHandle, title: &str, body: &str, sound: bool) -> Result<(), &'static str> {
    use mac_notification_sys::{send_notification, set_application, Notification};
    let _ = set_application(&app.config().identifier);
    let mut settings = Notification::new();
    if sound {
        settings.sound("Glass");
    }
    send_notification(title, None, body, Some(&settings))
        .map(|_| ())
        .map_err(|_| UNDELIVERED)
}

// The portable ZIP has no registered Windows Start-menu shortcut. Use the
// existing notification-area icon so the app doesn't need an installer.
#[cfg(windows)]
pub fn show(app: &AppHandle, title: &str, body: &str, sound: bool) -> Result<(), &'static str> {
    use windows_sys::Win32::UI::Shell::{
        Shell_NotifyIconW, NIF_INFO, NIIF_INFO, NIIF_NOSOUND, NIIF_RESPECT_QUIET_TIME, NIM_MODIFY,
        NOTIFYICONDATAW,
    };
    fn wide<const N: usize>(s: &str) -> [u16; N] {
        let mut out = [0; N];
        for (a, b) in out.iter_mut().take(N - 1).zip(s.encode_utf16()) {
            *a = b;
        }
        out
    }
    let title = wide::<64>(title);
    let body = wide::<256>(body);
    let ok = app
        .tray_by_id("main")
        .ok_or(UNDELIVERED)?
        .with_inner_tray_icon(move |icon| {
            let mut msg = NOTIFYICONDATAW {
                cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32,
                hWnd: icon.window_handle(),
                uFlags: NIF_INFO,
                szInfoTitle: title,
                szInfo: body,
                dwInfoFlags: NIIF_INFO
                    | NIIF_RESPECT_QUIET_TIME
                    | if sound { 0 } else { NIIF_NOSOUND },
                ..Default::default()
            };
            // tray-icon assigns a process-local serial to the icon on its own HWND.
            // NIM_MODIFY silently rejects absent IDs. There is only one icon.
            (1..=4).any(|id| {
                msg.uID = id;
                // SAFETY: icon is alive on its main thread, msg owns both UTF-16 buffers.
                unsafe { Shell_NotifyIconW(NIM_MODIFY, &msg) != 0 }
            })
        })
        .map_err(|_| UNDELIVERED)?;
    if ok {
        Ok(())
    } else {
        Err(UNDELIVERED)
    }
}
