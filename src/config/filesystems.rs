use laravel::config::filesystems::{Filesystems, LocalDisk};
use laravel::config::{self, Env};

use crate::models::Attachment;

#[config::section]
fn filesystems(env: &Env) -> Filesystems {
    let mut filesystems = Filesystems::from_env(env);

    let keeps_its_disk = !env.get("LARAVEL_CLOUD").unwrap_or(false);
    if keeps_its_disk {
        filesystems.add_disk(Attachment::DISK, LocalDisk::new("storage/app/attachments"));
    }

    filesystems
}
