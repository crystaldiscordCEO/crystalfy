//! Authenticated social RPCs. The account plugin owns the Supabase session;
//! native calls reuse its current access token and the shared HTTP client.
use serde::Deserialize;
use serde_json::Value;
use tauri::State;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    url: String,
    key: String,
    access_token: String,
}

fn rpc_url(origin: &str, rpc: &str) -> Result<reqwest::Url, String> {
    let mut url = reqwest::Url::parse(origin).map_err(|_| "friend_bad_server".to_string())?;
    let hosted = url.host_str().and_then(|host| host.strip_suffix(".supabase.co"));
    if url.scheme() != "https"
        || url.port().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
        || !hosted.is_some_and(|name| !name.is_empty() && name.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-'))
    {
        return Err("friend_bad_server".into());
    }
    url.set_path(&format!("/rest/v1/rpc/{rpc}"));
    Ok(url)
}

async fn call(client: &reqwest::Client, session: Session, rpc: &str, args: Value) -> Result<Value, String> {
    let url = rpc_url(&session.url, rpc)?;
    if session.access_token.is_empty() || session.key.is_empty() {
        return Err("signin".into());
    }
    let expected = url.clone();
    let response = client.post(url)
        .header("apikey", session.key)
        .bearer_auth(session.access_token)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .body(args.to_string())
        .send().await.map_err(|_| "friend_network".to_string())?;
    if response.url() != &expected {
        return Err("friend_bad_server".into());
    }
    let status = response.status();
    let text = response.text().await.map_err(|_| "friend_network".to_string())?;
    let value: Value = serde_json::from_str(&text).map_err(|_| "friend_network".to_string())?;
    if !status.is_success() {
        if matches!(value.get("code").and_then(Value::as_str), Some("PGRST202" | "42883")) {
            return Err("friend_migration".into());
        }
        // Return only known application messages rather than arbitrary server data.
        let message = value.get("message").and_then(Value::as_str).unwrap_or_default();
        return Err(match message {
            "signin" | "friend_not_found" | "friend_self" | "friend_already" | "friend_pending"
            | "friend_bad_response" | "friend_request_missing" | "friend_required" | "message_invalid"
            | "message_limit" => message.to_string(),
            _ if status.as_u16() == 401 => "signin".into(),
            _ => "friend_network".into(),
        });
    }
    Ok(value)
}

// The command name fixes the RPC; callers cannot use this as a generic HTTP proxy.
#[tauri::command]
pub async fn friend_request(client: State<'_, reqwest::Client>, session: Session, args: Value) -> Result<Value, String> {
    call(&client, session, "friend_request", args).await
}
#[tauri::command]
pub async fn friend_respond(client: State<'_, reqwest::Client>, session: Session, args: Value) -> Result<Value, String> {
    call(&client, session, "friend_respond", args).await
}
#[tauri::command]
pub async fn friend_remove(client: State<'_, reqwest::Client>, session: Session, args: Value) -> Result<Value, String> {
    call(&client, session, "friend_remove", args).await
}
#[tauri::command]
pub async fn friends_list(client: State<'_, reqwest::Client>, session: Session, args: Value) -> Result<Value, String> {
    call(&client, session, "friends_list", args).await
}
#[tauri::command]
pub async fn message_send(client: State<'_, reqwest::Client>, session: Session, args: Value) -> Result<Value, String> {
    call(&client, session, "message_send", args).await
}
#[tauri::command]
pub async fn message_history(client: State<'_, reqwest::Client>, session: Session, args: Value) -> Result<Value, String> {
    call(&client, session, "message_history", args).await
}
#[tauri::command]
pub async fn message_read(client: State<'_, reqwest::Client>, session: Session, args: Value) -> Result<Value, String> {
    call(&client, session, "message_read", args).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_hosted_https_supabase_origin_is_allowed() {
        assert_eq!(rpc_url("https://example.supabase.co", "friends_list").unwrap().as_str(), "https://example.supabase.co/rest/v1/rpc/friends_list");
        for origin in ["http://example.supabase.co", "https://example.supabase.co.evil.test", "https://supabase.co", "https://example.supabase.co/path", "https://evil@example.supabase.co", "https://example.supabase.co:444", "https://example.supabase.co?x=y"] {
            assert!(rpc_url(origin, "friends_list").is_err(), "{origin}");
        }
    }
}
