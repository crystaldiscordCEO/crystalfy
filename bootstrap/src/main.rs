#![windows_subsystem = "windows"]

use std::{env, fs, io, path::Path, process::Command};

const SETUP: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/setup.bin"));
const LOADER: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/loader.bin"));

fn unpack(data: &[u8], to: &Path) -> io::Result<()> {
    let bytes = miniz_oxide::inflate::decompress_to_vec(data)
        .map_err(|_| io::Error::from(io::ErrorKind::InvalidData))?;
    fs::write(to, bytes)
}

fn run(dir: &Path) -> io::Result<i32> {
    fs::create_dir_all(dir)?;
    let setup = dir.join("Crystalfy Setup.exe");
    unpack(SETUP, &setup)?;
    unpack(LOADER, &dir.join("WebView2Loader.dll"))?;
    let status = Command::new(&setup).args(env::args_os().skip(1)).status()?;
    Ok(status.code().unwrap_or(1))
}

fn main() {
    let dir = env::temp_dir().join(format!("crystalfy-setup-{}", std::process::id()));
    let code = run(&dir).unwrap_or(1);
    let _ = fs::remove_dir_all(&dir);
    std::process::exit(code);
}
