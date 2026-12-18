//! Source-aware updates are only enabled in a local signed build. All paths
//! are pinned by the build, never passed in from an IPC or loaded project.
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    os::unix::fs::{MetadataExt, OpenOptionsExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

const SOURCE: Option<&str> = option_env!("WORKBENCH_SOURCE_DIR");
const NODE: Option<&str> = option_env!("WORKBENCH_SOURCE_NODE");
pub const INSTALLED: Option<&str> = option_env!("WORKBENCH_SOURCE_HASH");
const INPUTS: &str = include_str!("../../scripts/source-inputs.json");
const CHANGED: &str = "源码正在变化，保存后将重新检查。";
const OWNER: &str = "请检查本机源码目录的归属、链接和写入权限。";

fn trusted(path: &Path, owner: u32) -> Result<fs::Metadata, String> {
    let info = fs::symlink_metadata(path).map_err(|_| "无法读取本机源码，请检查项目目录。")?;
    if info.uid() != owner || info.mode() & 0o022 != 0 || info.is_symlink() {
        return Err(OWNER.into());
    }
    Ok(info)
}

fn visit(root: &Path, relative: &str, owner: u32, files: &mut Vec<String>) -> Result<(), String> {
    let path = root.join(relative);
    if !path.starts_with(root) || relative.split('/').any(|s| matches!(s, "." | ".." | "")) {
        return Err(OWNER.into());
    }
    let meta = trusted(&path, owner)?;
    if meta.is_file() {
        files.push(relative.to_owned());
    } else if meta.is_dir() {
        for entry in fs::read_dir(path).map_err(|_| CHANGED)? {
            let name = entry
                .map_err(|_| CHANGED)?
                .file_name()
                .into_string()
                .map_err(|_| OWNER)?;
            if name.starts_with('.')
                || name.ends_with('~')
                || name.ends_with(".tmp")
                || name == "node_modules"
            {
                continue;
            }
            visit(root, &format!("{relative}/{name}"), owner, files)?;
        }
    } else {
        return Err(OWNER.into());
    }
    Ok(())
}

fn fingerprint(root: &Path, inputs: &[&str]) -> Result<String, String> {
    let owner = fs::metadata(env::var_os("HOME").ok_or(OWNER)?)
        .map_err(|_| OWNER)?
        .uid();
    trusted(root, owner)?;
    if root.canonicalize().map_err(|_| OWNER)? != root {
        return Err(OWNER.into());
    }
    let mut files = Vec::new();
    for name in inputs {
        // Check intermediate directories too when a single file is listed.
        let mut parent = Path::new(name).parent();
        while let Some(dir) = parent.filter(|dir| !dir.as_os_str().is_empty()) {
            trusted(&root.join(dir), owner)?;
            parent = dir.parent();
        }
        visit(root, name, owner, &mut files)?;
    }
    files.sort_unstable();
    let mut hash = Sha256::new();
    for name in files {
        hash.update((name.len() as u32).to_be_bytes());
        hash.update(name.as_bytes());
        hash.update(Sha256::digest(
            fs::read(root.join(name)).map_err(|_| CHANGED)?,
        ));
    }
    Ok(format!("{:x}", hash.finalize()))
}

pub fn current() -> Result<Option<String>, String> {
    let (Some(root), Some(_)) = (SOURCE, INSTALLED) else {
        return Ok(None);
    };
    let inputs: Vec<&str> = serde_json::from_str(INPUTS).map_err(|_| "无法读取源码文件清单。")?;
    fingerprint(Path::new(root), &inputs).map(Some)
}

fn tool_dir(root: &Path) -> PathBuf {
    root.join("artifacts/.build-tools")
}

pub fn build(directory: &Path, running: &str, expected: &str) -> Result<(), String> {
    let root = Path::new(SOURCE.ok_or("未配置本机源码。")?);
    let node = Path::new(NODE.ok_or("未配置本机 Node.js。")?);
    let tools = tool_dir(root);
    let rust = tools.join("rust");
    if !node.is_file()
        || !rust.join("bin/cargo").is_file()
        || !root.join("node_modules/.bin/tauri").is_file()
    {
        return Err("未找到本机构建工具，请检查 Node.js、Rust 和项目依赖。".into());
    }
    let owner = fs::metadata(root).map_err(|_| OWNER)?.uid();
    for p in [
        root.join("artifacts"),
        tools.clone(),
        rust.clone(),
        tools.join("cargo"),
        root.join("node_modules"),
    ] {
        trusted(&p, owner)?;
    }
    let lock = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .mode(0o600)
        .open(tools.join("update.lock"))
        .map_err(|_| "无法创建本机构建锁。")?;
    lock.try_lock()
        .map_err(|_| "另一个窗口正在构建更新，请稍后再检查。")?;
    if current()?.as_deref() != Some(expected) {
        return Err(CHANGED.into());
    }
    let path = env::join_paths([
        rust.join("bin"),
        node.parent().ok_or(OWNER)?.to_owned(),
        PathBuf::from("/usr/local/bin"),
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/bin"),
        PathBuf::from("/bin"),
        PathBuf::from("/usr/sbin"),
        PathBuf::from("/sbin"),
    ])
    .map_err(|_| OWNER)?;
    let mut command = Command::new(node);
    command.env_clear();
    for name in ["HOME", "USER", "TMPDIR", "LOGNAME"] {
        if let Some(value) = env::var_os(name) {
            command.env(name, value);
        }
    }
    let output = command
        .current_dir(root)
        .arg(root.join("scripts/publish-macos-update.mjs"))
        .env("PATH", path)
        .env("LANG", "en_US.UTF-8")
        .env("WORKBENCH_SOURCE_BUILD", "1")
        .env("WORKBENCH_EXPECTED_SOURCE", expected)
        .env("WORKBENCH_RUNNING_VERSION", running)
        .env("WORKBENCH_UPDATE_DIR", directory)
        .env("CARGO_HOME", tools.join("cargo"))
        .env("CARGO_TARGET_DIR", tools.join("target"))
        .env("CARGO_BUILD_JOBS", "4")
        .env("CARGO_NET_OFFLINE", "true")
        .env("npm_config_offline", "true")
        .env(
            "DYLD_FALLBACK_LIBRARY_PATH",
            format!("{}/lib:/usr/local/lib:/usr/lib", rust.display()),
        )
        .stdin(Stdio::null())
        .output()
        .map_err(|_| "无法启动本机构建，请检查 Node.js。")?;
    if current()?.as_deref() != Some(expected) {
        return Err(CHANGED.into());
    }
    if !output.status.success() {
        // Do not expose environment variables or the command output via IPC.
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        if let Some(location) = stdout
            .lines()
            .chain(stderr.lines())
            .find(|s| s.contains("error TS"))
        {
            let file = location.split(':').next().unwrap_or_default();
            if file.starts_with("src/") && file.len() < 160 {
                return Err(format!("代码检查未通过，请查看 {file}。当前应用保持不变。"));
            }
        }
        if stderr.contains("offline") {
            return Err("离线构建依赖不完整，请检查本机依赖缓存。当前应用保持不变。".into());
        }
        return Err("本机构建或签名未通过。请检查代码和原有签名配置，当前应用保持不变。".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;

    #[test]
    fn source_identity_uses_names_and_contents_only() {
        let dir = env::temp_dir().join(format!("workbench-digest-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let dir = dir.canonicalize().unwrap();
        let src = dir.join("src");
        fs::create_dir(&src).unwrap();
        let hash = || fingerprint(&dir, &["src"]).unwrap();
        let path = src.join("测试.ts");
        fs::write(&path, "v1").unwrap();
        let original = hash();
        fs::write(&path, "v1").unwrap();
        fs::write(dir.join("output"), "excluded").unwrap();
        fs::write(src.join("test.tmp"), "unfinished").unwrap();
        assert_eq!(hash(), original);
        fs::write(&path, "v2").unwrap();
        assert_ne!(hash(), original);
        fs::write(&path, "v1").unwrap();
        assert_eq!(hash(), original);
        fs::rename(&path, src.join("file.ts")).unwrap();
        assert_ne!(hash(), original);
        symlink(dir.join("output"), &path).unwrap();
        assert!(fingerprint(&dir, &["src"]).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
