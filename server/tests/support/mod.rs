//! What the server's tests stand on: a database of the test's own on the test server, copied from a
//! template this binary migrates once, or a database a module's tests share, seeded once; the rules
//! standing on it; sumida's settings, set once before its first reading; and a receiver stand-in that knows
//! the leaders and members a test gave rooms, and bmo-secret the secret store stood in on loopback with
//! the spaces a test plants. A copy is dropped when its guard goes, and the test fails if it cannot
//! be; before a binary makes its first database, the templates, copies and shared databases a binary that is
//! gone left behind are dropped (`docs/checks.md`, 「The scratch databases」).

pub mod secret_store;

use std::collections::HashMap;
use std::sync::{Arc, Mutex, Once};

use bmo_app_testing::postgres::{Databases, address_of, drop_apart};
use bmo_web_server::receiver::{MemberRights, Receiver, Speaking};
use bmo_web_server::routes::stand;
use bmo_web_server::settings::Names;
use bmo_web_server::{Refusal, Service, store};
use sea_orm::{ConnectionTrait, DatabaseConnection, DbBackend, Statement, Value};

static DATABASES: Databases =
  Databases::new("bmo_web_tmpl_", "bmo_web_copy_").formerly(&["bmo_web_shared_"]);
static SUMIDA: Once = Once::new();

/// sumida's settings: its file, and sessions on a Valkey database of the tests' own. sumida reads them once, at
/// its first reading, so every test that stands up its routes asks this first.
pub fn ready() {
  SUMIDA.call_once(|| {
    // SAFETY: the standard library guards its own reads and writes of the environment with one lock, every read
    // in this process is made through it, and every test that stands up sumida's routes waits here first.
    unsafe {
      std::env::set_var("SUMIDA_SETTINGS", concat!(env!("CARGO_MANIFEST_DIR"), "/sumida.toml"));
      std::env::set_var("SUMIDA_SESSION__REDIS__URL", "redis://127.0.0.1:6379/15");
    }
  });
}

// The name of a new copy of this binary's template, which is migrated the first time a test asks.
async fn copy() -> String {
  DATABASES
    .copy(|template| async move {
      let db = connect(&template).await;

      bmo_web_server::migration::up(&db).await.expect("the template migrates");
      db.close().await.expect("the template's connection closes");
    })
    .await
}

/// A connection to a database of the test server, through the service's own pool.
pub async fn connect(database: &str) -> DatabaseConnection {
  store::connect(&address_of(database), store::pool(4))
    .await
    .expect("the database answers")
}

/// Rooms as the receiver would answer them: each room's leaders, the users who own a supervisor it names and, where
/// its answer names them, the units leading it, the supervisors it names, and its console members.
#[derive(Clone, Default)]
pub struct Rooms {
  pub leaders: Arc<Mutex<HashMap<i64, Vec<i32>>>>,
  pub members: Arc<Mutex<HashMap<i64, Vec<i32>>>>,
  /// A member's rights over a room's people, keyed by the room and the account; absent stands for none granted.
  pub grants: Arc<Mutex<HashMap<(i64, i32), MemberRights>>>,
  /// The chat services the receiver lists.
  pub chat_services: Arc<Mutex<Vec<bmo_web_server::receiver::ChatService>>>,
  /// The organisation units each room's leaders answer names, for a room whose answer names units.
  pub units: Arc<Mutex<HashMap<i64, Vec<i32>>>>,
  /// Whose words each room's rounds hold; a room not named carries none.
  pub speaking: Arc<Mutex<HashMap<i64, Speaking>>>,
}

#[async_trait::async_trait]
impl Receiver for Rooms {
  async fn chat_services(&self) -> Result<Vec<bmo_web_server::receiver::ChatService>, Refusal> {
    Ok(self.chat_services.lock().expect("the chat services are readable").clone())
  }

  async fn leaders_of(&self, room: i64) -> Result<Vec<i32>, Refusal> {
    Ok(
      self
        .leaders
        .lock()
        .expect("the leaders are readable")
        .get(&room)
        .cloned()
        .unwrap_or_default(),
    )
  }

  async fn leadership(&self, room: i64) -> Result<bmo_web_server::receiver::Leadership, Refusal> {
    Ok(bmo_web_server::receiver::Leadership {
      accounts: self.leaders_of(room).await?,
      units: self.units.lock().expect("the units are readable").get(&room).cloned(),
    })
  }

  async fn speaking(&self, room: i64, _supervisor: &str) -> Result<Speaking, Refusal> {
    let held = self.speaking.lock().expect("the speakers are readable").get(&room).cloned();

    Ok(held.unwrap_or(Speaking {
      accounts: vec![],
      unknown: false,
      carried: false,
    }))
  }

  async fn members_of(&self, room: i64) -> Result<Vec<i32>, Refusal> {
    Ok(
      self
        .members
        .lock()
        .expect("the members are readable")
        .get(&room)
        .cloned()
        .unwrap_or_default(),
    )
  }

  async fn member_rights(&self, room: i64, account: i32) -> MemberRights {
    self
      .grants
      .lock()
      .expect("the grants are readable")
      .get(&(room, account))
      .copied()
      .unwrap_or_default()
  }
}

/// A database of the test's own or a binary's shared one, with the rules standing on it.
pub struct Scratch {
  database: String,
  pub service: Service,
  pub rooms: Rooms,
  kept: bool,
}

