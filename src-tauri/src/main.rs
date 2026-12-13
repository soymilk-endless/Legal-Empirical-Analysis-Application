#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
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

#[cfg(target_os = "macos")]
mod desktop_update;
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

fn replace_workbook(path: &Path, bytes: &[u8], expected: &[u8]) -> Result<(), String> {
    let verify = || -> Result<(), String> {
        if read_bytes(path)? == expected { Ok(()) }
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
    let InvokeBody::Raw(bytes) = request.body() else { return Err("工作簿数据格式无效。".into()) };
    let length = bytes.get(..4).and_then(|size| size.try_into().ok())
        .map(u32::from_le_bytes).ok_or("工作簿同步参数缺失。")? as usize;
    if length as u64 > MAX_WORKBOOK || length > bytes.len() - 4 { return Err("工作簿同步参数无效。".into()); }
    let (expected, bytes) = bytes[4..].split_at(length);
    if bytes.len() as u64 > MAX_WORKBOOK || !bytes.starts_with(b"PK\x03\x04") {
        return Err("生成的 Excel 格式无效或超过 32 MB。".into());
    }
    replace_workbook(&path, bytes, expected)
}

fn main() {
    let app = tauri::Builder::default().manage(Workbooks::default());
    #[cfg(target_os = "macos")]
    let app = app.plugin(tauri_plugin_updater::Builder::new().build())
        .manage(desktop_update::UpdateState::default())
        .invoke_handler(tauri::generate_handler![choose_workbook, read_workbook, write_workbook,
            ai::request_ai,
            project_files::list_desktop_projects, project_files::read_desktop_project_file, project_files::write_desktop_project_file,
            project_files::remove_desktop_project_file, result_clipboard::copy_result_table, legacy_word::read_legacy_word,
            desktop_update::desktop_update_info, desktop_update::install_desktop_update, desktop_update::restart_after_update]);
    #[cfg(not(target_os = "macos"))]
    let app = app.invoke_handler(tauri::generate_handler![choose_workbook, read_workbook, write_workbook,
        ai::request_ai,
        project_files::list_desktop_projects, project_files::read_desktop_project_file, project_files::write_desktop_project_file,
        project_files::remove_desktop_project_file]);
    app
        .run(tauri::generate_context!())
        .expect("failed to launch the research workbench");
}

