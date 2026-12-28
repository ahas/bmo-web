//! A person's own instructions changed on their word (docs/boundary.md, 「A person's own instructions」): each
//! edit changes one text and leaves every other, a round not holding that person's words alone changes nothing,
//! agency's refusal arrives as it said it, and a value that moved meanwhile is kept under the edit.

use std::sync::{Arc, Mutex};

use crate::support::{Scratch, console_hash, ready};
use axum::body::Body;
use axum::extract::State;
use axum::http::{Method, Request, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use bmo_web_client::{ChainKind, ChainLevel, ChainMode, ChainPersonWriter, ChainShape};
use bmo_web_server::agency::AgencyClient;
use bmo_web_server::chain::{Link, declare, put_value, value_at};
use bmo_web_server::data_move::{MoveAsk, run_move};
use bmo_web_server::receiver::Speaking;
use bmo_web_server::routes::in_force;
use bmo_web_server::users::set_sign_in;
use bmo_web_server::verbs::VerbsEnv;
use bmo_web_server::verbs::own_instructions;
use bmo_web_server::verbs::tool::{Handed, answer};
use http_body_util::BodyExt;
use sea_orm::DatabaseConnection;
use serde_json::{Value, json};
use tower::ServiceExt;

const TOKEN: &str = "the server's token";
const KIND: &str = "agency.personal-instructions.text";
const ROOM: i64 = -7;

/// What the agency stand-in does with the next judgement: refuse it, or first write another value on the link, as
/// a save landing between the read and the write does.
#[derive(Default)]
struct Judging {
  refusal: Option<(StatusCode, &'static str, &'static str)>,
  meanwhile: Option<(DatabaseConnection, ChainKind, i32, Value)>,
}

type Agency = Arc<Mutex<Judging>>;

async fn judge(State(agency): State<Agency>, Json(asked): Json<Value>) -> Response {
  let (refusal, meanwhile) = {
    let mut judging = agency.lock().unwrap();

    (judging.refusal, judging.meanwhile.take())
  };

  if let Some((status, code, error)) = refusal {
    return (status, Json(json!({ "code": code, "error": error }))).into_response();
  }
  if let Some((db, kind, user, value)) = meanwhile {
    put_value(&db, &kind, Link::Person(user), Some(&value), None).await.unwrap();
  }

  let text = |value: &Value| value.as_str().map(|text| text.trim().to_owned());
  let all = text(&asked["all"]);
  let agents: serde_json::Map<String, Value> = asked["agents"]
    .as_object()
    .into_iter()
    .flatten()
    .filter_map(|(name, value)| Some((name.clone(), text(value)?.into())))
    .collect();
  let value = if all.is_none() && agents.is_empty() {
    Value::Null
  } else {
    json!({ "all": all, "agents": agents })
  };

  Json(json!({ "value": value })).into_response()
}

async fn view() -> Json<Value> {
  Json(json!({
    "allowed": { "allowed": true, "from": null },
    "all": "Be brief.",
    "agents": {},
    "named": [{ "name": "agent-a", "label": "A", "kind": "agent", "role": "coder" }],
    "organisation": [],
    "mostCharacters": 4000,
  }))
}

struct Stood {
  app: Router,
  agency: Agency,
  scratch: Scratch,
  kind: ChainKind,
  member: i32,
  other: i32,
}

async fn stood() -> Stood {
  ready();
  let scratch = Scratch::new().await;

  scratch.console_account("boss", &console_hash("the password")).await;
  run_move(scratch.db(), MoveAsk::default()).await.unwrap();
  let member = set_sign_in(scratch.db(), "member-a", "the password", false).await.unwrap().user;
  let other = set_sign_in(scratch.db(), "member-b", "the password", false).await.unwrap().user;
  let kind = declare(
    scratch.db(),
    &ChainKind {
      key: KIND.to_owned(),
      declared_by: "unit-a".to_owned(),
      description: String::new(),
      shape: ChainShape::Json,
      choices: vec![],
      mode: ChainMode::Nearest,
      default: None,
      rules: false,
      levels: vec![ChainLevel::Person],
      unit_permission: "manage".to_owned(),
      person_writer: ChainPersonWriter::Own,
      person_raises: false,
      titles: Default::default(),
    },
  )
  .await
  .unwrap();
  let agency = Agency::default();
  let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
  let address = format!("http://{}", listener.local_addr().unwrap());
  let stand_in = Router::new()
    .route("/own-instructions/{user}", get(view))
    .route("/own-instructions/{user}/judge", post(judge))
    .with_state(agency.clone());

  tokio::spawn(async move { axum::serve(listener, stand_in).await.unwrap() });
  let client = Arc::new(AgencyClient::new(&address, TOKEN).unwrap());
  let app = in_force(scratch.service.clone().calling_agency(client), TOKEN.into()).await.unwrap();
  let stood = Stood {
    app,
    agency,
    scratch,
    kind,
    member,
    other,
  };

  stood.speaks(&[member], false);
  stood
}

impl Stood {
  fn speaks(&self, accounts: &[i32], unknown: bool) {
    let speaking = Speaking {
      accounts: accounts.iter().copied().map(i64::from).collect(),
      unknown,
      carried: true,
    };

    self.scratch.rooms.speaking.lock().unwrap().insert(ROOM, speaking);
  }

  async fn keeps(&self, value: Value) {
    let link = Link::Person(self.member);

    put_value(self.scratch.db(), &self.kind, link, Some(&value), None).await.unwrap();
  }

  async fn kept(&self) -> Option<Value> {
    value_at(self.scratch.db(), KIND, Link::Person(self.member)).await.unwrap()
  }

  async fn call(&self, method: Method, path: &str, body: Option<Value>, by: i32) -> (StatusCode, Value) {
    let request = Request::builder()
      .method(method)
      .uri(path)
      .header(header::AUTHORIZATION, format!("Bearer {TOKEN}"))
      .header(header::CONTENT_TYPE, "application/json")
      .header("owner-key", by.to_string())
      .body(body.map(|body| Body::from(body.to_string())).unwrap_or_else(Body::empty))
      .unwrap();
    let answer = self.app.clone().oneshot(request).await.unwrap();
    let status = answer.status();
    let bytes = answer.into_body().collect().await.unwrap().to_bytes();

    (status, serde_json::from_slice(&bytes).unwrap())
  }

  async fn read(&self, by: i32) -> (StatusCode, Value) {
    let path = format!("/users/{}/own-instructions?supervisor=agent-a&room={ROOM}", self.member);

    self.call(Method::GET, &path, None, by).await
  }

  async fn change_by(&self, by: i32, mut change: Value) -> (StatusCode, Value) {
    change["supervisor"] = json!("agent-a");
    change["room"] = json!(ROOM);
    let path = format!("/users/{}/own-instructions/changes", self.member);

    self.call(Method::POST, &path, Some(change), by).await
  }

  async fn change(&self, change: Value) -> (StatusCode, Value) {
    self.change_by(self.member, change).await
  }
}

#[tokio::test]
async fn each_edit_changes_one_text_and_leaves_every_other() {
  let stood = stood().await;
  let (status, first) = stood.change(json!({ "step": "add", "text": "Be brief." })).await;

  assert_eq!(status, StatusCode::OK, "{first}");
  assert_eq!(stood.kept().await, Some(json!({ "all": "Be brief.", "agents": {} })));

  // `agent-b` is one the person no longer holds: its text is never sent to agency and stays.
  stood
    .keeps(
      json!({ "all": "Be brief.\nUse tables.", "agents": { "agent-a": "Test first.", "agent-b": "Old." } }),
    )
    .await;
  let (status, added) =
    stood.change(json!({ "step": "add", "agent": "agent-a", "text": "Ask early." })).await;

  assert_eq!(status, StatusCode::OK, "{added}");
  assert_eq!(
    (&added["before"], &added["after"]),
    (&json!("Test first."), &json!("Test first.\nAsk early."))
  );

  let change = json!({ "step": "replace", "find": "brief", "text": "short" });
  assert_eq!(stood.change(change).await.0, StatusCode::OK);
  let (status, removed) = stood.change(json!({ "step": "remove", "find": "Use tables." })).await;

  assert_eq!(status, StatusCode::OK, "{removed}");
  assert_eq!(removed["all"], "Be short.");
  assert_eq!(
    stood.kept().await,
    Some(
      json!({ "all": "Be short.", "agents": { "agent-a": "Test first.\nAsk early.", "agent-b": "Old." } })
    )
  );

  for (find, code) in [("absent", "text-not-found"), ("s", "text-repeats")] {
    let change = json!({ "step": "remove", "agent": "agent-a", "find": find });
    let (status, refused) = stood.change(change).await;

    assert_eq!((status, refused["code"].as_str()), (StatusCode::CONFLICT, Some(code)));
  }

  stood.keeps(json!({ "all": "Only.", "agents": {} })).await;
  assert_eq!(stood.change(json!({ "step": "remove", "find": "Only." })).await.0, StatusCode::OK);
  assert_eq!(stood.kept().await, None);
}

#[tokio::test]
async fn words_other_than_the_persons_own_read_and_change_nothing() {
  let stood = stood().await;
  let kept = json!({ "all": "Be brief.", "agents": {} });
  let change = json!({ "step": "add", "text": "More." });

  stood.keeps(kept.clone()).await;
  assert_eq!(stood.read(stood.member).await.1["all"], "Be brief.");

  let (member, other) = (stood.member, stood.other);

  for (accounts, unknown) in [
    (vec![], false),
    (vec![other], false),
    (vec![member, other], false),
    (vec![member], true),
  ] {
    stood.speaks(&accounts, unknown);
    for (status, refused) in [stood.read(member).await, stood.change(change.clone()).await] {
      assert_eq!(
        (status, refused["code"].as_str()),
        (StatusCode::FORBIDDEN, Some("not-own-words")),
        "{accounts:?} {unknown}"
      );
    }
  }
  stood.scratch.rooms.speaking.lock().unwrap().clear();
  assert_eq!(stood.change(change.clone()).await.1["code"], "not-own-words");

  stood.speaks(&[member], false);
  assert_eq!(stood.read(other).await.0, StatusCode::FORBIDDEN);
  assert_eq!(stood.change_by(other, change).await.0, StatusCode::FORBIDDEN);
  assert_eq!(stood.kept().await, Some(kept));
}

#[tokio::test]
async fn agencys_refusal_arrives_as_it_said_it() {
  let stood = stood().await;
  let sentence = "Your organisation does not let you do this.";

  stood.agency.lock().unwrap().refusal = Some((StatusCode::FORBIDDEN, "instructions-withheld", sentence));
  let (status, refused) = stood.change(json!({ "step": "add", "text": "More." })).await;

  assert_eq!(status, StatusCode::FORBIDDEN);
  assert_eq!(refused, json!({ "code": "instructions-withheld", "error": sentence }));
  assert_eq!(stood.kept().await, None);
}

#[tokio::test]
async fn a_value_saved_meanwhile_is_kept_and_the_edit_lands_on_it() {
  let stood = stood().await;
  let newer = json!({ "all": "Saved meanwhile.", "agents": { "agent-b": "Also new." } });

  stood.keeps(json!({ "all": "Be brief.", "agents": {} })).await;
  stood.agency.lock().unwrap().meanwhile =
    Some((stood.scratch.db().clone(), stood.kind.clone(), stood.member, newer));
  let (status, changed) = stood.change(json!({ "step": "add", "text": "More." })).await;

  assert_eq!(status, StatusCode::OK, "{changed}");
  assert_eq!(changed["before"], "Saved meanwhile.");
  assert_eq!(
    stood.kept().await,
    Some(json!({ "all": "Saved meanwhile.\nMore.", "agents": { "agent-b": "Also new." } }))
  );
}

/// A call as the tool host hands it: a supervisor's session for `account`, its round's room in its variables.
fn handed(account: Option<i32>, arguments: Value) -> Handed {
  serde_json::from_value(json!({
    "kind": "call", "entry": "bmo/own_instructions", "arguments": arguments,
    "session": {
      "capabilities": ["room.tools"],
      "ownerAccount": account.map(|account| account.to_string()),
      "holderName": "agent-a",
      "variables": { "BMO_RUN_CHAT": ROOM.to_string() },
    },
  }))
  .unwrap()
}

#[tokio::test]
async fn the_tool_changes_the_text_of_its_sessions_person_in_its_sessions_room() {
  let stood = stood().await;
  let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
  let env = VerbsEnv {
    address: format!("http://{}", listener.local_addr().unwrap()),
    token: TOKEN.into(),
    console: None,
    agency_key: None,
  };
  let app = stood.app.clone();
  tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
  let call = handed(Some(stood.member), json!({ "step": "add", "text": "Be brief." }));

  let changed = own_instructions::asked(&env, &call.session, call.arguments).await.unwrap();

  assert_eq!(changed["after"], "Be brief.");
  assert_eq!(stood.kept().await, Some(json!({ "all": "Be brief.", "agents": {} })));

  let shown = own_instructions::asked(&env, &call.session, json!({ "step": "show" })).await.unwrap();
  assert_eq!(shown["named"][0]["name"], "agent-a");

  stood.speaks(&[stood.other], false);
  let change = json!({ "step": "add", "text": "More." });
  let refused = own_instructions::asked(&env, &call.session, change).await.unwrap_err();
  assert!(refused.0.contains("not-own-words"), "{refused}");
}

#[tokio::test]
async fn a_record_without_the_tools_an_account_or_a_room_is_refused() {
  let env = VerbsEnv {
    address: "http://127.0.0.1:9".into(),
    token: TOKEN.into(),
    console: None,
    agency_key: None,
  };
  let show = json!({ "step": "show" });
  let why = |call: Handed| {
    let env = env.clone();

    async move { own_instructions::asked(&env, &call.session, call.arguments).await.unwrap_err().0 }
  };

  let mut call = handed(Some(7), show.clone());
  call.session.capabilities = vec!["accounts.manage".into()];
  let said = answer(call).await;
  assert_eq!(said["isError"], true, "{said}");
  assert!(said["content"][0]["text"].as_str().unwrap().contains("room.tools"), "{said}");

  let said = why(handed(None, show.clone())).await;
  assert!(said.contains("no person's account"), "{said}");

  let mut call = handed(Some(7), show.clone());
  call.session.variables.clear();
  let said = why(call).await;
  assert!(said.contains("no room"), "{said}");

  // A run a person typed names no room, whatever the record's variables hold.
  let place = tempfile::tempdir().unwrap();
  let run = json!({ "person": true, "env": { "BMO_RUN_CHAT": ROOM.to_string() } });
  std::fs::write(place.path().join("run.json"), run.to_string()).unwrap();
  let mut call = handed(Some(7), show);
  call.session.labels.insert("place".into(), json!(place.path()));
  let said = why(call).await;
  assert!(said.contains("no room"), "{said}");
}

#[test]
fn the_tools_manifest_declares_the_entry_as_the_code_answers_it() {
  let manifest: toml::Value = toml::from_str(
    &std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../tools/own-instructions/tool.toml"))
      .unwrap(),
  )
  .unwrap();
  let entry = &manifest["entry"].as_array().unwrap()[0];

  assert_eq!(entry["name"].as_str(), Some(own_instructions::ENTRY));
  assert_eq!(
    entry["capabilities"].as_array().unwrap(),
    &vec![toml::Value::from(own_instructions::CAPABILITY)]
  );
}
