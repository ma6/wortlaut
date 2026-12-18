//! Notion (#75): an internal integration's token, a database (its data
//! source) and pages written as Notion-flavored Markdown. The page with its
//! column values and the first part of the text is one request; the rest is
//! appended part by part, so long interviews show progress and can be
//! cancelled. A page left half-written goes to the trash.

use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Runtime};

use super::{RemoteError, RemoteState, classify_status, message_of, progress, request};

pub const API: &str = "https://api.notion.com/v1";
const VERSION: &str = "2026-12-01";

fn classify(status: u16, body: &Value) -> RemoteError {
    let message = message_of(body);
    match body.get("code").and_then(Value::as_str) {
        Some("unauthorized") => RemoteError::Unauthorized,
        Some("restricted_resource") => RemoteError::Forbidden(message),
        // Notion says "not found" for everything not shared with the integration.
        Some("object_not_found") => RemoteError::NotFound(message),
        Some("rate_limited") => RemoteError::RateLimited,
        _ => classify_status(status, body),
    }
}

struct Notion<'a> {
    client: reqwest::Client,
    base: &'a str,
    token: &'a str,
    state: &'a RemoteState,
}

impl Notion<'_> {
    async fn call(&self, method: reqwest::Method, path: &str, body: Option<&Value>) -> Result<Value, RemoteError> {
        let url = format!("{}{}", self.base, path);
        request(
            self.state,
            || {
                let mut r = self
                    .client
                    .request(method.clone(), &url)
                    .bearer_auth(self.token)
                    .header("Notion-Version", VERSION);
                if let Some(b) = body {
                    r = r.json(b);
                }
                r
            },
            classify,
        )
        .await
    }
}

