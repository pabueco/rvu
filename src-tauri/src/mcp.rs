//! rvu's MCP server, which agents answer through. It's rmcp's streamable HTTP server,
//! with rvu's own checks in front of it. Each run gets a token, and the URL with that
//! token offers the run's tools. A tool call goes to the app, and rmcp answers the
//! agent with the app's reply.

use bytes::Bytes;
use http_body_util::{combinators::BoxBody, BodyExt, Empty};
use hyper::body::Incoming;
use hyper::http::request::Parts;
use hyper::service::{service_fn, Service};
use hyper::{Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use hyper_util::service::TowerToHyperService;
use rmcp::model::{
    CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
    ListToolsResult, PaginatedRequestParams, ServerCapabilities, ServerConfig, Tool,
};
use rmcp::service::RequestContext;
use rmcp::transport::streamable_http_server::session::never::NeverSessionManager;
use rmcp::transport::{StreamableHttpServerConfig, StreamableHttpService};
use rmcp::{ErrorData, RoleServer, ServerHandler};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::convert::Infallible;
use std::net::{Ipv4Addr, TcpListener};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::oneshot;

/// How long an agent's tool call waits for the app. A hidden or busy window may take
/// a moment, and the agent sends the call again after this.
pub const CALL_TIMEOUT: Duration = Duration::from_secs(30);

const TIMED_OUT: &str = "rvu didn't answer in time. Send the call again.";

const ACCEPT_RETRY_DELAY: Duration = Duration::from_millis(100);

/// A tool call, as the app gets it.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolCall {
    pub call_id: String,
    pub run_id: String,
    pub tool: String,
    pub arguments: serde_json::Value,
    /// The call's `_meta`, where Codex reports its session, or `null`.
    pub meta: serde_json::Value,
}

/// The app's answer to a tool call, which goes back to the agent as one text block.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolReply {
    pub text: String,
    pub is_error: bool,
}

/// What a run's token opens.
struct OpenRun {
    run_id: String,
    tools: Vec<Tool>,
}

/// What the server and its handle share.
struct State {
    runs: Mutex<HashMap<String, OpenRun>>,
    waiting: Mutex<HashMap<String, oneshot::Sender<ToolReply>>>,
    last_call: AtomicU64,
    call_timeout: Duration,
    on_call: Box<dyn Fn(ToolCall) + Send + Sync>,
}

impl State {
    fn is_open(&self, token: &str) -> bool {
        self.runs.lock().unwrap().contains_key(token)
    }
}

pub struct Mcp {
    port: u16,
    state: Arc<State>,
}

