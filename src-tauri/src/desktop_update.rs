use crate::source_update;
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File},
    io::Read,
    path::{Path, PathBuf},
};
use tauri::{ipc::Channel, AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};

const MAX_PACKAGE: u64 = 256 * 1024 * 1024;

#[derive(Default)]
pub struct UpdateState(tauri::async_runtime::Mutex<bool>);

#[derive(Deserialize)]
struct Release {
    version: String,
    signature: String,
    #[serde(rename = "sourceHash")]
    source: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(tag = "stage", rename_all = "camelCase")]
pub enum UpdateProgress {
    Checking,
    Building,
    Downloading { received: u64, total: u64 },
    Verifying,
    Installing,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    configured: bool,
    source: Option<&'static str>,
}

#[tauri::command]
pub fn desktop_update_info(app: AppHandle) -> UpdateInfo {
    UpdateInfo {
        version: app.package_info().version.to_string(),
        configured: option_env!("WORKBENCH_UPDATE_DIR").is_some(),
        source: source_update::INSTALLED,
    }
}

fn valid_release_version(version: &str) -> bool {
    let numbers: Vec<_> = version.split('.').collect();
    numbers.len() == 3
        && numbers.iter().all(|part| {
            !part.is_empty() && part.len() <= 10 && part.bytes().all(|byte| byte.is_ascii_digit())
        })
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
        if count == 0 {
            break;
        }
        if bytes.len() as u64 + count as u64 > total {
            return Err("更新包在读取过程中发生变化。".into());
        }
        bytes.extend_from_slice(&chunk[..count]);
        let received = bytes.len() as u64;
        let percent = received * 100 / total;
        if percent >= reported_percent + 5 || received == total {
            reported_percent = percent;
            let _ = progress.send(UpdateProgress::Downloading { received, total });
        }
    }
    if bytes.len() as u64 != total {
        return Err("更新包尚未完整写入。".into());
    }
    Ok(bytes)
}

fn update_dir() -> Result<&'static Path, String> {
    Ok(Path::new(
        option_env!("WORKBENCH_UPDATE_DIR").ok_or("这个安装包未配置本机更新来源。")?,
    ))
}

struct Package {
    update: Update,
    path: PathBuf,
    source: Option<String>,
}

