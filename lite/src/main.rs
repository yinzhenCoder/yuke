#![cfg_attr(windows, windows_subsystem = "windows")]
mod codex;
mod notify;
mod profile;
mod sources;
use serde_json::{json, Value};
use std::{fs, path::PathBuf, time::Duration};
use tauri::{
    image::Image, menu::MenuBuilder, tray::TrayIconBuilder,
    utils::config::BackgroundThrottlingPolicy, webview::NewWindowResponse, AppHandle, Manager,
    PhysicalPosition, PhysicalSize, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
use tauri_plugin_autostart::ManagerExt;

struct Host {
    dir: PathBuf,
    home: PathBuf,
    parent: PathBuf,
    client: reqwest::Client,
    smoke: bool,
}
const ERR: &str = "无法完成桌面操作";
fn local(url: &Url) -> bool {
    matches!(
        (url.scheme(), url.host_str()),
        ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
    ) && url.port().is_none()
}
fn guide_link(url: &Url) {
    if url.scheme() == "https"
        && matches!(
            url.host_str(),
            Some(
                "x.com"
                    | "github.com"
                    | "whenreset.app"
                    | "quotawire.com"
                    | "chatgpt.com"
                    | "codex-resets.com"
                    | "claude-resets.com"
                    | "reset.msfpswlai.cn"
                    | "dl.msfpswlai.cn"
            )
        )
    {
        let _ = open::that_detached(url.as_str());
    }
}
fn guide(app: &AppHandle) -> tauri::Result<()> {
    if let Some(w) = app.get_webview_window("guide") {
        w.unminimize()?;
        w.show()?;
        return w.set_focus();
    }
    WebviewWindowBuilder::new(app, "guide", WebviewUrl::App("index.html".into()))
        .title("蹬了么 · 使用说明")
        .inner_size(1200., 850.)
        .min_inner_size(370., 480.)
        .on_navigation(|url| {
            if local(url) {
                return !url.path().starts_with("/widget/");
            }
            guide_link(url);
            false
        })
        .on_new_window(|url, _| {
            guide_link(&url);
            NewWindowResponse::Deny
        })
        .build()?;
    Ok(())
}
fn emit(app: &AppHandle, command: &str) {
    if let Some(w) = app.get_webview_window("widget") {
        let _ = w.eval(format!("window.liteMenu?.({})", json!(command)));
    }
}
fn tray(app: &AppHandle) -> tauri::Result<()> {
    let menu = MenuBuilder::new(app)
        .text("check", "查额度重置")
        .text("log", "重置日志")
        .text("guide", "使用说明")
        .text("hide", "隐藏悬浮窗")
        .separator()
        .text("quit", "退出蹬了么")
        .build()?;
    #[cfg(target_os = "macos")]
    let icon = Image::from_bytes(include_bytes!("../../assets/trayTemplate@2x.png"))?;
    #[cfg(windows)]
    let icon = Image::from_bytes(include_bytes!("../../assets/tray.png"))?;
    let builder = TrayIconBuilder::with_id("main")
        .menu(&menu)
        .icon(icon)
        .icon_as_template(cfg!(target_os = "macos"))
        .tooltip("蹬了么 · 正在监听官方额外重置")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "guide" => {
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = guide(&handle);
                });
            }
            id => emit(app, id),
        });
    #[cfg(windows)]
    let builder = builder
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                emit(tray.app_handle(), "show");
            }
        });
    builder.build(app)?;
    Ok(())
}

