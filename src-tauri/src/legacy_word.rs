use std::{
    io::{Read, Write},
    process::{Command, Stdio},
};
use tauri::ipc::{InvokeBody, Request};

const DOC_LIMIT: usize = 40 * 1024 * 1024;
const TEXT_BYTE_LIMIT: u64 = 4_000_000;
const WORD_SIGNATURE: [u8; 8] = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const CONVERSION_ERROR: &str = "旧版 Word 文件无法读取，请另存为 DOCX 后重试。";

#[tauri::command]
pub async fn read_legacy_word(request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Err(CONVERSION_ERROR.into()) };
    if bytes.len() > DOC_LIMIT || !bytes.starts_with(&WORD_SIGNATURE) {
        return Err(CONVERSION_ERROR.into());
    }
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || extract_word(&bytes))
        .await.map_err(|_| CONVERSION_ERROR.to_string())?
}

fn extract_word(bytes: &[u8]) -> Result<String, String> {
    let mut child = Command::new("/usr/bin/textutil")
        .args(["-convert", "txt", "-format", "doc", "-encoding", "UTF-8", "-noload", "-nostore", "-stdin", "-stdout"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn().map_err(|_| CONVERSION_ERROR.to_string())?;
    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = child.stdout.take().unwrap().take(TEXT_BYTE_LIMIT + 1);
    let mut text = Vec::new();
    let converted = std::thread::scope(|scope| {
        let upload = scope.spawn(move || stdin.write_all(bytes));
        let read = stdout.read_to_end(&mut text);
        let oversized = text.len() as u64 > TEXT_BYTE_LIMIT;
        if read.is_err() || oversized {
            let _ = child.kill();
        }
        let status = child.wait();
        let written = upload.join().is_ok_and(|result| result.is_ok());
        if oversized { return Err("提取文本超过 100 万字符，请先分割文书。") }
        if !written || read.is_err() || !status.is_ok_and(|status| status.success()) {
            return Err(CONVERSION_ERROR);
        }
        Ok(())
    });
    converted?;
    String::from_utf8(text).map_err(|_| CONVERSION_ERROR.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_chinese_text_from_legacy_word() {
        let text = "模拟区人民法院\n刑事判决书\n判决如下：\n被告人甲某无罪。";
        let mut writer = Command::new("/usr/bin/textutil")
            .args(["-convert", "doc", "-format", "txt", "-inputencoding", "UTF-8", "-stdin", "-stdout"])
            .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
        writer.stdin.take().unwrap().write_all(text.as_bytes()).unwrap();
        let word = writer.wait_with_output().unwrap();
        assert!(word.status.success());
        assert!(word.stdout.starts_with(&WORD_SIGNATURE));
        assert_eq!(extract_word(&word.stdout).unwrap().trim(), text);
    }
}
