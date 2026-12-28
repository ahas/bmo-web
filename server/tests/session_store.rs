//! The session store over a Valkey that goes away and comes back: a relay stands between the two, and the test
//! takes it down and stands it up again on the same port.

use std::time::Duration;

use bmo_web_server::session_store;
use sumida::infra::settings::session::SessionRedisSettings;
use tokio::net::{TcpListener, TcpStream};
use tokio::task::{JoinHandle, JoinSet};
use tower_sessions::SessionStore;
use tower_sessions::session::Id;

const VALKEY: &str = "127.0.0.1:6379";
const COMMAND_TIMEOUT: Duration = Duration::from_millis(300);

/// Every connection accepted on `listener` carried to Valkey; aborting the task closes the listener and each
/// connection with it.
fn relay(listener: TcpListener) -> JoinHandle<()> {
  tokio::spawn(async move {
    let mut carried = JoinSet::new();

    loop {
      let (mut near, _) = listener.accept().await.expect("the relay accepts");

      carried.spawn(async move {
        let mut far = TcpStream::connect(VALKEY).await.expect("Valkey answers");

        // Either side closing ends the carry, which is all there is to say of it.
        let _ = tokio::io::copy_bidirectional(&mut near, &mut far).await;
      });
    }
  })
}

fn at(port: u16) -> SessionRedisSettings {
  SessionRedisSettings {
    url: Some(format!("redis://127.0.0.1:{port}/15")),
    size: Some(1),
  }
}

#[tokio::test]
async fn the_session_store_answers_again_once_valkey_is_back() {
  let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
  let port = listener.local_addr().unwrap().port();
  let up = relay(listener);
  let store = session_store::open(&at(port), COMMAND_TIMEOUT).await.expect("the store opens");
  let absent = Id::default();

  assert!(store.load(&absent).await.unwrap().is_none());

  up.abort();
  assert!(up.await.unwrap_err().is_cancelled());
  assert!(store.load(&absent).await.is_err());

  let up = relay(TcpListener::bind(("127.0.0.1", port)).await.unwrap());
  let back = tokio::time::timeout(Duration::from_secs(10), async {
    while store.load(&absent).await.is_err() {
      tokio::time::sleep(Duration::from_millis(20)).await;
    }
  })
  .await;

  assert!(back.is_ok(), "the store never answered again");
  up.abort();
}

#[tokio::test]
async fn the_session_store_does_not_open_where_no_valkey_answers() {
  // The port is free again once the listener is dropped.
  let port = TcpListener::bind("127.0.0.1:0").await.unwrap().local_addr().unwrap().port();
  let opened =
    tokio::time::timeout(Duration::from_secs(10), session_store::open(&at(port), COMMAND_TIMEOUT)).await;

  assert!(opened.expect("the store fails at once").is_err());
}
