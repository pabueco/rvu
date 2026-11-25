//! The webview's only way to reach GitHub. The token stays on this side, and
//! requests can only go to api.github.com or GitHub's upload endpoint, so hostile
//! HTML in a PR comment couldn't get the token or send it elsewhere even if it ran
//! script.

use crate::tools;
use bytes::Bytes;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::future::Future;
use std::sync::Mutex;
use std::time::Duration;

const API: &str = "https://api.github.com";
const UPLOADS: &str = "https://uploads.github.com/user-attachments/assets";
const ALLOWED_HEADERS: [&str; 3] = ["if-none-match", "content-type", "accept"];
/// Long enough for the largest video GitHub takes on a slow connection.
const UPLOAD_TIMEOUT: Duration = Duration::from_secs(600);

/// GET and POST, plus DELETE only where the app takes back a review request, so
/// script in the webview couldn't delete anything else, such as a repo or a branch.
fn method_for(method: &str, path: &str) -> Result<reqwest::Method, String> {
    match method {
        "GET" => Ok(reqwest::Method::GET),
        "POST" => Ok(reqwest::Method::POST),
        "DELETE" if is_review_requests_path(path) => Ok(reqwest::Method::DELETE),
        other => Err(format!("method {other} is not allowed here")),
    }
}

/// `/repos/{owner}/{name}/pulls/{number}/requested_reviewers`, and nothing more.
fn is_review_requests_path(path: &str) -> bool {
    // Owner and repo names only use these, and "." or ".." would walk up the path.
    let is_name = |s: &str| {
        !s.is_empty()
            && s != "."
            && s != ".."
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
    };
    let parts: Vec<&str> = path.split('/').collect();
    matches!(
        parts.as_slice(),
        ["", "repos", owner, name, "pulls", number, "requested_reviewers"]
            if is_name(owner) && is_name(name) && !number.is_empty() && number.chars().all(|c| c.is_ascii_digit())
    )
}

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
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(60))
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

    /// Sends with the token. `send` may run twice: again with a reread token if GitHub
    /// turns the first one down.
    async fn authorized<F, Fut>(&self, send: F) -> Result<GithubResponse, String>
    where
        F: Fn(String) -> Fut,
        Fut: Future<Output = Result<reqwest::Response, String>>,
    {
        let token = self.token().await?;
        let mut response = send(token.clone()).await?;

        // The token may have been rotated with `gh auth refresh`. Reread it once.
        if response.status() == reqwest::StatusCode::UNAUTHORIZED {
            *self.token.lock().unwrap() = None;
            let fresh = self.token().await?;
            if fresh != token {
                response = send(fresh).await?;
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

    async fn send(&self, req: &GithubRequest, token: &str) -> Result<reqwest::Response, String> {
        let method = method_for(&req.method, &req.path)?;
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

        let req = &req;
        self.authorized(|token| async move { self.send(req, &token).await })
            .await
    }

    /// The query comes after a fixed URL, so it can't change where the token goes.
    pub async fn upload(&self, query: &str, body: Bytes) -> Result<GithubResponse, String> {
        let url = format!("{UPLOADS}?{query}");
        let url = &url;
        let body = &body;
        self.authorized(|token| async move {
            self.client
                .post(url)
                .bearer_auth(token)
                .header("Accept", "application/vnd.github+json")
                .header("Content-Type", "application/octet-stream")
                .timeout(UPLOAD_TIMEOUT)
                .body(body.clone())
                .send()
                .await
                .map_err(|e| e.to_string())
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_get_and_post_anywhere() {
        assert_eq!(
            method_for("GET", "/repos/o/r").unwrap(),
            reqwest::Method::GET
        );
        assert_eq!(
            method_for("POST", "/graphql").unwrap(),
            reqwest::Method::POST
        );
    }

    #[test]
    fn allows_delete_only_on_review_requests() {
        assert_eq!(
            method_for("DELETE", "/repos/o/r/pulls/12/requested_reviewers").unwrap(),
            reqwest::Method::DELETE
        );
        for path in [
            "/repos/o/r",
            "/repos/o/r/git/refs/heads/main",
            "/repos/o/r/pulls/12/requested_reviewers/extra",
            "/repos/o/r/pulls/x/requested_reviewers",
            "/repos/o/../pulls/12/requested_reviewers",
            "/repos/o/r?x=1/pulls/12/requested_reviewers",
            "/repos//r/pulls/12/requested_reviewers",
        ] {
            assert!(method_for("DELETE", path).is_err(), "{path}");
        }
    }

    #[test]
    fn refuses_other_methods() {
        assert!(method_for("PUT", "/repos/o/r/pulls/12/requested_reviewers").is_err());
        assert!(method_for("PATCH", "/repos/o/r").is_err());
    }
}
