use tauri::ipc::Response;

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

/// 탐색기에서 PDF를 더블클릭하거나 "연결 프로그램"으로 열면 파일 경로가 실행 인자로 넘어옵니다.
/// 그 경로를 돌려주고, 없으면 null입니다.
#[tauri::command]
fn launch_file() -> Option<String> {
    std::env::args()
        .skip(1)
        .find(|a| a.to_lowercase().ends_with(".pdf"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![read_file, write_file, launch_file])
        .run(tauri::generate_context!())
        .expect("Nova PDF 실행 중 오류가 발생했습니다");
}
