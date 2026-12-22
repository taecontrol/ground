mod approve_recovery;
mod approve_setup;

use laravel::schedule::{self, Schedule};

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule.call(crate::actions::deliver_webhooks::recover).hourly();
    schedule
        .call(crate::actions::search::semantic::index_pending)
        .every_minute();
}
