use laravel::queue::{Queueable, job};
use laravel::storage;
use laravel::str::Uuid;

use crate::models::Attachment;

#[derive(Queueable)]
pub struct ForgetAttachments {
    pub ids: Vec<Uuid>,
}

#[job(tries = 5, backoff = [10.seconds(), 1.minutes(), 10.minutes()], timeout = 10.minutes())]
impl ForgetAttachments {
    async fn handle(self) -> laravel::Result<()> {
        let disk = storage::disk(Attachment::DISK)?;
        for id in self.ids {
            disk.delete(&Attachment::path(id)).await?;
        }

        Ok(())
    }
}