// Anchor the right edge when the full card shrinks to its countdown.
fn place(w: &WebviewWindow, width: u32, height: u32, initial: bool) -> tauri::Result<()> {
    let scale = w.scale_factor()?;
    let new = PhysicalSize::new(
        (width as f64 * scale).round() as u32,
        (height as f64 * scale).round() as u32,
    );
    let old = w.outer_size()?;
    let pos = w.outer_position()?;
    let stored = if initial && !w.state::<Host>().smoke {
        fs::read(w.state::<Host>().dir.join("position.json"))
            .ok()
            .and_then(|b| serde_json::from_slice::<[i32; 2]>(&b).ok())
    } else {
        None
    };
    let monitor = if let Some([x, y]) = stored {
        w.monitor_from_point(x as f64 - 10., y as f64 + 10.)?
    } else if initial {
        w.primary_monitor()?
    } else {
        w.current_monitor()?
    };
    if let Some(monitor) = monitor.or(w.primary_monitor()?) {
        let area = monitor.work_area();
        let right = area.position.x + area.size.width as i32;
        let bottom = area.position.y + area.size.height as i32;
        let [x, y] = if initial {
            stored.unwrap_or([
                right - (16. * scale) as i32,
                area.position.y + (36. * scale) as i32,
            ])
        } else {
            [pos.x + old.width as i32, pos.y]
        };
        let left = x
            .min(right)
            .saturating_sub(new.width as i32)
            .max(area.position.x);
        let top = y.min(bottom - new.height as i32).max(area.position.y);
        w.set_position(PhysicalPosition::new(left, top))?;
    }
    if old != new {
        w.set_size(new)?;
    }
    Ok(())
}
fn show(w: &WebviewWindow, focus: bool) -> tauri::Result<()> {
    if w.is_minimized()? {
        w.unminimize()?;
    }
    w.show()?;
    if focus {
        w.set_focus()?;
    }
    Ok(())
}
#[tauri::command]
async fn widget(
    window: WebviewWindow,
    op: String,
    value: Value,
    host: tauri::State<'_, Host>,
) -> Result<Value, &'static str> {
    // Never grant commands to the offline documentation webview.
    if window.label() != "widget" {
        return Err(ERR);
    }
    let w = &window;
    let app = w.app_handle();
    if host.smoke
        && !matches!(
            op.as_str(),
            "load"
                | "show"
                | "resize"
                | "hide"
                | "tooltip"
                | "save"
                | "startup_error"
                | "smoke_pass"
                | "quit"
        )
    {
        return Err("模拟模式禁止外部操作");
    }
    match op.as_str() {
        "load" => {
            if host.smoke {
                return Ok(json!({"smoke":true,"login":false}));
            }
            let state = profile::load(&host.dir, &host.parent)?;
            return Ok(
                json!({"state":state,"login":app.autolaunch().is_enabled().unwrap_or(false)}),
            );
        }
        "save" => {
            if !host.smoke {
                profile::save(&host.dir, value.as_str().ok_or(ERR)?)?;
            }
        }
        "request" => {
            return sources::get(&host.client, value.as_str().ok_or(ERR)?)
                .await
                .map(Value::String)
        }
        "account" => return codex::read(&host.home, value.as_bool().ok_or(ERR)?).await,
        "launch" => codex::launch(&host.home, &host.dir, &value).await?,
        "folder" => {
            return Ok(json!(rfd::AsyncFileDialog::new()
                .set_title("选择预设会话工作目录")
                .pick_folder()
                .await
                .map(|p| p.path().to_string_lossy().into_owned())))
        }
        "login" => {
            let login = app.autolaunch();
            if value.as_bool().ok_or(ERR)? {
                login.enable()
            } else {
                login.disable()
            }
            .map_err(|_| "无法设置登录自启。")?;
        }
        "open" => sources::open_link(value.as_str().ok_or(ERR)?)?,
        "notify" => notify::show(
            app,
            value["title"].as_str().ok_or(ERR)?,
            value["body"].as_str().ok_or(ERR)?,
            value["sound"] == true,
        )?,
        "tooltip" => {
            if let Some(tray) = app.tray_by_id("main") {
                let tip: String = value.as_str().ok_or(ERR)?.chars().take(55).collect();
                tray.set_tooltip(Some(format!("蹬了么 · {tip}")))
                    .map_err(|_| ERR)?;
            }
        }
        "resize" => {
            let (width, height) = (value[0].as_u64().ok_or(ERR)?, value[1].as_u64().ok_or(ERR)?);
            if !(200..=450).contains(&width) || !(38..=800).contains(&height) {
                return Err(ERR);
            }
            place(w, width as u32, height as u32, false).map_err(|_| ERR)?;
        }
        "drag" => w.start_dragging().map_err(|_| ERR)?,
        "hide" => w.hide().map_err(|_| ERR)?,
        "show" => show(w, value == true).map_err(|_| ERR)?,
        "quit" => app.exit(0),
        "smoke_pass" if host.smoke => {
            println!("Lite UI passed");
            app.exit(0);
        }
        "startup_error" => {
            eprintln!("startup: {value}");
            if !host.smoke {
                rfd::AsyncMessageDialog::new()
                    .set_title("蹬了么")
                    .set_description(value.as_str().unwrap_or(ERR))
                    .show()
                    .await;
            }
            app.exit(1);
        }
        _ => return Err(ERR),
    }
    Ok(Value::Null)
}

