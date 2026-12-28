//! A person's own instructions, read and changed for the person whose words a round holds (`docs/boundary.md`,
//! 「A person's own instructions」).

use std::collections::BTreeMap;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

/// Whether the person may give instructions of their own, and the link that said so where one did.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct OwnInstructionsAllowed {
  pub allowed: bool,
  pub from: Option<String>,
}

/// An agent of the person's an instruction may name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct OwnInstructionsAgent {
  pub name: String,
  pub label: Option<String>,
  /// `supervisor` or `agent`.
  pub kind: String,
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub role: Option<String>,
}

/// One of the organisation's instructions, which stand before the person's.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct OwnInstructionsOrganisation {
  /// The link of the chain it stands on.
  pub from: String,
  pub text: String,
}

/// A person's own instructions as agency reads them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct OwnInstructions {
  pub allowed: OwnInstructionsAllowed,
  /// The text every agent of theirs is given.
  pub all: Option<String>,
  /// One agent's own text, by its name; agents the person no longer holds are left out.
  pub agents: BTreeMap<String, String>,
  pub named: Vec<OwnInstructionsAgent>,
  pub organisation: Vec<OwnInstructionsOrganisation>,
  pub most_characters: i64,
}

/// The round a read is made in: the supervisor carrying it and its room.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct OwnInstructionsRound {
  pub supervisor: String,
  pub room: i64,
}

/// How a change edits one text.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum OwnInstructionsStep {
  /// `text` on a new line at the end, or the whole text where none stands.
  Add,
  /// `text` in place of `find`.
  Replace,
  /// `find` taken out, its line too where that leaves the line empty.
  Remove,
}

/// One edit of one of a person's texts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct OwnInstructionsChangeAsk {
  pub supervisor: String,
  pub room: i64,
  /// The agent whose text changes, none for the text every agent is given.
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub agent: Option<String>,
  pub step: OwnInstructionsStep,
  /// The words `replace` and `remove` change, which stand in the text exactly once.
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub find: Option<String>,
  /// The words `add` and `replace` put in.
  #[serde(default, skip_serializing_if = "Option::is_none")]
  pub text: Option<String>,
}

/// A change made: the text changed as it stood and as it stands, and every text now kept.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
pub struct OwnInstructionsChanged {
  pub agent: Option<String>,
  pub before: Option<String>,
  pub after: Option<String>,
  pub all: Option<String>,
  pub agents: BTreeMap<String, String>,
}