impl Mcp {
    /// Binds 127.0.0.1 on the port saved in `port_file` when it's free, else on any
    /// port, and saves it. Agents' configs keep working across launches that way.
    /// Serves on `tauri::async_runtime`.
    pub fn start(
        port_file: &Path,
        call_timeout: Duration,
        on_call: impl Fn(ToolCall) + Send + Sync + 'static,
    ) -> std::io::Result<Mcp> {
        let listener = bind(port_file)?;
        let port = listener.local_addr()?.port();
        std::fs::write(port_file, port.to_string())?;
        listener.set_nonblocking(true)?;

        let state = Arc::new(State {
            runs: Mutex::default(),
            waiting: Mutex::default(),
            last_call: AtomicU64::new(0),
            call_timeout,
            on_call: Box::new(on_call),
        });
        tauri::async_runtime::spawn(serve(listener, state.clone()));
        Ok(Mcp { port, state })
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    /// `tools` are the app's tool definitions. One that isn't a valid MCP tool is refused.
    pub fn open(
        &self,
        token: String,
        run_id: String,
        tools: Vec<serde_json::Value>,
    ) -> Result<(), String> {
        let tools = tools
            .into_iter()
            .map(serde_json::from_value)
            .collect::<Result<Vec<Tool>, _>>()
            .map_err(|e| format!("A tool isn't valid: {e}"))?;
        self.state
            .runs
            .lock()
            .unwrap()
            .insert(token, OpenRun { run_id, tools });
        Ok(())
    }

    /// Closes every address the run has. A run that never opened one is fine.
    pub fn close(&self, run_id: &str) {
        self.state
            .runs
            .lock()
            .unwrap()
            .retain(|_, open| open.run_id != run_id);
    }

    /// A call that already timed out has no one waiting, and its reply is dropped.
    pub fn reply(&self, call_id: &str, reply: ToolReply) {
        if let Some(waiting) = self.state.waiting.lock().unwrap().remove(call_id) {
            let _ = waiting.send(reply);
        }
    }
}

fn bind(port_file: &Path) -> std::io::Result<TcpListener> {
    let saved_port = std::fs::read_to_string(port_file)
        .ok()
        .and_then(|text| text.trim().parse::<u16>().ok());
    if let Some(port) = saved_port {
        if let Ok(listener) = TcpListener::bind((Ipv4Addr::LOCALHOST, port)) {
            return Ok(listener);
        }
    }
    TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
}

type Body = BoxBody<Bytes, Infallible>;

async fn serve(listener: TcpListener, state: Arc<State>) {
    let listener = match tokio::net::TcpListener::from_std(listener) {
        Ok(listener) => listener,
        Err(error) => {
            eprintln!("The MCP server couldn't start: {error}");
            return;
        }
    };
    let handler_state = state.clone();
    let config = StreamableHttpServerConfig::default()
        .with_legacy_session_mode(false)
        .with_json_response(true);
    let rmcp = TowerToHyperService::new(StreamableHttpService::new(
        move || Ok(Handler(handler_state.clone())),
        Arc::new(NeverSessionManager::default()),
        config,
    ));

    loop {
        let stream = match listener.accept().await {
            Ok((stream, _)) => stream,
            Err(error) => {
                // An error like running out of file descriptors lasts, and retrying at
                // once would spin a core.
                eprintln!("The MCP server couldn't accept a connection: {error}");
                tokio::time::sleep(ACCEPT_RETRY_DELAY).await;
                continue;
            }
        };
        let state = state.clone();
        let rmcp = rmcp.clone();
        let service = service_fn(move |request: Request<Incoming>| {
            let refusal = refusal(&state, &request);
            let rmcp = rmcp.clone();
            async move {
                match refusal {
                    Some(status) => Ok(empty_response(status)),
                    None => rmcp.call(request).await,
                }
            }
        });
        tauri::async_runtime::spawn(async move {
            let _ = hyper::server::conn::http1::Builder::new()
                .serve_connection(TokioIo::new(stream), service)
                .await;
        });
    }
}

/// rvu's own rules, before rmcp's. A browser page must never reach the server, and
/// only a run that's going has tools.
fn refusal(state: &State, request: &Request<Incoming>) -> Option<StatusCode> {
    if request.headers().contains_key(hyper::header::ORIGIN) {
        return Some(StatusCode::FORBIDDEN);
    }
    match token_in(request.uri().path()) {
        Some(token) if state.is_open(token) => None,
        _ => Some(StatusCode::NOT_FOUND),
    }
}

fn token_in(path: &str) -> Option<&str> {
    path.strip_prefix("/mcp/")
        .filter(|token| !token.is_empty() && !token.contains('/'))
}

fn empty_response(status: StatusCode) -> Response<Body> {
    let mut response = Response::new(Empty::new().boxed());
    *response.status_mut() = status;
    response
}

/// A call's `_meta`, which rmcp moves from the request into its context, or `null`.
fn meta_of(context: RequestContext<RoleServer>) -> serde_json::Value {
    let meta = context.meta.0 .0;
    if meta.is_empty() {
        serde_json::Value::Null
    } else {
        serde_json::Value::Object(meta)
    }
}

/// One handler serves every token. rmcp makes one per request, sharing the state.
struct Handler(Arc<State>);

impl Handler {
    /// The open run of the token in the request's path, if it's still open.
    fn with_run<T>(
        &self,
        context: &RequestContext<RoleServer>,
        read: impl FnOnce(&OpenRun) -> T,
    ) -> Result<T, ErrorData> {
        let token = context
            .extensions
            .get::<Parts>()
            .and_then(|parts| token_in(parts.uri.path()));
        let runs = self.0.runs.lock().unwrap();
        token
            .and_then(|token| runs.get(token))
            .map(read)
            .ok_or_else(|| ErrorData::invalid_request("This run has ended.", None))
    }

    fn next_call_id(&self) -> String {
        let number = self.0.last_call.fetch_add(1, Ordering::Relaxed) + 1;
        format!("call-{number}")
    }
}

impl ServerHandler for Handler {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(Implementation::new("rvu", env!("CARGO_PKG_VERSION")))
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        let tools = self.with_run(&context, |run| run.tools.clone())?;
        Ok(ListToolsResult::with_all_items(tools))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        let run_id = self.with_run(&context, |run| run.run_id.clone())?;
        let call_id = self.next_call_id();
        let (sender, reply) = oneshot::channel();
        self.0
            .waiting
            .lock()
            .unwrap()
            .insert(call_id.clone(), sender);

