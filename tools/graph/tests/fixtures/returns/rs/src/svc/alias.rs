use super::Store;
use dep::Ctx;
use std::sync::Arc;

pub type StoreHandle = Arc<dyn Store + Send + Sync>;

pub struct Hub {
    pub store: StoreHandle,
}

#[derive(Getters)]
pub struct Wiring {
    store: StoreHandle,
}

pub trait CtxExt {
    fn hub(&self) -> &Hub;
}

impl CtxExt for Ctx<'_> {
    fn hub(&self) -> &Hub {
        todo!()
    }
}

pub fn hub_load(h: &Hub) -> u32 {
    h.store.load()
}

pub fn wired_load(w: &Wiring) -> u32 {
    let s = w.store().clone();
    s.load()
}

pub fn ctx_load(ctx: &Ctx<'_>) -> u32 {
    ctx.hub().store.load()
}
