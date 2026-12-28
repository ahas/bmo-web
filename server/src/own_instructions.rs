//! A person's own instructions read and changed on their word (docs/boundary.md, 「A person's own
//! instructions」): one edit of one text, made only where the round holds that person's words alone, judged by
//! agency and written over the value it was made on.

use std::collections::BTreeMap;

use axum::extract::{Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::routing::{get, post};
use axum::{Json, Router};
use bmo_web_client::{
  OwnInstructions, OwnInstructionsChangeAsk, OwnInstructionsChanged, OwnInstructionsRound,
  OwnInstructionsStep,
};
use sea_orm::TransactionTrait;
use serde_json::{Map, Value, json};

use crate::chain::{self, Link};
use crate::readers::{actor, reader};
use crate::routes::{Answer, Body, user_in};
use crate::{Refusal, Service};

/// The kind a person's own instructions are kept in on their link: `{ all, agents }`, no value where both are
/// empty.
const KIND: &str = "agency.personal-instructions.text";

/// How often a change is made again where the value moved between its read and its write.
const AGAIN: usize = 3;

pub fn routes() -> Router<Service> {
  Router::new()
    .route("/users/{user}/own-instructions", get(read_route))
    .route("/users/{user}/own-instructions/changes", post(change_route))
}

/// The user of the path, who alone reads and changes their instructions here.
fn themselves(headers: &HeaderMap, path: &str) -> Result<i32, Refusal> {
  let user = user_in(path)?;

  if actor(headers) != Some(user) {
    return Err(Refusal::forbidden(
      "a person's own instructions are read and changed by that person alone",
    ));
  }

  Ok(user)
}

/// That the round holds the person's own words and nobody else's, as the receiver answers it.
async fn own_words(service: &Service, user: i32, supervisor: &str, room: i64) -> Result<(), Refusal> {
  let speaking = service.receiver.speaking(room, supervisor).await?;

  if speaking.carried && !speaking.unknown && speaking.accounts == [i64::from(user)] {
    Ok(())
  } else {
    Err(Refusal::forbidden("the round does not hold the words of that person alone").coded("not-own-words"))
  }
}

async fn read_route(
  State(service): State<Service>,
  Path(user): Path<String>,
  headers: HeaderMap,
  Query(round): Query<OwnInstructionsRound>,
) -> Answer<OwnInstructions> {
  let user = themselves(&headers, &user)?;

  own_words(&service, user, &round.supervisor, round.room).await?;

  Ok(Json(service.agency.own_instructions(user).await?))
}

enum Edit<'a> {
  Add { text: &'a str },
  Replace { find: &'a str, text: &'a str },
  Remove { find: &'a str },
}

impl<'a> Edit<'a> {
  fn of(ask: &'a OwnInstructionsChangeAsk) -> Result<Edit<'a>, Refusal> {
    let given = |word: &'a Option<String>, name: &str| {
      word
        .as_deref()
        .filter(|word| !word.trim().is_empty())
        .ok_or_else(|| Refusal::bad(format!("this step takes a `{name}` that is not empty")))
    };

    Ok(match ask.step {
      OwnInstructionsStep::Add => Edit::Add {
        text: given(&ask.text, "text")?,
      },
      OwnInstructionsStep::Replace => Edit::Replace {
        find: given(&ask.find, "find")?,
        text: given(&ask.text, "text")?,
      },
      OwnInstructionsStep::Remove => Edit::Remove {
        find: given(&ask.find, "find")?,
      },
    })
  }

  /// The text as the edit leaves `current`, none where nothing is left of it.
  fn on(&self, current: Option<&str>) -> Result<Option<String>, Refusal> {
    let current = current.unwrap_or_default();
    let edited = match *self {
      Edit::Add { text } if current.is_empty() => text.to_owned(),
      Edit::Add { text } => format!("{current}\n{text}"),
      Edit::Replace { find, text } => {
        let at = found(current, find)?;

        format!("{}{text}{}", &current[..at], &current[at + find.len()..])
      }
      Edit::Remove { find } => without(current, found(current, find)?, find.len()),
    };

    Ok((!edited.trim().is_empty()).then_some(edited))
  }
}

/// Where `find` stands in `text`, which it must do exactly once, overlapping places counted.
fn found(text: &str, find: &str) -> Result<usize, Refusal> {
  let mut places = text.char_indices().map(|(at, _)| at).filter(|at| text[*at..].starts_with(find));

  match (places.next(), places.next()) {
    (Some(at), None) => Ok(at),
    (None, _) => {
      Err(Refusal::new(StatusCode::CONFLICT, "`find` does not stand in the text").coded("text-not-found"))
    }
    _ => Err(
      Refusal::new(StatusCode::CONFLICT, "`find` stands in the text more than once").coded("text-repeats"),
    ),
  }
}

/// `text` with the `length` bytes at `at` taken out, and their line where that leaves it blank.
fn without(text: &str, at: usize, length: usize) -> String {
  let end = at + length;
  let line_start = text[..at].rfind('\n').map_or(0, |found| found + 1);
  let line_end = text[end..].find('\n').map_or(text.len(), |found| end + found);

  if !text[line_start..at].trim().is_empty() || !text[end..line_end].trim().is_empty() {
    format!("{}{}", &text[..at], &text[end..])
  } else if line_end < text.len() {
    format!("{}{}", &text[..line_start], &text[line_end + 1..])
  } else {
    text[..line_start].strip_suffix('\n').unwrap_or_default().to_owned()
  }
}

fn text_of<'a>(kept: Option<&'a Value>, agent: Option<&str>) -> Option<&'a str> {
  let kept = kept?;

  match agent {
    Some(name) => kept.get("agents")?.get(name)?.as_str(),
    None => kept.get("all")?.as_str(),
  }
}

