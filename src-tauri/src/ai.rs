use reqwest::{redirect::Policy, Client, Url};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::HashMap,
    sync::{Mutex, OnceLock},
    time::Duration,
};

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

// Only an opaque per-request ID and the cancellation handle are retained.
// Dropping the HTTP future also stops reading a slow or streaming response.
#[derive(Default)]
pub struct AiRequests(Mutex<HashMap<String, Box<dyn Fn() + Send>>>);

impl AiRequests {
    async fn run(
        &self,
        id: String,
        request: impl std::future::Future<Output = Result<AiReply, String>> + Send + 'static,
    ) -> Result<AiReply, String> {
        if id.len() != 32 || !id.bytes().all(|c| c.is_ascii_hexdigit()) {
            return Err("模型请求编号无效。".into());
        }
        let task = {
            let mut current = self.0.lock().map_err(|_| "无法登记模型请求。")?;
            if current.contains_key(&id) {
                return Err("模型请求正在执行。".into());
            }
            let task = tauri::async_runtime::spawn(request);
            let stop = task.inner().abort_handle();
            current.insert(id.clone(), Box::new(move || stop.abort()));
            task
        };
        let reply = task.await;
        if let Ok(mut current) = self.0.lock() {
            current.remove(&id);
        }
        reply.map_err(|_| "模型请求已停止。".to_string())?
    }

    fn cancel(&self, id: &str) -> bool {
        let Ok(current) = self.0.lock() else {
            return false;
        };
        let Some(cancel) = current.get(id) else {
            return false;
        };
        cancel();
        true
    }
}

#[tauri::command]
pub fn cancel_ai_request(request_id: String, state: tauri::State<'_, AiRequests>) -> bool {
    state.cancel(&request_id)
}

#[tauri::command]
pub async fn request_ai(
    endpoint: String,
    protocol: Protocol,
    secret: String,
    payload: Option<Value>,
    request_id: String,
    state: tauri::State<'_, AiRequests>,
) -> Result<AiReply, String> {
    state
        .run(
            request_id,
            send_request(endpoint, protocol, secret, payload),
        )
        .await
}

async fn send_request(
    endpoint: String,
    protocol: Protocol,
    secret: String,
    payload: Option<Value>,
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
        || !secret.bytes().all(|ch| ch.is_ascii_graphic())
    {
        return Err("API 地址或密钥格式无效。".into());
    }
    let mut request = match payload {
        Some(payload) => {
            let body = serde_json::to_string(&payload).map_err(|_| "无法生成模型请求。")?;
            if body.len() > 384 * 1024 {
                return Err("问题或对话内容过长。".into());
            }
            client()?
                .post(url)
                .header("Content-Type", "application/json")
                .body(body)
        }
        // Discovery carries no project payload. Only the standard models
        // route on the selected connection is eligible for a GET.
        None if url.path().ends_with("/models") => {
            client()?.get(url).timeout(Duration::from_secs(20))
        }
        None => return Err("模型列表地址无效。".into()),
    }
    .header("Accept", "application/json");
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Read, Write},
        net::TcpListener,
        thread,
    };

    #[test]
    fn cancellation_releases_only_the_selected_request() {
        let active = std::sync::Arc::new(AiRequests::default());
        let key = "a".repeat(32);
        let (ready, started) = std::sync::mpsc::channel();
        let other = active.clone();
        let id = key.clone();
        let work = tauri::async_runtime::spawn(async move {
            other
                .run(id, async move {
                    ready.send(()).unwrap();
                    std::future::pending().await
                })
                .await
        });
        started.recv_timeout(Duration::from_secs(3)).unwrap();
        assert!(!active.cancel(&"b".repeat(32)));
        assert!(tauri::async_runtime::block_on(
            active.run(key.clone(), async { Err("duplicate executed".into()) })
        )
        .err()
        .unwrap()
        .contains("正在执行"));
        assert!(active.cancel(&key));
        let result = tauri::async_runtime::block_on(work).unwrap();
        assert!(result.err().unwrap().contains("停止"));
        assert!(!active.cancel(&key));
        assert!(active.0.lock().unwrap().is_empty());
    }

    #[test]
    fn sends_protocol_credentials_and_reads_the_reply() {
        for (protocol, required_header) in [
            (Protocol::Compatible, "authorization: bearer local-test-key"),
            (Protocol::Anthropic, "x-api-key: local-test-key"),
        ] {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let endpoint = format!("http://{}/chat", listener.local_addr().unwrap());
            let server = thread::spawn(move || {
                let (mut socket, _) = listener.accept().unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(3)))
                    .unwrap();
                let mut reader = BufReader::new(&mut socket);
                let mut headers = String::new();
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap() == 0 || line == "\r\n" {
                        break;
                    }
                    headers.push_str(&line);
                }
                let headers = headers.to_ascii_lowercase();
                let size = headers
                    .lines()
                    .find_map(|line| line.strip_prefix("content-length: "))
                    .unwrap()
                    .parse()
                    .unwrap();
                let mut body = vec![0; size];
                reader.read_exact(&mut body).unwrap();
                assert!(headers.starts_with("post /chat "));
                assert!(headers.lines().any(|line| line == required_header));
                assert_eq!(
                    serde_json::from_slice::<Value>(&body).unwrap()["model"],
                    "local-test"
                );
                socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}").unwrap();
            });
            let reply = tauri::async_runtime::block_on(send_request(
                endpoint,
                protocol,
                "local-test-key".into(),
                Some(serde_json::json!({ "model": "local-test" })),
            ))
            .unwrap();
            server.join().unwrap();
            assert_eq!(reply.status, 200);
            assert_eq!(reply.body, "{}");
        }
    }

    #[test]
    fn discovery_sends_only_headers_and_does_not_follow_redirects() {
        for (protocol, auth) in [
            (Protocol::Compatible, "authorization: bearer test-token"),
            (Protocol::Anthropic, "x-api-key: test-token"),
        ] {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let endpoint = format!("http://{}/proxy/v1/models", listener.local_addr().unwrap());
            let server = thread::spawn(move || {
                let (mut socket, _) = listener.accept().unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(3)))
                    .unwrap();
                let mut headers = Vec::new();
                for line in BufReader::new(&mut socket).lines() {
                    let line = line.unwrap();
                    if line.is_empty() {
                        break;
                    }
                    headers.push(line.to_ascii_lowercase());
                }
                assert_eq!(headers[0], "get /proxy/v1/models http/1.1");
                assert!(headers.iter().any(|h| h == auth));
                assert!(!headers.iter().any(|h| h.starts_with("content-type:")
                    || h.starts_with("content-length:") && h != "content-length: 0"));
                socket.write_all(b"HTTP/1.1 307 Temporary Redirect\r\nLocation: /elsewhere\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").unwrap();
            });
            let result = tauri::async_runtime::block_on(send_request(
                endpoint,
                protocol,
                "test-token".into(),
                None,
            ))
            .unwrap();
            assert_eq!(result.status, 307);
            server.join().unwrap();
        }
    }

    #[test]
    fn discovery_rejects_non_model_paths_and_untrusted_addresses() {
        for url in [
            "http://127.0.0.1:1234/chat",
            "http://example.invalid/models",
            "https://user:pass@example.invalid/models",
            "https://example.invalid/models?query=value",
            "https://example.invalid/models#fragment",
        ] {
            let result = tauri::async_runtime::block_on(send_request(
                url.into(),
                Protocol::Compatible,
                String::new(),
                None,
            ));
            assert!(result.err().unwrap().contains("无效"));
        }
    }
}
