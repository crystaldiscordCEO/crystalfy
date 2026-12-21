use std::{env, fs, path::PathBuf};

fn pack(var: &str, file: &str) {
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
}

fn main() {
    pack("CRYSTALFY_SETUP", "setup.bin");
    pack("CRYSTALFY_LOADER", "loader.bin");
    if env::var("CARGO_CFG_WINDOWS").is_ok() {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("../installer/icons/icon.ico");
        res.set("ProductName", "Crystalfy");
        res.set("FileDescription", "Crystalfy Setup");
        res.set_manifest(r#"<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo></assembly>"#);
        res.compile().expect("resources");
    }
}
