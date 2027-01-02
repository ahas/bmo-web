//! A call this service makes on another unit: under its own key, and once more under the token the settings name
//! where that unit refuses the key, 401 or a 403 carrying no `Key-Taken` (docs/accounts.md, 「Where it answers」).

use std::collections::BTreeSet;
use std::path::Path;
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

use reqwest::{RequestBuilder, Response};

use crate::callers::FOLDER;

/// How long a call on another unit may take before it fails, where the call sets no limit of its own.
pub(crate) const CALL_TIMEOUT: Duration = Duration::from_secs(20);

/// The header an answer says the call's key was taken in.
pub(crate) const KEY_TAKEN: &str = "key-taken";

/// The key this service calls under, `env/identity/web.token` of the data root; none where the file does not stand,
/// cannot be read or is empty.
pub fn own_key(data_root: &Path) -> Option<String> {
  key_of(data_root, "web")
}

/// The key `env/identity/<namespace>.token` of the data root holds, under the same rule as the service's own.
pub(crate) fn key_of(data_root: &Path, namespace: &str) -> Option<String> {
  let key = std::fs::read_to_string(data_root.join(FOLDER).join(format!("{namespace}.token"))).ok()?;
  let key = key.trim();

  (!key.is_empty()).then(|| key.to_owned())
}

/// The line saying that `peer` refused the key with `status` and the call was made again under the old token, once a
/// process for each unit, method, path shape and status; none where it was given before. The shape writes `*` for
/// every segment that is no short lowercase word, and holds no query, so no id or key reaches a log.
pub fn retry_line(peer: &str, method: &str, path: &str, status: u16) -> Option<String> {
  static TOLD: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());
  let word = |segment: &str| {
    segment.len() <= 24
      && segment.starts_with(|first: char| first.is_ascii_lowercase())
      && segment.chars().all(|each| each.is_ascii_lowercase() || each == '-')
  };
  let shape: Vec<&str> = path
    .split(['?', '#'])
    .next()
    .unwrap_or_default()
    .split('/')
    .filter(|segment| !segment.is_empty())
    .map(|segment| if word(segment) { segment } else { "*" })
    .collect();
  let line = format!(
    "{peer} refused the key with {status} for {method} /{}, retried under the old token",
    shape.join("/")
  );

  TOLD.lock().unwrap_or_else(PoisonError::into_inner).insert(line.clone()).then_some(line)
}

/// `request` to the unit `peer`, which carries no bearer yet, sent under `key`, and under `token` where no key is
/// held or the unit refuses the key; the answer of the last call stands.
pub(crate) async fn send(
  peer: &str,
  request: RequestBuilder,
  key: Option<&str>,
  token: &str,
) -> Result<Response, reqwest::Error> {
  let Some(key) = key else {
    return request.bearer_auth(token).send().await;
  };
  let again = request.try_clone();
  let answer = request.bearer_auth(key).send().await?;
  let status = answer.status().as_u16();
  let refused = status == 401 || (status == 403 && !answer.headers().contains_key(KEY_TAKEN));

  match again {
    Some(again) if refused => {
      let asked = again.try_clone().and_then(|copy| copy.build().ok());
      let line =
        asked.and_then(|asked| retry_line(peer, asked.method().as_str(), asked.url().path(), status));

      if let Some(line) = line {
        eprintln!("bmo-web-server: {line}");
      }

      again.bearer_auth(token).send().await
    }
    _ => Ok(answer),
  }
}
