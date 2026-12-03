mod chain;
mod db;
pub mod derive;
mod far;
mod orbit;
mod purge;
mod retention;
mod svc;
mod wallet;

use crate::db::{make_repo, User};
use std::sync::atomic::{AtomicUsize, Ordering};

pub async fn rename_found() {
    let repo = make_repo();
    let u = repo.find(1).await.unwrap().unwrap();
    u.rename();
}

pub async fn rename_chained() {
    make_repo().fresh().find(2).await.unwrap().unwrap().rename();
}

pub fn refill(rows: Vec<u32>) {
    let mut repo = make_repo();
    repo.rows = rows;
    repo.fresh();
}

pub fn rename_copy(u: &User) {
    let v = u.clone();
    v.rename();
}

fn counter() -> AtomicUsize {
    AtomicUsize::new(0)
}

pub fn peak() -> usize {
    let p = counter();
    p.load(Ordering::SeqCst)
}

pub fn widen(x: u32) -> i64 {
    i64::from(x)
}

pub fn sizes() -> usize {
    let repo = make_repo();
    let all = repo.count();
    all.load()
}
mod wrap;
mod gql;