/// The body agency judges: the one text changed, null to take it away.
fn asked(agent: Option<&str>, text: Option<&str>) -> Value {
  match agent {
    Some(name) => json!({ "agents": { name: text } }),
    None => json!({ "all": text }),
  }
}

fn unreadable() -> Refusal {
  Refusal::new(StatusCode::INTERNAL_SERVER_ERROR, "the stored instructions do not read")
}

/// `stored` with the one text laid over it and every other entry as it stands; none where no text is left.
fn laid_over(
  stored: Option<&Value>,
  agent: Option<&str>,
  text: Option<&str>,
) -> Result<Option<Value>, Refusal> {
  let mut kept = match stored {
    None => Map::new(),
    Some(Value::Object(kept)) => kept.clone(),
    Some(_) => return Err(unreadable()),
  };
  let mut agents = match kept.remove("agents") {
    None | Some(Value::Null) => Map::new(),
    Some(Value::Object(agents)) => agents,
    Some(_) => return Err(unreadable()),
  };

  match (agent, text) {
    (Some(name), Some(text)) => {
      agents.insert(name.to_owned(), text.into());
    }
    (Some(name), None) => {
      agents.remove(name);
    }
    (None, text) => {
      kept.insert("all".to_owned(), text.into());
    }
  }

  if agents.is_empty() && kept.get("all").is_none_or(Value::is_null) {
    return Ok(None);
  }
  kept.entry("all").or_insert(Value::Null);
  kept.insert("agents".to_owned(), Value::Object(agents));

  Ok(Some(Value::Object(kept)))
}

fn agents_of(kept: Option<&Value>) -> BTreeMap<String, String> {
  kept
    .and_then(|kept| kept.get("agents")?.as_object())
    .into_iter()
    .flatten()
    .filter_map(|(name, text)| Some((name.clone(), text.as_str()?.to_owned())))
    .collect()
}

async fn change_route(
  State(service): State<Service>,
  Path(user): Path<String>,
  headers: HeaderMap,
  Body(ask): Body<OwnInstructionsChangeAsk>,
) -> Answer<OwnInstructionsChanged> {
  let user = themselves(&headers, &user)?;
  let edit = Edit::of(&ask)?;

  own_words(&service, user, &ask.supervisor, ask.room).await?;

  let db = &service.db;
  let who = reader(db, &headers).await?;
  let kind = chain::kind(db, KIND).await?;
  let link = Link::Person(user);

  if !chain::writes(db, &who, &kind, link).await? {
    return Err(Refusal::forbidden(format!("{link} of `{KIND}` is written by its writers alone")));
  }

  let agent = ask.agent.as_deref();

  for _ in 0..=AGAIN {
    let stored = chain::value_at(db, KIND, link).await?;
    let before = text_of(stored.as_ref(), agent);
    let proposed = edit.on(before)?;
    let judged = service.agency.judge_own_instructions(user, &asked(agent, proposed.as_deref())).await?;
    let after = text_of(Some(&judged), agent);
    let next = laid_over(stored.as_ref(), agent, after)?;
    let txn = db.begin().await?;

    if chain::put_value_over(&txn, &kind, link, stored.as_ref(), next.as_ref(), Some(user)).await? {
      txn.commit().await?;

      return Ok(Json(OwnInstructionsChanged {
        agent: ask.agent.clone(),
        before: before.map(str::to_owned),
        after: after.map(str::to_owned),
        all: text_of(next.as_ref(), None).map(str::to_owned),
        agents: agents_of(next.as_ref()),
      }));
    }
    txn.rollback().await?;
  }

  Err(
    Refusal::new(StatusCode::CONFLICT, "the instructions kept changing while this change was made")
      .coded("changed"),
  )
}
