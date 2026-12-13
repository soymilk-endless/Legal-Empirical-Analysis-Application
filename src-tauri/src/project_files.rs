use std::{fs, io::Write, path::PathBuf, sync::atomic::{AtomicU64, Ordering}};
use tauri::{ipc::{InvokeBody, Request, Response}, AppHandle, Manager};

const MAX_PROJECT_FILE: u64 = 128 * 1024 * 1024;
static TEMP_ID: AtomicU64 = AtomicU64::new(0);

fn directory(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|error| error.to_string())?.join("project-files");
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    Ok(dir)
}

fn project_path(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    let stem = name.strip_suffix(".json").or_else(|| name.strip_suffix(".backup")).ok_or("数据文件名称无效。")?;
    if stem.is_empty() || stem.len() > 220 || !stem.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"%-_!~*'()".contains(&byte)) {
        return Err("项目标识无效。".into());
    }
    Ok(directory(app)?.join(name))
}

#[tauri::command]
pub async fn list_desktop_projects(app: AppHandle) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut names = Vec::new();
        for entry in fs::read_dir(directory(&app)?).map_err(|error| error.to_string())? {
            let entry = entry.map_err(|error| error.to_string())?;
            if let Some(name) = entry.file_name().to_str().filter(|name| name.ends_with(".json")) { names.push(name.to_owned()); }
        }
        Ok(names)
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn read_desktop_project_file(app: AppHandle, name: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = project_path(&app, &name)?;
        let info = match fs::symlink_metadata(&path) {
            Ok(info) => info,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Response::new(Vec::<u8>::new())),
            Err(error) => return Err(error.to_string()),
        };
        if !info.is_file() || info.len() > MAX_PROJECT_FILE { return Err("无法读取该本机项目文件。".into()); }
        fs::read(path).map(Response::new).map_err(|error| error.to_string())
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn write_desktop_project_file(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let name = request.headers().get("x-project-file").and_then(|value| value.to_str().ok()).ok_or("项目文件名称缺失。")?.to_owned();
    let InvokeBody::Raw(bytes) = request.body() else { return Err("项目文件内容无效。".into()) };
    if bytes.is_empty() || bytes.len() as u64 > MAX_PROJECT_FILE { return Err("项目文件为空或超过 128 MB。".into()); }
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let path = project_path(&app, &name)?;
        let temporary = path.with_file_name(format!(".save-{}-{}.tmp", std::process::id(), TEMP_ID.fetch_add(1, Ordering::Relaxed)));
        let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&temporary).map_err(|error| error.to_string())?;
        let result = (|| {
            file.write_all(&bytes).and_then(|_| file.sync_all())?;
            drop(file);
            fs::rename(&temporary, &path)
        })();
        if result.is_err() { let _ = fs::remove_file(&temporary); }
        result.map_err(|error| error.to_string())
    }).await.map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn remove_desktop_project_file(app: AppHandle, name: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        match fs::remove_file(project_path(&app, &name)?) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }).await.map_err(|error| error.to_string())?
}
