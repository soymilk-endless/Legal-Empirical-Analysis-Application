use objc2::runtime::ProtocolObject;
use objc2_app_kit::{NSPasteboard, NSPasteboardItem, NSPasteboardTypeHTML, NSPasteboardTypeString};
use objc2_foundation::{NSArray, NSData, NSString};

#[tauri::command]
pub fn copy_result_table(text: String, html: Option<String>) -> Result<(), String> {
    write_table(&NSPasteboard::generalPasteboard(), &text, html.as_deref())
}

fn write_table(pasteboard: &NSPasteboard, text: &str, html: Option<&str>) -> Result<(), String> {
    let item = NSPasteboardItem::new();
    if let Some(html) = html {
        if !item.setData_forType(&NSData::with_bytes(html.as_bytes()), unsafe { NSPasteboardTypeHTML }) {
            return Err("无法写入三线表格式。".into());
        }
    }
    if !item.setString_forType(&NSString::from_str(text), unsafe { NSPasteboardTypeString }) {
        return Err("无法写入表格文本。".into());
    }
    let objects = NSArray::from_slice(&[ProtocolObject::from_ref(&*item)]);
    pasteboard.clearContents();
    if !pasteboard.writeObjects(&objects) {
        return Err("无法访问系统剪贴板。".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replaces_rich_table_with_plain_markdown() {
        let board = NSPasteboard::pasteboardWithUniqueName();
        let html_type = unsafe { NSPasteboardTypeHTML };
        let text_type = unsafe { NSPasteboardTypeString };
        let html = "<table><tr><td>均值</td><td>1.5</td></tr></table>";
        write_table(&board, "均值\t1.5", Some(html)).unwrap();
        assert_eq!(board.dataForType(html_type).unwrap().to_vec(), html.as_bytes());
        assert_eq!(board.stringForType(text_type).unwrap().to_string(), "均值\t1.5");

        write_table(&board, "| 均值 | 1.5 |", None).unwrap();
        assert!(board.stringForType(html_type).is_none());
        assert_eq!(board.stringForType(text_type).unwrap().to_string(), "| 均值 | 1.5 |");
    }
}
