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

/// 저장 대화상자에서 고른 경로에 바이트를 씁니다. 같은 이름이면 덮어씁니다(사용자가 대화상자에서 확인한 경우).
#[tauri::command]
fn write_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    std::fs::write(&path, bytes).map_err(|e| format!("파일을 저장하지 못했습니다: {e}"))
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
    use super::to_absolute;
    use std::path::Path;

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
