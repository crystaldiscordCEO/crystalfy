use std::{env, path::PathBuf};

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), String> {
    let args: Vec<String> = env::args().collect();
    let [_, releases, current, to] = args.as_slice() else {
        return Err("update <releases url> <current version> <target file>".into());
    };
    let client = reqwest::Client::new();
    let Some(release) = crystalfy_updater::check(&client, releases, current).await? else {
        println!("no update");
        return Ok(());
    };
    println!("found {} {}", release.version, release.notes);
    let mut last = 0;
    crystalfy_updater::download(&client, releases, &release, &PathBuf::from(to), |p| {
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