/// A database a module's tests share, made and seeded by the first test to ask, one for each value of this type.
/// Each test stands the service on a pool of its own, since a pool lives no longer than the runtime of the test
/// that made it.
pub struct SharedDatabase(tokio::sync::OnceCell<(String, Rooms)>);

impl SharedDatabase {
  pub const fn new() -> SharedDatabase {
    SharedDatabase(tokio::sync::OnceCell::const_new())
  }

  pub async fn get<F, Seeded>(&self, seed: F) -> Scratch
  where
    F: FnOnce(Scratch) -> Seeded,
    Seeded: Future<Output = Scratch>,
  {
    let (database, rooms) = self
      .0
      .get_or_init(|| async {
        let seeded = seed(Scratch::made(true).await).await;

        (seeded.database.clone(), seeded.rooms.clone())
      })
      .await
      .clone();
    let service = stand(connect(&database).await, Arc::new(rooms.clone()), names(), chrono_tz::UTC)
      .await
      .expect("the rules stand");

    Scratch {
      database,
      service,
      rooms,
      kept: true,
    }
  }
}

impl Scratch {
  /// A copy of this binary's migrated, empty template.
  pub async fn new() -> Scratch {
    Self::made(false).await
  }

  async fn made(kept: bool) -> Scratch {
    let database = copy().await;
    let rooms = Rooms::default();
    let service = stand(connect(&database).await, Arc::new(rooms.clone()), names(), chrono_tz::UTC)
      .await
      .expect("the rules stand");

    Scratch {
      database,
      service,
      rooms,
      kept,
    }
  }

  /// The database's address, as a reader handed one opens it; only the sign-in test's binary hands one on.
  #[allow(dead_code)]
  pub fn address(&self) -> String {
    address_of(&self.database)
  }

  pub fn db(&self) -> &DatabaseConnection {
    &self.service.db
  }

  /// A statement run as written.
  pub async fn run(&self, sql: &str, values: Vec<Value>) {
    self
      .db()
      .execute(Statement::from_sql_and_values(DbBackend::Postgres, sql, values))
      .await
      .expect("the statement runs");
  }

  /// The console's one account, with a hash of the form the console makes.
  pub async fn console_account(&self, name: &str, hash: &str) {
    self
      .run(
        r#"INSERT INTO "web_users" ("name", "password_hash", "created_at") VALUES ($1, $2, 1)"#,
        vec![name.into(), hash.into()],
      )
      .await;
  }

  /// A count a statement answers.
  pub async fn count(&self, sql: &str, values: Vec<Value>) -> i64 {
    let row = self
      .db()
      .query_one(Statement::from_sql_and_values(DbBackend::Postgres, sql, values))
      .await
      .expect("the statement reads")
      .expect("a row");

    row.try_get_by_index::<i64>(0).expect("a count")
  }
}

impl Drop for Scratch {
  fn drop(&mut self) {
    if !self.kept {
      dropped(std::mem::take(&mut self.database));
    }
  }
}

/// A blank database of the test's own, made from no template, for the tests of the migrations themselves.
pub struct Blank {
  database: String,
  pub db: DatabaseConnection,
}

impl Blank {
  pub async fn new() -> Blank {
    let database = DATABASES.blank().await;
    let db = connect(&database).await;

    Blank { database, db }
  }
}

impl Drop for Blank {
  fn drop(&mut self) {
    dropped(std::mem::take(&mut self.database));
  }
}

/// A test's own database dropped as its guard goes, the test failing where it cannot be.
fn dropped(database: String) {
  if let Err(error) = drop_apart(database, None)
    && !std::thread::panicking()
  {
    panic!("the scratch database is dropped: {error}");
  }
}

/// A password hash of the kind the console's account command makes: argon2id in its PHC form.
pub fn console_hash(password: &str) -> String {
  use argon2::password_hash::rand_core::OsRng;
  use argon2::password_hash::{PasswordHasher, SaltString};

  let salt = SaltString::generate(&mut OsRng);

  argon2::Argon2::default().hash_password(password.as_bytes(), &salt).unwrap().to_string()
}

/// That a secret the service issued carries the mark and is found whole by the platform's `sk-key` secret shape
/// (bmo-chat's `secret-shapes`), the shape written here since this repository takes no dependency on that crate.
/// The shape is put together at run time, so the file's own text holds nothing it would find.
pub fn found_whole_by_the_secret_shape(secret: &str) {
  let shape = regex::Regex::new(&format!(r"(?-u:\b){}-[A-Za-z0-9_-]{{20,}}", "sk")).unwrap();
  let found: Vec<&str> = shape.find_iter(secret).map(|found| found.as_str()).collect();

  assert!(secret.starts_with(bmo_web_server::issued::MARK), "{secret}");
  assert_eq!(found, [secret]);
}

/// The fixed numbers a test names the owner and a group room by, the values the testbed's test ids hold.
pub const OWNER: i64 = 42;
pub const ROOM: i64 = -100;

/// The owner linking his own sender to the account the move made, as any person links one: the move links none.
pub async fn link_owner(scratch: &Scratch, moved: &bmo_web_server::data_move::Moved) {
  let administrator = moved.administrator.expect("the move made an administrator");

  bmo_web_server::users::link(scratch.db(), OWNER, administrator).await.unwrap();
}

/// The name a test's chat agent goes by.
pub const CHAT_AGENT: &str = "agent-1";

/// The names a test's service fills the pack's lines with.
pub fn names() -> Names {
  Names {
    chat_agent: CHAT_AGENT.to_owned(),
  }
}
