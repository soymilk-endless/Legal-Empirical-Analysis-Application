use reqwest::{redirect::Policy, Client, Url};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{sync::OnceLock, time::Duration};

const MAX_RESPONSE: usize = 2 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Protocol {
    Compatible,
    Anthropic,
}

#[derive(Serialize)]
pub struct AiReply {
    status: u16,
    body: String,
}

fn client() -> Result<&'static Client, String> {
    static CLIENT: OnceLock<Result<Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            Client::builder()
                .connect_timeout(Duration::from_secs(15))
                .timeout(Duration::from_secs(90))
                .redirect(Policy::none())
                .build()
                .map_err(|_| "无法启动模型连接。".into())
        })
        .as_ref()
        .map_err(Clone::clone)
}

#[tauri::command]
pub async fn request_ai(
    endpoint: String,
    protocol: Protocol,
    secret: String,
    payload: Value,
) -> Result<AiReply, String> {
    let url = Url::parse(&endpoint).map_err(|_| "API 地址无效。")?;
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if !(url.scheme() == "https" || url.scheme() == "http" && loopback)
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || endpoint.len() > 2048
        || secret.len() > 4096
    {
        return Err("API 地址或密钥格式无效。".into());
    }
    let body = serde_json::to_string(&payload).map_err(|_| "无法生成模型请求。")?;
    if body.len() > 384 * 1024 {
        return Err("问题或对话内容过长。".into());
    }
    let mut request = client()?
        .post(url)
        .header("Content-Type", "application/json")
        .body(body);
    match protocol {
        Protocol::Compatible if !secret.is_empty() => request = request.bearer_auth(secret),
        Protocol::Anthropic => {
            request = request.header("anthropic-version", "2023-06-01");
            if !secret.is_empty() {
                request = request.header("x-api-key", secret);
            }
        }
        Protocol::Compatible => {}
    }
    let mut response = request.send().await.map_err(connection_error)?;
    let status = response.status();
    if !status.is_success() {
        return Ok(AiReply {
            status: status.as_u16(),
            body: String::new(),
        });
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(connection_error)? {
        if bytes.len() + chunk.len() > MAX_RESPONSE {
            return Err("服务返回内容过大。".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let body = String::from_utf8(bytes).map_err(|_| "服务返回了无法读取的内容。")?;
    Ok(AiReply {
        status: status.as_u16(),
        body,
    })
}

fn connection_error(error: reqwest::Error) -> String {
    if error.is_timeout() {
        "请求超时，请重试。".into()
    } else {
        "桌面版无法连接此接口。请检查 API 地址、密钥格式和网络。".into()
    }
}

