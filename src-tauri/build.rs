fn main() {
    println!("cargo:rerun-if-env-changed=WORKBENCH_UPDATE_DIR");
    tauri_build::build();
}
