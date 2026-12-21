use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-env-changed=CRYSTALFY_PAYLOAD");
    let out = PathBuf::from(env::var("OUT_DIR").unwrap()).join("payload.bin");
    let raw = match env::var("CRYSTALFY_PAYLOAD") {
        Ok(path) => {
            println!("cargo:rerun-if-changed={path}");
            fs::read(&path).unwrap_or_else(|e| panic!("cannot read payload {path}: {e}"))
        }
        Err(_) => Vec::new(),
    };
    fs::write(&out, miniz_oxide::deflate::compress_to_vec(&raw, 10)).unwrap();
    println!("cargo:rustc-env=CRYSTALFY_PAYLOAD_SIZE={}", raw.len());
    tauri_build::build()
}