fn main() {
    let smoke = std::env::args().any(|a| a == "--lite-smoke");
    let mut builder = tauri::Builder::default();
    if !smoke {
        builder = builder
            .plugin(tauri_plugin_single_instance::init(|app, _, _| {
                emit(app, "show")
            }))
            .plugin(
                tauri_plugin_autostart::Builder::new()
                    .app_name("ResetYetLite")
                    .build(),
            );
    }
    builder
        .invoke_handler(tauri::generate_handler![widget])
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            let dir = app.path().app_data_dir()?;
            if !smoke {
                fs::create_dir_all(&dir)?;
            }
            app.manage(Host {
                dir,
                home: app.path().home_dir()?,
                parent: app.path().config_dir()?,
                client: reqwest::Client::builder()
                    .redirect(reqwest::redirect::Policy::none())
                    .https_only(true)
                    .build()?,
                smoke,
            });
            let w = WebviewWindowBuilder::new(
                app,
                "widget",
                WebviewUrl::App("widget/index.html".into()),
            )
            .title("蹬了么")
            .visible(false)
            .focused(false)
            .always_on_top(true)
            .visible_on_all_workspaces(true)
            .skip_taskbar(true)
            .inner_size(368., 346.)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .transparent(true)
            .decorations(false)
            .shadow(false)
            .disable_drag_drop_handler()
            .background_throttling(BackgroundThrottlingPolicy::Disabled)
            .on_navigation(|url| local(url) && url.path() == "/widget/index.html")
            .on_new_window(|_, _| NewWindowResponse::Deny)
            .build()?;
            place(&w, 368, 346, true)?;
            let handle = app.handle().clone();
            w.on_window_event(move |e| match e {
                WindowEvent::CloseRequested { api, .. } => {
                    api.prevent_close();
                    emit(&handle, "collapse");
                }
                WindowEvent::Moved(pos) if !smoke => {
                    if let Some(w) = handle.get_webview_window("widget") {
                        if let Ok(size) = w.outer_size() {
                            let _ = fs::write(
                                handle.state::<Host>().dir.join("position.json"),
                                json!([pos.x + size.width as i32, pos.y]).to_string(),
                            );
                        }
                    }
                }
                _ => {}
            });
            if !smoke {
                tray(app.handle())?;
                if std::env::args().any(|a| a == "--guide") {
                    guide(app.handle())?;
                }
                // Timers in a hidden webview may be throttled. Wake it from the native event loop.
                let handle = app.handle().clone();
                std::thread::spawn(move || loop {
                    std::thread::sleep(Duration::from_secs(5));
                    emit(&handle, "tick");
                });
            } else {
                std::thread::spawn(|| {
                    std::thread::sleep(Duration::from_secs(25));
                    eprintln!("Lite test timeout");
                    std::process::exit(2);
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("蹬了么启动失败");
}
