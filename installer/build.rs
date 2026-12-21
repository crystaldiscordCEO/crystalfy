use std::{env, fs, path::PathBuf};

fn pack(var: &str, file: &str) -> usize {
    println!("cargo:rerun-if-env-changed={var}");
    let raw = match env::var(var) {
        Ok(path) => {
            println!("cargo:rerun-if-changed={path}");
            fs::read(&path).unwrap_or_else(|e| panic!("cannot read {path}: {e}"))
        }
        Err(_) => Vec::new(),
    };
    let out = PathBuf::from(env::var("OUT_DIR").unwrap()).join(file);
    fs::write(out, miniz_oxide::deflate::compress_to_vec(&raw, 9)).unwrap();
    raw.len()
}

fn main() {
    let size = pack("CRYSTALFY_PAYLOAD", "payload.bin") + pack("CRYSTALFY_LOADER", "loader.bin");
    println!("cargo:rustc-env=CRYSTALFY_PAYLOAD_SIZE={size}");
    tauri_build::build()
}
