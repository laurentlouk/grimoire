pub mod alias;
pub mod ops;

use std::sync::Arc;

pub trait Store {
    fn load(&self) -> u32;
}

pub trait Cache {
    fn drop_all(&self);
}

pub struct Repos {
    pub main: Arc<dyn Store>,
}

pub struct Svc {
    pub repos: Repos,
    pub repo: Arc<dyn Store + Send + Sync>,
    pub cache: Option<Arc<dyn Cache>>,
    pub items: Vec<u32>,
}

pub struct Bin {}

impl Bin {
    pub fn new() -> Self {
        Bin {}
    }
    pub fn drop_all(&self) {}
    pub fn push(&self, _x: u32) {}
}
