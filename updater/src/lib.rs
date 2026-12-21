use std::{fs::File, io::Write, path::Path};

use ed25519_dalek::{Signature, VerifyingKey};
use reqwest::Client;
use serde::Deserialize;
use sha2::{Digest, Sha256};

pub const RELEASES: &str = "https://github.com/crystaldiscordCEO/crystalfy/releases";
pub const SETUP: &str = "Crystalfy-Setup.exe";

const PUBLIC_KEY: &[u8; 32] = include_bytes!("../update.pub");
const MAX_SIZE: u64 = 200 * 1024 * 1024;

#[derive(Deserialize, Clone, Debug)]
pub struct Release {
    pub version: String,
    #[serde(default)]
    pub notes: String,
    pub size: u64,
    pub sha256: String,
    pub signature: String,
}

impl Release {
    fn message(&self) -> String {
        format!("crystalfy-update\n{}\n{}\n{}", self.version, self.size, self.sha256)
    }

    fn is_signed(&self) -> bool {
        let Some(bytes) = unhex::<64>(&self.signature) else { return false };
        VerifyingKey::from_bytes(PUBLIC_KEY)
            .and_then(|key| key.verify_strict(self.message().as_bytes(), &Signature::from_bytes(&bytes)))
            .is_ok()
    }
}

fn unhex<const N: usize>(text: &str) -> Option<[u8; N]> {
    if text.len() != N * 2 || !text.is_ascii() {
        return None;
    }
    let mut out = [0; N];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&text[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(out)
}

fn parts(version: &str) -> Option<[u32; 3]> {
    let mut nums = version.split('.').map(|p| p.parse::<u32>());
    let out = [nums.next()?.ok()?, nums.next()?.ok()?, nums.next()?.ok()?];
    nums.next().is_none().then_some(out)
}

fn is_newer(candidate: &str, current: &str) -> bool {
    match (parts(candidate), parts(current)) {
        (Some(a), Some(b)) => a > b,
        _ => false,
    }
}

pub async fn check(client: &Client, releases: &str, current: &str) -> Result<Option<Release>, String> {
    let res = client
        .get(format!("{releases}/latest/download/latest.json"))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if res.status() == 404 {
        return Ok(None);
    }
    let text = res
        .error_for_status()
        .map_err(|e| e.to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    let release: Release = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if !is_newer(&release.version, current) {
        return Ok(None);
    }
    if !release.is_signed() || release.size > MAX_SIZE {
        return Err("подпись обновления не подошла".into());
    }
    Ok(Some(release))
}

pub async fn download(
    client: &Client,
    releases: &str,
    release: &Release,
    to: &Path,
    mut progress: impl FnMut(f64),
) -> Result<(), String> {
    let url = format!("{releases}/download/v{}/{SETUP}", release.version);
    let mut res = client
        .get(url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| e.to_string())?;
    let mut file = File::create(to).map_err(|e| e.to_string())?;
    let mut hash = Sha256::new();
    let mut got = 0u64;
    while let Some(chunk) = res.chunk().await.map_err(|e| e.to_string())? {
        got += chunk.len() as u64;
        if got > release.size {
            return Err("файл обновления больше, чем должен быть".into());
        }
        hash.update(&chunk);
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        progress(got as f64 / release.size as f64);
    }
    file.sync_all().map_err(|e| e.to_string())?;
    if unhex::<32>(&release.sha256) != Some(hash.finalize().into()) {
        return Err("файл обновления поврежден".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions() {
        assert!(is_newer("0.10.0", "0.9.9"));
        assert!(is_newer("1.0.0", "0.99.0"));
        assert!(!is_newer("0.6.0", "0.6.0"));
        assert!(!is_newer("0.5.9", "0.6.0"));
        assert!(!is_newer("0.7", "0.6.0"));
        assert!(!is_newer("0.7.0-beta", "0.6.0"));
    }

    #[test]
    fn rejects_unsigned_release() {
        let release = Release {
            version: "9.9.9".into(),
            notes: String::new(),
            size: 1,
            sha256: "00".repeat(32),
            signature: "00".repeat(64),
        };
        assert!(!release.is_signed());
    }
}
