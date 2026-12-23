// Hide the console window on Windows release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if std::env::args().any(|a| a == "--mcp") {
        popfocus_lib::serve_mcp()
    } else {
        popfocus_lib::run()
    }
}
