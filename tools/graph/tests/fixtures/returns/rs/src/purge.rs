use crate::db::Repo;

pub trait Purge {
    async fn purge(&self, id: u32) -> Result<(), String>;
}

pub struct Purger {
    repo: Repo,
}

impl Purge for Purger {
    async fn purge(&self, id: u32) -> Result<(), String> {
        let _found = self
            .repo
            .find(id)
            .await;
        Ok(())
    }
}

pub async fn purge_typed(p: &dyn Purge) {
    p.purge(1).await;
}

pub async fn purge_held(hs: &Handles) {
    let p = hs.purger().clone();
    p.purge(2).await;
}

pub fn stamp() -> Instant {
    Instant::now()
}

pub fn tick() {
    let t = stamp();
    t.purge();
}

pub struct Sweeper {}

impl Sweeper {
    pub fn purge(&self) {}
}

pub struct Mop {}

impl Mop {
    pub fn purge(&self) {}
}

pub enum Outcome {
    Err(String),
}
