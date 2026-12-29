use tauri::ipc::Response;
#[cfg(desktop)]
use tauri::{Emitter, Manager};

/// 선택한 파일의 바이트를 돌려줍니다. 큰 PDF도 JSON 배열이 아니라 바이너리로 옮깁니다.
#[tauri::command]
fn read_file(path: String) -> Result<Response, String> {
    std::fs::read(&path)
        .map(Response::new)
        .map_err(|e| format!("파일을 읽지 못했습니다: {e}"))
}

/// 같은 폴더에 만들 임시 파일 경로. 이름을 바꿔 덮어쓰려면 같은 폴더(같은 드라이브)여야 합니다.
fn tmp_path(path: &std::path::Path) -> std::path::PathBuf {
    let mut s = path.as_os_str().to_owned();
    s.push(".nova-tmp");
    std::path::PathBuf::from(s)
}

/// 임시 파일에 먼저 쓰고 이름을 바꿔 덮어씁니다. 쓰는 도중 실패해도 기존 파일은 그대로 남습니다.
/// write_tmp는 임시 파일에 내용을 쓰는 동작이며, 테스트에서 실패를 흉내 내려고 바꿔 끼울 수 있습니다.
fn write_atomic(
    path: &std::path::Path,
    bytes: &[u8],
    write_tmp: impl Fn(&std::path::Path, &[u8]) -> std::io::Result<()>,
) -> Result<(), String> {
    let tmp = tmp_path(path);
    if let Err(e) = write_tmp(&tmp, bytes) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("파일을 저장하지 못했습니다: {e}"));
    }
    // Windows에서 rename은 이미 있는 파일을 바꿔 줍니다(MOVEFILE_REPLACE_EXISTING).
    if let Err(e) = std::fs::rename(&tmp, path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("파일을 저장하지 못했습니다: {e}"));
    }
    Ok(())
}

/// 저장 대화상자에서 고른 경로에 바이트를 씁니다. 원본과 같은 경로인지는 화면 쪽에서 먼저 막습니다.
#[tauri::command]
fn write_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    write_atomic(std::path::Path::new(&path), &bytes, |p, b| std::fs::write(p, b))
}

/// 실행 인자로 받은 경로가 상대 경로이면 base(작업 폴더)를 기준으로 절대 경로로 바꿉니다.
/// 터미널에서 `nova-pdf-desktop.exe report.pdf`처럼 실행해도 파일을 찾을 수 있게 합니다.
fn to_absolute(arg: &str, base: &std::path::Path) -> String {
    let p = std::path::Path::new(arg);
    if p.is_absolute() {
        arg.to_string()
    } else {
        base.join(p).to_string_lossy().into_owned()
    }
}

/// 탐색기에서 PDF를 더블클릭하거나 "연결 프로그램"으로 열면 파일 경로가 실행 인자로 넘어옵니다.
/// 그 경로를 돌려주고, 없으면 null입니다.
#[tauri::command]
fn launch_file() -> Option<String> {
    let base = std::env::current_dir().unwrap_or_default();
    std::env::args()
        .skip(1)
        .find(|a| a.to_lowercase().ends_with(".pdf"))
        .map(|a| to_absolute(&a, &base))
}

#[cfg(test)]
mod tests {
    use super::{to_absolute, tmp_path, write_atomic};
    use std::path::{Path, PathBuf};

    /// 테스트마다 따로 쓰는 임시 폴더. 프로세스 번호와 이름으로 겹치지 않게 합니다.
    fn test_dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("nova-pdf-test-{}-{}", std::process::id(), name));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn atomic_write_creates_and_overwrites() {
        let dir = test_dir("overwrite");
        let file = dir.join("a.pdf");
        write_atomic(&file, b"first", |p, b| std::fs::write(p, b)).unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), b"first");
        write_atomic(&file, b"second", |p, b| std::fs::write(p, b)).unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), b"second");
        // 임시 파일이 남지 않아야 합니다.
        assert!(!tmp_path(&file).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn failed_write_keeps_existing_file_and_cleans_tmp() {
        let dir = test_dir("failure");
        let file = dir.join("keep.pdf");
        std::fs::write(&file, b"original").unwrap();

        // 임시 파일에 절반만 쓰고 실패하는 상황을 흉내 냅니다.
        let result = write_atomic(&file, b"new content", |p, _| {
            std::fs::write(p, b"new c")?;
            Err(std::io::Error::new(std::io::ErrorKind::Other, "디스크 가득 참(시험)"))
        });

        assert!(result.is_err());
        assert_eq!(std::fs::read(&file).unwrap(), b"original", "기존 파일이 그대로여야 합니다");
        assert!(!tmp_path(&file).exists(), "임시 파일이 정리되어야 합니다");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn failed_rename_keeps_existing_and_cleans_tmp() {
        let dir = test_dir("rename-fail");
        // 대상이 폴더이면 이름 바꾸기가 실패합니다.
        let target = dir.join("is-a-dir");
        std::fs::create_dir_all(&target).unwrap();

        let result = write_atomic(&target, b"data", |p, b| std::fs::write(p, b));

        assert!(result.is_err());
        assert!(target.is_dir(), "대상이 그대로여야 합니다");
        assert!(!tmp_path(&target).exists(), "임시 파일이 정리되어야 합니다");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn relative_path_is_joined_with_base() {
        let out = to_absolute("report.pdf", Path::new(r"C:\work\docs"));
        assert_eq!(out, r"C:\work\docs\report.pdf");
    }

    #[test]
    fn relative_path_with_subfolder_is_joined_with_base() {
        let out = to_absolute(r"sub\b.pdf", Path::new(r"C:\work"));
        assert_eq!(out, r"C:\work\sub\b.pdf");
    }

    #[test]
    fn absolute_path_is_kept() {
        let out = to_absolute(r"D:\files\a.pdf", Path::new(r"C:\work"));
        assert_eq!(out, r"D:\files\a.pdf");
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // 이미 실행 중인 상태에서 PDF를 열면 새 프로세스는 종료하고, 경로를 기존 창으로 보내 새 탭으로 엽니다.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
        if let Some(path) = args.iter().skip(1).find(|a| a.to_lowercase().ends_with(".pdf")) {
            // 두 번째 실행의 작업 폴더(cwd)를 기준으로 절대 경로로 바꿔 보냅니다.
            let abs = to_absolute(path, std::path::Path::new(&cwd));
            let _ = app.emit("open-file", abs);
        }
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }));

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![read_file, write_file, launch_file])
        .run(tauri::generate_context!())
        .expect("Nova PDF 실행 중 오류가 발생했습니다");
}
