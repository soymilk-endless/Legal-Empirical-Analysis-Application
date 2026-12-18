use serde::Deserialize;
use std::{
    fs,
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, Manager,
};

const MAX_PROJECT_FILE: u64 = 128 * 1024 * 1024;
const CONFLICT: &str = "其他窗口已保存这个项目的新版本。当前更改仍在此窗口。";
static TEMP_ID: AtomicU64 = AtomicU64::new(0);

pub struct ProjectDirectory(pub PathBuf);

fn directory(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.state::<ProjectDirectory>().0.clone();
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn valid_name(name: &str) -> bool {
    let stem = name
        .strip_suffix(".json")
        .or_else(|| name.strip_suffix(".backup"));
    stem.is_some_and(|value| {
        !value.is_empty()
            && value.len() <= 220
            && value
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"%-_!~*'()".contains(&byte))
    })
}

fn project_path(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    if !valid_name(name) {
        return Err("项目标识无效。".into());
    }
    Ok(directory(app)?.join(name))
}

fn read_data(path: &Path) -> Result<Option<Vec<u8>>, String> {
    let info = match fs::symlink_metadata(path) {
        Ok(info) => info,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.to_string()),
    };
    if !info.is_file() || info.len() > MAX_PROJECT_FILE || info.len() == 0 {
        return Err("无法读取该本机项目文件。".into());
    }
    let mut bytes = Vec::with_capacity(info.len() as usize);
    fs::File::open(path)
        .and_then(|file| file.take(MAX_PROJECT_FILE + 1).read_to_end(&mut bytes))
        .map_err(|e| e.to_string())?;
    if bytes.is_empty() || bytes.len() as u64 > MAX_PROJECT_FILE {
        return Err("本机项目文件为空或超过 128 MB。".into());
    }
    Ok(Some(bytes))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Stamp {
    save_version: Option<String>,
    updated_at: Option<String>,
}

// One OS file lock covers the read/compare/replace interval, including other app processes.
// Keep the lock file in place: deleting and re-creating it would create independent locks.
fn lock_and_check(path: &Path, expected: Option<&str>) -> Result<fs::File, String> {
    let guard = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(path.with_file_name(".write-lock"))
        .map_err(|e| e.to_string())?;
    guard.lock().map_err(|e| e.to_string())?;
    if path
        .extension()
        .is_some_and(|extension| extension == "json")
    {
        let expected = expected.ok_or("缺少项目版本，请重新打开项目。")?;
        let current = match read_data(path)? {
            Some(bytes) if expected.starts_with("sha256:") => {
                format!("sha256:{}", crate::fingerprint(&bytes))
            }
            Some(bytes) => {
                let stamp: Stamp = serde_json::from_slice(&bytes)
                    .map_err(|_| "本机项目文件不完整，已保留原文件。")?;
                format!(
                    "{}/{}",
                    stamp.save_version.unwrap_or_default(),
                    stamp.updated_at.unwrap_or_default()
                )
            }
            None => "new".to_owned(),
        };
        if expected != current {
            return Err(CONFLICT.into());
        }
    } else if expected == Some("new") && path.try_exists().map_err(|e| e.to_string())? {
        return Err("导入备份标识已占用，请重新导入。".into());
    }
    Ok(guard)
}

