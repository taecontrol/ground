use laravel::console::{Console, command};

use crate::actions::setup::{self, Approval};

#[command(
    "setup:approve",
    about = "Let the browser that shows this reference create the first admin account."
)]
pub async fn approve_setup(reference: String, console: &mut Console) -> laravel::Result<u8> {
    match setup::approve(&reference).await? {
        Approval::Approved => {
            console.success("Approved. The browser that shows this reference can now finish the setup.");
            Ok(0)
        }
        Approval::AlreadyApproved => {
            console.success("Already approved. Continue setup in the browser that shows this reference.");
            Ok(0)
        }
        Approval::NotFound => {
            console.error("No waiting request has this reference. It may have expired or been replaced.");
            Ok(1)
        }
        Approval::AlreadySetUp => {
            console.error("This community is already set up.");
            Ok(1)
        }
    }
}
