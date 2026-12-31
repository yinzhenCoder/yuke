use std::time::Duration;
use tauri::Url;

const LATEST: &str = "https://whenreset.app/api/v1/latest.json";
const ARCHIVE: &str = "https://codex-resets.com/resets.json";
const WIRE: &str = "https://quotawire.com/feed.xml";

fn original(s: &str) -> bool {
    let Some((user, id)) = s
        .strip_prefix("https://x.com/")
        .and_then(|v| v.split_once("/status/"))
    else {
        return false;
    };
    matches!(user, "thsottiaux" | "openaidevs" | "claudedevs")
        && (17..=20).contains(&id.len())
        && id.bytes().all(|v| v.is_ascii_digit())
}

fn allowed(s: &str) -> bool {
    if matches!(s, LATEST | WIRE | ARCHIVE) {
        return true;
    }
    let Ok(url) = Url::parse(s) else { return false };
    let mut query = url.query_pairs();
    let Some((key, post)) = query.next() else {
        return false;
    };
    s.starts_with("https://publish.x.com/oembed?url=")
        && url.fragment().is_none()
        && key == "url"
        && original(&post)
        && query
            .next()
            .is_some_and(|(k, v)| k == "omit_script" && v == "true")
        && query.next().is_none()
}

pub async fn get(client: &reqwest::Client, url: &str) -> Result<String, &'static str> {
    if !allowed(url) {
        return Err("未知公告来源");
    }
    let accept = if url == WIRE {
        "application/rss+xml, application/xml"
    } else {
        "application/json"
    };
    let err = "公告暂不可用";
    let mut res = client
        .get(url)
        .header("Accept", accept)
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|_| err)?;
    if !res.status().is_success() {
        return Err(err);
    }
    let mut body = Vec::new();
    while let Some(data) = res.chunk().await.map_err(|_| err)? {
        if body.len() + data.len() > 1_500_000 {
            return Err("公告内容过大");
        }
        body.extend_from_slice(&data);
    }
    String::from_utf8(body).map_err(|_| err)
}

pub fn open_link(url: &str) -> Result<(), &'static str> {
    if !original(url)
        && !matches!(
            url,
            "codex://threads/new"
                | "https://whenreset.app/api/"
                | "https://quotawire.com/"
                | "https://codex-resets.com/"
                | "https://claude-resets.com/"
                | "https://chatgpt.com/codex/settings/usage"
        )
    {
        return Err("链接不可用");
    }
    open::that(url).map_err(|_| "无法打开链接")
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn allow_only_known_public_feeds_and_official_posts() {
        let post="https://publish.x.com/oembed?url=https%3A%2F%2Fx.com%2Fthsottiaux%2Fstatus%2F2134413765903069224&omit_script=true";
        assert!(allowed(post) && allowed(LATEST) && allowed(WIRE) && allowed(ARCHIVE));
        assert!(!allowed(&post.replace("thsottiaux", "other")));
        assert!(!allowed(
            &post.replace("publish.x.com", "publish.x.com.example.com")
        ));
        assert!(!allowed(&format!("{post}&other=1")));
        assert!(!allowed("file:///state.json"));
    }
}
