//! Confluence (#76 Cloud, #77 Data Center): a space, optionally a parent
//! page, and a new page in storage format with labels. Cloud signs in with
//! e-mail and API token and creates pages through REST v2; Data Center
//! takes a personal access token and only has REST v1. Searching (CQL) and
//! labels go through v1 on both.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Runtime};

use super::{RemoteError, RemoteState, classify_status, message_of, progress, request};

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Flavor {
    Cloud,
    DataCenter,
}

/// Where and how to reach a Confluence; the token comes from the keychain.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Site {
    pub url: String,
    pub flavor: Flavor,
    /// Cloud only: the Atlassian account the API token belongs to.
    #[serde(default)]
    pub email: String,
}

fn classify(status: u16, body: &Value) -> RemoteError {
    let message = message_of(body);
    let lower = message.to_lowercase();
    if status == 400 && lower.contains("already exists") {
        return RemoteError::Exists(message);
    }
    classify_status(status, body)
}

struct Confluence<'a> {
    client: reqwest::Client,
    /// Without `/wiki`; Cloud adds it.
    base: String,
    site: &'a Site,
    token: &'a str,
    state: &'a RemoteState,
}

impl<'a> Confluence<'a> {
    fn new(site: &'a Site, token: &'a str, state: &'a RemoteState) -> Result<Self, RemoteError> {
        let mut base = super::base_url(&site.url)?;
        if site.flavor == Flavor::Cloud
            && let Some(stripped) = base.strip_suffix("/wiki")
        {
            base = stripped.to_string();
        }
        Ok(Self { client: super::client()?, base, site, token, state })
    }

    /// REST v1, on Cloud under `/wiki`.
    fn v1(&self, path: &str) -> String {
        match self.site.flavor {
            Flavor::Cloud => format!("{}/wiki/rest/api{path}", self.base),
            Flavor::DataCenter => format!("{}/rest/api{path}", self.base),
        }
    }

    fn v2(&self, path: &str) -> String {
        format!("{}/wiki/api/v2{path}", self.base)
    }

    async fn call(&self, method: reqwest::Method, url: &str, body: Option<&Value>) -> Result<Value, RemoteError> {
        request(
            self.state,
            || {
                let mut r = self.client.request(method.clone(), url).header("Accept", "application/json");
                r = match self.site.flavor {
                    Flavor::Cloud => r.basic_auth(&self.site.email, Some(self.token)),
                    Flavor::DataCenter => r.bearer_auth(self.token),
                };
                if let Some(b) = body {
                    r = r.json(b);
                }
                r
            },
            classify,
        )
        .await
    }

    async fn get(&self, url: &str) -> Result<Value, RemoteError> {
        self.call(reqwest::Method::GET, url, None).await
    }

    /// Pages found by CQL, at most `limit`.
    async fn search(&self, cql: &str, limit: u32) -> Result<Vec<Page>, RemoteError> {
        let mut url = reqwest::Url::parse(&self.v1("/content/search")).map_err(|_| RemoteError::InvalidAddress)?;
        url.query_pairs_mut().append_pair("cql", cql).append_pair("limit", &limit.to_string());
        let found = self.get(url.as_str()).await?;
        Ok(found["results"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|r| {
                Some(Page { id: r["id"].as_str()?.to_string(), title: r["title"].as_str().unwrap_or_default().to_string() })
            })
            .collect())
    }
}

/// A value inside double quotes in CQL.
fn cql_text(text: &str) -> String {
    text.replace('\\', "\\\\").replace('"', "\\\"")
}

fn ok_key(key: &str) -> Result<&str, RemoteError> {
    if !key.is_empty() && key.len() <= 255 && key.chars().all(|c| c.is_alphanumeric() || c == '~' || c == '_' || c == '-') {
        Ok(key)
    } else {
        Err(RemoteError::NotFound(key.to_string()))
    }
}

