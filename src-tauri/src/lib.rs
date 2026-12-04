#[cfg(feature = "native-acceptance")]
mod acceptance;
mod commands;
mod diagnostics;
mod ftp;
mod ftp_credentials;
mod local_cache;
mod imaging;
mod area_capture;
mod preferences;
mod preferences_window;
mod application_preferences;
mod application_services;
mod export_destination;
mod clipboard_import;
mod automatic_capture;
mod scroll_preferences;
mod effects;
#[cfg(any(target_os="macos",test))]
mod reopen_policy;
mod lifecycle;
mod library_window;
mod window_layout;
mod shortcuts;
mod desktop_menu;
mod menu_bar;
mod capture_upload;
mod updates;
mod update_notifications;
mod active_window;
mod display_capture;
mod document_open;
mod recording;
mod live_text;
mod window_mask;
mod cli_bridge;
pub use cli_bridge::cli_main;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .manage(imaging::NativeJobs::default())
        .manage(recording::RecordingStore::default())
        .manage(updates::UpdateStore::default())
        .manage(automatic_capture::StopState::default())
        .manage(window_layout::LayoutStore::default())
        .manage(library_window::EditorInbox::default())
        .manage(library_window::TextCaptureInbox::default())
        .manage(diagnostics::DiagnosticStore::default())
        .manage(area_capture::AreaStore::default())
        .manage(ftp::FtpStore::default())
        .manage(local_cache::LocalStore::default())
        .manage(preferences::PreferenceGate::default())
        .manage(menu_bar::MenuBarState::default())
        .manage(shortcuts::ShortcutStore::default())
        .manage(document_open::DocumentOpenStore::default())
        .on_window_event(lifecycle::on_window_event)
        .setup(|_app| {
            if updates::install_notifications(_app.handle()).is_err(){diagnostics::record(_app.handle(),diagnostics::Area::App,diagnostics::Event::Failed,diagnostics::Code::Other);}
            diagnostics::install_failure_diagnostics(_app.handle());
            active_window::install();
            if shortcuts::restore(_app.handle()).is_err(){diagnostics::record(_app.handle(),diagnostics::Area::Settings,diagnostics::Event::Failed,diagnostics::Code::SettingsFailed);}
            if window_layout::restore(_app.handle()).is_err(){diagnostics::technical(_app.handle(),"read_window_layout",diagnostics::Stage::WindowRestore,0);}
            lifecycle::setup_main(_app.handle())?;
            diagnostics::start_cleanup(_app.handle());
            diagnostics::record(_app.handle(),diagnostics::Area::App,diagnostics::Event::Started,diagnostics::Code::None);
            if let Err(error) = ftp::recover(_app.handle()) { let _ = tauri::Emitter::emit_to(_app.handle(), "main", "fershot-ftp-error", error.message); }
            // Startup maintenance waits so a first capture right after launch has the machine to itself.
            { let handle = _app.handle().clone(); std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_secs(20)); recording::recover_history(&handle); }); }
            cli_bridge::start(_app.handle());
            #[cfg(feature = "native-acceptance")] acceptance::setup(_app)?;
            Ok(())
        })
        .menu(desktop_menu::build)
        .on_menu_event(desktop_menu::on_event)
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_autostart::Builder::new().app_name("FerShot X").build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().with_handler(shortcuts::on_shortcut).build())
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            window_layout::read_window_layout,
            window_layout::set_window_layout,
            window_layout::select_window_view,
            window_layout::close_settings_panel,
            updates::updater_configuration,
            updates::read_update_state,
            updates::request_update,
            updates::publish_update_state,
            updates::claim_update_check,
            updates::begin_update_install,
            updates::end_update_install,
            capture_upload::read_capture_upload_mode,
            automatic_capture::capture_scroll_image,
            scroll_preferences::read_scroll_preferences,
            scroll_preferences::save_scroll_preferences,
            library_window::fit_editor_window,
            library_window::preview_captured_text,
            library_window::take_text_capture,
            library_window::show_editor,
            library_window::present_editor,
            live_text::live_text_supported,live_text::live_text_open,live_text::live_text_layout,live_text::live_text_close,
            recording::cursor::read_recording_cursor,
            recording::release_recording_preview,recording::release_recording_editor,recording::read_recording_settings,recording::save_recording_settings,recording::read_recording_status,recording::start_recording,recording::stop_recording,recording::recording_list,recording::recording_document,recording::recording_save_draft,recording::recording_remove,recording::recording_save,recording::recording_save_gif,recording::recording_copy,recording::recording_edit,recording::recording_take,recording::recording_open_failed,recording::recording_copy_library,ftp::ftp_enqueue_video,ftp::ftp_video_preview,ftp::ftp_edit_video,
            library_window::library_image,
            library_window::copy_library_images,
            library_window::library_thumbnail,
            library_window::edit_library_image,
            library_window::take_editor_image,
            diagnostics::read_log_preferences,
            diagnostics::save_log_preferences,
            diagnostics::open_logs_folder,
            diagnostics::record_diagnostic,
            ftp::ftp_read_settings,
            ftp::ftp_open_in_browser,
            ftp::ftp_read_preview_auth,
            ftp::ftp_save_preview_auth,
            ftp::ftp_save_settings,
            ftp::ftp_enqueue,
            ftp::ftp_upload_files,
            ftp::ftp_start,
            ftp::ftp_list,
            ftp::ftp_remove,
            ftp::ftp_delete_remote,
            local_cache::local_cache_list,
            local_cache::local_cache_save_draft,
            local_cache::local_cache_remove,
            imaging::capture_image,
            imaging::capture_repeat_area,
            area_capture::repeat_area_available,
            imaging::capture_active_window,
            imaging::process_image,
            imaging::save_image,
            imaging::copy_image,
            preferences::load_preferences,
            preferences_window::open_preferences_window,
            preferences_window::content_ready,
            window_mask::window_painted,
            lifecycle::quit_ready,
            cli_bridge::read_cli_access,
            cli_bridge::set_cli_access,
            cli_bridge::install_cli_command,
            preferences::load_application_preferences,
            preferences::save_application_preferences,
            application_services::read_login_state,
            application_services::set_launch_at_login,
            application_services::notify_capture_completed,
            export_destination::read_export_destination,
            export_destination::choose_export_directory,
            export_destination::update_export_destination,
            preferences::load_saved_shortcuts,
            clipboard_import::import_clipboard,
            imaging::copy_text,
            effects::apply_image_effect,
            lifecycle::hide_workspace,
            lifecycle::set_workspace_on_top,
            menu_bar::set_menu_bar_icon,
            shortcuts::get_shortcuts,
            shortcuts::configure_shortcuts,
            document_open::pending_documents,
            document_open::open_image_dialog,
            document_open::read_open_document,
            document_open::acknowledge_document
        ])
;
    let builder = builder.on_page_load(|webview, payload| {
        recording::on_page_load(webview, payload);
        #[cfg(feature = "native-acceptance")] acceptance::on_page_load(webview, payload);
    });
    let context = tauri::generate_context!();
    #[cfg(feature = "native-acceptance")]
    let context = acceptance::isolate(context);
    builder.build(context)
        .expect("error while building tauri application")
        .run(|app, event| { lifecycle::on_app_event(app, &event); document_open::on_event(app, &event); });
}
