mod approve_recovery;
mod approve_setup;

use laravel::schedule::{self, Schedule};

#[schedule::tasks]
fn schedule(schedule: &mut Schedule) {
    schedule.call(crate::actions::deliver_webhooks::deliver).every_second();
}
