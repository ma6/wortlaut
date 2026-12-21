fn main() {
    // Lets tests find the sidecars, which are named after the target triple.
    println!(
        "cargo:rustc-env=TARGET_TRIPLE={}",
        std::env::var("TARGET").expect("cargo sets TARGET")
    );
    link_clang_runtime();
    tauri_build::build()
}

/// ggml's Metal code checks the macOS version with `@available`, which needs
/// `___isPlatformVersionAtLeast` from clang's runtime. rustc links without
/// default libraries, so the release build (macOS 13 and later) failed (#109).
fn link_clang_runtime() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("macos") {
        return;
    }
    let out = std::process::Command::new("xcrun")
        .args(["clang", "--print-runtime-dir"])
        .output()
        .expect("xcrun clang finds the runtime directory");
    let dir = String::from_utf8(out.stdout).expect("path is UTF-8");
    let dir = dir.trim();
    if !std::path::Path::new(dir).join("libclang_rt.osx.a").exists() {
        panic!("libclang_rt.osx.a not found in {dir}");
    }
    println!("cargo:rustc-link-search=native={dir}");
    println!("cargo:rustc-link-lib=static=clang_rt.osx");
}
