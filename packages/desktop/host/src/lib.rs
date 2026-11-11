mod files;
use files::{GrantInfo, Locations, Result};
use tauri::{Manager, State, WebviewWindow, WebviewWindowBuilder, Wry};
use tauri_plugin_dialog::DialogExt;

#[tauri::command]
async fn open_folder(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<'_, Locations>,
) -> Result<Option<GrantInfo>> {
    let picked = app
        .dialog()
        .file()
        .set_parent(&window)
        .blocking_pick_folder();
    picked
        .map(|p| {
            p.into_path()
                .map_err(|e| files::error("IO", e.to_string()))
                .and_then(|p| state.authorize(&p, true))
        })
        .transpose()
}
#[tauri::command]
async fn open_file(
    app: tauri::AppHandle,
    window: WebviewWindow,
    state: State<'_, Locations>,
) -> Result<Option<GrantInfo>> {
    let picked = app.dialog().file().set_parent(&window).blocking_pick_file();
    picked
        .map(|p| {
            p.into_path()
                .map_err(|e| files::error("IO", e.to_string()))
                .and_then(|p| state.authorize(&p, false))
        })
        .transpose()
}
#[tauri::command]
async fn list_directory(
    state: State<'_, Locations>,
    grant: String,
    path: String,
) -> Result<Vec<files::Entry>> {
    state.list(&grant, &path)
}
#[tauri::command]
async fn read_text(state: State<'_, Locations>, grant: String, path: String) -> Result<String> {
    state.read(&grant, &path)
}
#[tauri::command]
async fn write_text(
    state: State<'_, Locations>,
    grant: String,
    path: String,
    text: String,
    expected_text: String,
) -> Result<()> {
    state.write(&grant, &path, &text, &expected_text)
}
#[tauri::command]
fn revoke_location(state: State<'_, Locations>, grant: String) {
    state.revoke(&grant)
}
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowInfo {
    label: String,
    title: String,
    scale_factor: f64,
}
#[tauri::command]
fn window_info(window: WebviewWindow) -> Result<WindowInfo> {
    Ok(WindowInfo {
        label: window.label().into(),
        title: window
            .title()
            .map_err(|e| files::error("NATIVE_ERROR", e.to_string()))?,
        scale_factor: window
            .scale_factor()
            .map_err(|e| files::error("NATIVE_ERROR", e.to_string()))?,
    })
}

pub fn init() -> tauri::plugin::TauriPlugin<Wry> {
    tauri::plugin::Builder::new("mun-desktop")
        .invoke_handler(tauri::generate_handler![
            open_folder,
            open_file,
            list_directory,
            read_text,
            write_text,
            revoke_location,
            window_info
        ])
        .setup(|app, _| {
            app.manage(Locations::default());
            Ok(())
        })
        .build()
}

/// The host renders no UI: it loads the existing web build and exposes scoped services.
pub fn builder() -> tauri::Builder<Wry> {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(init())
        .setup(|app| {
            let config = app
                .config()
                .app
                .windows
                .first()
                .ok_or("Expected a main window configuration")?;
            let development = if cfg!(debug_assertions) {
                app.config().build.dev_url.clone()
            } else {
                None
            };
            WebviewWindowBuilder::from_config(app, config)?
                .on_navigation(move |url| {
                    if let Some(dev) = &development {
                        if url.origin() == dev.origin() {
                            return true;
                        }
                    }
                    (url.scheme() == "tauri" && url.host_str() == Some("localhost"))
                        || (matches!(url.scheme(), "http" | "https")
                            && url.host_str() == Some("tauri.localhost"))
                })
                .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
                .on_download(|_, _| false)
                .devtools(cfg!(debug_assertions))
                .build()?;
            Ok(())
        })
}

pub fn run(context: tauri::Context<Wry>) {
    builder().run(context).expect("Mün desktop host failed");
}