        (self.0.on_call)(ToolCall {
            call_id: call_id.clone(),
            run_id,
            tool: request.name.into_owned(),
            arguments: request
                .arguments
                .map_or(serde_json::Value::Null, Into::into),
            meta: meta_of(context),
        });

        let reply = match tokio::time::timeout(self.0.call_timeout, reply).await {
            Ok(Ok(reply)) => reply,
            _ => {
                self.0.waiting.lock().unwrap().remove(&call_id);
                ToolReply {
                    text: TIMED_OUT.into(),
                    is_error: true,
                }
            }
        };
        let content = vec![ContentBlock::text(reply.text)];
        let result = if reply.is_error {
            CallToolResult::error(content)
        } else {
            CallToolResult::success(content)
        };
        Ok(result.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};
    use std::path::PathBuf;
    use tokio::sync::mpsc;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("rvu-mcp-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A started server, and the calls it passed to the app.
    fn start(name: &str, call_timeout: Duration) -> (Mcp, mpsc::UnboundedReceiver<ToolCall>) {
        let (calls, received) = mpsc::unbounded_channel();
        let mcp = Mcp::start(
            &temp_dir(name).join("mcp-port"),
            call_timeout,
            move |call| {
                let _ = calls.send(call);
            },
        )
        .unwrap();
        (mcp, received)
    }

    fn tool(name: &str) -> Value {
        json!({
            "name": name,
            "description": format!("The {name} tool"),
            "inputSchema": { "type": "object", "properties": { "text": { "type": "string" } } },
        })
    }

    fn url(mcp: &Mcp, token: &str) -> String {
        format!("http://127.0.0.1:{}/mcp/{token}", mcp.port())
    }

    /// Posts JSON-RPC as Claude Code does.
    async fn post(url: &str, body: Value) -> reqwest::Response {
        reqwest::Client::new()
            .post(url)
            .header("Accept", "application/json, text/event-stream")
            .header("Content-Type", "application/json")
            .header("MCP-Protocol-Version", "2025-11-25")
            .body(body.to_string())
            .send()
            .await
            .unwrap()
    }

    async fn json_of(response: reqwest::Response) -> Value {
        serde_json::from_slice(&response.bytes().await.unwrap()).unwrap()
    }

    async fn list_tool_names(url: &str) -> Vec<String> {
        let listed = json_of(
            post(
                url,
                json!({"jsonrpc": "2.0", "id": 2, "method": "tools/list"}),
            )
            .await,
        )
        .await;
        listed["result"]["tools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|tool| tool["name"].as_str().unwrap().to_owned())
            .collect()
    }

    fn call_request(tool: &str) -> Value {
        json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {
                "name": tool,
                "arguments": { "text": "hi" },
                "_meta": { "x-codex-turn-metadata": { "thread_id": "t1" } },
            },
        })
    }

    #[test]
    fn refuses_requests_with_an_origin() {
        let (mcp, _calls) = start("origin", CALL_TIMEOUT);
        mcp.open("t".into(), "run-1".into(), vec![tool("answer")])
            .unwrap();

        let status = tauri::async_runtime::block_on(async {
            reqwest::Client::new()
                .post(url(&mcp, "t"))
                .header("Origin", "http://evil.test")
                .header("Content-Type", "application/json")
                .body("{}")
                .send()
                .await
                .unwrap()
                .status()
        });

        assert_eq!(status, 403);
    }

    #[test]
    fn unknown_or_closed_token_is_not_found() {
        let (mcp, _calls) = start("token", CALL_TIMEOUT);
        mcp.open("t".into(), "run-1".into(), vec![tool("answer")])
            .unwrap();
        let ping = json!({"jsonrpc": "2.0", "id": 1, "method": "ping"});

        tauri::async_runtime::block_on(async {
            assert_eq!(post(&url(&mcp, "nope"), ping.clone()).await.status(), 404);

            mcp.close("run-1");
            assert_eq!(post(&url(&mcp, "t"), ping).await.status(), 404);
        });
    }

    #[test]
    fn closes_a_run_by_its_id() {
        let (mcp, _calls) = start("close-run", CALL_TIMEOUT);
        mcp.open("a".into(), "run-1".into(), vec![tool("answer")])
            .unwrap();
        mcp.open("b".into(), "run-1".into(), vec![tool("answer")])
            .unwrap();
        mcp.open("c".into(), "run-2".into(), vec![tool("answer")])
            .unwrap();
        let ping = json!({"jsonrpc": "2.0", "id": 1, "method": "ping"});

        mcp.close("run-1");

        tauri::async_runtime::block_on(async {
            assert_eq!(post(&url(&mcp, "a"), ping.clone()).await.status(), 404);
            assert_eq!(post(&url(&mcp, "b"), ping).await.status(), 404);
            assert_eq!(list_tool_names(&url(&mcp, "c")).await, ["answer"]);
        });
    }

