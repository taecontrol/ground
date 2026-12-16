use laravel::console::{Console, command};

use crate::actions::recovery::{self, Approval};

#[command(
    "recovery:approve",
    about = "Let the browser that shows this reference replace the passkeys of this account."
)]
pub async fn approve_recovery(email: String, reference: String, console: &mut Console) -> laravel::Result<u8> {
    match recovery::approve(&email, &reference).await? {
        Approval::Approved => {
            console.success("Approved. The browser that shows this reference can now create a new passkey.");
            Ok(0)
        }
        Approval::PersonNotFound => {
            console.error("No active person has this email address.");
            Ok(1)
        }
        Approval::RequestNotFound => {
            console.error("No waiting recovery request has this reference. It may have expired after 60 minutes.");
            Ok(1)
        }
        Approval::NotSetUp => {
            console.error("This community is not set up yet.");
            Ok(1)
        }
    }
}
