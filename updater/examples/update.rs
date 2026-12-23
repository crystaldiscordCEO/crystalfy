use std::{env, path::PathBuf};

use crystalfy_updater::{check, download, Kind};

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), String> {
    let args: Vec<String> = env::args().collect();
    let [_, feed, current, to, rest @ ..] = args.as_slice() else {
        return Err("update <feed url> <current version> <target file> [setup | deb | rpm | binary]".into());
    };
    let kind = match rest.first().map(String::as_str) {
        None | Some("setup") => Kind::Setup,
        Some("deb") => Kind::Deb,
        Some("rpm") => Kind::Rpm,
        Some("binary") => Kind::Binary,
        Some(other) => return Err(format!("unknown kind {other}")),
    };
    let client = reqwest::Client::new();
    let Some(release) = check(&client, feed, kind, current).await? else {
        println!("no update");
        return Ok(());
    };
    println!("found {} {}", release.version, release.notes);
    let mut last = 0;
    download(&client, feed, &release, &PathBuf::from(to), |p| {
        let pct = (p * 100.0) as i32;
        if pct >= last + 25 {
            last = pct;
            println!("{pct}%");
        }
    })
    .await?;
    println!("ready");
    Ok(())
}
