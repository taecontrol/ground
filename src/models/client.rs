use laravel::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum Client {
    Web,
}

impl From<Client> for String {
    fn from(client: Client) -> Self {
        match client {
            Client::Web => "web".into(),
        }
    }
}
