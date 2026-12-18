#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    process::Command,
    sync::{atomic::{AtomicU64, Ordering}, Mutex},
};
use tauri::{ipc::{InvokeBody, Request, Response}, Manager, State};
mod ai;
mod project_files;
mod downloads;

#[cfg(target_os = "macos")]
mod desktop_update;
#[cfg(target_os = "macos")]
mod source_update;
#[cfg(target_os = "macos")]
mod startup;
#[cfg(target_os = "macos")]
mod result_clipboard;
#[cfg(target_os = "macos")]
mod legacy_word;

const MAX_WORKBOOK: u64 = 32 * 1024 * 1024;
static NEXT_TOKEN: AtomicU64 = AtomicU64::new(1);

#[derive(Default)]
struct Workbooks(Mutex<HashMap<String, PathBuf>>);

#[derive(Serialize)]
struct WorkbookLink {
    token: String,
    name: String,
}

#[cfg(target_os = "macos")]
fn picker() -> Result<Option<PathBuf>, String> {
    let output = Command::new("/usr/bin/osascript")
        .args(["-e", r#"POSIX path of (choose file of type {"org.openxmlformats.spreadsheetml.sheet"} with prompt "选择要同步的 Excel 工作簿")"#])
        .output().map_err(|error| error.to_string())?;
    if !output.status.success() {
        let detail = String::from_utf8_lossy(&output.stderr);
        return if detail.contains("-128") { Ok(None) } else { Err("无法打开系统文件选择器。".into()) };
    }
    Ok(Some(PathBuf::from(String::from_utf8_lossy(&output.stdout).trim_end_matches(['\r', '\n']))))
}

#[cfg(target_os = "windows")]
fn picker() -> Result<Option<PathBuf>, String> {
    use std::os::windows::process::CommandExt;
    let script = r#"
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.OpenFileDialog
$dialog.Filter = 'Excel (*.xlsx)|*.xlsx'
$dialog.CheckFileExists = $true
if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($dialog.FileName) }
$dialog.Dispose()
"#;
    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-STA", "-Command", script])
        .creation_flags(0x0800_0000)
        .output().map_err(|error| error.to_string())?;
    if !output.status.success() { return Err("无法打开系统文件选择器。".into()); }
    let path = String::from_utf8_lossy(&output.stdout);
    Ok(if path.is_empty() { None } else { Some(PathBuf::from(path.as_ref())) })
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn picker() -> Result<Option<PathBuf>, String> {
    Err("当前平台请使用浏览器关联原表，或下载 Excel 副本。".into())
}

#[tauri::command]
async fn choose_workbook(app: tauri::AppHandle) -> Result<Option<WorkbookLink>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(path) = picker()? else { return Ok(None) };
        let path = path.canonicalize().map_err(|error| error.to_string())?;
        if !path.extension().and_then(|value| value.to_str()).is_some_and(|value| value.eq_ignore_ascii_case("xlsx")) {
            return Err("请选择 .xlsx 工作簿。".into());
        }
        let name = path.file_name().ok_or("找不到文件名。")?.to_string_lossy().into_owned();
        let token = NEXT_TOKEN.fetch_add(1, Ordering::Relaxed).to_string();
        app.state::<Workbooks>().0.lock().map_err(|_| "工作簿连接已失效。")?.insert(token.clone(), path);
        Ok(Some(WorkbookLink { token, name }))
    }).await.map_err(|error| error.to_string())?
}

fn linked_path(state: &Workbooks, token: &str) -> Result<PathBuf, String> {
    state.0.lock().map_err(|_| "工作簿连接已失效。")?.get(token).cloned()
        .ok_or_else(|| "请重新关联原 Excel。".into())
}

fn read_bytes(path: &Path) -> Result<Vec<u8>, String> {
    let meta = fs::symlink_metadata(path).map_err(|error| error.to_string())?;
    if !meta.is_file() || meta.len() > MAX_WORKBOOK {
        return Err("所选工作簿已变化或超过 32 MB，无法读写。".into());
    }
    fs::read(path).map_err(|error| error.to_string())
}

#[tauri::command]
fn read_workbook(token: String, state: State<'_, Workbooks>) -> Result<Response, String> {
    read_bytes(&linked_path(&state, &token)?).map(Response::new)
}

fn fingerprint(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

#[tauri::command]
fn fingerprint_workbook(request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("工作簿数据格式无效。".into());
    };
    if bytes.len() as u64 > MAX_WORKBOOK {
        return Err("所选工作簿超过 32 MB。".into());
    }
    Ok(fingerprint(bytes))
}