fn local_update(app: &AppHandle) -> Result<Option<Package>, String> {
    let directory = update_dir()?;
    let arch = std::env::consts::ARCH;
    let manifest = match fs::read_to_string(directory.join(format!("latest-{arch}.json"))) {
        Ok(json) => json,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("无法读取本机更新目录。".into()),
    };
    let release: Release = serde_json::from_str(&manifest).map_err(|_| "本机更新信息格式有误。")?;
    if !valid_release_version(&release.version)
        || release.signature.len() > 8192
        || release.signature.is_empty()
        || release
            .source
            .as_deref()
            .is_some_and(|s| s.len() != 64 || !s.bytes().all(|b| b.is_ascii_hexdigit()))
    {
        return Err("本机更新版本或签名格式有误。".into());
    }
    // Restore the signed release from disk. The builder requires an endpoint, but restore_update performs no HTTP request.
    let local_placeholder = "https://updates.invalid/";
    let updater = app
        .updater_builder()
        .endpoints(vec![local_placeholder
            .parse()
            .map_err(|_| "本机更新配置无效。")?])
        .and_then(|builder| builder.build())
        .map_err(|_| "请从已安装的应用打开更新。")?;
    let metadata = serde_json::json!({ "version": release.version, "url": local_placeholder, "signature": release.signature });
    let Some(update) = updater
        .restore_update(metadata)
        .map_err(|_| "本机更新信息无效。")?
    else {
        return Ok(None);
    };
    let path = directory.join(format!("workbench-{}-{arch}.app.tar.gz", update.version));
    match fs::metadata(&path) {
        Ok(meta) if meta.is_file() && (1..=MAX_PACKAGE).contains(&meta.len()) => {
            Ok(Some(Package {
                update,
                path,
                source: release.source,
            }))
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Ok(_) => Err("更新包大小无效。".into()),
        Err(_) => Err("无法读取更新包。".into()),
    }
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Pending {
    Source { digest: String },
    Signed { version: String },
}

// Version order protects the updater against rollbacks. File contents decide
// whether a new local build is needed, including on a source revert.
fn decision(
    installed: Option<&str>,
    current: Option<&str>,
    release: Option<(&str, Option<&str>)>,
) -> Option<Pending> {
    if let (Some(old), Some(hash)) = (installed, current) {
        if let Some((version, Some(signed_hash))) = release {
            if signed_hash == hash {
                return Some(Pending::Signed {
                    version: version.into(),
                });
            }
        }
        if hash != old {
            return Some(Pending::Source {
                digest: hash.into(),
            });
        }
        // A previous build that no longer matches the tree isn't a candidate.
        if matches!(release, Some((_, Some(_)))) {
            return None;
        }
    }
    release.map(|(version, _)| Pending::Signed {
        version: version.into(),
    })
}

fn pending(app: &AppHandle) -> Result<Option<Pending>, String> {
    let package = local_update(app)?;
    let current = source_update::current()?;
    Ok(decision(
        source_update::INSTALLED,
        current.as_deref(),
        package
            .as_ref()
            .map(|p| (p.update.version.as_str(), p.source.as_deref())),
    ))
}

#[tauri::command]
pub async fn check_desktop_update(app: AppHandle) -> Result<Option<Pending>, String> {
    tauri::async_runtime::spawn_blocking(move || pending(&app))
        .await
        .map_err(|error| error.to_string())?
}

// Preparation can take a while. Keep it separate from installation so a user
// who opened a project in the meantime can continue editing without a restart.
#[tauri::command]
pub async fn prepare_desktop_update(
    app: AppHandle,
    state: State<'_, UpdateState>,
    progress: Channel<UpdateProgress>,
) -> Result<Option<Pending>, String> {
    let installed = state.0.try_lock().map_err(|_| "更新已在进行中。")?;
    if *installed {
        return Err("更新已安装，请重启应用。".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _ = progress.send(UpdateProgress::Checking);
        let candidate = pending(&app)?;
        let Some(Pending::Source { digest }) = candidate else {
            return Ok(candidate);
        };
        let _ = progress.send(UpdateProgress::Building);
        source_update::build(
            update_dir()?,
            &app.package_info().version.to_string(),
            &digest,
        )?;
        match pending(&app)? {
            Some(next @ Pending::Signed { .. }) => Ok(Some(next)),
            _ => Err("源码正在变化，保存后将重新检查。".into()),
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

fn update_from_local_channel(
    app: &AppHandle,
    progress: &Channel<UpdateProgress>,
) -> Result<Option<String>, String> {
    let _ = progress.send(UpdateProgress::Checking);
    let Some(Package {
        update,
        path,
        source,
    }) = local_update(app)?
    else {
        return Ok(None);
    };
    if !matches!(
        decision(
            source_update::INSTALLED,
            source_update::current()?.as_deref(),
            Some((&update.version, source.as_deref()))
        ),
        Some(Pending::Signed { .. })
    ) {
        return Err("源码正在变化，保存后将重新检查。".into());
    }
    let bytes = read_package(&path, progress)?;
    let _ = progress.send(UpdateProgress::Verifying);
    update
        .verify(&bytes)
        .map_err(|_| "更新包签名或版本校验失败。")?;
    let _ = progress.send(UpdateProgress::Installing);
    update
        .install(&bytes)
        .map_err(|error| format!("无法安装更新。{error}"))?;
    Ok(Some(update.version))
}

#[tauri::command]
pub async fn install_desktop_update(
    app: AppHandle,
    state: State<'_, UpdateState>,
    progress: Channel<UpdateProgress>,
) -> Result<Option<String>, String> {
    let mut installed = state.0.try_lock().map_err(|_| "更新已在进行中。")?;
    if *installed {
        return Err("更新已安装，请重启应用。".into());
    }
    let result =
        tauri::async_runtime::spawn_blocking(move || update_from_local_channel(&app, &progress))
            .await
            .map_err(|error| error.to_string())??;
    *installed = result.is_some();
    Ok(result)
}

#[tauri::command]
pub fn restart_after_update(app: AppHandle, state: State<'_, UpdateState>) -> Result<(), String> {
    if !state.0.try_lock().is_ok_and(|installed| *installed) {
        return Err("当前未安装更新。".into());
    }
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn code_changes_trigger_without_a_version_and_stale_packages_never_win() {
        let source = Some(Pending::Source {
            digest: "new".into(),
        });
        let ready = Some(Pending::Signed {
            version: "1.0.1".into(),
        });
        assert_eq!(decision(Some("old"), Some("new"), None), source);
        assert_eq!(
            decision(Some("old"), Some("new"), Some(("1.0.1", Some("stale")))),
            source
        );
        assert_eq!(
            decision(Some("old"), Some("new"), Some(("1.0.1", Some("new")))),
            ready
        );
        assert_eq!(
            decision(Some("old"), Some("old"), Some(("1.0.1", Some("stale")))),
            None
        );
        assert_eq!(decision(Some("old"), Some("old"), None), None);
        assert_eq!(decision(None, None, Some(("1.0.1", None))), ready);
    }
}
