//! A person's shared app offered to their own company by a service holding the right to (docs/accounts.md, 「Who
//! changes a link」): the one rule at `platform` such a person does not write themself.

use axum::http::{HeaderMap, StatusCode};
use bmo_web_client::{ChainDelegation, ChainEntry, ChainMode, ChainRule, ChainRulesAsk, ChainShape};
use sea_orm::TransactionTrait;
use serde_json::Value;

use super::{Link, Who, entries, kind, put_rules, touch};
use crate::callers::Caller;
use crate::readers::reader;
use crate::relations::{Asked, Object, Subject, holds};
use crate::{Refusal, Service};

/// What a service holds to make such an offer.
const RIGHT: (&str, &str) = ("editor", "web/company-offers:root");

/// The offer a call makes, written; none where the call is anything else, which the link's writers judge.
pub(super) async fn offered(
  service: &Service,
  caller: &Caller,
  headers: &HeaderMap,
  key: &str,
  link: &str,
  ask: &ChainRulesAsk,
) -> Result<Option<ChainEntry>, Refusal> {
  let db = &service.db;
  let Caller(Some(namespace)) = caller else {
    return Ok(None);
  };

  if Link::parse(link) != Some(Link::Platform) {
    return Ok(None);
  }

  let right = Asked {
    subject: Subject::Service(namespace.clone()),
    relation: RIGHT.0,
    object: Object::Kept(RIGHT.1.to_owned()),
  };

  if !holds(db, &right).await? {
    return Ok(None);
  }

  let who = reader(db, headers).await?;
  let (Some(company), false) = (who.company, who.administrator) else {
    return Ok(None);
  };
  let own = Who::Unit(company);
  let [rule] = &ask.rules[..] else {
    return Ok(None);
  };
  let app = key
    .strip_prefix(&format!("app.shared-{company}-{}-", who.user))
    .and_then(|rest| rest.strip_suffix(".offered"));

  if Who::parse(&rule.who) != Some(own)
    || rule.value != Value::Bool(true)
    || !app.is_some_and(|name| !name.is_empty() && !name.contains('.'))
  {
    return Ok(None);
  }

  let kind = kind(db, key).await?;

  if kind.shape != ChainShape::Flag || kind.mode != ChainMode::Narrowing {
    return Ok(None);
  }

  // The row is held from the look for a recall to the write; leaving without a commit takes the hold back.
  let txn = db.begin().await?;

  touch(&txn, key, Link::Platform, Some(who.user)).await?;

  let entry = entries(&txn, key, Some(&[Link::Platform]))
    .await?
    .remove(&Link::Platform)
    .unwrap_or_default();
  let standing = entry.rules.iter().find(|(named, _)| *named == own).map(|(_, value)| value.as_bool());
  let recalled = match standing {
    Some(offered) => offered != Some(true),
    None => entry.value == Some(Value::Bool(false)) || entry.delegation == ChainDelegation::Lock,
  };

  if recalled {
    return Err(
      Refusal::new(
        StatusCode::CONFLICT,
        format!("`{key}` was recalled: an administrator alone offers it again"),
      )
      .coded("recalled"),
    );
  }

  if standing.is_none() {
    let mut rules = entry.rules;

    rules.push((own, Value::Bool(true)));
    put_rules(&txn, &kind, Link::Platform, &rules, Some(who.user)).await?;
    txn.commit().await?;
  }

  Ok(Some(ChainEntry {
    kind: kind.key,
    link: Link::Platform.to_string(),
    value: None,
    delegation: ChainDelegation::default(),
    rules: vec![ChainRule {
      who: own.to_string(),
      value: Value::Bool(true),
    }],
    set_by: None,
    set_at: None,
    locked_by: None,
    writable: false,
  }))
}
