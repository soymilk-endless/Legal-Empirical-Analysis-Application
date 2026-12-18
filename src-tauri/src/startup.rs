//! A relaunch can leave WKWebView on an empty document before the app mounts.
//! Only the first launch may be retried. Never reload an editing session.
use std::{
    sync::atomic::{AtomicBool, AtomicU8, Ordering},
    time::Duration,
};
use tauri::{Manager, State, Webview};

const OPENING: u8 = 0;
const RETRIED: u8 = 1;
const READY: u8 = 2;

#[derive(Default)]
pub struct Startup {
    phase: AtomicU8,
    entered: AtomicBool,
}

impl Startup {
    fn claim_retry(&self) -> bool {
        self.phase
            .compare_exchange(OPENING, RETRIED, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
    }

    pub fn ready(&self) -> bool {
        self.phase.load(Ordering::Acquire) == READY
    }

    fn needs_navigation(&self, url: Option<&str>) -> bool {
        // WKWebView.URL is nil if startup failed before navigation began.
        // Evaluating JS on that uncommitted page is not reliable.
        url == Some("about:blank") || (url.is_none() && !self.entered.load(Ordering::Acquire))
    }
}

pub fn page_entered(view: &Webview, url: &tauri::Url) {
    if view.label() == "main" && url.scheme() == "tauri" && url.host_str() == Some("localhost") {
        view.state::<Startup>().entered.store(true, Ordering::Release);
    }
}

#[tauri::command]
pub fn workspace_ready(state: State<'_, Startup>) {
    state.phase.store(READY, Ordering::Release);
}

fn reopen(view: &Webview, terminated: bool) {
    let state = view.state::<Startup>();
    if tauri::is_dev() || view.label() != "main" || !state.claim_retry() {
        return;
    }
    // After WebKit termination JavaScript may be unavailable. The target is
    // always the embedded entry page, never an address read from the document.
    if terminated || state.needs_navigation(view.url().ok().as_ref().map(tauri::Url::as_str)) {
        if !state.ready() {
            let _ = view.navigate("tauri://localhost/".parse().expect("embedded app URL"));
        }
    } else if !state.ready() {
        // Double-check the live DOM in case React mounted while its IPC
        // acknowledgement was delayed. Navigation happens in the same JS turn.
        let _ = view.eval(
            r#"
          if (location.href === 'about:blank') {
            location.replace('tauri://localhost/');
          } else if (location.protocol === 'tauri:' && location.hostname === 'localhost' &&
                     !document.getElementById('root')?.hasChildNodes()) {
            location.reload();
          }
        "#,
        );
    }
}

pub fn process_terminated(view: &Webview) {
    reopen(view, true);
}

pub fn watch(handle: tauri::AppHandle, timeout: Duration) {
    if tauri::is_dev() {
        return;
    }
    std::thread::spawn(move || {
        std::thread::sleep(timeout);
        if handle.state::<Startup>().ready() {
            return;
        }
        let app = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            if let Some(window) = app.get_webview_window("main") {
                reopen(window.as_ref(), false);
            }
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn early_termination_and_startup_timer_share_one_retry() {
        let state = Startup::default();
        assert!(state.claim_retry());
        assert!(!state.claim_retry());
        state.phase.store(READY, Ordering::Release);
        assert!(state.ready());
        assert!(!state.claim_retry());
    }

    #[test]
    fn ready_workspace_cannot_restart_on_a_late_timeout() {
        let state = Startup::default();
        state.phase.store(READY, Ordering::Release);
        assert!(!state.claim_retry());
        assert!(state.ready());
    }

    #[test]
    fn missing_webkit_url_requires_initial_navigation_only_before_entry() {
        let state = Startup::default();
        assert!(state.needs_navigation(None));
        assert!(state.needs_navigation(Some("about:blank")));
        assert!(!state.needs_navigation(Some("tauri://localhost/")));
        state.entered.store(true, Ordering::Release);
        assert!(!state.needs_navigation(None));
    }
}
