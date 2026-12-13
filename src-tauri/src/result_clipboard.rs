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

