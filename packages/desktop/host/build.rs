fn main() {
    tauri_plugin::Builder::new(&[
        "open_folder",
        "open_file",
        "list_directory",
        "read_text",
        "write_text",
        "revoke_location",
        "window_info",
    ])
    .build();
}
