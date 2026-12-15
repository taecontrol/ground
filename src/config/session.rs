use std::time::Duration;

use laravel::config::session::{Driver, Session};
use laravel::config::{self, Env, Section};
use laravel::time::ExactDuration;

pub const IDLE_LIMIT_MINUTES: u64 = 30 * 24 * 60;
pub const ABSOLUTE_LIMIT_MINUTES: u64 = 90 * 24 * 60;

#[config::section]
fn session(env: &Env) -> Session {
    Session {
        driver: Driver::Database,
        lifetime: at_most(env.get("SESSION_LIFETIME"), IDLE_LIMIT_MINUTES),
        expire_on_close: false,
        ..Session::from_env(env)
    }
}

#[derive(Debug, Clone, Section)]
pub struct SessionLimits {
    #[env("SESSION_MAX_LIFETIME")]
    max_lifetime_minutes: Option<u64>,
}

impl SessionLimits {
    pub fn absolute(&self) -> Duration {
        *at_most(self.max_lifetime_minutes, ABSOLUTE_LIMIT_MINUTES)
    }
}

fn at_most(minutes: Option<u64>, limit: u64) -> ExactDuration {
    Duration::from_secs(minutes.unwrap_or(limit).min(limit) * 60).into()
}