fn ok_id(id: &str) -> Result<&str, RemoteError> {
    if !id.is_empty() && id.len() <= 32 && id.chars().all(|c| c.is_ascii_digit()) {
        Ok(id)
    } else {
        Err(RemoteError::NotFound(id.to_string()))
    }
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Me {
    pub name: String,
}

pub async fn check(site: &Site, token: &str, state: &RemoteState) -> Result<Me, RemoteError> {
    let api = Confluence::new(site, token, state)?;
    let me = api.get(&api.v1("/user/current")).await?;
    // Cloud answers wrong credentials on some paths as an anonymous user.
    if me["type"] == "anonymous" {
        return Err(RemoteError::Unauthorized);
    }
    Ok(Me { name: me["displayName"].as_str().or(me["publicName"].as_str()).unwrap_or_default().to_string() })
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Space {
    /// Numeric id; Cloud needs it to create pages.
    pub id: String,
    pub key: String,
    pub name: String,
}

/// The spaces the account can see, at most 1000, sorted by name.
pub async fn spaces(site: &Site, token: &str, state: &RemoteState) -> Result<Vec<Space>, RemoteError> {
    let api = Confluence::new(site, token, state)?;
    let mut out = Vec::new();
    match site.flavor {
        Flavor::Cloud => {
            let mut url = api.v2("/spaces?limit=250&status=current");
            for _ in 0..4 {
                let page = api.get(&url).await?;
                for s in page["results"].as_array().into_iter().flatten() {
                    out.push(Space {
                        id: s["id"].as_str().map(str::to_string).unwrap_or_else(|| s["id"].to_string()),
                        key: s["key"].as_str().unwrap_or_default().to_string(),
                        name: s["name"].as_str().unwrap_or_default().to_string(),
                    });
                }
                match page.pointer("/_links/next").and_then(Value::as_str) {
                    Some(next) => url = format!("{}{next}", api.base),
                    None => break,
                }
            }
        }
        Flavor::DataCenter => {
            for start in (0..1000).step_by(500) {
                let page = api.get(&api.v1(&format!("/space?limit=500&start={start}"))).await?;
                let results = page["results"].as_array().cloned().unwrap_or_default();
                for s in &results {
                    out.push(Space {
                        id: s["id"].as_i64().map(|i| i.to_string()).unwrap_or_default(),
                        key: s["key"].as_str().unwrap_or_default().to_string(),
                        name: s["name"].as_str().unwrap_or_default().to_string(),
                    });
                }
                if results.len() < 500 {
                    break;
                }
            }
        }
    }
    out.retain(|s| !s.key.is_empty());
    out.sort_by_key(|s| s.name.to_lowercase());
    Ok(out)
}

#[derive(Debug, Serialize, PartialEq)]
pub struct Page {
    pub id: String,
    pub title: String,
}

/// Pages in a space whose title matches `query` (all words, as prefixes),
/// or the last changed ones without a query; at most 25.
pub async fn pages(site: &Site, token: &str, space: &str, query: &str, state: &RemoteState) -> Result<Vec<Page>, RemoteError> {
    let api = Confluence::new(site, token, state)?;
    let space = ok_key(space)?;
    let words: Vec<String> = query
        .split_whitespace()
        .map(|w| w.chars().filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_').collect::<String>())
        .filter(|w| !w.is_empty())
        .map(|w| format!("title ~ \"{}*\"", cql_text(&w)))
        .collect();
    let mut cql = format!("space = \"{}\" and type = page", cql_text(space));
    for w in words {
        cql.push_str(" and ");
        cql.push_str(&w);
    }
    cql.push_str(" order by lastmodified desc");
    api.search(&cql, 25).await
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Sent {
    pub id: String,
    pub url: String,
    /// Labels that could not be added; the page is there anyway.
    pub labels_failed: bool,
}

pub struct NewPage<'a> {
    pub space_key: &'a str,
    /// Cloud: numeric space id.
    pub space_id: &'a str,
    pub parent: Option<&'a str>,
    pub title: &'a str,
    pub storage: &'a str,
    pub labels: &'a [String],
}

/// Creates the page: first checks the title is free in the space.
pub async fn send<R: Runtime>(
    app: Option<&AppHandle<R>>,
    site: &Site,
    token: &str,
    page: NewPage<'_>,
    state: &RemoteState,
) -> Result<Sent, RemoteError> {
    let api = Confluence::new(site, token, state)?;
    let key = ok_key(page.space_key)?;
    let parent = page.parent.map(ok_id).transpose()?;
    let report = |done| {
        if let Some(app) = app {
            progress(app, done, 3);
        }
    };
    report(0);
    let same = format!("space = \"{}\" and type = page and title = \"{}\"", cql_text(key), cql_text(page.title));
    if !api.search(&same, 1).await?.is_empty() {
        return Err(RemoteError::Exists(page.title.to_string()));
    }
    report(1);
    let labels: Vec<Value> = page.labels.iter().map(|l| json!({"prefix": "global", "name": l})).collect();
    let created = match site.flavor {
        Flavor::Cloud => {
            let mut body = json!({
                "spaceId": ok_id(page.space_id)?,
                "status": "current",
                "title": page.title,
                "body": {"representation": "storage", "value": page.storage},
            });
            if let Some(p) = parent {
                body["parentId"] = json!(p);
            }
            api.call(reqwest::Method::POST, &api.v2("/pages"), Some(&body)).await?
        }
        Flavor::DataCenter => {
            let mut body = json!({
                "type": "page",
                "title": page.title,
                "space": {"key": key},
                "body": {"storage": {"value": page.storage, "representation": "storage"}},
            });
            if let Some(p) = parent {
                body["ancestors"] = json!([{"id": p}]);
            }
            api.call(reqwest::Method::POST, &api.v1("/content"), Some(&body)).await?
        }
    };
    report(2);
    // Labels through v1 on both: Data Center 9 ignores `metadata.labels`
    // when creating. A failure here leaves the page as it is.
    let id = created["id"].as_str().unwrap_or_default().to_string();
    let labels_failed = if labels.is_empty() || id.is_empty() {
        false
    } else {
        api.call(reqwest::Method::POST, &api.v1(&format!("/content/{}/label", ok_id(&id)?)), Some(&json!(labels)))
            .await
            .is_err()
    };
    report(3);
    let base = created.pointer("/_links/base").and_then(Value::as_str).map(str::to_string).unwrap_or_else(|| match site.flavor {
        Flavor::Cloud => format!("{}/wiki", api.base),
        Flavor::DataCenter => api.base.clone(),
    });
    let url = created
        .pointer("/_links/webui")
        .and_then(Value::as_str)
        .map(|webui| format!("{base}{webui}"))
        .unwrap_or_default();
    Ok(Sent { id, url, labels_failed })
}

#[cfg(test)]
mod tests {
    use super::super::testserver;
    use super::*;

    const NO_APP: Option<&AppHandle<tauri::Wry>> = None;

    fn site(base: &str, flavor: Flavor) -> Site {
        Site { url: base.to_string(), flavor, email: "anna@firma.de".into() }
    }

    fn new_page<'a>(labels: &'a [String]) -> NewPage<'a> {
        NewPage { space_key: "UXR", space_id: "123", parent: Some("456"), title: "P07 \"Einkauf\"", storage: "<p>Hallo</p>", labels }
    }

    #[test]
    fn quotes_cql() {
        assert_eq!(cql_text(r#"a "b" \c"#), r#"a \"b\" \\c"#);
        assert!(ok_key("UXR").is_ok() && ok_key("~anna").is_ok());
        assert!(ok_key("a b").is_err() && ok_id("12a").is_err());
    }

    #[tokio::test]
    async fn creates_a_cloud_page_with_labels() {
        let server = testserver::start(vec![
            (200, "", r#"{"results":[]}"#.into()),
            (200, "", r#"{"id":"789","_links":{"webui":"/spaces/UXR/pages/789","base":"https://firma.atlassian.net/wiki"}}"#.into()),
            (200, "", r#"{"results":[]}"#.into()),
        ])
        .await;
        let state = RemoteState::default();
        let labels = vec!["interview".to_string(), "onboarding".to_string()];
        let sent = send(NO_APP, &site(&server.base, Flavor::Cloud), "tok", new_page(&labels), &state).await.unwrap();
        assert_eq!(sent.url, "https://firma.atlassian.net/wiki/spaces/UXR/pages/789");
        assert!(!sent.labels_failed);
        let seen = server.seen.lock().unwrap();
        assert!(seen[0].path.starts_with("/wiki/rest/api/content/search?cql="));
        assert!(seen[0].headers.to_lowercase().contains("authorization: basic"));
        assert_eq!((seen[1].method.as_str(), seen[1].path.as_str()), ("POST", "/wiki/api/v2/pages"));
        let body: Value = serde_json::from_str(&seen[1].body).unwrap();
        assert_eq!(body["spaceId"], "123");
        assert_eq!(body["parentId"], "456");
        assert_eq!(body["body"]["representation"], "storage");
        assert_eq!(seen[2].path, "/wiki/rest/api/content/789/label");
        assert!(seen[2].body.contains("onboarding"));
    }

    #[tokio::test]
    async fn creates_a_data_center_page() {
        let server = testserver::start(vec![
            (200, "", r#"{"results":[]}"#.into()),
            (200, "", r#"{"id":"789","_links":{"webui":"/display/UXR/P07","base":"https://wiki.firma.de"}}"#.into()),
            (200, "", r#"{"results":[]}"#.into()),
        ])
        .await;
        let state = RemoteState::default();
        let labels = vec!["interview".to_string()];
        let sent = send(NO_APP, &site(&server.base, Flavor::DataCenter), "pat", new_page(&labels), &state).await.unwrap();
        assert_eq!(sent.url, "https://wiki.firma.de/display/UXR/P07");
        let seen = server.seen.lock().unwrap();
        assert!(seen[0].path.starts_with("/rest/api/content/search?cql="));
        assert!(seen[1].headers.to_lowercase().contains("authorization: bearer pat"));
        assert_eq!((seen[1].method.as_str(), seen[1].path.as_str()), ("POST", "/rest/api/content"));
        let body: Value = serde_json::from_str(&seen[1].body).unwrap();
        assert_eq!(body["space"]["key"], "UXR");
        assert_eq!(body["ancestors"][0]["id"], "456");
        assert_eq!(seen[2].path, "/rest/api/content/789/label");
        assert!(seen[2].body.contains("interview"));
    }

    #[tokio::test]
    async fn refuses_a_title_that_exists() {
        let server = testserver::start(vec![(200, "", r#"{"results":[{"id":"1","title":"P07"}]}"#.into())]).await;
        let state = RemoteState::default();
        let err = send(NO_APP, &site(&server.base, Flavor::Cloud), "t", new_page(&[]), &state).await.unwrap_err();
        assert!(matches!(err, RemoteError::Exists(_)));
        assert_eq!(
            classify(400, &json!({"message": "A page with this title already exists: P07"})),
            RemoteError::Exists("A page with this title already exists: P07".into())
        );
    }

    #[tokio::test]
    async fn lists_spaces_and_checks_the_user() {
        let server = testserver::start(vec![
            (200, "", r#"{"results":[{"id":"2","key":"UXR","name":"Research"},{"id":"1","key":"ADM","name":"Admin"}],"_links":{}}"#.into()),
            (200, "", r#"{"type":"known","displayName":"Anna"}"#.into()),
            (200, "", r#"{"type":"anonymous"}"#.into()),
        ])
        .await;
        let state = RemoteState::default();
        let s = site(&server.base, Flavor::Cloud);
        let list = spaces(&s, "t", &state).await.unwrap();
        assert_eq!(list.iter().map(|s| s.key.as_str()).collect::<Vec<_>>(), ["ADM", "UXR"]);
        assert_eq!(check(&s, "t", &state).await.unwrap().name, "Anna");
        assert_eq!(check(&s, "t", &state).await.unwrap_err(), RemoteError::Unauthorized);
    }

    #[tokio::test]
    async fn searches_pages_by_title_words() {
        let server = testserver::start(vec![(200, "", r#"{"results":[{"id":"9","title":"Interviews 2027"}]}"#.into())]).await;
        let state = RemoteState::default();
        let found = pages(&site(&server.base, Flavor::DataCenter), "t", "UXR", "Inter 20\"27", &state).await.unwrap();
        assert_eq!(found, vec![Page { id: "9".into(), title: "Interviews 2027".into() }]);
        let seen = server.seen.lock().unwrap();
        let query = reqwest::Url::parse(&format!("http://x{}", seen[0].path)).unwrap();
        let cql = query.query_pairs().find(|(k, _)| k == "cql").unwrap().1.to_string();
        assert_eq!(cql, "space = \"UXR\" and type = page and title ~ \"Inter*\" and title ~ \"2027*\" order by lastmodified desc");
    }

    /// `TT_CONFLUENCE_ACCOUNT=confluence:<id> TT_CONFLUENCE_URL=… [TT_CONFLUENCE_EMAIL=…]
    /// cargo test -- --ignored confluence_live --nocapture`. The token comes
    /// from the keychain (entered in the app), or for the local test
    /// Confluence (`scripts/confluence-dc.sh`) from `TT_CONFLUENCE_TOKEN`. Lists the spaces and adds a
    /// short page to `TT_CONFLUENCE_SPACE`, or the first.
    #[tokio::test]
    #[ignore]
    async fn confluence_live() {
        // A throwaway token of the local test Confluence may come directly.
        let token = std::env::var("TT_CONFLUENCE_TOKEN").unwrap_or_else(|_| {
            let account = std::env::var("TT_CONFLUENCE_ACCOUNT").expect("TT_CONFLUENCE_ACCOUNT=confluence:<connection id>");
            crate::secrets::get(&account).expect("token in the keychain")
        });
        let url = std::env::var("TT_CONFLUENCE_URL").expect("TT_CONFLUENCE_URL");
        let email = std::env::var("TT_CONFLUENCE_EMAIL").unwrap_or_default();
        let flavor = if email.is_empty() { Flavor::DataCenter } else { Flavor::Cloud };
        let site = Site { url, flavor, email };
        let state = RemoteState::default();
        println!("{:?}", check(&site, &token, &state).await.unwrap());
        let list = spaces(&site, &token, &state).await.unwrap();
        println!("{list:#?}");
        let key = std::env::var("TT_CONFLUENCE_SPACE").unwrap_or_else(|_| list[0].key.clone());
        let space = list.iter().find(|s| s.key == key).expect("space");
        println!("{:#?}", pages(&site, &token, &space.key, "", &state).await.unwrap());
        let title = format!("Wortlaut-Test {}", std::process::id());
        let labels = vec!["interview".to_string(), "wortlaut-test".to_string()];
        let page = NewPage {
            space_key: &space.key,
            space_id: &space.id,
            parent: None,
            title: &title,
            storage: "<p><strong>Søren</strong> [00:00:00]</p><p>Hallo &amp; <span style=\"background-color: rgb(255,240,179);\">unsicher</span></p>",
            labels: &labels,
        };
        println!("{:?}", send(NO_APP, &site, &token, page, &state).await.unwrap());
    }
}