fn replace_workbook(path: &Path, bytes: &[u8], expected: &str) -> Result<(), String> {
    let verify = || -> Result<(), String> {
        if fingerprint(&read_bytes(path)?) == expected { Ok(()) }
        else { Err("原 Excel 已被其他程序修改。可下载项目中的 Excel 副本。".into()) }
    };
    verify()?;
    let permission = fs::metadata(path).map_err(|error| error.to_string())?.permissions();
    let parent = path.parent().ok_or("原 Excel 没有可写入的目录。")?;
    let temporary = parent.join(format!(".workbench-{}-{}.tmp", std::process::id(), NEXT_TOKEN.fetch_add(1, Ordering::Relaxed)));
    let mut file = OpenOptions::new().create_new(true).write(true).open(&temporary).map_err(|error| error.to_string())?;
    let result = (|| {
        file.write_all(bytes).and_then(|_| file.sync_all()).map_err(|error| error.to_string())?;
        file.set_permissions(permission).map_err(|error| error.to_string())?;
        drop(file);
        verify()?;
        fs::rename(&temporary, path).map_err(|error| error.to_string())
    })();
    if result.is_err() { let _ = fs::remove_file(&temporary); }
    result
}

#[tauri::command]
fn write_workbook(request: Request<'_>, state: State<'_, Workbooks>) -> Result<(), String> {
    let header = |name: &str| request.headers().get(name).and_then(|value| value.to_str().ok()).ok_or("工作簿同步参数缺失。");
    let path = linked_path(&state, header("x-workbook-token")?)?;
    let expected = header("x-workbook-digest")?;
    let InvokeBody::Raw(bytes) = request.body() else { return Err("工作簿数据格式无效。".into()) };
    if bytes.len() as u64 > MAX_WORKBOOK || !bytes.starts_with(b"PK\x03\x04") {
        return Err("生成的 Excel 格式无效或超过 32 MB。".into());
    }
    replace_workbook(&path, bytes, expected)
}

fn main() {
    let app = tauri::Builder::default().manage(Workbooks::default()).manage(ai::AiRequests::default());
    #[cfg(target_os = "macos")]
    let app = app.plugin(tauri_plugin_updater::Builder::new().build())
        .manage(startup::Startup::default())
        .on_page_load(|view, page| startup::page_entered(view, page.url()))
        .on_web_content_process_terminate(startup::process_terminated)
        .manage(desktop_update::UpdateState::default())
        .invoke_handler(tauri::generate_handler![choose_workbook, read_workbook, write_workbook, fingerprint_workbook,
            ai::request_ai, ai::cancel_ai_request,
            project_files::list_desktop_projects, project_files::read_desktop_project_file, project_files::write_desktop_project_file,
            project_files::remove_desktop_project_file, result_clipboard::copy_result_table, legacy_word::read_legacy_word,
            startup::workspace_ready, desktop_update::desktop_update_info, desktop_update::check_desktop_update,
            desktop_update::prepare_desktop_update, desktop_update::install_desktop_update, desktop_update::restart_after_update]);
    #[cfg(not(target_os = "macos"))]
    let app = app.invoke_handler(tauri::generate_handler![choose_workbook, read_workbook, write_workbook, fingerprint_workbook,
        ai::request_ai, ai::cancel_ai_request,
        project_files::list_desktop_projects, project_files::read_desktop_project_file, project_files::write_desktop_project_file,
        project_files::remove_desktop_project_file]);
    app
        .setup(|app| {
            app.manage(project_files::ProjectDirectory(app.path().app_local_data_dir()?.join("project-files")));
            let config = app.config().app.windows.first().ok_or("未找到主窗口配置。")?;
            tauri::WebviewWindowBuilder::from_config(app, config)?
                .on_download(downloads::handler(app.path().download_dir().ok()))
                .build()?;
            #[cfg(target_os = "macos")]
            startup::watch(app.handle().clone(), std::time::Duration::from_secs(8));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("failed to launch the research workbench");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_sync_replaces_selected_file_and_detects_external_edits() {
        let location = std::env::temp_dir().join(format!("workbench-sync-test-{}", std::process::id()));
        fs::create_dir_all(&location).unwrap();
        let file = location.join("合成工作簿.xlsx");
        let original = b"PK\x03\x04 simulated original";
        let revised = b"PK\x03\x04 simulated revision";
        let external = b"PK\x03\x04 external edit";
        fs::write(&file, original).unwrap();
        replace_workbook(&file, revised, &fingerprint(original)).unwrap();
        assert_eq!(fs::read(&file).unwrap().as_slice(), revised);
        fs::write(&file, external).unwrap();
        assert!(replace_workbook(&file, revised, &fingerprint(original)).is_err());
        assert_eq!(fs::read(&file).unwrap().as_slice(), external);
        assert_eq!(fs::read_dir(&location).unwrap().count(), 1);
        fs::remove_dir_all(location).unwrap();
    }
}
