use laravel::inertia::{self, Page, props};

pub async fn show() -> Page {
    let nobody: Option<()> = None;

    inertia::render("Offline", props! { person => nobody, spaces => nobody })
}
