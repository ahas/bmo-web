//! The Valkey store of sumida's sessions. It stands here in place of sumida's own, which sets no reconnect
//! policy and so never answers again once Valkey has restarted (docs/accounts.md, 「sumida's own routes」).

use std::time::Duration;

use sumida::infra::settings::session::SessionRedisSettings;
use tower_sessions_redis_store::RedisStore;
use tower_sessions_redis_store::fred::error::Error;
use tower_sessions_redis_store::fred::prelude::{ClientLike, Config, Pool, ReconnectPolicy};
use tower_sessions_redis_store::fred::types::config::PerformanceConfig;

/// How long one command waits for its answer, the time spent waiting for a connection included.
pub const COMMAND_TIMEOUT: Duration = Duration::from_secs(5);

/// The store on the Valkey the settings name. It fails where that Valkey does not answer at once; a connection
/// lost later is dialled again without end.
pub async fn open(
  settings: &SessionRedisSettings,
  command_timeout: Duration,
) -> Result<RedisStore<Pool>, Error> {
  let config = Config::from_url(settings.url.as_deref().unwrap_or("redis://localhost:6379/0"))?;
  let performance = PerformanceConfig {
    default_command_timeout: command_timeout,
    ..PerformanceConfig::default()
  };
  // No limit of attempts, 0.1 to 2 seconds apart.
  let reconnect = ReconnectPolicy::new_exponential(0, 100, 2000, 2);
  let pool = Pool::new(config, Some(performance), None, Some(reconnect), settings.size.unwrap_or(10))?;

  // The connection task runs for as long as the pool does; its handle is nothing to wait on.
  drop(pool.connect());
  pool.wait_for_connect().await?;

  Ok(RedisStore::new(pool))
}
