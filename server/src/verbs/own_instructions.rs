//! A person's own instructions shown and changed on their word (docs/verbs.md, 「A person's own instructions」): one
//! call of the account service's routes in the name of the account the session's record names, for the round the
//! record names. No argument says whose instructions, which supervisor or which room.

use bmo_web_client::{OwnInstructionsChangeAsk, OwnInstructionsRound, OwnInstructionsStep};
use reqwest::Method;
use serde::Deserialize;
use serde_json::Value;

use super::calling::calling_room;
use super::tool::Record;
use super::{Refused, VerbsEnv, Web, person_account};

/// The entry's name, under the `bmo` namespace.
pub const ENTRY: &str = "own_instructions";
/// The capability the entry asks: a supervisor's room tools.
pub const CAPABILITY: &str = "room.tools";

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Step {
  Show,
  Add,
  Replace,
  Remove,
}

impl Step {
  /// The change the step makes, none for a read.
  fn change(self) -> Option<OwnInstructionsStep> {
    match self {
      Step::Show => None,
      Step::Add => Some(OwnInstructionsStep::Add),
      Step::Replace => Some(OwnInstructionsStep::Replace),
      Step::Remove => Some(OwnInstructionsStep::Remove),
    }
  }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Arguments {
  step: Step,
  #[serde(default)]
  agent: Option<String>,
  #[serde(default)]
  find: Option<String>,
  #[serde(default)]
  text: Option<String>,
}

/// One step asked for the person and the round `session` stands for; the route's answer, or its refusal in words.
pub async fn asked(env: &VerbsEnv, session: &Record, arguments: Value) -> Result<Value, Refused> {
  let account = person_account(session.owner_account.as_deref()).ok_or_else(|| {
    Refused::asked(
      "This session stands for no person's account, so there are no instructions of theirs to read or change. A \
       person asks their own supervisor, or edits them in the console's settings.",
    )
  })?;
  let supervisor = session
    .holder_name
    .as_deref()
    .map(str::trim)
    .filter(|holder| !holder.is_empty())
    .ok_or_else(|| {
      Refused::asked("This session names no supervisor, so whose round it is cannot be told.")
    })?;
  let room = calling_room(&session.variables, &session.labels).ok_or_else(|| {
    Refused::asked(
      "This call comes from no room, so whose words ask for it cannot be checked. The person asks in a chat room, \
       or edits their instructions in the console's settings.",
    )
  })?;
  let arguments: Arguments = serde_json::from_value(arguments)
    .map_err(|why| Refused::asked(format!("the arguments do not read: {why}; the manual shows them")))?;
  let web = Web::as_owner(&env.address, &env.token, account).keyed(env.agency_key.clone());
  let path = format!("/users/{account}/own-instructions");

  let Some(step) = arguments.step.change() else {
    let round = OwnInstructionsRound {
      supervisor: supervisor.to_owned(),
      room,
    };

    return web.read(&path, &round).await;
  };
  let ask = OwnInstructionsChangeAsk {
    supervisor: supervisor.to_owned(),
    room,
    agent: arguments.agent,
    step,
    find: arguments.find,
    text: arguments.text,
  };

  web.call(Method::POST, &format!("{path}/changes"), Some(serde_json::json!(ask))).await
}
