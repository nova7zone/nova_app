// Windows 릴리스에서 콘솔 창이 뜨지 않게 합니다.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    nova_pdf_desktop_lib::run()
}
