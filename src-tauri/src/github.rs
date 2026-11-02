//! The webview's only way to reach GitHub. The token stays on this side, and
//! requests can only go to api.github.com, so hostile HTML in a PR comment
//! couldn't get the token or send it elsewhere even if it ran script.

use crate::tools;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;

const API: &str = "https://api.github.com";
const ALLOWED_HEADERS: [&str; 3] = ["if-none-match", "content-type", "accept"];

pub struct GitHub {
    client: reqwest::Client,
    token: Mutex<Option<String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubRequest {
    method: String,
    path: String,
    headers: Option<HashMap<String, String>>,
    body: Option<String>,
}

#[derive(Serialize)]
pub struct GithubResponse {
    status: u16,
    headers: HashMap<String, String>,
    body: String,
}

impl GitHub {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .user_agent(concat!("CodeComms/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(std::time::Duration::from_secs(10))
            .timeout(std::time::Duration::from_secs(60))
            .build()
            .expect("failed to build HTTP client");
        Self {
            client,
            token: Mutex::new(None),
        }
    }

    async fn token(&self) -> Result<String, String> {
        if let Some(token) = self.token.lock().unwrap().clone() {
            return Ok(token);
        }
        let token = tauri::async_runtime::spawn_blocking(tools::gh_token)
            .await
            .map_err(|e| e.to_string())??;
        *self.token.lock().unwrap() = Some(token.clone());
        Ok(token)
    }

    async fn send(&self, req: &GithubRequest, token: &str) -> Result<reqwest::Response, String> {
        let method = match req.method.as_str() {
            "GET" => reqwest::Method::GET,
            "POST" => reqwest::Method::POST,
            other => return Err(format!("method {other} is not allowed")),
        };
        let mut builder = self
            .client
            .request(method, format!("{API}{}", req.path))
            .bearer_auth(token)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28");
        for (name, value) in req.headers.iter().flatten() {
            if ALLOWED_HEADERS.contains(&name.to_ascii_lowercase().as_str()) {
                builder = builder.header(name, value);
            }
        }
        if let Some(body) = &req.body {
            builder = builder.body(body.clone());
        }
        builder.send().await.map_err(|e| e.to_string())
    }

    pub async fn request(&self, req: GithubRequest) -> Result<GithubResponse, String> {
        // The leading slash is what pins the host: "@evil.example" would
        // otherwise turn api.github.com into a username in the URL.
        if !req.path.starts_with('/') || req.path.starts_with("//") {
            return Err("path must start with a single slash".into());
        }

        let token = self.token().await?;
        let mut response = self.send(&req, &token).await?;

        // The token may have been rotated with `gh auth refresh`. Reread it once.
        if response.status() == reqwest::StatusCode::UNAUTHORIZED {
            *self.token.lock().unwrap() = None;
            let fresh = self.token().await?;
            if fresh != token {
                response = self.send(&req, &fresh).await?;
            }
        }

        let status = response.status().as_u16();
        let headers = response
            .headers()
            .iter()
            .filter_map(|(name, value)| {
                value
                    .to_str()
                    .ok()
                    .map(|v| (name.as_str().to_owned(), v.to_owned()))
            })
            .collect();
        let body = response.text().await.map_err(|e| e.to_string())?;
        Ok(GithubResponse {
            status,
            headers,
            body,
        })
    }
}
