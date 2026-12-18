fn main() {
    for key in [
        "WORKBENCH_UPDATE_DIR",
        "WORKBENCH_SOURCE_DIR",
        "WORKBENCH_SOURCE_HASH",
        "WORKBENCH_SOURCE_NODE",
    ] {
        println!("cargo:rerun-if-env-changed={key}");
    }
    tauri_build::build();
}