fn plain_title(rich: Option<&Value>) -> String {
    rich.and_then(Value::as_array)
        .map(|parts| parts.iter().filter_map(|p| p["plain_text"].as_str()).collect::<String>())
        .unwrap_or_default()
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Workspace {
    /// Name of the integration.
    pub name: String,
    pub workspace: String,
}

pub async fn check(base: &str, token: &str, state: &RemoteState) -> Result<Workspace, RemoteError> {
    let api = Notion { client: super::client()?, base, token, state };
    let me = api.call(reqwest::Method::GET, "/users/me", None).await?;
    Ok(Workspace {
        name: me["name"].as_str().unwrap_or_default().to_string(),
        workspace: me.pointer("/bot/workspace_name").and_then(Value::as_str).unwrap_or_default().to_string(),
    })
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Database {
    /// Id of the data source, the parent of new pages.
    pub id: String,
    pub title: String,
    /// Title of the database around it, when it differs.
    pub database: String,
}

/// Databases (data sources) shared with the integration, at most 300.
pub async fn databases(base: &str, token: &str, state: &RemoteState) -> Result<Vec<Database>, RemoteError> {
    let api = Notion { client: super::client()?, base, token, state };
    let mut out = Vec::new();
    let mut cursor: Option<String> = None;
    for _ in 0..3 {
        let mut body = json!({"filter": {"property": "object", "value": "data_source"}, "page_size": 100});
        if let Some(c) = &cursor {
            body["start_cursor"] = json!(c);
        }
        let page = api.call(reqwest::Method::POST, "/search", Some(&body)).await?;
        for item in page["results"].as_array().into_iter().flatten() {
            let Some(id) = item["id"].as_str() else { continue };
            out.push(Database {
                id: id.to_string(),
                title: plain_title(item.get("title")),
                database: plain_title(item.pointer("/database_parent/title").or(item.pointer("/parent/database_title"))),
            });
        }
        cursor = page["next_cursor"].as_str().map(str::to_string);
        if cursor.is_none() || page["has_more"] != json!(true) {
            break;
        }
    }
    Ok(out)
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Column {
    pub name: String,
    /// Notion's property type: title, rich_text, select, date …
    #[serde(rename = "type")]
    pub kind: String,
}

/// The columns of a data source, the title column first.
pub async fn columns(base: &str, token: &str, id: &str, state: &RemoteState) -> Result<Vec<Column>, RemoteError> {
    let id = safe_id(id)?;
    let api = Notion { client: super::client()?, base, token, state };
    let source = api.call(reqwest::Method::GET, &format!("/data_sources/{id}"), None).await?;
    let mut out: Vec<Column> = source["properties"]
        .as_object()
        .into_iter()
        .flatten()
        .map(|(name, p)| Column { name: name.clone(), kind: p["type"].as_str().unwrap_or_default().to_string() })
        .collect();
    out.sort_by_key(|c| (c.kind != "title", c.name.to_lowercase()));
    Ok(out)
}

/// Ids are UUIDs with or without dashes; nothing else goes into a path.
fn safe_id(id: &str) -> Result<&str, RemoteError> {
    if !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        Ok(id)
    } else {
        Err(RemoteError::NotFound(id.to_string()))
    }
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Sent {
    pub id: String,
    pub url: String,
}

/// Creates the page: `properties` as built by the frontend, `parts` of
/// Markdown in order (at least one).
pub async fn send<R: Runtime>(
    app: Option<&AppHandle<R>>,
    base: &str,
    token: &str,
    data_source: &str,
    properties: &Value,
    parts: &[String],
    state: &RemoteState,
) -> Result<Sent, RemoteError> {
    let data_source = safe_id(data_source)?;
    let api = Notion { client: super::client()?, base, token, state };
    let total = parts.len().max(1);
    let report = |done| {
        if let Some(app) = app {
            progress(app, done, total);
        }
    };
    report(0);
    let first = json!({
        "parent": {"type": "data_source_id", "data_source_id": data_source},
        "properties": properties,
        "markdown": parts.first().map(String::as_str).unwrap_or(""),
        "markdown_version": "v2",
    });
    let page = api.call(reqwest::Method::POST, "/pages", Some(&first)).await?;
    let id = page["id"].as_str().ok_or_else(|| RemoteError::Other { status: 200, message: "no page id".into() })?.to_string();
    let url = page["url"].as_str().unwrap_or_default().to_string();
    report(1);

    for (i, part) in parts.iter().enumerate().skip(1) {
        let body = json!({
            "type": "insert_content",
            "insert_content": {"content": part, "position": {"type": "end"}},
        });
        let result = match state.check() {
            Ok(()) => api.call(reqwest::Method::PATCH, &format!("/pages/{id}/markdown"), Some(&body)).await,
            Err(e) => Err(e),
        };
        if let Err(e) = result {
            // Half a transcript is worse than none: into the trash with it.
            state.reset();
            let _ = api
                .call(reqwest::Method::PATCH, &format!("/pages/{id}"), Some(&json!({"in_trash": true})))
                .await;
            if e == RemoteError::Cancelled {
                state.cancel();
            }
            return Err(e);
        }
        report(i + 1);
    }
    Ok(Sent { id, url })
}

#[cfg(test)]
mod tests {
    use super::super::testserver;
    use super::*;

    const NO_APP: Option<&AppHandle<tauri::Wry>> = None;

    #[tokio::test]
    async fn creates_and_appends() {
        let server = testserver::start(vec![
            (200, "", r#"{"object":"page","id":"abc-1","url":"https://notion.so/abc1"}"#.into()),
            (200, "", r#"{"object":"page_markdown"}"#.into()),
        ])
        .await;
        let state = RemoteState::default();
        let props = json!({"Name": {"title": [{"text": {"content": "P07"}}]}});
        let sent = send(NO_APP, &server.base, "secret", "0a1b-2c", &props, &["# Teil 1".into(), "Teil 2".into()], &state)
            .await
            .unwrap();
        assert_eq!(sent, Sent { id: "abc-1".into(), url: "https://notion.so/abc1".into() });
        let seen = server.seen.lock().unwrap();
        assert_eq!((seen[0].method.as_str(), seen[0].path.as_str()), ("POST", "/pages"));
        assert!(seen[0].headers.to_lowercase().contains("authorization: bearer secret"));
        assert!(seen[0].headers.contains("2026-12-01"));
        let first: Value = serde_json::from_str(&seen[0].body).unwrap();
        assert_eq!(first["parent"]["data_source_id"], "0a1b-2c");
        assert_eq!(first["markdown_version"], "v2");
        assert_eq!(first["markdown"], "# Teil 1");
        assert_eq!((seen[1].method.as_str(), seen[1].path.as_str()), ("PATCH", "/pages/abc-1/markdown"));
        let second: Value = serde_json::from_str(&seen[1].body).unwrap();
        assert_eq!(second["insert_content"]["content"], "Teil 2");
    }

    #[tokio::test]
    async fn trashes_a_half_page() {
        let server = testserver::start(vec![
            (200, "", r#"{"id":"abc-1","url":"u"}"#.into()),
            (400, "", r#"{"object":"error","code":"validation_error","message":"too many blocks"}"#.into()),
            (200, "", r#"{"id":"abc-1","in_trash":true}"#.into()),
        ])
        .await;
        let state = RemoteState::default();
        let err = send(NO_APP, &server.base, "t", "0a1b-2c", &json!({}), &["a".into(), "b".into()], &state)
            .await
            .unwrap_err();
        assert_eq!(err, RemoteError::Other { status: 400, message: "too many blocks".into() });
        let seen = server.seen.lock().unwrap();
        assert_eq!((seen[2].method.as_str(), seen[2].path.as_str()), ("PATCH", "/pages/abc-1"));
        assert!(seen[2].body.contains("in_trash"));
    }

    #[tokio::test]
    async fn explains_errors() {
        let server = testserver::start(vec![
            (401, "", r#"{"object":"error","code":"unauthorized","message":"API token is invalid."}"#.into()),
            (404, "", r#"{"object":"error","code":"object_not_found","message":"Could not find data_source"}"#.into()),
        ])
        .await;
        let state = RemoteState::default();
        assert_eq!(check(&server.base, "t", &state).await.unwrap_err(), RemoteError::Unauthorized);
        assert!(matches!(columns(&server.base, "t", "0a1b-2c", &state).await, Err(RemoteError::NotFound(_))));
        assert!(matches!(columns(&server.base, "t", "../x", &state).await, Err(RemoteError::NotFound(_))));
    }

    #[tokio::test]
    async fn lists_databases_and_columns() {
        let server = testserver::start(vec![
            (
                200,
                "",
                r#"{"results":[{"object":"data_source","id":"0a1b-2c","title":[{"plain_text":"Inter"},{"plain_text":"views"}]}],"has_more":false,"next_cursor":null}"#.into(),
            ),
            (
                200,
                "",
                r#"{"properties":{"Studie":{"type":"select"},"Name":{"type":"title"},"Datum":{"type":"date"}}}"#.into(),
            ),
        ])
        .await;
        let state = RemoteState::default();
        let list = databases(&server.base, "t", &state).await.unwrap();
        assert_eq!(list[0].id, "0a1b-2c");
        assert_eq!(list[0].title, "Interviews");
        let cols = columns(&server.base, "t", "0a1b-2c", &state).await.unwrap();
        assert_eq!(cols.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["Name", "Datum", "Studie"]);
    }

    /// Against the real API with a token from the environment:
    /// `TT_NOTION_TOKEN=… cargo test -- --ignored notion_live --nocapture`
    #[tokio::test]
    #[ignore]
    async fn notion_live() {
        let token = std::env::var("TT_NOTION_TOKEN").expect("TT_NOTION_TOKEN");
        let state = RemoteState::default();
        println!("{:?}", check(API, &token, &state).await);
        let list = databases(API, &token, &state).await.unwrap();
        println!("{list:#?}");
        if let Some(db) = list.first() {
            println!("{:#?}", columns(API, &token, &db.id, &state).await);
        }
    }
}