fn save_data(path: &Path, bytes: &[u8], expected: Option<&str>) -> Result<(), String> {
    if bytes.is_empty() || bytes.len() as u64 > MAX_PROJECT_FILE {
        return Err("项目文件为空或超过 128 MB。".into());
    }
    if path.extension().is_some_and(|ext| ext == "json") {
        serde_json::from_slice::<Stamp>(bytes).map_err(|_| "新项目内容无法解析，已保留原文件。")?;
    }
    let temporary = path.with_file_name(format!(
        ".save-{}-{}.tmp",
        std::process::id(),
        TEMP_ID.fetch_add(1, Ordering::Relaxed)
    ));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&temporary).map_err(|e| e.to_string())?;
    let result = (|| {
        file.write_all(bytes)
            .and_then(|_| file.sync_all())
            .map_err(|e| e.to_string())?;
        drop(file);
        let _guard = lock_and_check(path, expected)?;
        fs::rename(&temporary, path).map_err(|e| e.to_string())?;
        // The replacement has already committed. A failed directory flush must
        // never cause callers to delete backups referenced by the new file.
        #[cfg(unix)]
        if let Some(parent) = path.parent() {
            let _ = fs::File::open(parent).and_then(|dir| dir.sync_all());
        }
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

fn remove_data(path: &Path, expected: Option<&str>) -> Result<(), String> {
    let _guard = lock_and_check(path, expected)?;
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub async fn list_desktop_projects(app: AppHandle) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut names = Vec::new();
        for entry in fs::read_dir(directory(&app)?).map_err(|error| error.to_string())? {
            let entry = entry.map_err(|error| error.to_string())?;
            if let Some(name) = entry
                .file_name()
                .to_str()
                .filter(|name| name.ends_with(".json") && valid_name(name))
            {
                names.push(name.to_owned());
            }
        }
        Ok(names)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn read_desktop_project_file(app: AppHandle, name: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(Response::new(
            read_data(&project_path(&app, &name)?)?.unwrap_or_default(),
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn write_desktop_project_file(
    app: AppHandle,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    let name = request
        .headers()
        .get("x-project-file")
        .and_then(|v| v.to_str().ok())
        .ok_or("项目文件名称缺失。")?
        .to_owned();
    let expected = request
        .headers()
        .get("x-project-if-match")
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("项目文件内容无效。".into());
    };
    if bytes.is_empty() || bytes.len() as u64 > MAX_PROJECT_FILE {
        return Err("项目文件为空或超过 128 MB。".into());
    }
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || {
        save_data(&project_path(&app, &name)?, &bytes, expected.as_deref())?;
        Ok(name.ends_with(".json").then(|| crate::fingerprint(&bytes)))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn remove_desktop_project_file(
    app: AppHandle,
    name: String,
    expected: Option<String>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        remove_data(&project_path(&app, &name)?, expected.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;

    fn folder(test: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("workbench-{test}-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        folder
    }

    #[test]
    fn concurrent_editors_do_not_overwrite_another_version_or_delete_it() {
        let dir = folder("race");
        let path = dir.join("demo.json");
        save_data(&path, br#"{"name":"legacy"}"#, Some("new")).unwrap();
        let writers: Vec<_> = (0..5)
            .map(|n| {
                let file = path.clone();
                thread::spawn(move || {
                    save_data(
                        &file,
                        format!(r#"{{"saveVersion":"v{n}","updatedAt":"today"}}"#).as_bytes(),
                        Some("/"),
                    )
                })
            })
            .collect();
        let outcomes: Vec<_> = writers.into_iter().map(|w| w.join().unwrap()).collect();
        assert_eq!(outcomes.iter().filter(|outcome| outcome.is_ok()).count(), 1);
        assert!(outcomes
            .iter()
            .filter_map(|outcome| outcome.as_ref().err())
            .all(|error| error == CONFLICT));
        assert!(remove_data(&path, Some("/")).is_err());
        let stamp: Stamp = serde_json::from_slice(&read_data(&path).unwrap().unwrap()).unwrap();
        let current = stamp.save_version.unwrap() + "/today";
        remove_data(&path, Some(&current)).unwrap();
        assert!(save_data(&path, b"{}", Some(&current)).is_err());
        assert!(read_data(&path).unwrap().is_none());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn invalid_content_and_missing_version_never_replace_stored_data() {
        let dir = folder("bounds");
        let path = dir.join("current.json");
        let original = br#"{"saveVersion":"existing","name":"valid"}"#;
        save_data(&path, original, Some("new")).unwrap();
        for invalid in [b"".as_slice(), b"{", b"false", b"null"] {
            assert!(save_data(&path, invalid, Some("existing/")).is_err());
        }
        assert!(save_data(&path, br#"{"name":"other"}"#, None).is_err());
        assert!(remove_data(&path, None).is_err());
        assert_eq!(read_data(&path).unwrap().unwrap(), original);
        let oversized = dir.join("oversize.backup");
        let file = fs::File::create(&oversized).unwrap();
        file.set_len(MAX_PROJECT_FILE + 1).unwrap();
        drop(file);
        assert!(read_data(&oversized).is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn conditional_save_checks_exact_contents_and_exclusive_backup_creation() {
        let dir = folder("checksum");
        let path = dir.join("sheet.json");
        let first = br#"{"saveVersion":"one","name":"draft"}"#;
        let revised = br#"{"saveVersion":"two","name":"saved"}"#;
        let digest = format!("sha256:{}", crate::fingerprint(first));
        save_data(&path, first, Some("new")).unwrap();
        save_data(&path, revised, Some(&digest)).unwrap();
        assert_eq!(
            save_data(&path, first, Some(&digest)).unwrap_err(),
            CONFLICT
        );
        let second_digest = format!("sha256:{}", crate::fingerprint(revised));
        let external = br#"{"saveVersion":"two","name":"external"}"#;
        fs::write(&path, external).unwrap();
        assert_eq!(
            save_data(&path, first, Some(&second_digest)).unwrap_err(),
            CONFLICT
        );
        assert_eq!(fs::read(&path).unwrap(), external);
        let backup = dir.join("new.backup");
        save_data(&backup, b"\noriginal", Some("new")).unwrap();
        assert!(save_data(&backup, b"\nother", Some("new")).is_err());
        assert_eq!(fs::read(&backup).unwrap(), b"\noriginal");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn unreadable_projects_are_preserved_and_backup_roundtrips() {
        let dir = folder("partial");
        let path = dir.join("sample.json");
        fs::write(&path, b"{").unwrap();
        assert!(save_data(&path, b"{}", Some("/")).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"{");
        assert!(!valid_name("../other.json"));
        assert!(valid_name("test%20id.backup"));
        let backup = dir.join("sample.backup");
        save_data(&backup, b"\nbytes", None).unwrap();
        assert_eq!(read_data(&backup).unwrap().unwrap(), b"\nbytes");
        remove_data(&backup, None).unwrap();
        fs::remove_dir_all(dir).unwrap();
    }
}
