use serde::{Deserialize, Serialize};
use std::{fs::{self, File}, io::Read, path::Path};
use tauri::{ipc::Channel, AppHandle, State};
use tauri_plugin_updater::UpdaterExt;

const MAX_PACKAGE: u64 = 256 * 1024 * 1024;

#[derive(Default)]
pub struct UpdateState(tauri::async_runtime::Mutex<bool>);

#[derive(Deserialize)]
struct Release {
    version: String,
    signature: String,
}

#[derive(Clone, Serialize)]
#[serde(tag = "stage", rename_all = "camelCase")]
pub enum UpdateProgress {
    Checking,
    Downloading { received: u64, total: u64 },
    Verifying,
    Installing,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    configured: bool,
}

#[tauri::command]
pub fn desktop_update_info(app: AppHandle) -> UpdateInfo {
    UpdateInfo { version: app.package_info().version.to_string(), configured: option_env!("WORKBENCH_UPDATE_DIR").is_some() }
}

fn valid_release_version(version: &str) -> bool {
    let numbers: Vec<_> = version.split('.').collect();
    numbers.len() == 3 && numbers.iter().all(|part| !part.is_empty() && part.len() <= 10 && part.bytes().all(|byte| byte.is_ascii_digit()))
}

fn read_package(path: &Path, progress: &Channel<UpdateProgress>) -> Result<Vec<u8>, String> {
    let mut file = File::open(path).map_err(|_| "更新包无法打开，请重新发布本机更新。")?;
    let meta = file.metadata().map_err(|error| error.to_string())?;
    let total = meta.len();
    if !meta.is_file() || total == 0 || total > MAX_PACKAGE {
        return Err("更新包大小无效。".into());
    }
    let mut bytes = Vec::with_capacity(total as usize);
    let mut chunk = vec![0_u8; 256 * 1024];
    let _ = progress.send(UpdateProgress::Downloading { received: 0, total });
    let mut reported_percent = 0;
    loop {
        let count = file.read(&mut chunk).map_err(|_| "读取更新包失败。")?;
        if count == 0 { break; }
        if bytes.len() as u64 + count as u64 > total { return Err("更新包在读取过程中发生变化。".into()); }
        bytes.extend_from_slice(&chunk[..count]);
        let received = bytes.len() as u64;
        let percent = received * 100 / total;
        if percent >= reported_percent + 5 || received == total {
            reported_percent = percent;
            let _ = progress.send(UpdateProgress::Downloading { received, total });
        }
    }
    if bytes.len() as u64 != total { return Err("更新包尚未完整写入。".into()); }
    Ok(bytes)
}

fn update_from_local_channel(app: &AppHandle, progress: &Channel<UpdateProgress>) -> Result<Option<String>, String> {
    let directory = Path::new(option_env!("WORKBENCH_UPDATE_DIR").ok_or("这个安装包未配置本机更新来源。")?);
    let arch = std::env::consts::ARCH;
    let _ = progress.send(UpdateProgress::Checking);
    let manifest = match fs::read_to_string(directory.join(format!("latest-{arch}.json"))) {
        Ok(json) => json,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("无法读取本机更新目录。".into()),
    };
    let release: Release = serde_json::from_str(&manifest).map_err(|_| "本机更新信息格式有误。")?;
    if !valid_release_version(&release.version) || release.signature.len() > 8192 {
        return Err("本机更新版本或签名格式有误。".into());
    }
    // Restore the signed release from disk. The builder requires an endpoint, but restore_update performs no HTTP request.
    let local_placeholder = "https://updates.invalid/";
    let updater = app.updater_builder()
        .endpoints(vec![local_placeholder.parse().map_err(|_| "本机更新配置无效。")?])
        .and_then(|builder| builder.build()).map_err(|_| "请从已安装的应用打开更新。")?;
    let metadata = serde_json::json!({ "version": release.version, "url": local_placeholder, "signature": release.signature });
    let Some(update) = updater.restore_update(metadata).map_err(|_| "本机更新信息无效。")? else { return Ok(None) };
    let path = directory.join(format!("workbench-{}-{arch}.app.tar.gz", update.version));
    let bytes = read_package(&path, progress)?;
    let _ = progress.send(UpdateProgress::Verifying);
    update.verify(&bytes).map_err(|_| "更新包签名或版本校验失败。")?;
    let _ = progress.send(UpdateProgress::Installing);
    update.install(&bytes).map_err(|error| format!("无法安装更新。{error}"))?;
    Ok(Some(update.version))
}

#[tauri::command]
pub async fn install_desktop_update(app: AppHandle, state: State<'_, UpdateState>, progress: Channel<UpdateProgress>) -> Result<Option<String>, String> {
    let mut installed = state.0.try_lock().map_err(|_| "更新已在进行中。")?;
    if *installed { return Err("更新已安装，请重启应用。".into()); }
    let result = tauri::async_runtime::spawn_blocking(move || update_from_local_channel(&app, &progress))
        .await.map_err(|error| error.to_string())??;
    *installed = result.is_some();
    Ok(result)
}

#[tauri::command]
pub fn restart_after_update(app: AppHandle, state: State<'_, UpdateState>) -> Result<(), String> {
    if !state.0.try_lock().is_ok_and(|installed| *installed) { return Err("当前未安装更新。".into()); }
    app.restart()
}
