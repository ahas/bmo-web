//! The pools the service opens on its database, how a statement prepared before the database's shape moved
//! under them is prepared again, and the one way a statement is bound and run on them.

pub use bmo_app_store::{all, connect, one, plan_outlived, pool, replanned, run, shape_moved, statement};
