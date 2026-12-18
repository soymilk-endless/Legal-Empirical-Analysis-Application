use serde::Serialize;
use std::{
    collections::HashMap,
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{webview::DownloadEvent, Emitter, Url, Webview, Wry};

#[derive(Clone, Serialize)]
struct Notice {
    state: &'static str,
    filename: String,
}

fn local_source(url: &Url) -> bool {
    match url.scheme() {
        "blob" => {
            let source = url.path();
            source.starts_with("tauri://localhost/")
                || source.starts_with("http://tauri.localhost/")
                || source.starts_with("https://tauri.localhost/")
                || source.starts_with("null/")
                || (cfg!(debug_assertions) && source.starts_with("http://localhost:1420/"))
        }
        "data" => url.path().starts_with("image/png;base64,"),
        "tauri" | "http" | "https" => {
            let local = matches!(
                (url.scheme(), url.host_str(), url.port()),
                ("tauri", Some("localhost"), None)
                    | ("http" | "https", Some("tauri.localhost"), None)
            ) || (cfg!(debug_assertions)
                && url.scheme() == "http"
                && url.host_str() == Some("localhost")
                && url.port() == Some(1420));
            local && url.path().starts_with("/templates/") && url.path().ends_with(".xlsx")
        }
        _ => false,
    }
}

fn target(folder: &Path, suggested: &Path, pending: &HashMap<Url, PathBuf>) -> Option<PathBuf> {
    if !folder.is_absolute() || !folder.is_dir() {
        return None;
    }
    let extension = suggested.extension()?.to_str()?.to_ascii_lowercase();
    if !matches!(
        extension.as_str(),
        "xlsx"
            | "csv"
            | "tsv"
            | "json"
            | "jsonl"
            | "lawproj"
            | "docx"
            | "pdf"
            | "md"
            | "svg"
            | "png"
            | "jpeg"
            | "jpg"
            | "webp"
    ) {
        return None;
    }
    let name = suggested
        .file_stem()?
        .to_str()?
        .trim_matches(|c: char| c == '.' || c.is_whitespace());
    let mut base: String = name
        .chars()
        .map(|c| {
            if c.is_control() || r#"<>:"/\|?*"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    while base.len() > 232 {
        base.pop();
    }
    if base.is_empty() {
        base = "导出".to_owned();
    }
    for n in 0..10000 {
        let path = if n == 0 {
            folder.join(format!("{base}.{extension}"))
        } else {
            folder.join(format!("{base} ({n}).{extension}"))
        };
        if !pending.values().any(|p| p == &path)
            && matches!(fs::symlink_metadata(&path), Err(error) if error.kind() == ErrorKind::NotFound)
        {
            return Some(path);
        }
    }
    None
}

// Wry cancels a WKWebView download when the window has no download handler.
// Keep the assigned name because macOS omits the path in the completion event.
pub fn handler(
    folder: Option<PathBuf>,
) -> impl Fn(Webview<Wry>, DownloadEvent<'_>) -> bool + Send + Sync + 'static {
    let active = Mutex::new(HashMap::new());
    move |view, event| {
        let status = |state, file: Option<&Path>| {
            let filename = file
                .and_then(Path::file_name)
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let _ = view.emit("workbench-download", Notice { state, filename });
        };
        match event {
            DownloadEvent::Requested { url, destination } => {
                let Ok(mut pending) = active.lock() else {
                    return false;
                };
                let chosen = folder
                    .as_deref()
                    .filter(|_| local_source(&url))
                    .and_then(|root| target(root, destination, &pending));
                let Some(path) = chosen else {
                    status("failed", None);
                    return false;
                };
                *destination = path.clone();
                pending.insert(url, path);
                drop(pending);
                status("started", Some(destination));
                true
            }
            DownloadEvent::Finished { url, path, success } => {
                let file = active
                    .lock()
                    .ok()
                    .and_then(|mut pending| pending.remove(&url))
                    .or(path);
                status(if success { "saved" } else { "failed" }, file.as_deref());
                true
            }
            _ => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn downloads_are_local_and_non_overwriting() {
        let folder =
            std::env::temp_dir().join(format!("workbench-downloads-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let first = folder.join("图表.png");
        fs::write(&first, b"previous").unwrap();
        let blob = Url::parse("blob:tauri://localhost/unique").unwrap();
        assert!(local_source(&blob));
        assert!(local_source(
            &Url::parse("tauri://localhost/templates/case.xlsx").unwrap()
        ));
        assert!(!local_source(
            &Url::parse("https://example.org/templates/case.xlsx").unwrap()
        ));
        assert!(!local_source(
            &Url::parse("http://localhost:9090/templates/case.xlsx").unwrap()
        ));
        let mut pending = HashMap::new();
        for extension in ["jpg", "jpeg", "png", "webp"] {
            let filename = format!("图像.{extension}");
            assert_eq!(
                target(&folder, Path::new(&filename), &pending).unwrap(),
                folder.join(filename)
            );
        }
        let name = Path::new("递交/图表.png");
        let second = target(&folder, name, &pending).unwrap();
        assert_eq!(second, folder.join("图表 (1).png"));
        pending.insert(blob, second);
        assert_eq!(
            target(&folder, name, &pending).unwrap(),
            folder.join("图表 (2).png")
        );
        assert_eq!(fs::read(&first).unwrap(), b"previous");
        assert!(target(&folder, Path::new("unknown.bin"), &pending).is_none());
        assert!(target(&folder, Path::new("未打开.lawproj"), &pending).is_some());
        fs::remove_dir_all(folder).unwrap();
    }
}
