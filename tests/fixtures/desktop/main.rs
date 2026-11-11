#[tauri::command]
fn report(app: tauri::AppHandle, mut result: serde_json::Value) {
    result["hostPid"] = serde_json::json!(std::process::id());
    println!("MUN_DESKTOP_SMOKE={}", result);
    if result["status"] != "ready" { app.exit(if result["status"] == "pass" { 0 } else { 1 }); }
}
fn main() {
    tauri_plugin_mun_desktop::builder()
        .invoke_handler(tauri::generate_handler![report])
        .run(tauri::generate_context!())
        .expect("desktop smoke host");
}
