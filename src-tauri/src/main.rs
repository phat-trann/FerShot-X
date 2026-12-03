// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `fershot upload …` runs as a short-lived command-line client of the running app.
    if let Some(code) = fershot_x_lib::cli_main() { std::process::exit(code); }
    fershot_x_lib::run()
}