    #[test]
    fn a_client_lists_and_calls_its_tools() {
        let (mcp, mut calls) = start("call", CALL_TIMEOUT);
        mcp.open("t".into(), "run-1".into(), vec![tool("answer")])
            .unwrap();
        let url = url(&mcp, "t");

        tauri::async_runtime::block_on(async {
            let initialize = json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": "2025-11-25",
                    "capabilities": {},
                    "clientInfo": { "name": "claude-code", "version": "2.1.346" },
                },
            });
            let response = post(&url, initialize).await;
            assert_eq!(response.status(), 200);
            let initialized = json_of(response).await;
            assert_eq!(initialized["result"]["serverInfo"]["name"], "rvu");
            assert_eq!(initialized["result"]["protocolVersion"], "2025-11-25");

            let notification = json!({"jsonrpc": "2.0", "method": "notifications/initialized"});
            assert_eq!(post(&url, notification).await.status(), 202);

            assert_eq!(list_tool_names(&url).await, ["answer"]);

            let call_url = url.clone();
            let pending = tauri::async_runtime::spawn(async move {
                post(&call_url, call_request("answer")).await
            });
            let call = calls.recv().await.unwrap();
            assert_eq!(call.run_id, "run-1");
            assert_eq!(call.tool, "answer");
            assert_eq!(call.arguments, json!({ "text": "hi" }));
            assert_eq!(
                call.meta,
                json!({ "x-codex-turn-metadata": { "thread_id": "t1" } })
            );
            mcp.reply(
                &call.call_id,
                ToolReply {
                    text: "ok".into(),
                    is_error: false,
                },
            );

            let answered = json_of(pending.await.unwrap()).await;
            assert_eq!(
                answered["result"]["content"],
                json!([{ "type": "text", "text": "ok" }])
            );
            assert_eq!(answered["result"]["isError"], false);
        });
    }

    #[test]
    fn each_token_sees_its_own_tools() {
        let (mcp, _calls) = start("own-tools", CALL_TIMEOUT);
        mcp.open("a".into(), "run-a".into(), vec![tool("answer")])
            .unwrap();
        mcp.open("b".into(), "run-b".into(), vec![tool("note")])
            .unwrap();

        tauri::async_runtime::block_on(async {
            assert_eq!(list_tool_names(&url(&mcp, "a")).await, ["answer"]);
            assert_eq!(list_tool_names(&url(&mcp, "b")).await, ["note"]);
        });
    }

    #[test]
    fn tools_call_times_out() {
        let (mcp, _calls) = start("timeout", Duration::from_millis(100));
        mcp.open("t".into(), "run-1".into(), vec![tool("answer")])
            .unwrap();

        let answered = tauri::async_runtime::block_on(async {
            json_of(post(&url(&mcp, "t"), call_request("answer")).await).await
        });

        assert_eq!(answered["result"]["isError"], true);
        assert_eq!(
            answered["result"]["content"][0]["text"],
            "rvu didn't answer in time. Send the call again."
        );
    }

    /// A free port below every system's range for connections' own ends, so no other
    /// test's connection takes it before `start` binds it.
    fn free_port_outside_ephemeral_range() -> u16 {
        (20_000..30_000)
            .find(|port| std::net::TcpListener::bind(("127.0.0.1", *port)).is_ok())
            .unwrap()
    }

    #[test]
    fn keeps_its_port_between_starts() {
        let port_file = temp_dir("port").join("mcp-port");
        let free_port = free_port_outside_ephemeral_range();
        std::fs::write(&port_file, free_port.to_string()).unwrap();

        let mcp = Mcp::start(&port_file, CALL_TIMEOUT, |_| {}).unwrap();

        assert_eq!(mcp.port(), free_port);
    }

    #[test]
    fn saves_another_port_when_its_own_is_taken() {
        let port_file = temp_dir("port-taken").join("mcp-port");
        let taken = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let taken_port = taken.local_addr().unwrap().port();
        std::fs::write(&port_file, taken_port.to_string()).unwrap();

        let mcp = Mcp::start(&port_file, CALL_TIMEOUT, |_| {}).unwrap();

        assert_ne!(mcp.port(), taken_port);
        let saved = std::fs::read_to_string(&port_file).unwrap();
        assert_eq!(saved, mcp.port().to_string());
    }
}
