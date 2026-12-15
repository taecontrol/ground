use laravel::http::{Next, middleware};
use laravel::prelude::*;

use crate::models::Community;

#[middleware]
pub async fn close_finished_setup(request: Request, next: Next) -> laravel::Result<Response> {
    if Community::exists().await? {
        laravel::abort!(404);
    }

    Ok(next.run(request).await)
}
